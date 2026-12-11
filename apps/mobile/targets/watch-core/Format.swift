import Foundation

/// Numbers as the phone writes them: at most one decimal, the locale's
/// separator ("82,5 kg" in Dutch). The watch uses its own locale for words
/// and numbers alike, so the two never disagree on one screen.
public enum LoadFormat {
  public static let poundsPerKg = 2.20462262

  public static func number(_ value: Double, locale: Locale, grouping: Bool = false) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = grouping
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = 1
    return formatter.string(from: NSNumber(value: value)) ?? String(value)
  }

  /// "82,5 kg": a weight already in `unit`.
  public static func load(_ weight: Double, unit: WeightUnit, locale: Locale) -> String {
    "\(number(weight, locale: locale)) \(unit.symbol)"
  }

  /// "80 kg × 8", "8" (no load), "+10 kg × 8" (bodyweight with extra load).
  public static func line(weight: Double?, reps: Double?, unit: WeightUnit, bodyweight: Bool = false, locale: Locale)
    -> String
  {
    let load = weight.flatMap { $0 > 0 ? (bodyweight ? "+" : "") + self.load($0, unit: unit, locale: locale) : nil }
    let count = reps.map { number($0, locale: locale) }
    switch (load, count) {
    case let (load?, count?): return "\(load) × \(count)"
    case let (load?, nil): return load
    case let (nil, count?): return count
    case (nil, nil): return ""
    }
  }

  /// "1.840": a whole number, grouped.
  public static func whole(_ value: Double, locale: Locale) -> String {
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = true
    formatter.maximumFractionDigits = 0
    return formatter.string(from: NSNumber(value: value.rounded())) ?? String(Int(value))
  }

  /// "5.320 kg": a session's volume, grouped.
  public static func volume(kg: Double, locale: Locale) -> String {
    "\(whole(kg, locale: locale)) kg"
  }

  /// "8,2 km".
  public static func distance(meters: Double, locale: Locale) -> String {
    "\(number(meters / 1000, locale: locale, grouping: true)) km"
  }

  /// "8 · 7 · 6": last time's reps.
  public static func repsList(_ sets: [WatchSession.Load], locale: Locale) -> String {
    sets.map { number($0.reps, locale: locale) }.joined(separator: " · ")
  }
}
