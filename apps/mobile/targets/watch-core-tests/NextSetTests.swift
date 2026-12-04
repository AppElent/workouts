import XCTest

@testable import FoundryWatchCore

final class NextSetTests: XCTestCase {
  func testTheFixtureShowsTheThirdBenchSet() throws {
    let next = try XCTUnwrap(NextSet.of(SessionFixture.session()))
    XCTAssertEqual(next.exercise, "Bench press")
    XCTAssertEqual(next.setIndex, 3)
    XCTAssertEqual(next.setCount, 4)
    XCTAssertEqual(next.kg, 80)
    XCTAssertEqual(next.reps, 8)
    XCTAssertEqual(next.dots, [.done, .done, .current, .open])
  }

  func testMovesToTheNextExerciseWhenOneIsDone() {
    let session = WatchSession(
      name: "Push A",
      exercises: [
        .init(name: "Bench press", sets: [.init(kg: 80, reps: 8, done: true)]),
        .init(name: "Dips", sets: [.init(kg: nil, reps: 12, done: false), .init(kg: nil, reps: 12, done: false)]),
      ])
    let next = NextSet.of(session)
    XCTAssertEqual(next?.exercise, "Dips")
    XCTAssertEqual(next?.setIndex, 1)
    XCTAssertEqual(next?.dots, [.current, .open])
  }

  func testNothingNextWhenEverySetIsDone() {
    let session = WatchSession(
      name: "Push A", exercises: [.init(name: "Bench press", sets: [.init(kg: 80, reps: 8, done: true)])])
    XCTAssertNil(NextSet.of(session))
  }

  func testLoadLineFollowsUnitAndLocale() {
    let nl = Locale(identifier: "nl_NL")
    let en = Locale(identifier: "en_US")
    XCTAssertEqual(LoadFormat.line(kg: 80, reps: 8, unit: .kg, locale: nl), "80 kg × 8")
    XCTAssertEqual(LoadFormat.line(kg: 82.5, reps: 8, unit: .kg, locale: nl), "82,5 kg × 8")
    XCTAssertEqual(LoadFormat.line(kg: 82.5, reps: 8, unit: .kg, locale: en), "82.5 kg × 8")
    XCTAssertEqual(LoadFormat.line(kg: 100, reps: 5, unit: .lb, locale: en), "220.5 lb × 5")
    XCTAssertEqual(LoadFormat.line(kg: nil, reps: 12, unit: .kg, locale: en), "12")
    XCTAssertEqual(LoadFormat.line(kg: 0, reps: 12, unit: .kg, locale: en), "12")
    XCTAssertEqual(LoadFormat.line(kg: 20, reps: nil, unit: .kg, locale: en), "20 kg")
  }
}
