import SwiftUI

/// The approved watch look (`designs/watch/watch_final.md`): always black,
/// Foundry lime only for actions, progress and rest; the dark palette of
/// `src/theme/palette.ts`.
enum Theme {
  static let lime = Color(red: 0xC8 / 255, green: 0xF7 / 255, blue: 0x3C / 255)
  static let onLime = Color(red: 0x10 / 255, green: 0x12 / 255, blue: 0x0E / 255)
  static let ink = Color.white
  static let muted = Color(red: 0x9B / 255, green: 0xA0 / 255, blue: 0x95 / 255)
  /// Touch targets are at least this tall.
  static let minTarget: CGFloat = 44
}
