import ActivityKit
import WidgetKit
import SwiftUI

// The dancer's focus session, in the Dome redesign (artboards DF-Live-Compact,
// DF-Live-Expanded, DF-Live-Lock): a gold progress ring, the focus point in a
// glass disc with a target glyph, the time left in Michroma, a thin gold bar.

@available(iOS 16.2, *)
struct FocusPointLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: FocusPointAttributes.self) { context in
      FocusLockScreenView(state: context.state)
        .activityBackgroundTint(Live.ground)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        // Expanded (DF-Live-Expanded): disc 46 · name over "Focus session" ·
        // time + "left"; then the gold progress line.
        // iOS keeps the leading zone narrow: the disc alone there, the focus
        // point and its state in the centre zone, which runs up to the time.
        DynamicIslandExpandedRegion(.leading) {
          TargetDisc(size: 46, glyph: 21)
            .padding(.leading, 6)
            .frame(maxHeight: .infinity, alignment: .center)
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(alignment: .leading, spacing: 2) {
            Text(context.state.focusPointName)
              .font(Live.outfit(17.5, .medium))
              .foregroundColor(.white)
              .lineLimit(1)
              .minimumScaleFactor(0.85)
              .truncationMode(.tail)
            Text(subtitle(context.state))
              .font(Live.outfit(13.5))
              .foregroundColor(Live.fg2)
              .lineLimit(1)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
          .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          HStack(alignment: .firstTextBaseline, spacing: 6) {
            timerText(context.state)
              .font(Live.michroma(21))
              .monospacedDigit()
              .foregroundColor(.white)
              .lineLimit(1)
              .minimumScaleFactor(0.7)
              .frame(minWidth: 58, alignment: .trailing)
            Text(caption(context.state))
              .font(Live.outfit(13.5))
              .foregroundColor(Live.fg2)
          }
          .padding(.trailing, 12)
          .frame(maxHeight: .infinity, alignment: .center)
        }
        DynamicIslandExpandedRegion(.bottom) {
          ProgressLine(state: context.state)
            .padding(.horizontal, 10)
            .padding(.top, 4)
        }
      } compactLeading: {
        // Compact (DF-Live-Compact): the gold ring of the session done | time.
        ProgressRing(state: context.state, size: 22)
          .padding(.leading, 1)
      } compactTrailing: {
        timerText(context.state)
          .font(Live.outfit(15, .medium))
          .monospacedDigit()
          .foregroundColor(.white)
          .multilineTextAlignment(.trailing)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .frame(maxWidth: 52, alignment: .trailing)
      } minimal: {
        ProgressRing(state: context.state, size: 20)
      }
      .keylineTint(Live.gold)
    }
  }
}

extension Live {
  static let gold = Color(hex: 0xF0C24A)
  static let goldDeep = Color(hex: 0xE8B530)
  static let goldSoft = Color(hex: 0xF9DF9B)
}

private func subtitle(_ s: FocusPointAttributes.ContentState) -> String {
  if s.isPaused { return "Paused" }
  if s.targetReached { return "Target reached" }
  return "Focus session"
}

// A timed session counts down ("3:42 left"); an open one counts up.
private func caption(_ s: FocusPointAttributes.ContentState) -> String {
  s.endsAt == nil ? "in" : "left"
}

@available(iOS 16.2, *)
@ViewBuilder
private func timerText(_ s: FocusPointAttributes.ContentState) -> some View {
  if let endsAt = s.endsAt, !s.targetReached {
    Text(timerInterval: s.startedAt...endsAt, countsDown: true)
      .multilineTextAlignment(.trailing)
  } else {
    Text(s.startedAt, style: .timer)
      .multilineTextAlignment(.trailing)
  }
}

// The target glyph in a dark glass disc.
@available(iOS 16.2, *)
private struct TargetDisc: View {
  let size: CGFloat
  let glyph: CGFloat
  var body: some View {
    ZStack {
      Circle().fill(
        LinearGradient(colors: [Live.glassTop, Live.glassBottom],
                       startPoint: UnitPoint(x: 0.37, y: 0), endPoint: UnitPoint(x: 0.63, y: 1))
      )
      Circle().strokeBorder(Color.white.opacity(0.13), lineWidth: 1)
      TargetGlyph()
        .stroke(Color.white, style: StrokeStyle(lineWidth: 2 * glyph / 24, lineCap: .round))
        .frame(width: glyph, height: glyph)
    }
    .frame(width: size, height: size)
  }
}

// The artboard's target: a 7-radius circle with four ticks (24×24 box).
private struct TargetGlyph: Shape {
  func path(in rect: CGRect) -> Path {
    let k = rect.width / 24
    var p = Path()
    p.addEllipse(in: CGRect(x: 5 * k, y: 5 * k, width: 14 * k, height: 14 * k))
    for (a, b) in [((12.0, 2.0), (12.0, 7.0)), ((12.0, 17.0), (12.0, 22.0)), ((2.0, 12.0), (7.0, 12.0)), ((17.0, 12.0), (22.0, 12.0))] {
      p.move(to: CGPoint(x: a.0 * k, y: a.1 * k))
      p.addLine(to: CGPoint(x: b.0 * k, y: b.1 * k))
    }
    return p.offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

// The session done as a gold ring (timed sessions); a still gold ring otherwise.
@available(iOS 16.2, *)
private struct ProgressRing: View {
  let state: FocusPointAttributes.ContentState
  let size: CGFloat
  var body: some View {
    Group {
      if let endsAt = state.endsAt, !state.targetReached, !state.isPaused {
        ProgressView(timerInterval: state.startedAt...endsAt, countsDown: false) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
        .progressViewStyle(.circular)
        .tint(Live.gold)
      } else {
        Circle()
          .stroke(state.isPaused ? Color.white.opacity(0.28) : Live.gold, lineWidth: 2.4)
          .padding(2.5)
      }
    }
    .frame(width: size, height: size)
  }
}

// The thin gold line of the session done, on a faint track.
@available(iOS 16.2, *)
private struct ProgressLine: View {
  let state: FocusPointAttributes.ContentState
  var body: some View {
    Group {
      if let endsAt = state.endsAt, !state.targetReached {
        ProgressView(timerInterval: state.startedAt...endsAt, countsDown: false) {
          EmptyView()
        } currentValueLabel: {
          EmptyView()
        }
        .progressViewStyle(.linear)
        .tint(Live.gold)
      } else {
        ZStack(alignment: .leading) {
          Capsule().fill(Color.white.opacity(0.3)).frame(height: 1)
          if state.targetReached {
            Capsule()
              .fill(LinearGradient(colors: [Live.goldDeep.opacity(0), Live.goldDeep, Live.goldSoft],
                                   startPoint: .leading, endPoint: .trailing))
              .frame(height: 3)
          }
        }
        .frame(height: 5)
      }
    }
  }
}

// Lock screen (DF-Live-Lock): the mark and "Focus session"; the disc, the focus
// point and the time left in Michroma; the gold line.
@available(iOS 16.2, *)
struct FocusLockScreenView: View {
  let state: FocusPointAttributes.ContentState

  var body: some View {
    ZStack {
      DomeLockGround()
      VStack(alignment: .leading, spacing: 14) {
        HStack(spacing: 8) {
          Image("InBetweenMark")
            .resizable()
            .aspectRatio(contentMode: .fit)
            .frame(width: 22, height: 22)
          Text(subtitle(state))
            .font(Live.outfit(13.5))
            .foregroundColor(Live.link)
            .lineLimit(1)
          Spacer()
        }
        HStack(alignment: .center, spacing: 14) {
          TargetDisc(size: 52, glyph: 24)
          Text(state.focusPointName)
            .font(Live.outfit(21, .medium))
            .foregroundColor(.white)
            .lineLimit(1)
            .truncationMode(.tail)
            .frame(maxWidth: .infinity, alignment: .leading)
          HStack(alignment: .firstTextBaseline, spacing: 7) {
            timerText(state)
              .font(Live.michroma(30))
              .monospacedDigit()
              .foregroundColor(.white)
              .lineLimit(1)
              .minimumScaleFactor(0.7)
              .frame(minWidth: 70, alignment: .trailing)
            Text(caption(state))
              .font(Live.outfit(14))
              .foregroundColor(Live.link)
          }
        }
        ProgressLine(state: state)
          .padding(.horizontal, 2)
      }
      .padding(.top, 16)
      .padding(.trailing, 20)
      .padding(.bottom, 20)
      .padding(.leading, 18)
    }
  }
}
