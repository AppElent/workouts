import Foundation

/// What the complications draw from the home copy
/// (`designs/watch/watch_final.md` › Complications and Smart Stack).
public enum Glance {
  /// Over vandaag.
  public enum Day: Equatable, Sendable {
    /// No copy: not paired, or nothing answered yet.
    case waiting
    case noGoals
    /// At least one of the two goals. `stale` is the copy's day when that is
    /// no longer today.
    case goals(energy: WatchHome.Goal?, protein: WatchHome.Goal?, stale: Date?)
  }

  /// Deze week.
  public enum Week: Equatable, Sendable {
    case waiting
    /// `current` is false once the copy's week is over.
    case week(WatchHome.Week, current: Bool)
  }

  public static func day(_ home: WatchHome?, now: Date, calendar: Calendar) -> Day {
    guard let nutrition = home?.nutrition else { return .waiting }
    guard nutrition.energy != nil || nutrition.protein != nil else { return .noGoals }
    return .goals(
      energy: nutrition.energy, protein: nutrition.protein, stale: Today.staleDay(home, now: now, calendar: calendar))
  }

  public static func week(_ home: WatchHome?, now: Date, calendar: Calendar) -> Week {
    guard let week = home?.week else { return .waiting }
    // Without its Monday (an older copy) the week is taken as it comes.
    guard let monday = week.from.flatMap({ LocalDay.date($0, calendar: calendar) }),
      let next = calendar.date(byAdding: .day, value: 7, to: monday)
    else { return .week(week, current: true) }
    return .week(week, current: now >= monday && now < next)
  }

  /// Now, and the next midnight, when "today" and "this week" may be over
  /// without any new answer.
  public static func moments(from now: Date, calendar: Calendar) -> [Date] {
    guard let midnight = calendar.dateInterval(of: .day, for: now)?.end else { return [now] }
    return [now, midnight]
  }

  /// How far ahead the watch app asks for its next background fetch. watchOS
  /// may delay or skip a wake and promises no time, so this asks three times an
  /// hour: a late one, or one without a connection, can still leave another
  /// inside the hour the design asks for.
  public static let fetchEvery: TimeInterval = 20 * 60

  /// Why the watch app looks at its background fetch again.
  public enum FetchCause: Sendable {
    /// The phone woke the app.
    case woken
    /// The wearer left the app.
    case left
    /// A fetch succeeded: the complications are up to date.
    case fetched
    /// The background fetch asked for earlier runs now.
    case ran
  }

  /// When to ask watchOS for the next background fetch, or nil to leave the one
  /// asked for at `asked` alone. watchOS keeps one request, and a new one
  /// cancels it, so wakes that bring no new numbers must not push it back.
  /// watchOS drops a request that comes due while the app is in the foreground,
  /// so leaving the app asks again once the date has passed. After a wake, one a
  /// whole `fetchEvery` late may be lost (a reboot, an update). One further ahead
  /// than this ever asks means the clock was set back. Both are asked again.
  public static func nextFetch(asked: Date?, cause: FetchCause, now: Date) -> Date? {
    let next = now.addingTimeInterval(fetchEvery)
    guard let asked, asked <= next else { return next }
    switch cause {
    case .woken: return asked > now.addingTimeInterval(-fetchEvery) ? nil : next
    case .left: return asked > now ? nil : next
    case .fetched, .ran: return next
    }
  }

  /// When WidgetKit asks again, even when nothing told it to.
  public static func reload(after now: Date) -> Date {
    now.addingTimeInterval(3600)
  }
}

/// A `YYYY-MM-DD` day of the API, at midnight in the watch's time zone.
public enum LocalDay {
  public static func date(_ text: String, calendar: Calendar) -> Date? {
    let parts = text.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    var gregorian = Calendar(identifier: .gregorian)
    gregorian.timeZone = calendar.timeZone
    return gregorian.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }
}

/// Where a tap on a complication leads: its `widgetURL`, which watchOS hands to
/// the watch app.
public enum WatchLink: String, CaseIterable, Sendable {
  case today
  /// The running session, else the module list.
  case start

  static let scheme = "foundry-watch"

  public var url: URL { URL(string: "\(Self.scheme)://\(rawValue)")! }

  public init?(url: URL) {
    guard url.scheme == Self.scheme, let link = url.host.flatMap(WatchLink.init(rawValue:)) else { return nil }
    self = link
  }
}
