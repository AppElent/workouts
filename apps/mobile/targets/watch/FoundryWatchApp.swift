import SwiftUI
import WatchKit

/// Foundry on the Apple Watch (APP-1178, the spike of the Foundry Watch epic
/// APP-1103): receives the device key from the iPhone, keeps it in the
/// Keychain, and draws the active session's next set.
@main
struct FoundryWatchApp: App {
  @StateObject private var store: WatchStore
  @Environment(\.scenePhase) private var scenePhase
  private let link: PhoneLink

  init() {
    let store = WatchStore()
    _store = StateObject(wrappedValue: store)
    link = PhoneLink { [weak store] message, sentAt in store?.receive(message, sentAt: sentAt) }
    link.activate()
    #if DEBUG
      // Simulator only: `simctl launch … -FoundryWatchContext '<base64 json>'`
      // hands the watch a context as the phone would. Compiled out of Release,
      // so no store build takes a key this way. Base64 of the JSON: the
      // argument domain would read raw JSON as a plist.
      if let encoded = UserDefaults.standard.string(forKey: "FoundryWatchContext"),
        let json = Data(base64Encoded: encoded),
        let context = try? JSONSerialization.jsonObject(with: json) as? [String: Any]
      {
        store.receive(PhoneContext.read(context))
      }
    #endif
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(store)
        .preferredColorScheme(.dark)
    }
    .onChange(of: scenePhase) { _, phase in
      if phase == .background { HourlyRefresh.schedule(.woken) }
    }
    // The phone says that something changed, or unpairs, while this app is
    // closed: fetch, so the complications follow (APP-1183).
    .backgroundTask(.watchConnectivity) {
      // Also for a watch whose app was never opened: nothing else asked yet.
      await HourlyRefresh.schedule(.woken)
      await link.drain()
      await store.settle()
    }
    .backgroundTask(.appRefresh(HourlyRefresh.id)) {
      await HourlyRefresh.schedule(.ran)
      await store.refresh()
      await store.settle()
    }
  }
}

/// "Complications refresh … hourly": the app fetches, the complications only
/// read. watchOS decides when it really runs, often later than asked, so this
/// asks `Glance.fetchEvery` ahead instead of a whole hour. It wakes only an app
/// with a complication on the active face.
@MainActor
enum HourlyRefresh {
  nonisolated static let id = "hourly"
  /// The date watchOS was last asked for, kept across launches. It is about this
  /// app and not about the pairing, so it stays when the pairing goes.
  private static let askedKey = "backgroundRefreshAskedFor"

  static func schedule(_ cause: Glance.FetchCause) {
    let defaults = UserDefaults.standard
    let asked = defaults.object(forKey: askedKey) as? Date
    guard let next = Glance.nextFetch(asked: asked, cause: cause, now: Date()) else { return }
    defaults.set(next, forKey: askedKey)
    WKApplication.shared().scheduleBackgroundRefresh(withPreferredDate: next, userInfo: id as NSString) { error in
      guard let error else { return }
      NSLog("[watch] no background refresh: \(error.localizedDescription)")
      // Nothing is pending: the next wake asks again, unless a later ask did.
      Task { @MainActor in
        if defaults.object(forKey: askedKey) as? Date == next { defaults.removeObject(forKey: askedKey) }
      }
    }
  }
}
