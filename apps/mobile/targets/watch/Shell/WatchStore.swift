import Foundation

/// The watch's state for the spike (APP-1178): the pairing from the Keychain
/// and the session to draw. The session is `SessionFixture` until the watch
/// API (APP-1179) serves `GET /watch/v1/session`.
@MainActor
final class WatchStore: ObservableObject {
  @Published private(set) var pairing: Pairing?
  let session: WatchSession?

  init() {
    let stored = KeyStore.load()
    pairing = stored
    session = try? SessionFixture.session()
    // Never the key itself: only whether one was read, for the runtime proof.
    NSLog("[watch] pairing from keychain: \(stored == nil ? "none" : "present")")
  }

  func receive(_ message: PhoneMessage) {
    switch message {
    case let .paired(next):
      guard next != pairing else { return }
      do {
        try KeyStore.save(next)
        pairing = next
        NSLog("[watch] pairing stored in keychain")
      } catch {
        NSLog("[watch] could not store the pairing: \(error)")
      }
    case .unpaired:
      KeyStore.delete()
      pairing = nil
      NSLog("[watch] pairing removed")
    case let .ignored(reason):
      NSLog("[watch] ignored a phone context: bad \(reason)")
    }
  }
}
