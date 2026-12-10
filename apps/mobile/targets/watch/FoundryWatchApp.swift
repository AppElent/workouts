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
      if phase == .background { HourlyRefresh.schedule() }
    }
    // The phone says that something changed, or unpairs, while this app is
    // closed: fetch, so the complications follow (APP-1183).
    .backgroundTask(.watchConnectivity) {
      // Also for a watch whose app was never opened: nothing else asked yet.
      await HourlyRefresh.schedule()
      await link.drain()
      await store.settle()
    }
    .backgroundTask(.appRefresh(HourlyRefresh.id)) {
      await HourlyRefresh.schedule()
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

  static func schedule() {
    WKApplication.shared().scheduleBackgroundRefresh(
      withPreferredDate: Date().addingTimeInterval(Glance.fetchEvery), userInfo: id as NSString
    ) { error in
      if let error { NSLog("[watch] no background refresh: \(error.localizedDescription)") }
    }
  }
}
