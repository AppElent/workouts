import Foundation
import XCTest

@testable import FoundryWatchCore

/// The complications (APP-1183): what they draw from the watch app's copy, when
/// that copy is out of date, and where a tap leads.
final class GlanceTests: XCTestCase {
  private let energy = WatchHome.Goal(goal: 2300, eaten: 460, left: 1840)
  private let protein = WatchHome.Goal(goal: 160, direction: "min", eaten: 48, left: 112)
  private var calendar: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Amsterdam")!
    return calendar
  }

  private func at(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

  func testDay() {
    let now = at("2026-12-10T12:00:00Z")
    let home = { (nutrition: WatchHome.Nutrition?) in
      Glance.day(WatchHome(nutrition: nutrition), now: now, calendar: self.calendar)
    }
    XCTAssertEqual(Glance.day(nil, now: now, calendar: calendar), .waiting)
    XCTAssertEqual(home(nil), .waiting)
    XCTAssertEqual(home(.init(date: "2026-12-10")), .noGoals)
    XCTAssertEqual(
      home(.init(date: "2026-12-10", energy: energy, protein: protein)),
      .goals(energy: energy, protein: protein, stale: nil))
    XCTAssertEqual(
      home(.init(date: "2026-12-09", protein: protein)),
      .goals(energy: nil, protein: protein, stale: at("2026-12-08T23:00:00Z")))
  }

  func testTheNextMidnightEntryTurnsTheSameCopyStale() {
    let now = at("2026-12-10T12:00:00Z")
    let home = WatchHome(nutrition: .init(date: "2026-12-10", energy: energy))
    let moments = Glance.moments(from: now, calendar: calendar)
    XCTAssertEqual(moments, [now, at("2026-12-10T23:00:00Z")])
    guard case let .goals(_, _, stale) = Glance.day(home, now: moments[1], calendar: calendar) else { return XCTFail() }
    XCTAssertEqual(stale, at("2026-12-09T23:00:00Z"))
    XCTAssertEqual(Glance.reload(after: now).timeIntervalSince(now), 3600)
  }

  func testWeekIsOverAtTheNextMonday() {
    let week = WatchHome.Week(from: "2026-12-07", sessions: 3)
    let glance = { (iso: String) in
      Glance.week(WatchHome(week: week), now: self.at(iso), calendar: self.calendar)
    }
    XCTAssertEqual(glance("2026-12-06T23:00:00Z"), .week(week, current: true))
    XCTAssertEqual(glance("2026-12-13T22:59:59Z"), .week(week, current: true))
    XCTAssertEqual(glance("2026-12-13T23:00:00Z"), .week(week, current: false))
    XCTAssertEqual(Glance.week(nil, now: at("2026-12-10T12:00:00Z"), calendar: calendar), .waiting)
    let older = WatchHome.Week(sessions: 1)
    XCTAssertEqual(
      Glance.week(WatchHome(week: older), now: at("2026-12-10T12:00:00Z"), calendar: calendar),
      .week(older, current: true))
  }

  func testDistance() {
    XCTAssertEqual(LoadFormat.distance(meters: 8200, locale: Locale(identifier: "nl_NL")), "8,2 km")
    XCTAssertEqual(LoadFormat.distance(meters: 10000, locale: Locale(identifier: "en_US")), "10 km")
  }

  func testLinks() {
    for link in WatchLink.allCases { XCTAssertEqual(WatchLink(url: link.url), link) }
    XCTAssertNil(WatchLink(url: URL(string: "foundry-watch://other")!))
    XCTAssertNil(WatchLink(url: URL(string: "https://start")!))
  }

  func testWhereALinkOpens() {
    let all = WatchModule.allCases
    XCTAssertEqual(Shell.path(for: .start, hasSession: true, modules: all), [.training])
    XCTAssertEqual(Shell.path(for: .start, hasSession: false, modules: all), [])
    XCTAssertEqual(Shell.path(for: .start, hasSession: true, modules: [.today]), [])
    XCTAssertEqual(Shell.path(for: .today, hasSession: true, modules: all), [.today])
    XCTAssertEqual(Shell.path(for: .today, hasSession: false, modules: [.training]), [])
  }

  func testOneAppGroupPerVariant() {
    XCTAssertEqual(AppGroup.identifier(bundle: "com.appelent.foundry.dev.watchkitapp"), "group.com.appelent.foundry.dev")
    XCTAssertEqual(AppGroup.identifier(bundle: "com.appelent.foundry.watchkitapp.widgets"), "group.com.appelent.foundry")
    XCTAssertNil(AppGroup.identifier(bundle: "com.appelent.foundry"))
  }

  func testHomeCopyRoundTrip() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let copy = HomeCopy(directory: directory)
    XCTAssertNil(copy.read())
    let home = WatchHome(nutrition: .init(date: "2026-12-10", energy: energy), week: .init(sessions: 3))
    try copy.write(JSONEncoder().encode(home))
    XCTAssertEqual(copy.read(), home)
    copy.remove()
    XCTAssertNil(copy.read())
  }

  func testAnUpgradeKeepsTheLastNumbersWithoutAConnection() throws {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let old = HomeCopy(directory: base.appendingPathComponent("app"))
    let shared = HomeCopy(directory: base.appendingPathComponent("group"))
    XCTAssertFalse(shared.adopt(old))
    let home = WatchHome(nutrition: .init(date: "2026-12-10", energy: energy), week: .init(sessions: 3))
    try old.write(JSONEncoder().encode(home))
    XCTAssertTrue(shared.adopt(old))
    XCTAssertEqual(shared.read(), home)
    XCTAssertNil(old.read())
    // A copy already shared is the newer one.
    try old.write(JSONEncoder().encode(WatchHome(week: .init(sessions: 1))))
    XCTAssertFalse(shared.adopt(old))
    XCTAssertEqual(shared.read(), home)
    XCTAssertNil(old.read())
  }

  func testAnUpgradeThatCannotWriteKeepsTheOldCopy() throws {
    let base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let old = HomeCopy(directory: base.appendingPathComponent("app"))
    let home = WatchHome(week: .init(sessions: 3))
    try old.write(JSONEncoder().encode(home))
    // A file where the shared folder should be.
    let blocked = base.appendingPathComponent("group")
    try Data().write(to: blocked)
    XCTAssertFalse(HomeCopy(directory: blocked).adopt(old))
    XCTAssertEqual(old.read(), home)
  }

  func testStartFollowsTheServerNotTheCopy() {
    let all = WatchModule.allCases
    let corrected = { (path: [WatchModule], opened: [WatchModule], hasSession: Bool) in
      Shell.corrected(path, opened: opened, hasSession: hasSession, modules: all)
    }
    XCTAssertEqual(corrected([.training], [.training], false), [])
    XCTAssertEqual(corrected([], [], true), [.training])
    XCTAssertNil(corrected([.training], [.training], true))
    XCTAssertNil(corrected([], [], false))
    // The wearer moved on before the answer.
    XCTAssertNil(corrected([.today], [.training], false))
    XCTAssertNil(corrected([.today], [], true))
  }

  func testTheFetchLeavesRoomInsideTheHour() {
    XCTAssertLessThanOrEqual(Glance.fetchEvery * 2, 3600)
    XCTAssertGreaterThan(Glance.fetchEvery, 15 * 60)
  }

  /// The date asked for after each wake, `minutes` after the first.
  private func asks(_ causes: [(minutes: Double, cause: Glance.FetchCause)], asked: Date? = nil) -> [Double?] {
    let start = at("2026-12-10T12:00:00Z")
    var asked = asked
    return causes.map { step in
      let now = start.addingTimeInterval(step.minutes * 60)
      if let next = Glance.nextFetch(asked: asked, cause: step.cause, now: now) { asked = next }
      return asked.map { $0.timeIntervalSince(start) / 60 }
    }
  }

  func testWakesWithoutAFetchKeepTheFirstDate() {
    XCTAssertEqual(asks([(0, .woken), (10, .woken), (20, .woken), (30, .woken)]), [20, 20, 20, 20])
  }

  func testAFetchOrTheTaskItselfMovesTheDate() {
    XCTAssertEqual(asks([(0, .woken), (10, .fetched), (15, .woken)]), [20, 30, 30])
    XCTAssertEqual(asks([(0, .woken), (25, .ran), (30, .woken)]), [20, 45, 45])
    XCTAssertEqual(asks([(0, .fetched)]), [20])
  }

  func testALostDateDoesNotBlockNewOnes() {
    // Late, but it may still come.
    XCTAssertEqual(asks([(0, .woken), (39, .woken)]), [20, 20])
    // A reboot or an update may have dropped it: still inside the hour.
    XCTAssertEqual(asks([(0, .woken), (40, .woken), (50, .woken)]), [20, 60, 60])
    // The watch's clock was set back.
    XCTAssertEqual(asks([(0, .woken)], asked: at("2026-12-11T12:00:00Z")), [20])
  }

  /// watchOS drops a request that comes due while the app is in the foreground.
  func testLeavingTheAppReplacesADateThatPassedWhileItWasOpen() {
    XCTAssertEqual(asks([(0, .fetched), (25, .left), (30, .woken)]), [20, 45, 45])
    XCTAssertEqual(asks([(0, .fetched), (20, .left)]), [20, 40])
    // Still ahead: closing the app without new numbers does not push it back.
    XCTAssertEqual(asks([(0, .fetched), (10, .left), (19, .left)]), [20, 20, 20])
    XCTAssertEqual(asks([(0, .left)]), [20])
  }

  func testWhenThePhoneSentItsContext() {
    XCTAssertEqual(PhoneContext.sentAt(["sentAt": 1_765_100_000.5]), 1_765_100_000.5)
    XCTAssertNil(PhoneContext.sentAt([:]))
  }
}
