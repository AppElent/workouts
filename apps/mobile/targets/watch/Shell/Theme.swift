import SwiftUI

/// The approved watch look (`designs/watch/watch_final.md`): always black,
/// Foundry lime only for actions, progress and rest; the dark palette of
/// `src/theme/palette.ts`.
enum Theme {
  static let lime = Color(red: 0xC8 / 255, green: 0xF7 / 255, blue: 0x3C / 255)
  static let onLime = Color(red: 0x10 / 255, green: 0x12 / 255, blue: 0x0E / 255)
  static let ink = Color.white
  static let muted = Color(red: 0x9B / 255, green: 0xA0 / 255, blue: 0x95 / 255)
  static let row = Color(red: 0x1D / 255, green: 0x20 / 255, blue: 0x1B / 255)
  static let control = Color(red: 0x26 / 255, green: 0x2A / 255, blue: 0x23 / 255)
  /// The Training row during a session.
  static let sessionTint = Color(red: 0x28 / 255, green: 0x31 / 255, blue: 0x16 / 255)
  static let danger = Color(red: 0xFF / 255, green: 0x6B / 255, blue: 0x6B / 255)
  static let warn = Color(red: 0xFB / 255, green: 0xBF / 255, blue: 0x24 / 255)
  /// Vandaag: its tile and the kcal ring.
  static let energy = Color(red: 0xFF / 255, green: 0x9F / 255, blue: 0x0A / 255)
  /// Touch targets are at least this tall.
  static let minTarget: CGFloat = 44

  static func overline(_ text: Text) -> some View {
    text.font(.system(.caption2, design: .rounded).weight(.semibold)).textCase(.uppercase)
  }
}

/// The lime pill: "Log set", "Afronden", "Start".
struct PillButton: View {
  let title: LocalizedStringKey
  var enabled = true
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.system(.body, design: .rounded).weight(.semibold))
        .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
    }
    .buttonStyle(.plain)
    .foregroundStyle(enabled ? Theme.onLime : Theme.muted)
    .background(enabled ? Theme.lime : Theme.control, in: Capsule())
    .disabled(!enabled)
  }
}

/// A secondary pill: "+30 s", "Klaar", "OK".
struct ControlButton: View {
  let title: LocalizedStringKey
  var tint: Color = Theme.ink
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Text(title)
        .font(.system(.body, design: .rounded).weight(.semibold))
        .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
    }
    .buttonStyle(.plain)
    .foregroundStyle(tint)
    .background(Theme.control, in: Capsule())
  }
}
