import SwiftUI

/// Foundry on the Apple Watch (APP-1178, the spike of the Foundry Watch epic
/// APP-1103): receives the device key from the iPhone, keeps it in the
/// Keychain, and draws the active session's next set.
@main
struct FoundryWatchApp: App {
  @StateObject private var store: WatchStore
  private let link: PhoneLink

  init() {
    let store = WatchStore()
    _store = StateObject(wrappedValue: store)
    link = PhoneLink { [weak store] message in store?.receive(message) }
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
  }
}
