import Foundation

/// A row of the module list (`designs/watch/watch_final.md` › Shell).
public enum WatchModule: String, Codable, CaseIterable, Sendable {
  case training
  case today
}

/// Where the app opens (decision: open straight into a running session).
public enum Shell {
  /// The running session wins; otherwise the last used module, if the phone
  /// still shows it; otherwise the list (nil).
  public static func opening(hasSession: Bool, last: WatchModule?, modules: [WatchModule]) -> WatchModule? {
    if hasSession, modules.contains(.training) { return .training }
    if let last, modules.contains(last) { return last }
    return nil
  }

  /// Where a complication leads. A module the phone took off this watch gives
  /// way to the list.
  public static func path(for link: WatchLink, hasSession: Bool, modules: [WatchModule]) -> [WatchModule] {
    switch link {
    case .today: modules.contains(.today) ? [.today] : []
    case .start: hasSession && modules.contains(.training) ? [.training] : []
    }
  }
}

/// What the watch shows before any module (the Shell states).
public enum ShellState: Equatable, Sendable {
  case notPaired
  /// Paired, the first answer still on its way.
  case pairing
  /// A 401 or 403 wiped key, copy and outbox.
  case revoked
  /// No answer and no copy: "Niet bijgewerkt" with "Opnieuw".
  case error
  case ready(offline: Bool)

  public static func of(paired: Bool, revoked: Bool, hasCopy: Bool, loading: Bool, lastError: WatchAPIError?) -> ShellState {
    if revoked { return .revoked }
    guard paired else { return .notPaired }
    if hasCopy { return .ready(offline: lastError != nil) }
    if loading || lastError == nil { return .pairing }
    return .error
  }
}
