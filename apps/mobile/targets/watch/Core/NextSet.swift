import Foundation

/// The active Strength Session as the watch reads it. The shape follows the
/// planned `GET /watch/v1/session` (exercises with Planned Sets and logged
/// Sets); APP-1179 settles the real contract, and the spike reads it from
/// `SessionFixture` until then.
public struct WatchSession: Codable, Equatable, Sendable {
  public let name: String
  public let exercises: [Exercise]

  public struct Exercise: Codable, Equatable, Sendable {
    public let name: String
    public let sets: [PlannedSet]
  }

  public struct PlannedSet: Codable, Equatable, Sendable {
    public let kg: Double?
    public let reps: Int?
    public let done: Bool
  }
}

/// The "Next set (Now)" screen's content: the first open set of the session.
public struct NextSet: Equatable, Sendable {
  public enum Dot: Equatable, Sendable {
    case done
    case current
    case open
  }

  public let exercise: String
  /// 1-based.
  public let setIndex: Int
  public let setCount: Int
  public let kg: Double?
  public let reps: Int?
  public let dots: [Dot]

  /// The first open set across the exercises, in order; nil when every set is done.
  public static func of(_ session: WatchSession) -> NextSet? {
    for exercise in session.exercises {
      guard let open = exercise.sets.firstIndex(where: { !$0.done }) else { continue }
      let set = exercise.sets[open]
      return NextSet(
        exercise: exercise.name,
        setIndex: open + 1,
        setCount: exercise.sets.count,
        kg: set.kg,
        reps: set.reps,
        dots: exercise.sets.enumerated().map { index, set in
          set.done ? .done : index == open ? .current : .open
        })
    }
    return nil
  }
}

/// Formats loads as the phone does: the person's unit, at most one decimal,
/// the locale's decimal separator ("82,5 kg" in Dutch).
public enum LoadFormat {
  static let poundsPerKg = 2.20462262

  public static func load(kg: Double, unit: WeightUnit, locale: Locale) -> String {
    let value = unit == .kg ? kg : kg * poundsPerKg
    let formatter = NumberFormatter()
    formatter.locale = locale
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    formatter.minimumFractionDigits = 0
    formatter.maximumFractionDigits = 1
    let number = formatter.string(from: NSNumber(value: value)) ?? String(value)
    return "\(number) \(unit == .kg ? "kg" : "lb")"
  }

  /// "80 kg × 8", "80 kg", "8": what the big line shows.
  public static func line(kg: Double?, reps: Int?, unit: WeightUnit, locale: Locale) -> String {
    let load = kg.flatMap { $0 > 0 ? self.load(kg: $0, unit: unit, locale: locale) : nil }
    switch (load, reps) {
    case let (load?, reps?): return "\(load) × \(reps)"
    case let (load?, nil): return load
    case let (nil, reps?): return "\(reps)"
    case (nil, nil): return ""
    }
  }
}
