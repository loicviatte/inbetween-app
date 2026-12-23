import ActivityKit
import WidgetKit
import SwiftUI

// "Clip sync" (boards DC-Sync-Compact / -Expanded / -Done / -Lock / -LockDone):
// a lesson's recording travelling from the LA367 clip to InBetween.
// Compact: the clip | a progress ring. Minimal: the ring. Expanded: clip +
// "Clip" | count (or %), then title, detail and a thin gold bar. Lock: the
// mark + "Clip sync" | count, the clip in a glass disc, title, detail, the
// big % (or the done tick), the bar. Stage "away" (clip out of reach, not on
// the boards) keeps the syncing layouts, turns gold to a still grey.
// Nothing is drawn over the camera: native regions only.

private typealias SyncState = ClipSyncAttributes.ContentState

private enum Sync {
  static let gold = Color(hex: 0xF0C24A)
  static let paused = Color(hex: 0x8A8A8A)
  static let track = Color.white.opacity(0.16)
  static let ringTrack = Color.white.opacity(0.22)
  static let fg2 = Color(hex: 0xB5B5B5)
  static let link = Color(hex: 0xD6D6D6)
}

private func isDone(_ s: SyncState) -> Bool { s.stage == "done" }
private func isAway(_ s: SyncState) -> Bool { s.stage == "away" }
private func clamp01(_ v: Double) -> Double { min(1, max(0, v)) }
private func fraction(_ s: SyncState) -> Double { isDone(s) ? 1 : clamp01(s.progress) }
private func percent(_ s: SyncState) -> Int { Int((fraction(s) * 100).rounded(.down)) }
private func hasCount(_ s: SyncState) -> Bool {
  guard let total = s.countTotal, total > 1, s.countDone != nil else { return false }
  return true
}

// ─── The clip outline (box 20 × 26) ─────────────────────────────────────

private struct ClipOutline: Shape {
  func path(in rect: CGRect) -> Path {
    // SVG "meet": uniform scale, centred.
    let k = min(rect.width / 20, rect.height / 26)
    let ox = rect.minX + (rect.width - 20 * k) / 2
    let oy = rect.minY + (rect.height - 26 * k) / 2
    func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: ox + x * k, y: oy + y * k) }
    var path = Path()
    // M9 23 A7 7 0 0 1 2 16 V8 A7 7 0 0 1 16 8 V16 A7 7 0 0 1 9 23 Z
    path.move(to: p(9, 23))
    path.addArc(center: p(9, 16), radius: 7 * k, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
    path.addLine(to: p(2, 8))
    path.addArc(center: p(9, 8), radius: 7 * k, startAngle: .degrees(180), endAngle: .degrees(360), clockwise: false)
    path.addLine(to: p(16, 16))
    path.addArc(center: p(9, 16), radius: 7 * k, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
    path.closeSubpath()
    return path
  }
}

private struct ClipButton: Shape {
  func path(in rect: CGRect) -> Path {
    let k = min(rect.width / 20, rect.height / 26)
    let ox = rect.minX + (rect.width - 20 * k) / 2
    let oy = rect.minY + (rect.height - 26 * k) / 2
    var path = Path()
    path.move(to: CGPoint(x: ox + 18.4 * k, y: oy + 9.5 * k))
    path.addLine(to: CGPoint(x: ox + 18.4 * k, y: oy + 12.9 * k))
    return path
  }
}

// The glyph at width w (stroke 1.8 in box units, like the boards' SVG).
private struct ClipGlyph: View {
  let width: CGFloat
  var height: CGFloat? = nil
  var body: some View {
    let h = height ?? width * 26 / 20
    let k = min(width / 20, h / 26)
    ZStack {
      ClipOutline().stroke(Color.white, lineWidth: 1.8 * k)
      ClipButton().stroke(Color.white, style: StrokeStyle(lineWidth: 1.8 * k, lineCap: .round))
    }
    .frame(width: width, height: h)
  }
}

// ─── Ring, bar, tick ────────────────────────────────────────────────────

// Compact / minimal: grey circle + gold arc from 12 o'clock (20 pt, r 8.7, w 2.6).
private struct SyncRing: View {
  let state: SyncState
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let f = fraction(state)
    ZStack {
      Circle().stroke(Sync.ringTrack, lineWidth: 2.6)
      if f > 0 {
        Circle()
          .trim(from: 0, to: max(f, 0.02))
          .stroke(isAway(state) ? Sync.paused : Sync.gold,
                  style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
    }
    .frame(width: 17.4, height: 17.4)
    .frame(width: 20, height: 20)
    .animation(reduceMotion || isAway(state) ? nil : .easeInOut(duration: 0.6), value: f)
  }
}

// The 3 pt bar: grey track, gold fill (gradient + glow), min 12 pt.
private struct SyncBar: View {
  let state: SyncState
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  var body: some View {
    let f = fraction(state)
    let away = isAway(state)
    GeometryReader { geo in
      ZStack(alignment: .leading) {
        if f < 1 {
          RoundedRectangle(cornerRadius: 2).fill(Sync.track)
        }
        RoundedRectangle(cornerRadius: 2)
          .fill(away
                ? LinearGradient(colors: [Sync.paused.opacity(0.35), Sync.paused], startPoint: .leading, endPoint: .trailing)
                : LinearGradient(colors: [Sync.gold.opacity(0.3), Sync.gold], startPoint: .leading, endPoint: .trailing))
          .frame(width: max(12, geo.size.width * f))
          .shadow(color: away ? .clear : Sync.gold.opacity(0.6), radius: 5)
      }
    }
    .frame(height: 3)
    .animation(reduceMotion || away ? nil : .easeInOut(duration: 0.6), value: f)
  }
}

private struct TickShape: Shape {
  func path(in rect: CGRect) -> Path {
    let k = min(rect.width, rect.height) / 24
    var path = Path()
    path.move(to: CGPoint(x: rect.minX + 5 * k, y: rect.minY + 12.5 * k))
    path.addLine(to: CGPoint(x: rect.minX + 9.5 * k, y: rect.minY + 17 * k))
    path.addLine(to: CGPoint(x: rect.minX + 19 * k, y: rect.minY + 7.5 * k))
    return path
  }
}

// A black tick in a white round (island 22/12, lock 34/19).
private struct DoneTick: View {
  let size: CGFloat
  let glyph: CGFloat
  var body: some View {
    ZStack {
      Circle().fill(Color.white)
      TickShape()
        .stroke(Color.black, style: StrokeStyle(lineWidth: 3.4 * glyph / 24, lineCap: .round, lineJoin: .round))
        .frame(width: glyph, height: glyph)
    }
    .frame(width: size, height: size)
  }
}

// "3 of 29" ("3" white 500, "of 29" grey), or "7%" for a single lesson.
private struct IslandCount: View {
  let state: SyncState
  var body: some View {
    Group {
      if hasCount(state) {
        Text("\(state.countDone ?? 0)").font(Live.outfit(14, .medium)).foregroundColor(.white)
          + Text(" of \(state.countTotal ?? 0)").font(Live.outfit(14)).foregroundColor(Sync.fg2)
      } else {
        Text("\(percent(state))").font(Live.outfit(14, .medium)).foregroundColor(.white)
          + Text("%").font(Live.outfit(14)).foregroundColor(Sync.fg2)
      }
    }
    .monospacedDigit()
    .lineLimit(1)
  }
}

// ─── The widget ─────────────────────────────────────────────────────────

@available(iOS 16.2, *)
struct ClipSyncLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: ClipSyncAttributes.self) { context in
      ClipSyncLockView(state: context.state)
        .activityBackgroundTint(Live.ground)
        .activitySystemActionForegroundColor(.white)
        .widgetURL(URL(string: context.state.link))
    } dynamicIsland: { context in
      let s = context.state
      return DynamicIsland {
        // Expanded (DC-Sync-Expanded / -Done): clip + "Clip" | count, % or tick
        // beside the camera; title, detail and the bar below it.
        DynamicIslandExpandedRegion(.leading) {
          HStack(spacing: 8) {
            ClipGlyph(width: 15, height: 20)
            Text("Clip")
              .font(Live.outfit(13.5))
              .foregroundColor(Live.link)
              .lineLimit(1)
          }
          .padding(.leading, 5)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Group {
            if isDone(s) {
              DoneTick(size: 22, glyph: 12)
            } else {
              IslandCount(state: s)
            }
          }
          .padding(.trailing, 3.5)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
        }
        DynamicIslandExpandedRegion(.bottom) {
          VStack(alignment: .leading, spacing: 3) {
            Text(s.title)
              .font(Live.outfit(19, .medium))
              .foregroundColor(.white)
              .lineLimit(1)
              .frame(height: 24)
            Text(s.detail)
              .font(Live.outfit(14))
              .foregroundColor(Sync.fg2)
              .lineLimit(1)
              .truncationMode(.tail)
              .frame(height: 18)
            SyncBar(state: s)
              .padding(.top, 14)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 8)
          .padding(.top, 6)
          .padding(.bottom, 10)
        }
      } compactLeading: {
        ClipGlyph(width: 15, height: 20)
          .padding(.leading, 8.5)
      } compactTrailing: {
        SyncRing(state: s)
          .padding(.trailing, 6)
      } minimal: {
        SyncRing(state: s)
      }
      .widgetURL(URL(string: s.link))
      .keylineTint(isAway(s) ? Sync.paused : Sync.gold)
    }
  }
}

// Lock screen (DC-Sync-Lock / -LockDone).
@available(iOS 16.2, *)
struct ClipSyncLockView: View {
  let state: ClipSyncAttributes.ContentState

  var body: some View {
    ZStack {
      DomeLockGround()
      VStack(alignment: .leading, spacing: 14) {
        HStack {
          HStack(spacing: 8) {
            Image("InBetweenMark")
              .resizable()
              .aspectRatio(contentMode: .fit)
              .frame(width: 13, height: 13)
              .frame(width: 22, height: 22)
            Text("Clip sync")
              .font(Live.outfit(13.5))
              .foregroundColor(Live.link)
              .lineLimit(1)
          }
          Spacer(minLength: 8)
          if isDone(state) {
            Text("now")
              .font(Live.outfit(13.5))
              .foregroundColor(Live.link)
          } else if hasCount(state) {
            Text("\(state.countDone ?? 0) of \(state.countTotal ?? 0)")
              .font(Live.outfit(13.5))
              .monospacedDigit()
              .foregroundColor(Live.link)
          }
        }
        HStack(alignment: .center, spacing: 14) {
          ClipDisc()
          VStack(alignment: .leading, spacing: 2) {
            Text(state.title)
              .font(Live.outfit(20, .medium))
              .foregroundColor(.white)
              .lineLimit(1)
              .frame(height: 25)
            Text(isDone(state) ? state.detail : state.lockDetail)
              .font(Live.outfit(13.5))
              .foregroundColor(Sync.fg2)
              .lineLimit(1)
              .frame(height: 18)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          if isDone(state) {
            DoneTick(size: 34, glyph: 19)
          } else {
            HStack(alignment: .firstTextBaseline, spacing: 3) {
              Text("\(percent(state))")
                .font(Live.michroma(30))
                .tracking(-1)
                .monospacedDigit()
                .foregroundColor(isAway(state) ? Sync.fg2 : .white)
              Text("%")
                .font(Live.outfit(16))
                .foregroundColor(Live.link)
            }
            .lineLimit(1)
            .fixedSize()
          }
        }
        SyncBar(state: state)
      }
      .padding(.top, 16)
      .padding(.trailing, 20)
      .padding(.bottom, 20)
      .padding(.leading, 18)
    }
  }
}

// The clip in the dark glass disc (52 pt).
@available(iOS 16.2, *)
private struct ClipDisc: View {
  var body: some View {
    ZStack {
      Circle().fill(
        LinearGradient(colors: [Live.glassTop, Live.glassBottom],
                       startPoint: UnitPoint(x: 0.37, y: 0), endPoint: UnitPoint(x: 0.63, y: 1))
      )
      Circle().strokeBorder(Color.white.opacity(0.13), lineWidth: 1)
      ClipGlyph(width: 20)
    }
    .frame(width: 52, height: 52)
  }
}
