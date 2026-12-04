import Foundation

/// What the iPhone gave this watch (APP-1178): the WatchConnectivity
/// application context `{ deviceKey, siteUrl, units, defaultRestSeconds, locale }`
/// from `designs/watch/watch_final.md`. The phone builds it in
/// `src/features/watch/watch-context.ts`; the keys here and there must match.
/// Kept whole in the watch's Keychain (`Shell/KeyStore.swift`).
public struct Pairing: Codable, Equatable, Sendable {
  public let deviceKey: String
  /// The `.convex.site` origin the watch API lives on (APP-1179).
  public let siteUrl: String
  public let units: WeightUnit
  public let defaultRestSeconds: Int
  public let locale: String

  public init(deviceKey: String, siteUrl: String, units: WeightUnit, defaultRestSeconds: Int, locale: String) {
    self.deviceKey = deviceKey
    self.siteUrl = siteUrl
    self.units = units
    self.defaultRestSeconds = defaultRestSeconds
    self.locale = locale
  }
}

public enum WeightUnit: String, Codable, Sendable {
  case kg
  case lb
}

/// One application context from the phone, read.
public enum PhoneMessage: Equatable, Sendable {
  case paired(Pairing)
  /// The phone ended the pairing: wipe the key.
  case unpaired
  /// Not a context this watch understands; keep what it has.
  case ignored(reason: String)
}

public enum PhoneContext {
  /// `fw_` and 64 lower-case hex: 256 random bits (`watchDevices`, APP-1179).
  static let keyPattern = #"^fw_[0-9a-f]{64}$"#

  /// Reads a context. Anything malformed is ignored rather than stored, so a
  /// bad phone build cannot leave the watch with a key it would send anyway.
  public static func read(_ context: [String: Any]) -> PhoneMessage {
    if context["unpaired"] as? Bool == true { return .unpaired }
    guard let key = context["deviceKey"] as? String,
      key.range(of: keyPattern, options: .regularExpression) != nil
    else { return .ignored(reason: "deviceKey") }
    guard let site = context["siteUrl"] as? String, let origin = httpsOrigin(site) else {
      return .ignored(reason: "siteUrl")
    }
    let units = (context["units"] as? String).flatMap(WeightUnit.init(rawValue:)) ?? .kg
    let rest = (context["defaultRestSeconds"] as? NSNumber)?.intValue ?? 90
    let locale = (context["locale"] as? String) ?? "en"
    return .paired(
      Pairing(
        deviceKey: key, siteUrl: origin, units: units, defaultRestSeconds: max(0, rest),
        locale: locale))
  }

  /// `https://host[:port]` with nothing after it, or nil.
  static func httpsOrigin(_ value: String) -> String? {
    guard let url = URLComponents(string: value), url.scheme == "https",
      let host = url.host, !host.isEmpty,
      url.path.isEmpty || url.path == "/", url.query == nil, url.fragment == nil,
      url.user == nil
    else { return nil }
    return url.port.map { "https://\(host):\($0)" } ?? "https://\(host)"
  }
}
