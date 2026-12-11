import Foundation

/// Small, atomic file reads and writes in the watch's own directory, for the
/// outbox and the offline copy. Never the key: that lives in the Keychain.
public enum LocalFile {
  public static func read(_ url: URL) -> Data? {
    try? Data(contentsOf: url)
  }

  public static func write(_ data: Data, to url: URL) throws {
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  public static func remove(_ url: URL) {
    try? FileManager.default.removeItem(at: url)
  }
}
