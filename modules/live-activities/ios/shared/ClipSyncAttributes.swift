import ActivityKit
import Foundation

// "Clip sync" (boards DC-Sync-Compact / -Expanded / -Done / -Lock / -LockDone):
// a lesson's recording travelling from the LA367 clip to InBetween after the
// lesson. The app writes the words (so they can change without a build); the
// widget draws the clip glyph, the progress ring / bar and the done tick.
public struct ClipSyncAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    // "syncing" | "away" (clip out of reach) | "done"
    public var stage: String
    // Overall, 0...1.
    public var progress: Double
    // "Syncing lesson" · "Clip out of reach" · "1 lesson synced"
    public var title: String
    // "About 12 min left · keep the clip nearby" · "Focus points are on their way"
    public var detail: String
    // Lock-screen sub-line (no "keep the clip nearby"): "About 12 min left"
    public var lockDetail: String
    // Top-right of the expanded island / lock header while syncing: "3 of 29",
    // or nil for a single lesson (then the percentage is shown).
    public var countDone: Int?
    public var countTotal: Int?
    // Where a tap goes (inbetween://my-clip).
    public var link: String

    public init(stage: String, progress: Double, title: String, detail: String, lockDetail: String, countDone: Int?, countTotal: Int?, link: String) {
      self.stage = stage
      self.progress = progress
      self.title = title
      self.detail = detail
      self.lockDetail = lockDetail
      self.countDone = countDone
      self.countTotal = countTotal
      self.link = link
    }
  }

  public init() {}
}
