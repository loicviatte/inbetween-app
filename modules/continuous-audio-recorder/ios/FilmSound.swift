import AVFoundation

/// Puts a sound under a film. Nothing here touches the audio session or a
/// microphone: it only reads and writes files.
enum FilmSound {
    struct Failure: Error { let why: String }

    /// The film with `sound` as its only sound. `position`: given the time of the
    /// first picture in the film's file, where that falls in the sound (seconds; may
    /// be negative when the sound starts later). The picture is copied, not encoded again.
    static func lay(film: URL, sound: URL, position: (Double) -> Double, done: @escaping (Result<URL, Failure>) -> Void) {
        let filmAsset = AVURLAsset(url: film)
        let soundAsset = AVURLAsset(url: sound)
        guard let picture = filmAsset.tracks(withMediaType: .video).first,
              let voice = soundAsset.tracks(withMediaType: .audio).first else { done(.failure(Failure(why: "no track"))); return }
        let mix = AVMutableComposition()
        guard let mixPicture = mix.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
              let mixVoice = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else {
            done(.failure(Failure(why: "composition"))); return
        }
        let time: (Double) -> CMTime = { CMTime(seconds: $0, preferredTimescale: 48000) }
        do {
            let shown = picture.timeRange
            try mixPicture.insertTimeRange(shown, of: picture, at: .zero)
            mixPicture.preferredTransform = picture.preferredTransform
            let offset = position(shown.start.seconds)
            let from = max(0, offset)
            let at = max(0, -offset)
            let length = min(shown.duration.seconds - at, voice.timeRange.duration.seconds - from)
            guard length > 0.2 else { done(.failure(Failure(why: "no overlap (\(offset) s)"))); return }
            try mixVoice.insertTimeRange(CMTimeRange(start: time(from), duration: time(length)), of: voice, at: time(at))
        } catch {
            done(.failure(Failure(why: error.localizedDescription))); return
        }
        guard let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough) else {
            done(.failure(Failure(why: "export"))); return
        }
        let out = film.deletingLastPathComponent().appendingPathComponent("\(UUID().uuidString).mp4")
        export.outputURL = out
        export.outputFileType = .mp4
        export.shouldOptimizeForNetworkUse = true
        export.exportAsynchronously {
            if export.status == .completed { done(.success(out)); return }
            try? FileManager.default.removeItem(at: out)
            done(.failure(Failure(why: export.error?.localizedDescription ?? "export \(export.status.rawValue)")))
        }
    }

    // MARK: - The clip's sound

    private static let hop = 0.005        // seconds between two points of the comparison
    private static let lead = 8.0         // the clip's clock is right to within this
    private static let heardRate = 8000.0

    /// Replaces the film's own sound (this iPhone's microphone) by the clip's
    /// recording. `guess`: where the film starts in it, by the clocks, a few seconds
    /// off. What both microphones heard says exactly where. When they do not clearly
    /// match, the film keeps its sound: better a faint voice than one out of step.
    static func layClip(film: URL, clip: URL, guess: Double, done: @escaping (Result<URL, Failure>, String) -> Void) {
        do {
            let (heard, heardStart) = try readFilmSound(film, seconds: 60)
            let file = try AVAudioFile(forReading: clip)
            let rate = file.processingFormat.sampleRate
            let total = Double(file.length) / rate
            let start = max(0, guess - lead)
            let end = min(total, guess + Double(heard.count) / heardRate + lead)
            guard end - start > 4 else { throw Failure(why: "outside the recording") }
            let near = try read(file, from: start, to: end)
            let a = envelope(heard, step: Int(heardRate * hop))
            let b = envelope(near, step: Int(rate * hop))
            let n = min(a.count, b.count - Int((guess - start + lead) / hop))
            guard n >= Int(2 / hop) else { throw Failure(why: "too short to compare") }
            let match = bestMatch(a, in: b, count: n)
            let note = String(format: "match %.2f/%.2f shift %.2fs", match.score, match.other, start + Double(match.lag) * hop - heardStart - guess)
            guard match.score >= 0.3, match.score >= match.other * 1.25 else { throw Failure(why: "no clear match, \(note)") }

            // Where the film's time zero falls in the clip's recording.
            let zero = start + Double(match.lag) * hop - heardStart
            let from = max(0, zero)
            let filmLength = AVURLAsset(url: film).duration.seconds
            let piece = FileManager.default.temporaryDirectory.appendingPathComponent("clip-\(UUID().uuidString).m4a")
            do { try write(file, from: from, to: min(total, zero + filmLength + 0.5), into: piece) } catch {
                try? FileManager.default.removeItem(at: piece)
                throw error
            }
            lay(film: film, sound: piece, position: { $0 + zero - from }) { result in
                try? FileManager.default.removeItem(at: piece)
                done(result, note)
            }
        } catch let failure as Failure {
            done(.failure(failure), failure.why)
        } catch {
            done(.failure(Failure(why: error.localizedDescription)), error.localizedDescription)
        }
    }

    /// The film's sound in mono, and the film time of its first sample.
    private static func readFilmSound(_ film: URL, seconds: Double) throws -> ([Float], Double) {
        let asset = AVURLAsset(url: film)
        guard let track = asset.tracks(withMediaType: .audio).first else { throw Failure(why: "the film has no sound") }
        let reader = try AVAssetReader(asset: asset)
        reader.timeRange = CMTimeRange(start: .zero, duration: CMTime(seconds: seconds, preferredTimescale: 600))
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: heardRate,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 32,
            AVLinearPCMIsFloatKey: true,
            AVLinearPCMIsBigEndianKey: false,
            AVLinearPCMIsNonInterleaved: false,
        ])
        reader.add(output)
        guard reader.startReading() else { throw Failure(why: "the film's sound cannot be read") }
        var samples: [Float] = []
        var first: Double?
        while let buffer = output.copyNextSampleBuffer() {
            if first == nil { first = CMSampleBufferGetPresentationTimeStamp(buffer).seconds }
            guard let block = CMSampleBufferGetDataBuffer(buffer) else { continue }
            let size = CMBlockBufferGetDataLength(block)
            var part = [Float](repeating: 0, count: size / MemoryLayout<Float>.size)
            let status = part.withUnsafeMutableBytes { raw -> OSStatus in
                guard let base = raw.baseAddress else { return 0 }
                return CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: raw.count, destination: base)
            }
            if status == 0 { samples += part }
        }
        guard samples.count > Int(heardRate), let start = first else { throw Failure(why: "the film's sound is too short") }
        return (samples, start)
    }

    private static func read(_ file: AVAudioFile, from: Double, to: Double) throws -> [Float] {
        let rate = file.processingFormat.sampleRate
        var samples: [Float] = []
        try eachBuffer(file, from: from, to: to) { buffer in
            guard let channel = buffer.floatChannelData?[0] else { return }
            samples += UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength))
        }
        guard samples.count > Int(rate) else { throw Failure(why: "the clip's recording cannot be read") }
        return samples
    }

    /// A stretch of the clip's MP3, as AAC (an MP4 film does not carry MP3 everywhere).
    private static func write(_ file: AVAudioFile, from: Double, to: Double, into url: URL) throws {
        let format = file.processingFormat
        let out = try AVAudioFile(forWriting: url, settings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: Int(format.channelCount),
            AVEncoderBitRateKey: 32000 * Int(format.channelCount),
        ], commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        try eachBuffer(file, from: from, to: to) { try out.write(from: $0) }
    }

    private static func eachBuffer(_ file: AVAudioFile, from: Double, to: Double, _ body: (AVAudioPCMBuffer) throws -> Void) throws {
        let rate = file.processingFormat.sampleRate
        file.framePosition = min(file.length, max(0, AVAudioFramePosition(from * rate)))
        var left = min(file.length, AVAudioFramePosition(to * rate)) - file.framePosition
        while left > 0 {
            let count = AVAudioFrameCount(min(left, 16384))
            guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: count) else { throw Failure(why: "memory") }
            try file.read(into: buffer, frameCount: count)
            if buffer.frameLength == 0 { return }
            try body(buffer)
            left -= AVAudioFramePosition(buffer.frameLength)
        }
    }

    /// How loud it is every 5 ms, against the second around it: the same for a
    /// microphone on the coach and one across the room.
    private static func envelope(_ x: [Float], step: Int) -> [Float] {
        let count = x.count / step
        guard count > 0 else { return [] }
        var loud = [Float](repeating: 0, count: count)
        for i in 0..<count {
            var sum: Float = 0
            for k in (i * step)..<((i + 1) * step) { sum += x[k] * x[k] }
            loud[i] = log((sum / Float(step)).squareRoot() + 1e-4)
        }
        var total = [Double](repeating: 0, count: count + 1)
        for i in 0..<count { total[i + 1] = total[i] + Double(loud[i]) }
        let around = 100
        return (0..<count).map { i in
            let a = max(0, i - around), b = min(count, i + around + 1)
            return loud[i] - Float((total[b] - total[a]) / Double(b - a))
        }
    }

    /// Where `a` fits best in `b`, how well (0…1), and how well the best other place fits.
    private static func bestMatch(_ a: [Float], in b: [Float], count n: Int) -> (lag: Int, score: Float, other: Float) {
        let lags = b.count - n + 1
        var scores = [Float](repeating: 0, count: lags)
        a.withUnsafeBufferPointer { a in
            b.withUnsafeBufferPointer { b in
                var aa: Float = 0
                for i in 0..<n { aa += a[i] * a[i] }
                for lag in 0..<lags {
                    var ab: Float = 0, bb: Float = 0
                    for i in 0..<n { let v = b[lag + i]; ab += a[i] * v; bb += v * v }
                    scores[lag] = ab / (aa * bb + 1e-9).squareRoot()
                }
            }
        }
        var best = 0
        for lag in 0..<lags where scores[lag] > scores[best] { best = lag }
        var other: Float = 0
        for lag in 0..<lags where abs(lag - best) > 60 { other = max(other, scores[lag]) }
        return (lag: best, score: scores[best], other: other)
    }
}
