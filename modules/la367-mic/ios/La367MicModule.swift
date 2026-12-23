import ExpoModulesCore
import UserNotifications

public class La367MicModule: Module {
  public func definition() -> ModuleDefinition {
    Name("La367Mic")

    Events("onLog", "onState", "onDevice")

    OnCreate {
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          LA367Engine.shared.emit = { [weak self] name, body in self?.sendEvent(name, body) }
          LA367Engine.shared.boot()
        }
      }
    }

    AsyncFunction("getState") { () async -> [String: Any] in
      await MainActor.run { LA367Engine.shared.stateDict() }
    }

    AsyncFunction("scan") { (seconds: Double) async throws -> [[String: Any]] in
      try await LA367Engine.shared.scan(seconds: seconds)
    }

    AsyncFunction("pair") { (id: String, code: String, takeOver: Bool) async throws -> [String: Any] in
      try await LA367Engine.shared.pair(id: id, code: code, takeOver: takeOver)
    }

    AsyncFunction("probe") { () async throws -> [String: Any] in
      try await LA367Engine.shared.probe()
    }

    AsyncFunction("forget") { () async in
      await MainActor.run { LA367Engine.shared.forget() }
    }

    AsyncFunction("watch") { (on: Bool) async in
      await LA367Engine.shared.watch(on)
    }

    AsyncFunction("refreshStatus") { () async in
      await LA367Engine.shared.refreshStatus()
    }

    AsyncFunction("requestBluetooth") { () async -> String in
      await LA367Engine.shared.requestBluetooth()
    }

    AsyncFunction("startTest") { () async throws in
      try await LA367Engine.shared.startTest()
    }

    AsyncFunction("stopTest") { () async -> [String: Any] in
      await LA367Engine.shared.stopTest()
    }

    AsyncFunction("startLesson") { (id: String) async throws in
      try await LA367Engine.shared.startLesson(id: id)
    }

    AsyncFunction("stopLesson") { (id: String) async in
      await LA367Engine.shared.stopLesson(id: id)
    }

    AsyncFunction("retry") { () async in
      await LA367Engine.shared.retry()
    }

    AsyncFunction("deleteFromMic") { (id: String) async throws -> Bool in
      try await LA367Engine.shared.deleteFromMic(id: id)
    }

    AsyncFunction("clearLesson") { (id: String) async in
      await MainActor.run { LA367Engine.shared.clearLesson(id: id) }
    }

    AsyncFunction("getLog") { () async -> String in
      await MainActor.run { LA367Engine.shared.logText() }
    }
  }
}

/// Local notification: the clip stopped recording while the lesson is still running.
/// Given to iOS with a delay, so it fires even if the app is suspended or the phone locked.
enum StopAlert {
  static let delay: TimeInterval = 20
  private static let id = "la367.stoppedMidLesson"

  static func schedule() {
    let c = UNMutableNotificationContent()
    c.title = "Your clip stopped recording"
    c.body = "Slide the switch up to keep recording. If the lesson is over, end it in InBetween."
    c.sound = .default
    c.interruptionLevel = .timeSensitive
    UNUserNotificationCenter.current().add(UNNotificationRequest(
      identifier: id, content: c,
      trigger: UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)))
  }

  static func cancel() {
    let n = UNUserNotificationCenter.current()
    n.removePendingNotificationRequests(withIdentifiers: [id])
    n.removeDeliveredNotifications(withIdentifiers: [id])
  }
}
