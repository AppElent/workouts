import Foundation

/// The active Strength Session as `GET /watch/v1/session` answers it
/// (`docs/contracts/watch-api.md`). Weights are in the exercise's `unit`.
public struct WatchSession: Codable, Equatable, Sendable {
  public let id: String
  public let name: String
  /// Milliseconds since 1970.
  public let startedAt: Double
  public let routineId: String?
  public let exercises: [Exercise]

  public init(id: String, name: String, startedAt: Double, routineId: String? = nil, exercises: [Exercise]) {
    self.id = id
    self.name = name
    self.startedAt = startedAt
    self.routineId = routineId
    self.exercises = exercises
  }

  enum CodingKeys: String, CodingKey {
    case id, name, startedAt, routineId, exercises
  }

  /// `name` is null for a session started empty.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    id = try c.decode(String.self, forKey: .id)
    name = (try? c.decodeIfPresent(String.self, forKey: .name)) ?? String(localized: "Training")
    startedAt = try c.decode(Double.self, forKey: .startedAt)
    routineId = try? c.decodeIfPresent(String.self, forKey: .routineId)
    exercises = try c.decode([Exercise].self, forKey: .exercises)
  }

  public struct Exercise: Codable, Equatable, Sendable {
    public let exerciseId: String
    public let name: String
    public let unit: WeightUnit
    /// The weight increment, in `unit`: one Crown step.
    public let step: Double
    /// `weight` is extra load ("kg extra").
    public let bodyweight: Bool
    /// What `reps` holds: `reps`, `seconds`, `meters`, …
    public let measure: String?
    public let planned: [Load]
    public let logged: [Logged]
    /// The working Sets of the last other session with this exercise.
    public let lastTime: [Load]

    public init(
      exerciseId: String, name: String, unit: WeightUnit = .kg, step: Double = 2.5, bodyweight: Bool = false,
      measure: String? = "reps", planned: [Load] = [], logged: [Logged] = [], lastTime: [Load] = []
    ) {
      self.exerciseId = exerciseId
      self.name = name
      self.unit = unit
      self.step = step
      self.bodyweight = bodyweight
      self.measure = measure
      self.planned = planned
      self.logged = logged
      self.lastTime = lastTime
    }

    enum CodingKeys: String, CodingKey {
      case exerciseId, name, unit, step, bodyweight, measure, planned, logged, lastTime
    }

    public init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      exerciseId = try c.decode(String.self, forKey: .exerciseId)
      name = try c.decode(String.self, forKey: .name)
      unit = (try? c.decode(WeightUnit.self, forKey: .unit)) ?? .kg
      let step = (try? c.decode(Double.self, forKey: .step)) ?? 0
      self.step = step > 0 ? step : (unit == .kg ? 2.5 : 5)
      bodyweight = (try? c.decode(Bool.self, forKey: .bodyweight)) ?? false
      measure = try? c.decode(String.self, forKey: .measure)
      planned = (try? c.decode([Load].self, forKey: .planned)) ?? []
      logged = (try? c.decode([Logged].self, forKey: .logged)) ?? []
      lastTime = (try? c.decode([Load].self, forKey: .lastTime)) ?? []
    }
  }

  public struct Load: Codable, Equatable, Sendable {
    public let weight: Double
    public let reps: Double

    public init(weight: Double, reps: Double) {
      self.weight = weight
      self.reps = reps
    }
  }

  public struct Logged: Codable, Equatable, Sendable {
    public let setId: String?
    public let setNumber: Int?
    public let weight: Double
    public let reps: Double
    public let setType: String?
    public let plannedReps: Double?

    public init(setId: String? = nil, setNumber: Int? = nil, weight: Double, reps: Double, setType: String? = "working", plannedReps: Double? = nil) {
      self.setId = setId
      self.setNumber = setNumber
      self.weight = weight
      self.reps = reps
      self.setType = setType
      self.plannedReps = plannedReps
    }
  }
}

/// `GET /watch/v1/routines`.
public struct RoutineList: Codable, Equatable, Sendable {
  public let routines: [Routine]
  public let recentExercises: [RecentExercise]

  public init(routines: [Routine], recentExercises: [RecentExercise]) {
    self.routines = routines
    self.recentExercises = recentExercises
  }

  public struct Routine: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let exerciseCount: Int
    public let lastDoneAt: Double?
    /// Home's next routine only: its place in the person's rotation (APP-2210).
    /// Nil without a rotation, and from an older server or copy.
    public let rotation: RotationPosition?

    public init(
      id: String, name: String, exerciseCount: Int, lastDoneAt: Double? = nil,
      rotation: RotationPosition? = nil
    ) {
      self.id = id
      self.name = name
      self.exerciseCount = exerciseCount
      self.lastDoneAt = lastDoneAt
      self.rotation = rotation
    }
  }

  /// "2 of 3": the next routine's position in the rotation, counted from one.
  public struct RotationPosition: Codable, Equatable, Sendable {
    public let position: Int
    public let total: Int

    public init(position: Int, total: Int) {
      self.position = position
      self.total = total
    }
  }

  public struct RecentExercise: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let name: String

    public init(id: String, name: String) {
      self.id = id
      self.name = name
    }
  }
}

/// `GET /watch/v1/home`: the module list's summaries and the Vandaag module.
/// What an older server or copy leaves out is nil.
public struct WatchHome: Codable, Equatable, Sendable {
  public let session: SessionSummary?
  public let nutrition: Nutrition?
  public let week: Week?
  /// The rotation's next routine, or without one the routine not done longest.
  public let nextRoutine: RoutineList.Routine?
  /// The routine of the last session finished today.
  public let doneRoutine: DoneRoutine?

  public init(
    session: SessionSummary? = nil, nutrition: Nutrition? = nil, week: Week? = nil,
    nextRoutine: RoutineList.Routine? = nil, doneRoutine: DoneRoutine? = nil
  ) {
    self.session = session
    self.nutrition = nutrition
    self.week = week
    self.nextRoutine = nextRoutine
    self.doneRoutine = doneRoutine
  }

  public struct SessionSummary: Codable, Equatable, Sendable {
    public let id: String
    public let name: String?
    public let startedAt: Double
    public let setsLogged: Int?
  }

  public struct Nutrition: Codable, Equatable, Sendable {
    /// The day these numbers are about, `YYYY-MM-DD`.
    public let date: String?
    public let energy: Goal?
    public let protein: Goal?

    public init(date: String? = nil, energy: Goal? = nil, protein: Goal? = nil) {
      self.date = date
      self.energy = energy
      self.protein = protein
    }
  }

  public struct Goal: Codable, Equatable, Sendable {
    public let goal: Double
    public let direction: String?
    public let eaten: Double
    /// Negative over the goal.
    public let left: Double
    /// Estimates are in the total: the phone's "~".
    public let approximate: Bool?
    /// A logged food lacks the figure: the phone's "≥".
    public let incomplete: Bool?

    public init(
      goal: Double, direction: String? = "max", eaten: Double, left: Double, approximate: Bool? = false,
      incomplete: Bool? = false
    ) {
      self.goal = goal
      self.direction = direction
      self.eaten = eaten
      self.left = left
      self.approximate = approximate
      self.incomplete = incomplete
    }

    public var isMinimum: Bool { direction == "min" }
    /// Before what was eaten.
    public var eatenMark: String { incomplete == true ? "≥ " : approximate == true ? "~ " : "" }
    /// Before what is left or over, which is only as exact as what was eaten.
    public var leftMark: String { incomplete == true || approximate == true ? "~ " : "" }
  }

  /// This week from Monday, as on the phone.
  public struct Week: Codable, Equatable, Sendable {
    /// Its Monday, `YYYY-MM-DD`.
    public let from: String?
    public let sessions: Int
    public let volumeKg: Double?
    public let runs: Int
    public let runMeters: Double?
    public let rides: Int
    public let rideMeters: Double?

    public init(
      from: String? = nil, sessions: Int, volumeKg: Double? = nil, runs: Int = 0, runMeters: Double? = nil,
      rides: Int = 0, rideMeters: Double? = nil
    ) {
      self.from = from
      self.sessions = sessions
      self.volumeKg = volumeKg
      self.runs = runs
      self.runMeters = runMeters
      self.rides = rides
      self.rideMeters = rideMeters
    }
  }

  public struct DoneRoutine: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
    public let minutes: Int?

    public init(id: String, name: String, minutes: Int? = nil) {
      self.id = id
      self.name = name
      self.minutes = minutes
    }
  }
}
