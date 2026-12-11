import Foundation

/// What the iPhone gave this watch (APP-1178): the WatchConnectivity
/// application context `{ deviceKey, siteUrl, units, defaultRestSeconds, locale }`,
/// plus the Profiel › Apple Watch settings `modules` and `restTap` (APP-1180),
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
  /// Profiel › Apple Watch's switches "Op de watch" (APP-1180); both when absent.
  public let modules: [WatchModule]
  /// "Tik bij einde rust" (APP-1180); on when absent.
  public let restTap: Bool

  public init(
    deviceKey: String, siteUrl: String, units: WeightUnit, defaultRestSeconds: Int, locale: String,
    modules: [WatchModule] = WatchModule.allCases, restTap: Bool = true
  ) {
    self.deviceKey = deviceKey
    self.siteUrl = siteUrl
    self.units = units
    self.defaultRestSeconds = defaultRestSeconds
    self.locale = locale
    self.modules = modules
    self.restTap = restTap
  }

  enum CodingKeys: String, CodingKey {
    case deviceKey, siteUrl, units, defaultRestSeconds, locale, modules, restTap
  }

  /// A pairing kept by an earlier build has no `modules` or `restTap`.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    deviceKey = try c.decode(String.self, forKey: .deviceKey)
    siteUrl = try c.decode(String.self, forKey: .siteUrl)
    units = try c.decode(WeightUnit.self, forKey: .units)
    defaultRestSeconds = try c.decode(Int.self, forKey: .defaultRestSeconds)
    locale = try c.decode(String.self, forKey: .locale)
    modules = (try? c.decodeIfPresent([WatchModule].self, forKey: .modules)) ?? WatchModule.allCases
    restTap = (try? c.decodeIfPresent(Bool.self, forKey: .restTap)) ?? true
  }
}

/// The API says `lbs` (`docs/contracts/watch-api.md`); the phone's handoff
/// said `lb` in the spike. Both read as pounds.
public enum WeightUnit: String, Codable, Sendable {
  case kg
  case lb = "lbs"

  public init?(wire: String) {
    switch wire {
    case "kg": self = .kg
    case "lb", "lbs": self = .lb
    default: return nil
    }
  }

  public init(from decoder: Decoder) throws {
    let wire = try decoder.singleValueContainer().decode(String.self)
    guard let unit = WeightUnit(wire: wire) else {
      throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "unit \(wire)"))
    }
    self = unit
  }

  /// What the screen shows: "kg", "lb".
  public var symbol: String { self == .kg ? "kg" : "lb" }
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
    let units = (context["units"] as? String).flatMap(WeightUnit.init(wire:)) ?? .kg
    let rest = (context["defaultRestSeconds"] as? NSNumber)?.intValue ?? 90
    let locale = (context["locale"] as? String) ?? "en"
    let modules =
      (context["modules"] as? [String]).map { $0.compactMap(WatchModule.init(rawValue:)) } ?? WatchModule.allCases
    let restTap = (context["restTap"] as? Bool) ?? true
    return .paired(
      Pairing(
        deviceKey: key, siteUrl: origin, units: units, defaultRestSeconds: max(0, rest),
        locale: locale, modules: modules, restTap: restTap))
  }

  /// When the phone sent this context, in seconds since 1970: the same pairing sent
  /// again says that something changed there (APP-1183).
  public static func sentAt(_ context: [String: Any]) -> Double? {
    (context["sentAt"] as? NSNumber)?.doubleValue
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
