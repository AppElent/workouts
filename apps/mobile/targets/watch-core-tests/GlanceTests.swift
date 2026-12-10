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

  func testWhenThePhoneSentItsContext() {
    XCTAssertEqual(PhoneContext.sentAt(["sentAt": 1_765_100_000.5]), 1_765_100_000.5)
    XCTAssertNil(PhoneContext.sentAt([:]))
  }
}
