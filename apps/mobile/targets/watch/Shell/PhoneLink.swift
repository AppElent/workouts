import Foundation
import WatchConnectivity

/// The watch's end of WatchConnectivity: it only listens. The iPhone sends
/// the pairing as its application context (`modules/watch-connectivity`),
/// which the system delivers even when this app was not running.
final class PhoneLink: NSObject, WCSessionDelegate {
  private let receive: @MainActor (PhoneMessage, Double?) -> Void
  /// The last hand-over to the store; the delegate calls in on its own queue.
  private let lock = NSLock()
  private var delivered: Task<Void, Never>?

  init(receive: @escaping @MainActor (PhoneMessage, Double?) -> Void) {
    self.receive = receive
    super.init()
  }

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// For a background wake (`.backgroundTask(.watchConnectivity)`): waits until
  /// the session is active and has handed over what it held, at most ten
  /// seconds. `FoundryWatchApp.init` activated it; doing so again could hand the
  /// same context over twice.
  func drain() async {
    guard WCSession.isSupported() else { return }
    for _ in 0..<100 {
      let session = WCSession.default
      if session.activationState == .activated, !session.hasContentPending { break }
      guard (try? await Task.sleep(for: .milliseconds(100))) != nil else { return }
    }
    await lock.withLock { delivered }?.value
  }

  private func deliver(_ context: [String: Any]) {
    guard !context.isEmpty else { return }
    let message = PhoneContext.read(context)
    let sentAt = PhoneContext.sentAt(context)
    let task = Task { @MainActor in self.receive(message, sentAt) }
    lock.withLock { delivered = task }
  }

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if let error { NSLog("[watch] activation failed: \(error.localizedDescription)") }
    // A context that arrived while the app was closed.
    if state == .activated { deliver(session.receivedApplicationContext) }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    deliver(applicationContext)
  }
}
