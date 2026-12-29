import Foundation
import XCTest

@testable import FoundryWatchCore

/// Vandaag (APP-1182): what is left of the goals, the start row, and a copy
/// from another day.
final class TodayTests: XCTestCase {
  private let push = RoutineList.Routine(id: "r1", name: "Push A", exerciseCount: 4, lastDoneAt: 1)
  private let legs = WatchHome.DoneRoutine(id: "r3", name: "Benen", minutes: 52)

  private func goal(_ target: Double, _ eaten: Double, _ direction: String? = "max") -> WatchHome.Goal {
    .init(goal: target, direction: direction, eaten: eaten, left: target - eaten)
  }

  func testEnergyLeftAndOver() {
    XCTAssertEqual(Today.progress(goal(2300, 460)), .left(1840))
    XCTAssertEqual(Today.progress(goal(2300, 2300)), .left(0))
    XCTAssertEqual(Today.progress(goal(2300, 2510)), .over(210))
    // A minimum is never too much.
    XCTAssertEqual(Today.progress(goal(2300, 2510, "min")), .reached)
  }

  func testProteinIsReachedAtOrOverItsGoal() {
    XCTAssertEqual(Today.protein(goal(160, 48, "min")), .left(112))
    XCTAssertEqual(Today.protein(goal(160, 160, "min")), .reached)
    XCTAssertEqual(Today.protein(goal(160, 170, "max")), .reached)
  }

  func testRingFillsWithWhatWasEaten() {
    XCTAssertEqual(Today.fraction(goal(2300, 460)), 0.2, accuracy: 0.001)
    XCTAssertEqual(Today.fraction(goal(2300, 2510)), 1)
    XCTAssertEqual(Today.fraction(goal(0, 10)), 0)
  }

  func testStartRow() {
    let session = WatchSession(id: "s", name: "Pull A", startedAt: 0, exercises: [])
    let home = WatchHome(nextRoutine: push, doneRoutine: legs)
    XCTAssertEqual(Today.startRow(home, session: session, stale: false), .running(session))
    XCTAssertEqual(Today.startRow(home, session: nil, stale: false), .done(legs))
    XCTAssertEqual(Today.startRow(home, session: nil, stale: true), .start(push))
    XCTAssertEqual(Today.startRow(WatchHome(nextRoutine: push), session: nil, stale: false), .start(push))
    XCTAssertEqual(Today.startRow(WatchHome(), session: nil, stale: false), .empty)
    XCTAssertEqual(Today.startRow(nil, session: nil, stale: false), .empty)
  }

  func testACopyFromAnotherDayIsStale() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Amsterdam")!
    // 00:30 on 10 December in Amsterdam, still the 9th in UTC.
    let now = ISO8601DateFormatter().date(from: "2026-12-09T23:30:00Z")!
    let home = { (date: String?) in WatchHome(nutrition: .init(date: date)) }
    XCTAssertNil(Today.staleDay(home("2026-12-10"), now: now, calendar: calendar))
    XCTAssertNotNil(Today.staleDay(home("2026-12-09"), now: now, calendar: calendar))
    XCTAssertNil(Today.staleDay(home(nil), now: now, calendar: calendar))
    XCTAssertNil(Today.staleDay(nil, now: now, calendar: calendar))
  }

  func testDecodesTheServersAnswerAndAnOlderOne() throws {
    let json = """
      {"version":1,"session":null,"nutrition":{"date":"2026-12-07",
      "energy":{"goal":2300,"direction":"max","eaten":460,"left":1840,"approximate":true,"incomplete":false},"protein":null},
      "week":{"from":"2026-12-07","sessions":2,"volumeKg":18240,"runs":1,"runMeters":8200,"rides":0,"rideMeters":0},
      "nextRoutine":{"id":"r1","name":"Push A","exerciseCount":4,"lastDoneAt":null,"doneToday":false},
      "doneRoutine":{"id":"r3","name":"Benen","minutes":null}}
      """
    let home = try JSONDecoder().decode(WatchHome.self, from: Data(json.utf8))
    XCTAssertEqual(home.week,
      .init(from: "2026-12-07", sessions: 2, volumeKg: 18240, runs: 1, runMeters: 8200, rides: 0, rideMeters: 0))
    XCTAssertEqual(home.nutrition?.energy?.leftMark, "~ ")
    XCTAssertEqual(home.doneRoutine?.name, "Benen")
    XCTAssertNil(home.doneRoutine?.minutes)

    let older = #"{"session":null,"nutrition":{"energy":{"goal":2300,"eaten":460,"left":1840},"protein":null},"nextRoutine":null}"#
    let old = try JSONDecoder().decode(WatchHome.self, from: Data(older.utf8))
    XCTAssertNil(old.week)
    XCTAssertEqual(old.nutrition?.energy?.leftMark, "")
  }

  func testDecodesTheRotationPositionOfTheNextRoutine() throws {
    let json = """
      {"version":1,"session":null,"nextRoutine":{"id":"r2","name":"Pull A","exerciseCount":5,
      "lastDoneAt":null,"doneToday":false,"rotation":{"position":2,"total":3}},"doneRoutine":null}
      """
    let home = try JSONDecoder().decode(WatchHome.self, from: Data(json.utf8))
    XCTAssertEqual(home.nextRoutine?.rotation, .init(position: 2, total: 3))
    let without = #"{"nextRoutine":{"id":"r2","name":"Pull A","exerciseCount":5,"lastDoneAt":null}}"#
    XCTAssertNil(try JSONDecoder().decode(WatchHome.self, from: Data(without.utf8)).nextRoutine?.rotation)
  }

  func testWholeNumbersAreGrouped() {
    XCTAssertEqual(LoadFormat.whole(1840, locale: Locale(identifier: "nl_NL")), "1.840")
    XCTAssertEqual(LoadFormat.whole(1840, locale: Locale(identifier: "en_US")), "1,840")
  }
}
