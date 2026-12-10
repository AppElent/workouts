import Foundation

/// The app group the watch app and its complications share (APP-1183). One per
/// variant, so a Preview watch app never feeds the production complications.
public enum AppGroup {
  /// `group.<phone app>` from either bundle ID: the watch app is
  /// `<phone app>.watchkitapp`, its complications `<phone app>.watchkitapp.widgets`.
  /// `targets/watch*/expo-target.config.js` grant the same name.
  public static func identifier(bundle: String) -> String? {
    guard let suffix = bundle.range(of: ".watchkitapp"), suffix.lowerBound > bundle.startIndex else { return nil }
    return "group.\(bundle[..<suffix.lowerBound])"
  }

  /// The shared folder, or nil when this process has no such group (a build
  /// without the entitlement).
  public static func directory(bundle: String? = Bundle.main.bundleIdentifier) -> URL? {
    bundle.flatMap(identifier(bundle:))
      .flatMap(FileManager.default.containerURL(forSecurityApplicationGroupIdentifier:))?
      .appendingPathComponent("foundry-watch", isDirectory: true)
  }
}

/// The last `GET /watch/v1/home` answer. The watch app writes it, the
/// complications only read it: they make no call of their own and never see
/// the key.
public struct HomeCopy: Sendable {
  let file: URL

  public init(directory: URL) {
    file = directory.appendingPathComponent("home.json")
  }

  public func read() -> WatchHome? {
    LocalFile.read(file).flatMap { try? JSONDecoder().decode(WatchHome.self, from: $0) }
  }

  public func write(_ data: Data) throws {
    try LocalFile.write(data, to: file)
  }

  public func remove() {
    LocalFile.remove(file)
  }

  /// Takes over the copy an earlier build kept elsewhere, unless this one has
  /// a newer one. The old copy goes only once its numbers are safe here: an
  /// upgrade without a connection has nothing else to show. Whether it moved.
  @discardableResult
  public func adopt(_ old: HomeCopy) -> Bool {
    guard let data = LocalFile.read(old.file) else { return false }
    let moves = LocalFile.read(file) == nil
    if moves {
      guard (try? write(data)) != nil, LocalFile.read(file) == data else { return false }
    }
    old.remove()
    return moves
  }
}
