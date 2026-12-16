import Foundation

/// A set made on the watch that the server has not shown back yet: waiting in
/// the outbox (offline, choice 5A), or taken but not yet in a fresh
/// `GET /watch/v1/session`. It counts as done on the watch either way.
public struct LocalSet: Codable, Equatable, Sendable {
  public let key: String
  public let sessionId: String
  public let exerciseId: String
  public let weight: Double
  public let reps: Double
  public let plannedReps: Double?
  public let unit: WeightUnit
  /// Still in the outbox: shown as "Wacht op verbinding".
  public var waiting: Bool

  public init(key: String, sessionId: String, exerciseId: String, weight: Double, reps: Double, unit: WeightUnit, waiting: Bool, plannedReps: Double? = nil) {
    self.key = key
    self.sessionId = sessionId
    self.exerciseId = exerciseId
    self.weight = weight
    self.reps = reps
    self.unit = unit
    self.waiting = waiting
    self.plannedReps = plannedReps
  }

  /// The `set.log` change for this set (`docs/contracts/watch-api.md`).
  public static func change(
    key: String = UUID().uuidString.lowercased(), sessionId: String, exerciseId: String, weight: Double, reps: Double,
    unit: WeightUnit, loggedAt: Date, plannedReps: Double? = nil
  ) -> Change {
    var fields: [String: JSONValue] = [
      "sessionId": .string(sessionId),
      "exerciseId": .string(exerciseId),
      "weight": .number(weight),
      "reps": .number(reps),
      "unit": .string(unit.rawValue),
      "loggedAt": .number((loggedAt.timeIntervalSince1970 * 1000).rounded()),
    ]
    if let plannedReps, plannedReps > 0 { fields["plannedReps"] = .number(plannedReps) }
    return Change(key: key, kind: "set.log", fields: fields)
  }

  /// Reads a queued `set.log` back, or nil for any other change.
  public static func from(_ change: Change) -> LocalSet? {
    guard change.kind == "set.log",
      let sessionId = change.fields["sessionId"]?.string,
      let exerciseId = change.fields["exerciseId"]?.string,
      case .number(let weight)? = change.fields["weight"],
      case .number(let reps)? = change.fields["reps"],
      let unit = change.fields["unit"]?.string.flatMap(WeightUnit.init(wire:))
    else { return nil }
    let plannedReps: Double?
    if case .number(let target)? = change.fields["plannedReps"] { plannedReps = target } else { plannedReps = nil }
    return LocalSet(
      key: change.key, sessionId: sessionId, exerciseId: exerciseId, weight: weight, reps: reps, unit: unit,
      waiting: true, plannedReps: plannedReps)
  }
}

/// The "Next set (Now)" screen's content.
public struct NextSet: Equatable, Sendable {
  public enum Dot: Equatable, Sendable {
    case done
    /// Done on the watch, still waiting to go out.
    case waiting
    case current
    case open
  }

  public let exerciseId: String
  public let exercise: String
  /// 1-based.
  public let setIndex: Int
  public let setCount: Int
  public let weight: Double?
  public let reps: Double?
  public let plannedReps: Double?
  public let unit: WeightUnit
  public let step: Double
  public let bodyweight: Bool
  public let dots: [Dot]
  /// No plan for this exercise: "Vorige keer: 8 · 7 · 6".
  public let lastTime: [WatchSession.Load]?
}

public enum Training {
  /// The sets of one exercise done so far: logged on the server, plus the
  /// watch's own that the server has not shown back.
  public static func done(_ exercise: WatchSession.Exercise, local: [LocalSet]) -> (count: Int, waiting: Int) {
    let mine = local.filter { $0.exerciseId == exercise.exerciseId }
    return (exercise.logged.count + mine.count, mine.filter(\.waiting).count)
  }

  /// Mirror remainingPlan in core. A free drop or failure never consumes a working slot.
  public static func remaining(_ exercise: WatchSession.Exercise, local: [LocalSet]) -> [WatchSession.Load] {
    var open = exercise.planned
    let working = exercise.logged.filter { $0.setType == nil || $0.setType == "working" }
    let mine = local.filter { $0.exerciseId == exercise.exerciseId }
    let logged = exercise.logged.filter { $0.setType != "warmup" }
    let targets = (logged.compactMap(\.plannedReps) + mine.compactMap(\.plannedReps)).filter { $0 > 0 }
    if targets.isEmpty { return Array(open.dropFirst(working.count + mine.count)) }
    var unmatched = 0
    for target in targets {
      if let index = open.firstIndex(where: { $0.reps == target }) {
        open.remove(at: index)
      } else {
        unmatched += 1
      }
    }
    return Array(open.dropFirst(unmatched))
  }

  /// The set to do next: on the chosen exercise if there is one, otherwise
  /// the first open planned set across the exercises in order. Nil when every
  /// planned set is done and nothing is chosen.
  public static func next(_ session: WatchSession, local: [LocalSet], chosen: String? = nil) -> NextSet? {
    let mine = local.filter { $0.sessionId == session.id }
    if let chosen, let exercise = session.exercises.first(where: { $0.exerciseId == chosen }) {
      return next(in: exercise, local: mine)
    }
    for exercise in session.exercises where !remaining(exercise, local: mine).isEmpty {
      return next(in: exercise, local: mine)
    }
    return nil
  }

  static func next(in exercise: WatchSession.Exercise, local: [LocalSet]) -> NextSet {
    let mine = local.filter { $0.exerciseId == exercise.exerciseId }
    let doneCount = exercise.logged.count + mine.count
    let open = remaining(exercise, local: mine)
    let load = open.first ?? suggestion(exercise, mine: mine, index: doneCount)
    let setCount = doneCount + max(open.count, 1)
    var dots: [NextSet.Dot] = []
    for index in 0..<setCount {
      if index < exercise.logged.count {
        dots.append(.done)
      } else if index < doneCount {
        dots.append(mine[index - exercise.logged.count].waiting ? .waiting : .done)
      } else {
        dots.append(index == doneCount ? .current : .open)
      }
    }
    return NextSet(
      exerciseId: exercise.exerciseId, exercise: exercise.name, setIndex: doneCount + 1, setCount: setCount,
      weight: load?.weight, reps: load?.reps, plannedReps: open.first?.reps, unit: exercise.unit, step: exercise.step,
      bodyweight: exercise.bodyweight, dots: dots,
      lastTime: exercise.planned.isEmpty && !exercise.lastTime.isEmpty ? exercise.lastTime : nil)
  }

  /// With no open plan, use the last set done now,
  /// else the same set last time.
  static func suggestion(_ exercise: WatchSession.Exercise, mine: [LocalSet], index: Int) -> WatchSession.Load? {
    if let last = mine.last { return .init(weight: last.weight, reps: last.reps) }
    if let last = exercise.logged.last { return .init(weight: last.weight, reps: last.reps) }
    if !exercise.lastTime.isEmpty { return exercise.lastTime[min(index, exercise.lastTime.count - 1)] }
    return exercise.planned.last
  }

  /// One row of "All exercises".
  public struct Row: Equatable, Sendable {
    public enum State: Equatable, Sendable {
      case done
      case open
      case current
    }

    public let exerciseId: String
    public let name: String
    public let done: Int
    public let planned: Int
    public let state: State
    /// The load of the last set done, else the next planned one.
    public let load: WatchSession.Load?
    public let unit: WeightUnit
  }

  public static func rows(_ session: WatchSession, local: [LocalSet], current: String?) -> [Row] {
    let mine = local.filter { $0.sessionId == session.id }
    return session.exercises.map { exercise in
      let count = done(exercise, local: mine).count
      let state: Row.State =
        exercise.exerciseId == current ? .current : (exercise.planned.count > 0 && remaining(exercise, local: mine).isEmpty) ? .done : .open
      let ownLast = mine.last { $0.exerciseId == exercise.exerciseId }
      let load =
        ownLast.map { WatchSession.Load(weight: $0.weight, reps: $0.reps) }
        ?? exercise.logged.last.map { WatchSession.Load(weight: $0.weight, reps: $0.reps) }
        ?? exercise.planned.first
      return Row(
        exerciseId: exercise.exerciseId, name: exercise.name, done: count, planned: exercise.planned.count,
        state: state, load: load, unit: exercise.unit)
    }
  }

  /// The finish confirmation's numbers (choice 6A).
  public struct Summary: Equatable, Sendable {
    public let sets: Int
    /// In kg: lb sets are converted.
    public let volumeKg: Double
    /// Planned sets not done.
    public let openPlanned: Int
    /// Sets still in the outbox: finishing waits for them.
    public let waiting: Int
  }

  public static func summary(_ session: WatchSession, local: [LocalSet]) -> Summary {
    let mine = local.filter { $0.sessionId == session.id }
    var sets = 0
    var volume = 0.0
    var open = 0
    for exercise in session.exercises {
      let own = mine.filter { $0.exerciseId == exercise.exerciseId }
      sets += exercise.logged.count + own.count
      for set in exercise.logged { volume += kg(set.weight, exercise.unit) * set.reps }
      for set in own { volume += kg(set.weight, set.unit) * set.reps }
      open += remaining(exercise, local: own).count
    }
    return Summary(sets: sets, volumeKg: volume, openPlanned: open, waiting: mine.filter(\.waiting).count)
  }

  static func kg(_ weight: Double, _ unit: WeightUnit) -> Double {
    unit == .kg ? weight : weight / LoadFormat.poundsPerKg
  }
}

/// The Digital Crown's steps on the adjust screen.
public enum Crown {
  /// `value` moved by `steps` increments, on the increment's grid, never
  /// below zero.
  public static func step(_ value: Double, by increment: Double, steps: Int) -> Double {
    let size = increment > 0 ? increment : 1
    let snapped = (value / size).rounded() * size
    return max(0, (snapped + Double(steps) * size) * 1000).rounded() / 1000
  }
}

/// The rest between sets: a countdown from the session's default rest, then
/// "Rust voorbij" counting up.
public struct Rest: Codable, Equatable, Sendable {
  public let startedAt: Date
  public private(set) var seconds: Int

  public init(startedAt: Date, seconds: Int) {
    self.startedAt = startedAt
    self.seconds = max(0, seconds)
  }

  public var endsAt: Date { startedAt.addingTimeInterval(TimeInterval(seconds)) }

  /// Seconds left, rounded up; 0 once over.
  public func remaining(at now: Date) -> Int {
    max(0, Int(endsAt.timeIntervalSince(now).rounded(.up)))
  }

  public func isOver(at now: Date) -> Bool { now >= endsAt }

  /// Seconds since the rest ended, for "Rust voorbij · 0:22".
  public func overBy(at now: Date) -> Int {
    max(0, Int(now.timeIntervalSince(endsAt).rounded(.down)))
  }

  /// The ring's share still to go, 1 → 0.
  public func fraction(at now: Date) -> Double {
    guard seconds > 0 else { return 0 }
    return min(1, max(0, endsAt.timeIntervalSince(now) / TimeInterval(seconds)))
  }

  /// "+30 s".
  public mutating func extend(by extra: Int = 30) { seconds += extra }

  /// "m:ss".
  public static func clock(_ seconds: Int) -> String {
    String(format: "%d:%02d", seconds / 60, seconds % 60)
  }
}
