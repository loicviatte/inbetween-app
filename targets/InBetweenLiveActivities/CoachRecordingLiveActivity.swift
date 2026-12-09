import ActivityKit
import WidgetKit
import SwiftUI

// The coach's lesson recording, in the Dome redesign (artboards DC-Live-Compact,
// DC-Live-Expanded, DC-Live-Lock): a pulsing coral dot and the gold InBetween
// mark, the student in a glass disc, the elapsed time in Michroma, "● REC".

enum Live {
  static let rec = Color(hex: 0xFF6B5E)
  static let paused = Color(hex: 0x8A8A8A)
  static let fg2 = Color(hex: 0xB5B5B5)
  static let link = Color(hex: 0xD6D6D6)
  static let glassTop = Color(hex: 0x222631)
  static let glassBottom = Color(hex: 0x14171D)
  static let ground = Color(hex: 0x05070B)

  static func outfit(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
    switch weight {
    case .semibold: return .custom("Outfit-SemiBold", size: size)
    case .medium: return .custom("Outfit-Medium", size: size)
    default: return .custom("Outfit-Regular", size: size)
    }
  }
  static func michroma(_ size: CGFloat) -> Font { .custom("Michroma-Regular", size: size) }
}

@available(iOS 16.2, *)
struct CoachRecordingLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: CoachRecordingAttributes.self) { context in
      CoachLockScreenView(state: context.state)
        .activityBackgroundTint(Live.ground)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      DynamicIsland {
        // Expanded (DC-Live-Expanded): one row — disc 46, name over the kind,
        // the time over "● REC" on the right.
        // iOS keeps the leading zone narrow: the disc alone there, the name and
        // kind in the centre zone, which runs up to the time.
        DynamicIslandExpandedRegion(.leading) {
          GlassDisc(state: context.state, size: 46, fontSize: 15.5)
            .padding(.leading, 6)
            .frame(maxHeight: .infinity, alignment: .center)
        }
        DynamicIslandExpandedRegion(.center) {
          VStack(alignment: .leading, spacing: 2) {
            Text(coachTitle(context.state))
              .font(Live.outfit(17.5, .medium))
              .foregroundColor(.white)
              .lineLimit(1)
              .minimumScaleFactor(0.85)
              .truncationMode(.tail)
            Text(kindLabel(context.state))
              .font(Live.outfit(13.5))
              .foregroundColor(Live.fg2)
              .lineLimit(1)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
          .padding(.leading, 4)
        }
        DynamicIslandExpandedRegion(.trailing) {
          VStack(alignment: .trailing, spacing: 6) {
            Text(context.state.startedAt, style: .timer)
              .font(Live.michroma(21))
              .monospacedDigit()
              .foregroundColor(.white)
              .multilineTextAlignment(.trailing)
              .lineLimit(1)
              .minimumScaleFactor(0.7)
              .frame(minWidth: 70, alignment: .trailing)
            RecLabel(state: context.state, size: 11.5, dot: 7)
          }
          .padding(.trailing, 10)
          .frame(maxHeight: .infinity, alignment: .center)
        }
      } compactLeading: {
        // Compact (DC-Live-Compact): pulsing dot + the gold mark | the time.
        HStack(spacing: 7) {
          RecDot(state: context.state, size: 9)
          Image("InBetweenMark")
            .resizable()
            .aspectRatio(contentMode: .fit)
            .frame(width: 20, height: 20)
        }
        .padding(.leading, 2)
      } compactTrailing: {
        Text(context.state.startedAt, style: .timer)
          .font(Live.outfit(15, .medium))
          .monospacedDigit()
          .foregroundColor(.white)
          .multilineTextAlignment(.trailing)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
          .frame(maxWidth: 52, alignment: .trailing)
      } minimal: {
        RecDot(state: context.state, size: 9)
      }
      .keylineTint(Live.rec)
    }
  }
}

private func coachTitle(_ s: CoachRecordingAttributes.ContentState) -> String {
  if !s.isPrivate { return "Group class" }
  return s.studentName?.isEmpty == false ? s.studentName! : "Private lesson"
}

private func kindLabel(_ s: CoachRecordingAttributes.ContentState) -> String {
  s.isPrivate ? "Private lesson" : "Group lesson"
}

// The coral dot; it breathes while recording, still and grey when paused.
@available(iOS 16.2, *)
private struct RecDot: View {
  let state: CoachRecordingAttributes.ContentState
  let size: CGFloat
  var body: some View {
    Circle()
      .fill(state.isInterrupted ? Live.paused : Live.rec)
      .frame(width: size, height: size)
  }
}

// "● REC" (or "● PAUSED"), letter-spaced.
@available(iOS 16.2, *)
private struct RecLabel: View {
  let state: CoachRecordingAttributes.ContentState
  let size: CGFloat
  let dot: CGFloat
  var body: some View {
    HStack(spacing: 6) {
      RecDot(state: state, size: dot)
      Text(state.isInterrupted ? "PAUSED" : "REC")
        .font(Live.outfit(size, .semibold))
        .tracking(1.6)
        .foregroundColor(state.isInterrupted ? Live.paused : Live.rec)
    }
  }
}

// The student's initials (or the group glyph) in a dark glass disc.
@available(iOS 16.2, *)
private struct GlassDisc: View {
  let state: CoachRecordingAttributes.ContentState
  let size: CGFloat
  let fontSize: CGFloat
  var body: some View {
    ZStack {
      Circle().fill(
        LinearGradient(colors: [Live.glassTop, Live.glassBottom],
                       startPoint: UnitPoint(x: 0.37, y: 0), endPoint: UnitPoint(x: 0.63, y: 1))
      )
      Circle().strokeBorder(Color.white.opacity(0.13), lineWidth: 1)
      if state.isPrivate {
        Text(initials(from: state.studentName))
          .font(Live.outfit(fontSize, .medium))
          .foregroundColor(.white)
      } else {
        Image(systemName: "person.2.fill")
          .font(.system(size: fontSize - 1, weight: .medium))
          .foregroundColor(.white)
      }
    }
    .frame(width: size, height: size)
  }
}

// Lock screen (DC-Live-Lock): the mark and the kind with "● REC" on the right;
// then the disc, the name and the time in Michroma.
@available(iOS 16.2, *)
struct CoachLockScreenView: View {
  let state: CoachRecordingAttributes.ContentState

  var body: some View {
    ZStack {
      DomeLockGround()
      VStack(alignment: .leading, spacing: 14) {
        HStack {
          HStack(spacing: 8) {
            Image("InBetweenMark")
              .resizable()
              .aspectRatio(contentMode: .fit)
              .frame(width: 22, height: 22)
            Text(kindLabel(state))
              .font(Live.outfit(13.5))
              .foregroundColor(Live.link)
              .lineLimit(1)
          }
          Spacer()
          RecLabel(state: state, size: 12, dot: 7)
        }
        HStack(alignment: .center, spacing: 14) {
          GlassDisc(state: state, size: 52, fontSize: 17)
          Text(coachTitle(state))
            .font(Live.outfit(21, .medium))
            .foregroundColor(.white)
            .lineLimit(1)
            .truncationMode(.tail)
            .frame(maxWidth: .infinity, alignment: .leading)
          Text(state.startedAt, style: .timer)
            .font(Live.michroma(30))
            .monospacedDigit()
            .foregroundColor(.white)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .multilineTextAlignment(.trailing)
            .frame(minWidth: 84, alignment: .trailing)
        }
      }
      .padding(.top, 16)
      .padding(.trailing, 20)
      .padding(.bottom, 18)
      .padding(.leading, 18)
    }
  }
}

// The Dome ground for lock-screen cards: near-black with the blue haze left and
// the gold glow top right (shared by every Live Activity).
@available(iOS 16.2, *)
struct DomeLockGround: View {
  var body: some View {
    ZStack {
      Live.ground
      RadialGradient(colors: [Color(hex: 0x263C62), Color(hex: 0x17243B).opacity(0.6), .clear],
                     center: UnitPoint(x: 0.08, y: 0.24), startRadius: 0, endRadius: 320)
      RadialGradient(colors: [Color(hex: 0xF0C24A).opacity(0.35), Color(hex: 0xE8B530).opacity(0.12), .clear],
                     center: UnitPoint(x: 1.08, y: 0.02), startRadius: 0, endRadius: 220)
    }
  }
}
