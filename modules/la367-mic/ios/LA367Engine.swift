import Foundation
import CoreBluetooth
import CryptoKit
import UIKit

// ─────────────────────────────────────────────────────────────────────────────
// Kinghal LA367 clip mic — protocol engine.
//
// Ported from the ~/la367-test bench (validated on device 2026-11-16/17, incl. a
// real 53-min lesson). The mic records to its own card; the phone receives the
// same bytes LIVE over Bluetooth during the lesson, writes them to disk, and after
// the mic stops it downloads only what the live stream missed, then checks the
// file byte for byte (size + every 144-byte MP3 frame).
//
// Protocol (service F0F0): F0F1 write commands, F0F2 replies/events, F0F3 live
// stream, F0F4 download data. Frame = 80 08 02 <cmd> <len> <payload> 00 00.
// Commands this engine sends — and NO others (service e0e0 / e49a3001 untouched):
//   02 read association · 03 associate (code, or "0" to release) · 01 serial ·
//   04 set clock · 05 status · 18 01 app mode · 0a list files · 0b download
//   (name + 4-byte offset) · 15 start live · 0d delete (only a verified file).
// Quirks: 0x03 must be sent on EVERY connection or the mic drops the link ~5 s in;
// a running 0x0b streams to EOF and can only be stopped by reconnecting; the
// offset announced by 0x15 after a weak-link reconnect can be wrong → every live
// piece is located by searching its first 64 bytes in the downloaded data.
// Status 0x05: byte 9 = battery %, byte 10 = 1 while recording, bytes 6-7 = free MB.
// ─────────────────────────────────────────────────────────────────────────────

enum LA367Error: LocalizedError {
  case bluetoothOff, notPaired, notFound, timeout(String), refused(String), boundElsewhere(String), disconnected
  var errorDescription: String? {
    switch self {
    case .bluetoothOff: return "Bluetooth is off or not allowed for InBetween."
    case .notPaired: return "No LA367 mic is paired."
    case .notFound: return "The mic was not found. Is it switched on and close by?"
    case .timeout(let s): return "The mic did not answer (\(s))."
    case .refused(let s): return "The mic refused (\(s))."
    case .boundElsewhere(let c): return "BOUND_ELSEWHERE:\(c)"
    case .disconnected: return "The mic disconnected."
    }
  }
}

@MainActor
final class LA367Engine: NSObject {
  static let shared = LA367Engine()

  /// Set by the Expo module: forwards events to JS (onLog / onState / onDevice).
  var emit: ((String, [String: Any]) -> Void)?

  // MARK: constants
  private static func uuid(_ s: String) -> CBUUID { CBUUID(string: s) }
  private let serviceUUID = uuid("F0F0"), batteryServiceUUID = uuid("180F")
  private let cmdUUID = uuid("F0F1"), respUUID = uuid("F0F2"), liveUUID = uuid("F0F3"), dataUUID = uuid("F0F4")
  private let batteryUUID = uuid("2A19")
  private let header: [UInt8] = [0x80, 0x08, 0x02]
  private let sync: [UInt8] = [0xFF, 0xF3, 0x48]  // MPEG-2 L3 32 kbps 16 kHz mono frame header
  private let frameSize = 144
  private let bytesPerSec = 3981.0
  private let restoreId = "com.loicviatte.inbetweenapp.la367"

  // MARK: persisted config (UserDefaults, so a background relaunch works without JS)
  private let defaults = UserDefaults.standard
  private var pairedId: UUID? {
    get { defaults.string(forKey: "la367.peripheral").flatMap(UUID.init(uuidString:)) }
    set { defaults.set(newValue?.uuidString, forKey: "la367.peripheral") }
  }
  private var code: String? {
    get { defaults.string(forKey: "la367.code") }
    set { defaults.set(newValue, forKey: "la367.code") }
  }

  // MARK: lesson state (persisted to disk as JSON)
  struct Seg: Codable { var base: Int?; var start: Date; var file: String; var bytes: Int }
  struct LessonFile: Codable {
    var name: String
    var size: Int?
    var segs: [Seg]
    var result: String?      // path of the verified mp3
    var sha: String?
    var complete: Bool
    var liveBytes: Int { segs.reduce(0) { $0 + $1.bytes } }
  }
  struct Lesson: Codable {
    var id: String
    var startedAt: Date
    var stopRequested: Bool
    var stoppedAt: Date?
    var files: [LessonFile]
    var phase: String        // connecting|ready|live|reconnecting|waitingStop|recovering|done|noAudio|failed
    var error: String?
    var progress: Double?    // recovery 0…1
    var deletedFromMic: Bool?
    // How it went, for the diagnostics (optional: older lesson.json files lack them).
    var links: Int?          // times the link was lost
    var relaunches: Int?     // times the app was killed and came back mid-way
    var holes: Int?
    var fetched: Int?        // bytes downloaded after the lesson
    var recoverSec: Double?
    var batteryStart: Int?
    var batteryEnd: Int?
  }
  private(set) var lesson: Lesson?
  /// Lessons whose audio is not finished yet while a newer one runs (back-to-back
  /// lessons). Taken up again, oldest first, once the current one is cleared.
  private(set) var parked: [Lesson] = []
  /// A new lesson needs the clip: the running recovery must let go.
  private var abortRecovery = false

  // MARK: BLE state
  private var central: CBCentralManager?
  private var peripheral: CBPeripheral?
  private var cmdChar: CBCharacteristic?
  private var batteryChar: CBCharacteristic?
  private var notifyPending = 0
  private var sessionReady = false
  private var keepConnected = false       // lesson on → reconnect forever
  private var connectSeq = 0
  private var connectWaiters: [CheckedContinuation<Bool, Never>] = []
  private var poweredWaiters: [CheckedContinuation<Void, Never>] = []
  private var discovered: [UUID: CBPeripheral] = [:]
  private var scanning = false
  var battery: Int?
  var micRecording = false
  var freeMB: Int?
  var cardMB: Int?
  var serial: String?

  // replies
  private struct Waiter { let id: Int; let cont: CheckedContinuation<[UInt8]?, Never> }
  private var waiters: [UInt8: Waiter] = [:]
  private var buffered: [UInt8: [[UInt8]]] = [:]
  private var waiterSeq = 0
  private var rxBuf: [UInt8] = []
  private var batteryCont: CheckedContinuation<Int?, Never>?
  private var disconnected = true
  private var closing = false             // disconnect asked, callback not here yet

  // live
  private var streamActive = false
  private var curFile: String?            // mic file name being streamed
  private var segHandle: FileHandle?
  private var segPending: [UInt8] = []
  private var streamLast: Date?
  private var lastRestream = Date.distantPast
  private var lastFlush = Date()
  private var ticker: Task<Void, Never>?

  // download (0x0b)
  private var dlActive = false
  private var dl: [UInt8] = []
  private var dlLast = Date()
  private var transferBusy = false
  private var xferOff = 0
  private var xferName = ""
  private var xferT0 = Date()
  private var reconnectCost = 3.3
  private var lastRate = 8_000.0
  private let skipAhead = 12_000
  private let tailRoom = 4_096
  /// Missing at the very end of a file, half a second at most: the lesson is kept
  /// rather than refused (the mic may announce bytes it then never sends).
  private let endSlack = 2_000
  private var fetchedBytes = 0
  private var recovering = false
  // live progress during recovery (pushed every second; sync page + Live Activity)
  private var repDoneBytes = 0      // bytes of the files already complete
  private var repSize = 0           // size of the file being recovered
  private var repName = ""
  private var repPos = 0            // bytes of that file placed so far
  private var repairReconnect = false
  /// pair / probe / delete drive the handshake themselves.
  private var manual = false
  // sound check (onboarding): stream without a lesson, count bytes, then verify + delete the test file
  private var testMode = false
  private var testBytes = 0
  private var testFile: (name: String, size: Int)?
  private var testLast: Date?
  private var testBuf: [UInt8] = []
  private var testGain: Double = 0      // EMA of the MP3 frames' global_gain (≈ loudness)
  private var testPeak: Double = 0
  private var rssiById: [UUID: Int] = [:]
  private var reconnects = 0

  // log
  private var logLines: [String] = []
  private let t0 = Date()

  // MARK: - Paths

  private var rootDir: URL {
    let u = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("la367", isDirectory: true)
    try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
    return u
  }
  private func lessonDir(_ id: String) -> URL {
    let u = rootDir.appendingPathComponent(id, isDirectory: true)
    try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
    return u
  }
  private var lessonURL: URL { rootDir.appendingPathComponent("lesson.json") }
  private var parkedURL: URL { rootDir.appendingPathComponent("parked.json") }

  // MARK: - Boot

  /// Called when the module is created (app launch, including a Bluetooth relaunch
  /// by iOS). Only touches Bluetooth if a mic is paired, so other users never see
  /// the Bluetooth permission prompt.
  func boot() {
    if let d = try? Data(contentsOf: lessonURL),
       let l = try? JSONDecoder.la.decode(Lesson.self, from: d) {
      lesson = l
    }
    if let d = try? Data(contentsOf: parkedURL),
       let l = try? JSONDecoder.la.decode([Lesson].self, from: d) {
      parked = l.filter { $0.id != lesson?.id }
    }
    guard pairedId != nil else { return }
    ensureCentral()
    if lesson == nil { resumeParked(); return }
    if let l = lesson, !["done", "noAudio", "failed"].contains(l.phase) {
      lesson!.relaunches = (l.relaunches ?? 0) + 1
      log("relaunch: lesson \(l.id) was \(l.phase) → resuming")
      keepConnected = true
      Task { await self.connectPaired() }
    }
  }

  private func ensureCentral() {
    if central == nil {
      central = CBCentralManager(delegate: self, queue: nil,
                                 options: [CBCentralManagerOptionRestoreIdentifierKey: restoreId])
    }
  }

  private func waitPowered() async throws {
    ensureCentral()
    if central?.state == .poweredOn { return }
    if let s = central?.state, s == .unauthorized || s == .unsupported || s == .poweredOff { throw LA367Error.bluetoothOff }
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
      poweredWaiters.append(c)
      Task { try? await Task.sleep(nanoseconds: 5_000_000_000); self.flushPowered() }
    }
    if central?.state != .poweredOn { throw LA367Error.bluetoothOff }
  }
  private func flushPowered() { let w = poweredWaiters; poweredWaiters = []; w.forEach { $0.resume() } }

  // MARK: - Log / state

  func log(_ s: String) {
    let line = String(format: "%@ %7.1f  %@", Self.clock.string(from: Date()), Date().timeIntervalSince(t0), s)
    logLines.append(line)
    if logLines.count > 4000 { logLines.removeFirst(logLines.count - 4000) }
    if let h = try? FileHandle(forWritingTo: logURL()) { h.seekToEndOfFile(); h.write((line + "\n").data(using: .utf8)!); try? h.close() }
    else { try? (line + "\n").data(using: .utf8)!.write(to: logURL()) }
    emit?("onLog", ["line": line])
  }
  private static let clock: DateFormatter = { let f = DateFormatter(); f.dateFormat = "HH:mm:ss"; return f }()
  private func logURL() -> URL { rootDir.appendingPathComponent("log.txt") }
  func logText() -> String {
    if let s = try? String(contentsOf: logURL()) { return String(s.suffix(400_000)) }
    return logLines.joined(separator: "\n")
  }

  private func persist() {
    guard let l = lesson, let d = try? JSONEncoder.la.encode(l) else { return }
    try? d.write(to: lessonURL, options: .atomic)
  }

  // MARK: - Back-to-back lessons

  private func persistParked() {
    if parked.isEmpty { try? FileManager.default.removeItem(at: parkedURL); return }
    if let d = try? JSONEncoder.la.encode(parked) { try? d.write(to: parkedURL, options: .atomic) }
  }

  /// Clip file names are the clip's clock (set by us on every connection) at record start.
  private static let nameClock: DateFormatter = {
    let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyyMMddHHmmss"; return f
  }()

  /// A file recorded after `l` was stopped belongs to another lesson: it must never
  /// be attached to this one (it would reach the wrong student).
  private func startedAfterStop(_ name: String, _ l: Lesson) -> Bool {
    guard l.stopRequested, let stop = l.stoppedAt, let d = Self.nameClock.date(from: name) else { return false }
    return d > stop.addingTimeInterval(3)
  }

  /// Set the unfinished current lesson aside; its audio stays on the clip and on disk.
  private func parkCurrent() {
    guard var l = lesson else { return }
    closeSegment()
    l = lesson!
    if !l.stopRequested { l.stopRequested = true; l.stoppedAt = Date() }
    let own = l.files.filter { !startedAfterStop($0.name, l) }
    l.files = own
    parked.removeAll { $0.id == l.id }
    parked.append(l)
    persistParked()
    log("lesson \(l.id) (\(l.phase)) set aside, \(parked.count) waiting")
  }

  private func resumeParked() {
    guard lesson == nil, !parked.isEmpty, pairedId != nil else { return }
    var l = parked.removeFirst()
    if l.phase != "done" && l.phase != "noAudio" { l.phase = "reconnecting"; l.error = nil }
    lesson = l
    persist(); persistParked(); pushState()
    log("taking up lesson \(l.id) again (\(l.phase))")
    guard l.phase == "reconnecting" else { return }
    keepConnected = true
    Task { await self.connectPaired() }
  }

  /// Stop using the link, unless a screen is still watching the clip.
  private func releaseLink() {
    keepConnected = watching > 0
    if !keepConnected { disconnectNow() }
  }

  func stateDict() -> [String: Any] {
    var d: [String: Any] = [
      "paired": pairedId != nil,
      "peripheralId": pairedId?.uuidString ?? NSNull(),
      "connected": sessionReady,
      "micRecording": micRecording,
      "battery": battery ?? NSNull(),
      "freeMB": freeMB ?? NSNull(),
      "cardMB": cardMB ?? NSNull(),
      "serial": serial ?? NSNull(),
      "test": testMode ? [
        "bytes": testBytes,
        "streaming": streamActive,
        "lastPacketMsAgo": testLast.map { Date().timeIntervalSince($0) * 1000 } ?? NSNull(),
        "file": testFile?.name ?? NSNull(),
        "gain": testGain,
        "peak": testPeak,
      ] as [String: Any] : NSNull(),
      "bluetooth": bluetoothState(),
    ]
    if let l = lesson {
      var ld: [String: Any] = [
        "id": l.id, "phase": l.phase, "stopRequested": l.stopRequested,
        "startedAt": l.startedAt.timeIntervalSince1970 * 1000,
        "error": l.error ?? NSNull(), "progress": l.progress ?? NSNull(),
        "deletedFromMic": l.deletedFromMic ?? false,
        "stats": [
          "links": l.links ?? 0, "relaunches": l.relaunches ?? 0, "holes": l.holes ?? 0,
          "fetched": l.fetched ?? 0, "recoverSec": l.recoverSec ?? 0,
          "batteryStart": l.batteryStart ?? NSNull(), "batteryEnd": l.batteryEnd ?? NSNull(),
        ] as [String: Any],
      ]
      ld["files"] = l.files.map { f -> [String: Any] in
        [
          "name": f.name, "size": f.size ?? NSNull(), "liveBytes": f.liveBytes,
          "complete": f.complete, "path": f.result ?? NSNull(), "sha": f.sha ?? NSNull(),
        ]
      }
      d["lesson"] = ld
    } else {
      d["lesson"] = NSNull()
    }
    d["parked"] = parked.map { $0.id }
    return d
  }
  private func pushState() { emit?("onState", stateDict()) }
  private func setPhase(_ p: String, error: String? = nil) {
    guard lesson != nil else { return }
    if lesson!.phase != p { log("phase → \(p)" + (error.map { " (\($0))" } ?? "")) }
    lesson!.phase = p
    if let e = error { lesson!.error = e }
    persist(); pushState()
  }

  // MARK: - Public API: pairing

  func scan(seconds: Double) async throws -> [[String: Any]] {
    try await waitPowered()
    discovered = [:]
    scanning = true
    log("scan for LA367 (\(Int(seconds)) s)")
    central?.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
    central?.stopScan()
    scanning = false
    return discovered.values.map { ["id": $0.identifier.uuidString, "name": $0.name ?? "LA367", "rssi": rssiById[$0.identifier] ?? NSNull()] }
  }

  /// Connect to the mic, read who it is bound to, and bind it to `code`.
  /// If it is bound to another code and `takeOver` is false, throws BOUND_ELSEWHERE.
  func pair(id: String, code newCode: String, takeOver: Bool) async throws -> [String: Any] {
    try await waitPowered()
    guard let uuid = UUID(uuidString: id) else { throw LA367Error.notFound }
    guard lesson == nil || ["done", "noAudio", "failed"].contains(lesson!.phase) else {
      throw LA367Error.refused("a lesson is in progress")
    }
    log("pair \(id) with code \(newCode) (takeOver \(takeOver))")
    manual = true
    defer { manual = false; if !keepConnected { disconnectNow() } }
    guard await connect(uuid) else { throw LA367Error.notFound }
    let current = try await readAssociation()
    if !current.isEmpty && current != newCode {
      guard takeOver else { throw LA367Error.boundElsewhere(current) }
      log("releasing the mic from code \(current) (0x03 \"0\")")
      send(0x03, codeBytes("0"))
      _ = await wait(0x03, 3)
      // The mic drops the link right after a release.
      try? await Task.sleep(nanoseconds: 1_500_000_000)
      disconnectNow()
      try? await Task.sleep(nanoseconds: 800_000_000)
      guard await connect(uuid) else { throw LA367Error.notFound }
      _ = try await readAssociation()
    }
    try await handshake(code: newCode)
    pairedId = uuid
    code = newCode
    let files = await listFiles()
    log("paired ✓ serial \(serial ?? "?"), battery \(battery.map { "\($0)" } ?? "?") %, \(files.count) file(s)")
    var r = stateDict()
    r["files"] = files.map { ["name": $0.0, "size": $0.1] }
    return r
  }

  /// Connect to the paired mic, read status + files, disconnect.
  func probe() async throws -> [String: Any] {
    try await waitPowered()
    guard let uuid = pairedId, let c = code else { throw LA367Error.notPaired }
    if sessionReady && peripheral != nil {
      var r = stateDict(); r["files"] = micRecording ? [] : (await listFiles()).map { ["name": $0.0, "size": $0.1] }; return r
    }
    manual = true
    defer { manual = false; if !keepConnected { disconnectNow() } }
    guard await connect(uuid) else { throw LA367Error.notFound }
    _ = try await readAssociation()
    try await handshake(code: c)
    let files = micRecording ? [] : await listFiles()
    var r = stateDict()
    r["files"] = files.map { ["name": $0.0, "size": $0.1] }
    return r
  }

  func forget() {
    keepConnected = false
    disconnectNow()
    pairedId = nil
    code = nil
    log("mic forgotten on this phone")
    pushState()
  }

  // MARK: - Public API: watch (stay connected, report REC on/off — Start/End gates, settings)

  private var watching = 0
  /// Keep the clip connected and its state (recording, battery, storage) live
  /// while a screen needs it. Calls are counted; the link drops when the last
  /// watcher leaves and no lesson/test needs it.
  func watch(_ on: Bool) async {
    guard pairedId != nil else { return }
    watching = max(0, watching + (on ? 1 : -1))
    if watching > 0 {
      keepConnected = true
      if !sessionReady { Task { await self.connectPaired() } } else { pushState() }
    } else if !testMode && (lesson == nil || ["done", "noAudio", "failed"].contains(lesson!.phase)) {
      keepConnected = false
      disconnectNow()
    }
  }

  /// Re-read status (battery, storage, REC) on the live link.
  func refreshStatus() async {
    guard sessionReady else { return }
    try? await readStatus()
    pushState()
  }

  // MARK: - Public API: sound check

  /// Connect and stream whatever the clip records (no lesson, nothing on disk).
  func startTest() async throws {
    guard pairedId != nil else { throw LA367Error.notPaired }
    try await waitPowered()
    testMode = true
    testBuf = []
    testGain = 0
    testPeak = 0
    testBytes = 0
    testFile = nil
    testLast = nil
    keepConnected = true
    log("sound check started")
    pushState()
    if sessionReady { await onSessionReady() } else { Task { await self.connectPaired() } }
  }

  /// End the sound check. If the clip made a test file, download it, check it
  /// (size + every frame) and delete it from the clip. Returns what happened.
  func stopTest() async -> [String: Any] {
    var r: [String: Any] = ["bytes": testBytes, "deleted": false]
    defer {
      testMode = false
      streamActive = false
      ticker?.cancel()
      keepConnected = watching > 0 || (lesson.map { !["done", "noAudio", "failed"].contains($0.phase) } ?? false)
      if !keepConnected { disconnectNow() }
      pushState()
    }
    if micRecording { r["stillRecording"] = true; return r }
    guard let f = testFile, f.size > 0, f.size < 3_000_000, sessionReady else { return r }
    xferName = ""
    let data = await range(name: f.name, from: 0, want: f.size)
    if transferBusy { if await reconnectForRepair() { transferBusy = false } }
    dlActive = false; dl = []
    guard let d = data, d.count == f.size, framesOK(d) else {
      log("sound check file \(f.name) not verified — kept on the clip")
      return r
    }
    let ok = (try? await request(0x0D, Array(f.name.utf8), 5))?.first == 0
    log("sound check file \(f.name) verified (\(f.size) bytes) → delete: " + (ok ? "OK" : "refused"))
    r["deleted"] = ok
    r["file"] = f.name
    return r
  }

  /// Loudness from the live MP3 frames without decoding: each MPEG-2 L3 mono frame
  /// (FF F3 48 …, 144 bytes, no CRC) carries a global_gain (side info bits 30–37).
  private func measure(_ bytes: [UInt8]) {
    testBuf += bytes
    var i = 0
    while i + 9 <= testBuf.count {
      if testBuf[i] == 0xFF && testBuf[i + 1] == 0xF3 && testBuf[i + 2] == 0x48 {
        guard i + frameSize <= testBuf.count else { break }
        let g = Double(Int(testBuf[i + 7] & 0x03) << 6 | Int(testBuf[i + 8] >> 2))
        testGain = testGain == 0 ? g : testGain * 0.85 + g * 0.15
        testPeak = max(testPeak * 0.995, g)
        i += frameSize
      } else {
        i += 1
      }
    }
    if i > 0 { testBuf.removeFirst(min(i, testBuf.count)) }
    if testBuf.count > 4096 { testBuf.removeFirst(testBuf.count - 4096) }
  }

  private func bluetoothState() -> String {
    guard let c = central else { return "unknown" }
    switch c.state {
    case .poweredOn: return "on"
    case .poweredOff: return "off"
    case .unauthorized: return "denied"
    case .unsupported: return "unsupported"
    default: return "unknown"
    }
  }

  /// Creates the Bluetooth manager (iOS shows its permission prompt the first time)
  /// and returns on|off|denied|unsupported|unknown once iOS has answered.
  func requestBluetooth() async -> String {
    ensureCentral()
    var n = 0
    while (central?.state == .unknown || central?.state == .resetting) && n < 300 {
      try? await Task.sleep(nanoseconds: 100_000_000); n += 1
    }
    return bluetoothState()
  }

  private func startTestStream() async {
    guard testMode else { return }
    streamActive = true
    buffered[0x15] = []
    send(0x15)
    _ = await wait(0x15, 5)
    startTicker()
    pushState()
  }

  // MARK: - Public API: lesson

  func startLesson(id: String) async throws {
    guard pairedId != nil else { throw LA367Error.notPaired }
    if let l = lesson, l.id == id, !["done", "noAudio", "failed"].contains(l.phase) { return }
    if recovering {
      // The previous lesson is still being collected: make it let go of the clip.
      log("new lesson \(id): pausing the recovery of \(lesson?.id ?? "?")")
      abortRecovery = true
      while recovering { try? await Task.sleep(nanoseconds: 50_000_000) }
      abortRecovery = false
      if transferBusy {
        // A running 0x0b only stops with the link.
        disconnectNow()
        transferBusy = false
      }
      dlActive = false; xferName = ""; dl = []
    }
    if let l = lesson, l.id != id { parkCurrent() }
    StopAlert.cancel()
    lesson = Lesson(id: id, startedAt: Date(), stopRequested: false, stoppedAt: nil, files: [],
                    phase: "connecting", error: nil, progress: nil, deletedFromMic: nil)
    lesson!.batteryStart = battery
    ticker?.cancel()
    curFile = nil; streamActive = false; reconnects = 0
    persist(); pushState()
    keepConnected = true
    try await waitPowered()
    log("lesson \(id) started")
    if sessionReady { await onSessionReady() } else { Task { await self.connectPaired() } }
  }

  /// The coach ended the lesson in the app. If the mic is still recording we wait
  /// for its button; then we recover the file(s).
  func stopLesson(id: String) async {
    guard var l = lesson, l.id == id else { return }
    if l.stopRequested { return }
    StopAlert.cancel()
    l.stopRequested = true
    l.stoppedAt = Date()
    lesson = l
    persist()
    log("lesson \(id) stopped in the app" + (micRecording ? " — mic still recording, waiting for its button" : ""))
    if micRecording {
      setPhase("waitingStop")
    } else if sessionReady {
      Task { await self.recoverAll() }
    } else {
      setPhase("reconnecting")
      Task { await self.connectPaired() }
    }
  }

  /// Retry recovery for a lesson that failed / is waiting (e.g. mic was out of reach).
  func retry() async {
    guard lesson != nil else { return }
    if lesson!.phase == "done" { return }
    lesson!.error = nil
    // onSessionReady leaves a "failed" lesson alone: without this, a retry with the
    // clip already connected did nothing.
    if lesson!.phase == "failed" { setPhase("reconnecting") }
    keepConnected = true
    if sessionReady { Task { await self.onSessionReady() } } else { setPhase("reconnecting"); Task { await self.connectPaired() } }
  }

  /// After the app uploaded the files: delete them from the mic (verified files only).
  func deleteFromMic(id: String) async throws -> Bool {
    guard let l = lesson, l.id == id else { return false }
    let names = l.files.filter { $0.complete && $0.result != nil }.map { $0.name }
    guard !names.isEmpty, names.count == l.files.count else {
      log("delete skipped: not every file of the lesson is verified")
      return false
    }
    guard let uuid = pairedId, let c = code else { throw LA367Error.notPaired }
    try await waitPowered()
    if !sessionReady {
      manual = true
      defer { manual = false }
      guard await connect(uuid) else { throw LA367Error.notFound }
      _ = try await readAssociation()
      try await handshake(code: c)
    }
    if micRecording { log("delete postponed: the mic is recording"); return false }
    var allOK = true
    for n in names {
      let r = try? await request(0x0D, Array(n.utf8), 5)
      let ok = r?.first == 0
      log("delete \(n) on the mic: " + (ok ? "OK" : "refused"))
      allOK = allOK && ok
    }
    let left = Set(await listFiles().map { $0.0 })
    let gone = names.allSatisfy { !left.contains($0) }
    log(gone ? "✅ files deleted from the mic" : "⚠️ some files are still listed on the mic")
    guard lesson?.id == id else { return allOK && gone }   // a new lesson started meanwhile
    lesson?.deletedFromMic = allOK && gone
    persist(); pushState()
    releaseLink()
    return allOK && gone
  }

  /// Forget the finished lesson and its local files (after upload).
  func clearLesson(id: String) {
    if parked.contains(where: { $0.id == id }) {
      parked.removeAll { $0.id == id }
      persistParked()
      try? FileManager.default.removeItem(at: lessonDir(id))
      pushState()
      return
    }
    guard let l = lesson, l.id == id else { return }
    StopAlert.cancel()
    try? FileManager.default.removeItem(at: lessonDir(id))
    lesson = nil
    try? FileManager.default.removeItem(at: lessonURL)
    pushState()
    resumeParked()
  }

  // MARK: - Connection

  private func connectPaired() async {
    guard let uuid = pairedId else { return }
    if sessionReady { await onSessionReady(); return }
    if lesson != nil && !lesson!.stopRequested && lesson!.phase != "connecting" { setPhase("reconnecting") }
    _ = await connect(uuid, forever: keepConnected)
  }

  /// Connect + discover + notifications. `forever`: a pending connect that iOS keeps
  /// alive (works screen-locked and out of range); otherwise 20 s timeout.
  private func connect(_ uuid: UUID, forever: Bool = false) async -> Bool {
    ensureCentral()
    guard let c = central else { return false }
    var n = 0
    while closing && n < 100 { try? await Task.sleep(nanoseconds: 20_000_000); n += 1 }
    closing = false
    if sessionReady, peripheral?.identifier == uuid { return true }
    let p = discovered[uuid] ?? c.retrievePeripherals(withIdentifiers: [uuid]).first
    guard let p else { log("mic \(uuid) not known by iOS"); return false }
    peripheral = p
    p.delegate = self
    c.connect(p, options: nil)
    connectSeq += 1
    let attempt = connectSeq
    return await withCheckedContinuation { (cont: CheckedContinuation<Bool, Never>) in
      connectWaiters.append(cont)
      if !forever {
        Task {
          try? await Task.sleep(nanoseconds: 20_000_000_000)
          // Only this attempt: an older timer must not end a newer connection.
          if self.connectSeq == attempt && !self.sessionReady && !self.connectWaiters.isEmpty {
            self.log("connect timeout")
            if !self.keepConnected, let p = self.peripheral { self.central?.cancelPeripheralConnection(p) }
            self.resolveConnect(false)
          }
        }
      }
    }
  }
  private func resolveConnect(_ ok: Bool) { let w = connectWaiters; connectWaiters = []; w.forEach { $0.resume(returning: ok) } }

  private func disconnectNow() {
    guard let p = peripheral else { return }
    // Nothing may be sent on a link that is closing; connect() waits for its end.
    if !disconnected { closing = true }
    sessionReady = false
    central?.cancelPeripheralConnection(p)
  }

  // MARK: - Protocol

  private func send(_ cmd: UInt8, _ payload: [UInt8] = []) {
    guard let p = peripheral, let c = cmdChar else { return }
    let frame = header + [cmd, UInt8(payload.count)] + payload + [0, 0]
    p.writeValue(Data(frame), for: c, type: .withoutResponse)
  }

  private func wait(_ cmd: UInt8, _ timeout: Double) async -> [UInt8]? {
    if var q = buffered[cmd], !q.isEmpty { let f = q.removeFirst(); buffered[cmd] = q; return f }
    waiterSeq += 1
    let id = waiterSeq
    return await withCheckedContinuation { cont in
      waiters[cmd] = Waiter(id: id, cont: cont)
      Task {
        try? await Task.sleep(nanoseconds: UInt64(timeout * 1e9))
        if let w = self.waiters[cmd], w.id == id { self.waiters[cmd] = nil; w.cont.resume(returning: nil) }
      }
    }
  }

  private func request(_ cmd: UInt8, _ payload: [UInt8] = [], _ timeout: Double = 5) async throws -> [UInt8] {
    buffered[cmd] = []
    send(cmd, payload)
    guard let r = await wait(cmd, timeout) else { throw LA367Error.timeout(String(format: "0x%02x", cmd)) }
    return r
  }

  private func codeBytes(_ c: String) -> [UInt8] { Array(c.utf8) + Array(repeating: 0, count: max(0, 17 - c.utf8.count)) }

  private func readAssociation() async throws -> String {
    let a = try await request(0x02)
    let s = a == [0] ? "" : String(decoding: a.filter { $0 != 0 }, as: UTF8.self)
    log("mic bound to: " + (s.isEmpty ? "nobody" : s))
    return s
  }

  /// 03 (code) → 01 → 04 → 05 → 18 01 (0x02 is read just before by the caller).
  private func handshake(code c: String) async throws {
    let pair = try await request(0x03, codeBytes(c))
    guard pair.first == 0 else { throw LA367Error.boundElsewhere("?") }
    let s = try await request(0x01)
    serial = String(decoding: s.filter { $0 != 0 }, as: UTF8.self)
    let now = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: Date())
    _ = try await request(0x04, [UInt8(now.year! - 2000), UInt8(now.month!), UInt8(now.day!),
                                 UInt8(now.hour!), UInt8(now.minute!), UInt8(now.second!)])
    try await readStatus()
    _ = try await request(0x18, [0x01])
    if let b = await readBattery2A19(), battery == nil { battery = b }
    sessionReady = true
  }

  private func readStatus() async throws {
    let st = try await request(0x05)
    micRecording = st.count > 10 && st[10] == 1
    if st.count > 9 { battery = Int(st[9]) }
    if st.count > 7 { freeMB = Int(st[6]) << 8 | Int(st[7]) }
    if st.count > 3 { cardMB = Int(st[2]) << 8 | Int(st[3]) }
  }

  private func readBattery2A19() async -> Int? {
    guard let p = peripheral, let c = batteryChar else { return nil }
    return await withCheckedContinuation { cont in
      batteryCont = cont
      p.readValue(for: c)
      Task {
        try? await Task.sleep(nanoseconds: 3_000_000_000)
        if let c = self.batteryCont { self.batteryCont = nil; c.resume(returning: nil) }
      }
    }
  }

  private func listFiles() async -> [(String, Int)] {
    buffered[0x0A] = []
    send(0x0A)
    var files: [(String, Int)] = []
    while let p = await wait(0x0A, files.isEmpty ? 10 : 5) {
      if p == [0x02] { break }
      if p.count >= 20 && p[0] == 0 { files.append((String(decoding: p[1..<15], as: UTF8.self), be32(p, 15))) }
    }
    return files
  }

  private func be32(_ b: [UInt8], _ i: Int) -> Int { Int(b[i]) << 24 | Int(b[i + 1]) << 16 | Int(b[i + 2]) << 8 | Int(b[i + 3]) }
  private func hex(_ b: [UInt8]) -> String { b.map { String(format: "%02x", $0) }.joined(separator: " ") }

  private func parse() {
    while true {
      guard let i = indexOf(rxBuf, header, from: 0) else {
        if rxBuf.count > 2 { rxBuf.removeFirst(rxBuf.count - 2) }
        return
      }
      if i > 0 { rxBuf.removeFirst(i) }
      if rxBuf.count < 5 { return }
      let len = Int(rxBuf[4]), total = 5 + len + 2
      if rxBuf.count < total { return }
      let cmd = rxBuf[3]
      let payload = Array(rxBuf[5..<(5 + len)])
      rxBuf.removeFirst(total)
      dispatch(cmd, payload)
    }
  }

  private func indexOf(_ hay: [UInt8], _ needle: [UInt8], from: Int) -> Int? {
    guard !needle.isEmpty, hay.count >= needle.count, from <= hay.count - needle.count else { return nil }
    let first = needle[0]
    var i = max(0, from)
    while i <= hay.count - needle.count {
      if hay[i] == first {
        var j = 1
        while j < needle.count && hay[i + j] == needle[j] { j += 1 }
        if j == needle.count { return i }
      }
      i += 1
    }
    return nil
  }

  private func dispatch(_ cmd: UInt8, _ payload: [UInt8]) {
    if cmd == 0x06 || cmd == 0x07 {
      let name = payload.count >= 15 ? String(decoding: payload[1..<15], as: UTF8.self) : "?"
      if cmd == 0x06 {
        log("🎙️ mic recording \(name)")
        micRecording = true
        StopAlert.cancel()
        pushState()
        if testMode && sessionReady { Task { await self.startTestStream() } ; return }
        if let l = lesson, !(l.stopRequested && l.phase == "done"), !startedAfterStop(name, l), sessionReady && !recovering {
          Task { await self.startStream(name: name) }
        }
      } else {
        let size = payload.count >= 19 ? be32(payload, 15) : 0
        log("⏹️ mic stopped \(name): \(size) bytes")
        micRecording = false
        if testMode {
          testFile = (name, size)
          streamActive = false
          pushState()
          return
        }
        closeSegment()
        streamActive = false
        if lesson != nil {
          if let i = lesson!.files.firstIndex(where: { $0.name == name }) { lesson!.files[i].size = size }
          else if lesson!.phase != "done" && !startedAfterStop(name, lesson!) {
            lesson!.files.append(LessonFile(name: name, size: size, segs: [], result: nil, sha: nil, complete: false))
          }
          persist()
          if lesson!.stopRequested && !recovering {
            Task {
              // A chained file may start right after: give the mic 3 s.
              try? await Task.sleep(nanoseconds: 3_000_000_000)
              if !self.micRecording { await self.recoverAll() }
            }
          } else if !lesson!.stopRequested {
            setPhase("ready")
            warnStoppedMidLesson()
          }
        }
        pushState()
      }
      return
    }
    if let w = waiters[cmd] { waiters[cmd] = nil; w.cont.resume(returning: payload) }
    else { buffered[cmd, default: []].append(payload) }
  }

  // MARK: - Session (after every connection)

  private func session() async {
    if manual { resolveConnect(true); return }
    do {
      _ = try await readAssociation()
      guard let c = code else { return }
      try await handshake(code: c)
      log("ready: battery \(battery.map { "\($0)" } ?? "?") %, recording \(micRecording)")
      resolveConnect(true)
      pushState()
      if repairReconnect { return }        // recovery drives the next step itself
      await onSessionReady()
    } catch {
      log("❌ session: \(error.localizedDescription)")
      resolveConnect(false)
      if case LA367Error.boundElsewhere = error {
        setPhase("failed", error: "This mic is now bound to another app. Pair it again in Settings.")
        keepConnected = false
        disconnectNow()
      }
    }
  }

  private func onSessionReady() async {
    if testMode {
      if micRecording { await startTestStream() }
      return
    }
    guard let l = lesson, !["done", "noAudio", "failed"].contains(l.phase) else { return }
    if recovering { return }
    if micRecording {
      StopAlert.cancel()
      if l.stopRequested { setPhase("waitingStop") }
      await joinOngoing()
    } else if l.stopRequested {
      await recoverAll()
    } else {
      setPhase("ready")
      // The clip was seen recording, and is found stopped after a lost link.
      if !l.files.isEmpty { warnStoppedMidLesson() }
    }
  }

  /// The switch was slid down (or the battery died) while the lesson still runs in
  /// the app. The delay leaves the time to tap End lesson, the normal case.
  private func warnStoppedMidLesson() {
    log("the clip stopped while the lesson is still on → alert in \(Int(StopAlert.delay)) s")
    StopAlert.schedule()
  }

  // MARK: - Live

  private func fileIndex(_ name: String) -> Int {
    if let i = lesson!.files.firstIndex(where: { $0.name == name }) { return i }
    lesson!.files.append(LessonFile(name: name, size: nil, segs: [], result: nil, sha: nil, complete: false))
    return lesson!.files.count - 1
  }

  private func openSegment(name: String, base: Int?) {
    closeSegment()
    guard lesson != nil else { return }
    let i = fileIndex(name)
    let fname = "\(name).\(lesson!.files[i].segs.count).seg"
    let url = lessonDir(lesson!.id).appendingPathComponent(fname)
    FileManager.default.createFile(atPath: url.path, contents: nil)
    segHandle = try? FileHandle(forWritingTo: url)
    lesson!.files[i].segs.append(Seg(base: base, start: Date(), file: fname, bytes: 0))
    curFile = name
    persist()
  }

  private func flushSegment() {
    guard !segPending.isEmpty, let h = segHandle, lesson != nil, let name = curFile,
          let i = lesson!.files.firstIndex(where: { $0.name == name }), !lesson!.files[i].segs.isEmpty else { segPending = []; return }
    h.write(Data(segPending))
    lesson!.files[i].segs[lesson!.files[i].segs.count - 1].bytes += segPending.count
    segPending = []
    lastFlush = Date()
    persist()
  }

  private func closeSegment() {
    flushSegment()
    try? segHandle?.close()
    segHandle = nil
  }

  private func startStream(name: String) async {
    guard lesson != nil else { return }
    if streamActive && curFile == name { return }
    // Start the segment BEFORE 0x15 so no early packet is lost; base filled from the reply.
    openSegment(name: name, base: nil)
    streamActive = true
    streamLast = nil
    buffered[0x15] = []
    send(0x15)
    if let r = await wait(0x15, 5), r.count >= 19, r[0] == 0 {
      setSegBase(name: name, base: be32(r, 15))
    } else {
      log("⚠️ no answer to 0x15")
    }
    if !(lesson?.stopRequested ?? true) { setPhase("live") }
    startTicker()
  }

  /// Mic was already recording when we connected: 0x15 tells which file and where.
  private func joinOngoing() async {
    guard lesson != nil else { return }
    closeSegment()
    streamActive = false
    buffered[0x15] = []
    send(0x15)
    guard let r = await wait(0x15, 5), r.count >= 19, r[0] == 0 else { log("⚠️ 0x15 unusable: no live"); return }
    let name = String(decoding: r[1..<15], as: UTF8.self)
    let base = be32(r, 15)
    guard let l = lesson, !startedAfterStop(name, l) else {
      log("\(name) is another lesson's recording: waiting for the clip to stop")
      return
    }
    openSegment(name: name, base: base)
    streamActive = true
    streamLast = nil
    log("joined \(name) at announced offset \(base)")
    if !(lesson?.stopRequested ?? true) { setPhase("live") }
    startTicker()
  }

  private func setSegBase(name: String, base: Int) {
    guard lesson != nil, let i = lesson!.files.firstIndex(where: { $0.name == name }), !lesson!.files[i].segs.isEmpty else { return }
    lesson!.files[i].segs[lesson!.files[i].segs.count - 1].base = base
    log("live \(name) from offset \(base)")
    persist()
  }

  private func startTicker() {
    ticker?.cancel()
    ticker = Task { [weak self] in
      var lastState = Date()
      while let self, !Task.isCancelled, self.streamActive {
        try? await Task.sleep(nanoseconds: 1_000_000_000)
        if Date().timeIntervalSince(self.lastFlush) >= 2 { self.flushSegment() }
        let silent = Date().timeIntervalSince(self.streamLast ?? Date().addingTimeInterval(-1))
        if silent > 3 && self.sessionReady && Date().timeIntervalSince(self.lastRestream) > 5 {
          self.lastRestream = Date()
          self.log(String(format: "live silent for %.1f s → 0x15 again", silent))
          self.buffered[0x15] = []
          self.send(0x15)
          _ = await self.wait(0x15, 3)
        }
        if Date().timeIntervalSince(lastState) >= (self.testMode ? 0.25 : 5) {
          lastState = Date(); self.pushState()
          if self.testMode, Int(Date().timeIntervalSince1970) % 5 == 0 {
            self.log(String(format: "sound check: gain %.0f, peak %.0f, %d bytes", self.testGain, self.testPeak, self.testBytes))
          }
        }
      }
    }
  }

  // MARK: - Recovery

  private func recoverAll() async {
    guard let cur = lesson, cur.stopRequested, !recovering, !["done", "noAudio"].contains(cur.phase) else { return }
    if micRecording { setPhase("waitingStop"); return }
    recovering = true
    defer { recovering = false }
    closeSegment()
    streamActive = false
    ticker?.cancel()
    setPhase("recovering")
    lesson!.progress = 0
    let own = lesson!.files.filter { !startedAfterStop($0.name, cur) }
    lesson!.files = own
    if let b = battery { lesson!.batteryEnd = b }
    let recoverStart = Date()
    var timed = false
    defer {
      if !timed {
        let sofar = lesson?.recoverSec ?? 0
        lesson?.recoverSec = sofar + Date().timeIntervalSince(recoverStart)
      }
    }

    // Files whose size we don't know (stop missed while disconnected), or no file
    // at all (the app never saw the mic record): ask the mic for its list.
    if lesson!.files.isEmpty || lesson!.files.contains(where: { $0.size == nil }) {
      let list = await listFiles()
      for i in lesson!.files.indices where lesson!.files[i].size == nil {
        lesson!.files[i].size = list.first { $0.0 == lesson!.files[i].name }?.1
      }
      if lesson!.files.isEmpty {
        // Mic file names are its clock (set by us on every connection) at record start.
        let from = lesson!.startedAt.addingTimeInterval(-120), to = (lesson!.stoppedAt ?? Date()).addingTimeInterval(3)
        for (n, s) in list where s > 0 {
          if let d = Self.nameClock.date(from: n), d >= from, d <= to {
            lesson!.files.append(LessonFile(name: n, size: s, segs: [], result: nil, sha: nil, complete: false))
            log("found \(n) (\(s) bytes) on the mic for this lesson (no live)")
          }
        }
      }
      persist()
    }
    if abortRecovery { setPhase("reconnecting"); return }
    if lesson!.files.isEmpty || lesson!.files.contains(where: { $0.size == nil }) {
      if disconnected || !sessionReady {
        // The list could not be read: that is not "no audio".
        setPhase("outOfReach")
        keepConnected = true
        Task { await self.connectPaired() }
        return
      }
    }
    if lesson!.files.isEmpty {
      setPhase("noAudio", error: "The mic recorded nothing during this lesson.")
      releaseLink(); return
    }
    let total = lesson!.files.reduce(0) { $0 + ($1.size ?? 0) }
    var doneBytes = 0
    for i in lesson!.files.indices {
      if lesson!.files[i].complete { doneBytes += lesson!.files[i].size ?? 0; continue }
      guard let size = lesson!.files[i].size, size > 0 else {
        setPhase("failed", error: "Could not read the size of \(lesson!.files[i].name) on the mic."); return
      }
      repDoneBytes = doneBytes; repSize = size; repName = lesson!.files[i].name; repPos = 0
      let pusher = Task { [weak self] in
        while let self, !Task.isCancelled, self.recovering {
          try? await Task.sleep(nanoseconds: 1_000_000_000)
          let streamed = self.xferName == self.repName ? min(self.xferOff + self.dl.count, self.repSize) : 0
          let pos = max(self.repPos, streamed)
          let p = Double(self.repDoneBytes + pos) / Double(max(total, 1))
          let prev = self.lesson?.progress ?? 0
          self.lesson?.progress = max(prev, min(p, 0.999))
          self.pushState()
        }
      }
      let ok = await repair(index: i, size: size) { frac in
        self.repPos = Int(frac * Double(size))
      }
      pusher.cancel()
      doneBytes += size
      if !ok {
        if abortRecovery { setPhase("reconnecting"); return }
        if transferBusy { _ = await reconnectForRepair(); transferBusy = false }
        if disconnected || !sessionReady {
          // Out of reach (or switched off): nothing is lost, the audio stays on the
          // clip. Keep trying to reconnect; the session resumes the recovery.
          setPhase("outOfReach", error: nil)
          lesson!.error = nil
          persist(); pushState()
          keepConnected = true
          Task { await self.connectPaired() }
          return
        }
        setPhase("failed", error: "The audio could not be fully recovered. It is still on the mic — try again near the mic.")
        releaseLink(); return
      }
    }
    lesson!.progress = 1
    lesson!.recoverSec = (lesson!.recoverSec ?? 0) + Date().timeIntervalSince(recoverStart)
    timed = true
    setPhase("done")
    releaseLink()
  }

  private func repair(index fi: Int, size: Int, progress: @escaping (Double) -> Void) async -> Bool {
    guard let l = lesson else { return false }
    let name = l.files[fi].name
    let dir = lessonDir(l.id)
    let segs: [(base: Int?, start: Date, bytes: [UInt8])] = l.files[fi].segs.compactMap { s in
      guard let d = try? Data(contentsOf: dir.appendingPathComponent(s.file)) else { return nil }
      return (s.base, s.start, [UInt8](d))
    }
    let live = segs.reduce(0) { $0 + $1.bytes.count }
    log(String(format: "recover %@: %d bytes, %d live (%.2f %%) in %d piece(s)", name, size, live,
               100 * Double(live) / Double(max(size, 1)), segs.count))
    let t = Date()
    fetchedBytes = 0; xferName = ""
    var out: [UInt8] = []
    out.reserveCapacity(size)
    var holes = 0
    var ok = true
    let endTime = l.stoppedAt ?? Date()
    for (i, seg) in segs.enumerated() where seg.bytes.count >= 512 {
      progress(Double(out.count) / Double(size))
      let key = Array(seg.bytes.prefix(64))
      var base: Int?
      if out.isEmpty && seg.base == 0 && Array(seg.bytes.prefix(3)) == sync {
        base = 0
      } else {
        let est = max(0, size - Int(endTime.timeIntervalSince(seg.start) * bytesPerSec))
        let guess = max(seg.base ?? est, out.count)
        for margin in [8_192, 131_072] where base == nil {
          let limit = min(size, guess + margin)
          guard limit > out.count, let C = await range(name: name, from: out.count, want: limit - out.count) else { break }
          if let k = indexOf(C, key, from: 0) { base = out.count + k }
        }
        if base == nil {
          let from = max(0, (seg.base ?? est) - 30_000)
          if let C = await range(name: name, from: from, want: min(60_000, size - from)), let k = indexOf(C, key, from: 0) {
            base = from + k
          }
        }
        log("   piece \(i + 1): " + (base.map { "starts at \($0)" + (seg.base.map { $0 == base! ? " (= announced)" : " (announced \($0))" } ?? "") } ?? "not found"))
      }
      guard let b0 = base else { continue }
      if b0 > out.count {
        let need = b0 - out.count
        guard let C = await range(name: name, from: out.count, want: need), C.count == need else { ok = false; break }
        out += C
      }
      let r = await placeSegment(name: name, size: size, S: seg.bytes, base: b0)
      holes += r.holes
      if !r.ok { ok = false; break }
      let skip = out.count - b0
      if skip < r.bytes.count { out += r.bytes[skip...] }
    }
    if out.count > size { out = Array(out.prefix(size)) }
    if ok && out.count < size {
      progress(Double(out.count) / Double(size))
      if let C = await range(name: name, from: out.count, want: size - out.count) { out += C }
    }
    // The pieces did not make the file: read it whole, as after a sound check.
    if !usable(out, size) && !abortRecovery && !disconnected {
      log("   \(out.count)/\(size) bytes from the pieces → reading the whole file")
      xferName = ""
      if let whole = await range(name: name, from: 0, want: size), whole.count >= out.count || usable(whole, size) { out = whole }
    }
    if transferBusy && !abortRecovery {
      if await reconnectForRepair() { transferBusy = false }
    }
    if !abortRecovery { dlActive = false; xferName = ""; dl = [] }
    lesson!.holes = (lesson!.holes ?? 0) + holes
    lesson!.fetched = (lesson!.fetched ?? 0) + fetchedBytes
    let secs = Date().timeIntervalSince(t)
    let complete = usable(out, size)
    log(String(format: "%@ %@ %d/%d bytes, frames %@, %d holes, fetched %d bytes in %.1f s",
               complete ? "✅" : "❌", name, out.count, size, framesOK(out) ? "OK" : "BROKEN", holes, fetchedBytes, secs))
    guard complete else { return false }
    let url = dir.appendingPathComponent("\(name).mp3")
    do { try Data(out).write(to: url, options: .atomic) } catch { log("❌ write: \(error.localizedDescription)"); return false }
    let sha = SHA256.hash(data: Data(out)).map { String(format: "%02x", $0) }.joined()
    lesson!.files[fi].result = url.path
    lesson!.files[fi].sha = sha
    lesson!.files[fi].complete = true
    persist(); pushState()
    return true
  }

  private func usable(_ b: [UInt8], _ size: Int) -> Bool {
    b.count <= size && size - b.count <= min(endSlack, size / 10) && framesOK(b)
  }

  private func framesOK(_ b: [UInt8]) -> Bool {
    var i = 0
    while i + 3 <= b.count {
      if b[i] != 0xFF || b[i + 1] != 0xF3 || b[i + 2] != 0x48 { return false }
      i += frameSize
    }
    return true
  }

  /// One 0x0b transfer is kept open and read forward; a new one (= reconnect, ~3 s)
  /// only when the wanted byte is further ahead than reading up to it would cost.
  private var skipLimit: Int {
    let el = Date().timeIntervalSince(xferT0)
    if dl.count >= 16_000 && el > 1 { lastRate = Double(dl.count) / el }
    return max(skipAhead, Int(lastRate * reconnectCost))
  }

  private func range(name: String, from: Int, want: Int) async -> [UInt8]? {
    let end = from + max(want, 0)
    let have = xferOff + dl.count
    let reuse = xferName == name && from >= xferOff && (end <= have || (transferBusy && from <= have + skipLimit))
    if !reuse {
      // Asked for only the last few bytes of a file, the mic sends nothing (seen
      // 2026-12-26: 170 bytes, silence; 246 bytes came). Start a little earlier.
      let start = name == repName && repSize > 0 ? max(0, min(from, repSize - tailRoom)) : from
      guard await startTransfer(name: name, offset: start) else { return nil }
    }
    await waitData(upTo: end - xferOff)
    let a = from - xferOff, b = min(end - xferOff, dl.count)
    return a < b ? Array(dl[a..<b]) : []
  }

  private func startTransfer(name: String, offset: Int) async -> Bool {
    if abortRecovery { return false }
    let t0 = Date()
    var reconnected = false
    if transferBusy || !sessionReady {
      // The mic ignores a new 0x0b while one runs → reconnect.
      guard await reconnectForRepair() else { log("   ❌ reconnect failed"); return false }
      transferBusy = false
      reconnected = true
    }
    dlActive = false
    xferName = ""
    buffered[0x0B] = []
    dl = []
    send(0x0B, Array(name.utf8) + [UInt8(offset >> 24 & 0xFF), UInt8(offset >> 16 & 0xFF), UInt8(offset >> 8 & 0xFF), UInt8(offset & 0xFF)])
    var resp: [UInt8]?
    for _ in 0..<3 {
      guard let r = await wait(0x0B, 5) else { break }
      if r.count >= 5 && r[0] == 0 { resp = r; break }
    }
    guard resp != nil else { log("   ⚠️ no answer to download from \(offset)"); return false }
    transferBusy = true
    dlActive = true
    dlLast = Date()
    xferOff = offset
    xferName = name
    xferT0 = Date()
    if reconnected { reconnectCost = Date().timeIntervalSince(t0) }
    return true
  }

  private func waitData(upTo n: Int) async {
    while dl.count < n && transferBusy && !disconnected && !abortRecovery {
      if var q = buffered[0x0B], !q.isEmpty {
        let p = q.removeFirst(); buffered[0x0B] = q
        if p == [0x02] { transferBusy = false; break }
        continue
      }
      try? await Task.sleep(nanoseconds: 20_000_000)
      if Date().timeIntervalSince(dlLast) > 10 { log("   ⚠️ no data for 10 s (from \(xferOff): \(dl.count) of \(n) bytes)"); xferName = ""; break }
    }
    var grace = 0
    while dl.count < n && grace < 10 && !disconnected && !abortRecovery { try? await Task.sleep(nanoseconds: 50_000_000); grace += 1 }
  }

  private func reconnectForRepair() async -> Bool {
    guard let uuid = pairedId else { return false }
    let t = Date()
    repairReconnect = true
    defer { repairReconnect = false }
    if let p = peripheral, sessionReady {
      central?.cancelPeripheralConnection(p)
      // wait for the disconnect callback
      var n = 0
      while sessionReady && n < 100 { try? await Task.sleep(nanoseconds: 20_000_000); n += 1 }
    }
    let ok = await connect(uuid)
    if ok { log(String(format: "   reconnected in %.1f s", Date().timeIntervalSince(t))) }
    return ok
  }

  /// Place a live piece in the file at `base` and fill its internal holes
  /// (the 144-byte frame chain breaks at every lost packet).
  private func placeSegment(name: String, size: Int, S: [UInt8], base: Int) async -> (bytes: [UInt8], holes: Int, ok: Bool) {
    var acc = base
    var pos = 0
    while (pos + acc) % frameSize != 0 { pos += 1 }
    let firstAligned = pos
    var out: [UInt8] = []
    var sp = 0, holes = 0
    while pos + 3 <= S.count {
      if S[pos] == sync[0] && S[pos + 1] == sync[1] && S[pos + 2] == sync[2] { pos += frameSize; continue }
      let lo = max(firstAligned, pos - frameSize)
      var want = min(1024, size - (lo + acc))
      var found = false
      while want > 0 {
        guard let C = await range(name: name, from: lo + acc, want: want) else { break }
        var m = 0
        while m < C.count && lo + m < S.count && C[m] == S[lo + m] { m += 1 }
        let b = lo + m
        if b + 64 > S.count { found = true; pos = S.count; break }
        let key = Array(S[b..<(b + 64)])
        if let k = indexOf(C, key, from: m) {
          out += S[sp..<b]; out += C[m..<k]; sp = b
          holes += 1
          acc += k - m
          var q = b
          while (q + acc) % frameSize != 0 { q += 1 }
          pos = q
          found = true
          break
        }
        let rest = size - (lo + acc)
        if want >= rest { break }
        want = min(want * 2, rest)
      }
      if !found { log("   ❌ hole could not be placed near byte \(lo + acc)"); return (out, holes, false) }
    }
    out += S[sp..<S.count]
    return (out, holes, true)
  }
}

// MARK: - CoreBluetooth

extension LA367Engine: CBCentralManagerDelegate, CBPeripheralDelegate {
  nonisolated func centralManagerDidUpdateState(_ central: CBCentralManager) {
    let st = central.state
    MainActor.assumeIsolated {
      self.log("Bluetooth state \(st.rawValue)")
      self.flushPowered()
      if st == .poweredOn, self.keepConnected, !self.sessionReady { Task { await self.connectPaired() } }
    }
  }

  nonisolated func centralManager(_ central: CBCentralManager, willRestoreState dict: [String: Any]) {
    let ps = (dict[CBCentralManagerRestoredStatePeripheralsKey] as? [CBPeripheral]) ?? []
    MainActor.assumeIsolated {
      self.log("iOS restored the Bluetooth session (\(ps.count) peripheral(s))")
      if let p = ps.first(where: { $0.identifier == self.pairedId }) {
        self.peripheral = p
        p.delegate = self
        self.keepConnected = true
        if p.state == .connected { p.discoverServices([self.serviceUUID, self.batteryServiceUUID]) }
      }
    }
  }

  nonisolated func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                                  advertisementData: [String: Any], rssi RSSI: NSNumber) {
    let name = peripheral.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String)
    guard name == "LA367" else { return }
    let rssi = RSSI.intValue
    MainActor.assumeIsolated {
      guard self.scanning, self.discovered[peripheral.identifier] == nil else { return }
      self.discovered[peripheral.identifier] = peripheral
      self.rssiById[peripheral.identifier] = rssi
      self.log("found LA367 \(peripheral.identifier.uuidString.prefix(8)) (RSSI \(rssi) dBm)")
      self.emit?("onDevice", ["id": peripheral.identifier.uuidString, "name": name ?? "LA367", "rssi": rssi])
    }
  }

  nonisolated func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    MainActor.assumeIsolated {
      self.disconnected = false
      self.rxBuf = []
      self.buffered = [:]
      peripheral.discoverServices([self.serviceUUID, self.batteryServiceUUID])
    }
  }

  nonisolated func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    let msg = error?.localizedDescription ?? "?"
    MainActor.assumeIsolated {
      self.log("❌ connect failed: \(msg)")
      self.resolveConnect(false)
      if self.keepConnected { Task { try? await Task.sleep(nanoseconds: 2_000_000_000); await self.connectPaired() } }
    }
  }

  nonisolated func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    let msg = error?.localizedDescription ?? "normal"
    MainActor.assumeIsolated {
      if !self.repairReconnect { self.log("🔌 disconnected (\(msg))") }
      self.disconnected = true
      self.closing = false
      self.cmdChar = nil
      self.batteryChar = nil
      self.sessionReady = false
      if self.streamActive { self.closeSegment() }
      self.streamActive = false
      // A download dies with the link: the next read must start a new 0x0b.
      if self.dlActive { self.dlActive = false; self.transferBusy = false; self.xferName = "" }
      self.ticker?.cancel()
      for (_, w) in self.waiters { w.cont.resume(returning: nil) }
      self.waiters = [:]
      self.resolveConnect(false)
      self.pushState()
      if self.keepConnected && !self.repairReconnect && !self.recovering {
        self.reconnects += 1
        if self.lesson?.stopRequested == false { self.lesson!.links = (self.lesson!.links ?? 0) + 1 }
        // Pending connect: iOS keeps it even screen-locked and out of range.
        Task { await self.connectPaired() }
      }
    }
  }

  nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    MainActor.assumeIsolated {
      for s in peripheral.services ?? [] {
        if s.uuid == self.serviceUUID {
          peripheral.discoverCharacteristics([self.cmdUUID, self.respUUID, self.liveUUID, self.dataUUID], for: s)
        } else if s.uuid == self.batteryServiceUUID {
          peripheral.discoverCharacteristics([self.batteryUUID], for: s)
        }
      }
    }
  }

  nonisolated func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    MainActor.assumeIsolated {
      if service.uuid == self.batteryServiceUUID {
        self.batteryChar = service.characteristics?.first { $0.uuid == self.batteryUUID }
        return
      }
      self.notifyPending = 0
      for c in service.characteristics ?? [] {
        if c.uuid == self.cmdUUID { self.cmdChar = c }
        if [self.respUUID, self.liveUUID, self.dataUUID].contains(c.uuid) {
          self.notifyPending += 1
          peripheral.setNotifyValue(true, for: c)
        }
      }
    }
  }

  nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
    MainActor.assumeIsolated {
      self.notifyPending -= 1
      if self.notifyPending == 0 { Task { await self.session() } }
    }
  }

  nonisolated func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard let value = characteristic.value else { return }
    let bytes = [UInt8](value)
    let uuid = characteristic.uuid
    MainActor.assumeIsolated {
      if uuid == self.dataUUID {
        guard self.dlActive else { return }
        self.dlLast = Date()
        self.dl.append(contentsOf: bytes)
        self.fetchedBytes += bytes.count
      } else if uuid == self.liveUUID {
        guard self.streamActive else { return }
        self.streamLast = Date()
        if self.testMode { self.testBytes += bytes.count; self.testLast = Date(); self.measure(bytes); return }
        self.segPending.append(contentsOf: bytes)
        if self.segPending.count >= 32_768 { self.flushSegment() }
      } else if uuid == self.respUUID {
        if bytes.starts(with: self.header) && !self.rxBuf.isEmpty { self.rxBuf = [] }
        self.rxBuf.append(contentsOf: bytes)
        self.parse()
      } else if uuid == self.batteryUUID {
        if let c = self.batteryCont { self.batteryCont = nil; c.resume(returning: bytes.first.map(Int.init)) }
      }
    }
  }
}

extension JSONEncoder { static let la: JSONEncoder = { let e = JSONEncoder(); e.dateEncodingStrategy = .secondsSince1970; return e }() }
extension JSONDecoder { static let la: JSONDecoder = { let d = JSONDecoder(); d.dateDecodingStrategy = .secondsSince1970; return d }() }
