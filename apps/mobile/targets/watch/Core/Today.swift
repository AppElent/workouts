import Foundation

/// What the Vandaag module draws from `GET /watch/v1/home`
/// (`designs/watch/watch_final.md` › Vandaag).
public enum Today {
  /// One Nutrition Goal against today's diary, in whole kcal or grams.
  public enum Progress: Equatable, Sendable {
    case left(Double)
    /// At or past a minimum.
    case reached
    /// Past a maximum.
    case over(Double)
  }

  /// A maximum runs to zero and then over; a minimum is reached.
  public static func progress(_ goal: WatchHome.Goal) -> Progress {
    if goal.left > 0 { return .left(goal.left) }
    if goal.isMinimum { return .reached }
    return goal.left < 0 ? .over(-goal.left) : .left(0)
  }

  /// Protein reads as reached at or over its goal, whichever way the goal points.
  public static func protein(_ goal: WatchHome.Goal) -> Progress {
    goal.left > 0 ? .left(goal.left) : .reached
  }

  /// How much of the ring is filled: what was eaten.
  public static func fraction(_ goal: WatchHome.Goal) -> Double {
    guard goal.goal > 0 else { return 0 }
    return min(1, max(0, goal.eaten / goal.goal))
  }

  public enum StartRow: Equatable, Sendable {
    /// A session runs: the row leads back to it.
    case running(WatchSession)
    case done(WatchHome.DoneRoutine)
    case start(RoutineList.Routine)
    case empty
  }

  /// A running session, else the routine done today, else the one not done
  /// longest. A copy from another day cannot say what was done today.
  public static func startRow(_ home: WatchHome?, session: WatchSession?, stale: Bool) -> StartRow {
    if let session { return .running(session) }
    if !stale, let done = home?.doneRoutine { return .done(done) }
    if let next = home?.nextRoutine { return .start(next) }
    return .empty
  }

  /// The day an offline copy is about, when that is no longer today.
  public static func staleDay(_ home: WatchHome?, now: Date, calendar: Calendar) -> Date? {
    guard let text = home?.nutrition?.date else { return nil }
    let parts = text.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    var gregorian = Calendar(identifier: .gregorian)
    gregorian.timeZone = calendar.timeZone
    guard let day = gregorian.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
      !gregorian.isDate(day, inSameDayAs: now)
    else { return nil }
    return day
  }
}
