import Foundation
import XCTest

@testable import FoundryWatchCore

final class TrainingTests: XCTestCase {
  private func bench(logged: Int = 2) -> WatchSession.Exercise {
    .init(
      exerciseId: "bench", name: "Bankdrukken", step: 2.5,
      planned: Array(repeating: .init(weight: 80, reps: 8), count: 4),
      logged: (0..<logged).map { .init(setNumber: $0 + 1, weight: 80, reps: 8) })
  }

  private var press: WatchSession.Exercise {
    .init(exerciseId: "ohp", name: "Overhead press", planned: Array(repeating: .init(weight: 42.5, reps: 10), count: 3))
  }

  private func session(_ exercises: [WatchSession.Exercise]) -> WatchSession {
    WatchSession(id: "s1", name: "Push A", startedAt: 0, exercises: exercises)
  }

  private func local(_ exercise: String, waiting: Bool = true, session: String = "s1") -> LocalSet {
    LocalSet(
      key: UUID().uuidString, sessionId: session, exerciseId: exercise, weight: 80, reps: 8, unit: .kg, waiting: waiting)
  }

  func testOfflineTargetSurvivesActualEditAndFreeSetsDoNotAdvancePlan() throws {
    let exercise = WatchSession.Exercise(
      exerciseId: "bench", name: "Bench", planned: [.init(weight: 60, reps: 5), .init(weight: 60, reps: 8)],
      logged: [
        .init(weight: 20, reps: 10, setType: "warmup"),
        .init(weight: 60, reps: 5, plannedReps: 5),
        .init(weight: 40, reps: 6, setType: "drop"),
        .init(weight: 60, reps: 5, setType: "working"),
      ])
    let workout = session([exercise])
    let next = try XCTUnwrap(Training.next(workout, local: []))
    XCTAssertEqual(next.plannedReps, 8)
    let change = LocalSet.change(
      sessionId: workout.id, exerciseId: next.exerciseId, weight: 60, reps: 5, unit: .kg,
      loggedAt: Date(), plannedReps: next.plannedReps)
    let queued = try JSONDecoder().decode(Change.self, from: JSONEncoder().encode(change))
    let local = try XCTUnwrap(LocalSet.from(queued))
    XCTAssertEqual(local.plannedReps, 8)
    XCTAssertEqual(local.reps, 5)
    XCTAssertNil(Training.next(workout, local: [local]))
    let extra = try XCTUnwrap(Training.next(workout, local: [local], chosen: "bench"))
    XCTAssertEqual(extra.reps, 5)
    XCTAssertNil(extra.plannedReps)
  }

  func testNextIsTheFirstOpenPlannedSet() throws {
    let next = try XCTUnwrap(Training.next(session([bench(), press]), local: []))
    XCTAssertEqual(next.exercise, "Bankdrukken")
    XCTAssertEqual(next.setIndex, 3)
    XCTAssertEqual(next.setCount, 4)
    XCTAssertEqual(next.weight, 80)
    XCTAssertEqual(next.reps, 8)
    XCTAssertEqual(next.dots, [.done, .done, .current, .open])
  }

  func testAWaitingSetCountsAsDoneAndShowsAsWaiting() throws {
    let next = try XCTUnwrap(Training.next(session([bench(), press]), local: [local("bench")]))
    XCTAssertEqual(next.setIndex, 4)
    XCTAssertEqual(next.dots, [.done, .done, .waiting, .current])
  }

  func testAnotherSessionsLocalSetsDoNotCount() throws {
    let next = try XCTUnwrap(Training.next(session([bench(), press]), local: [local("bench", session: "old")]))
    XCTAssertEqual(next.setIndex, 3)
  }

  func testMovesOnWhenAnExerciseIsDone() throws {
    let next = try XCTUnwrap(Training.next(session([bench(logged: 4), press]), local: []))
    XCTAssertEqual(next.exercise, "Overhead press")
    XCTAssertEqual(next.weight, 42.5)
    XCTAssertEqual(next.dots, [.current, .open, .open])
  }

  func testNothingNextWhenEveryPlannedSetIsDone() {
    XCTAssertNil(Training.next(session([bench(logged: 4)]), local: []))
  }

  func testAChosenDoneExerciseOffersAnExtraSetAtTheLastLoad() throws {
    let next = try XCTUnwrap(Training.next(session([bench(logged: 4), press]), local: [], chosen: "bench"))
    XCTAssertEqual(next.setIndex, 5)
    XCTAssertEqual(next.setCount, 5)
    XCTAssertEqual(next.weight, 80)
  }

  func testAnAdHocExerciseStartsAtLastTime() throws {
    let dips = WatchSession.Exercise(
      exerciseId: "dips", name: "Dips", bodyweight: true,
      lastTime: [.init(weight: 10, reps: 8), .init(weight: 10, reps: 7), .init(weight: 10, reps: 6)])
    let next = try XCTUnwrap(Training.next(session([bench(logged: 4), dips]), local: [], chosen: "dips"))
    XCTAssertEqual(next.weight, 10)
    XCTAssertEqual(next.reps, 8)
    XCTAssertTrue(next.bodyweight)
    XCTAssertEqual(next.lastTime?.count, 3)
    XCTAssertEqual(LoadFormat.repsList(next.lastTime ?? [], locale: Locale(identifier: "nl_NL")), "8 · 7 · 6")
  }

  func testRowsShowDoneOpenAndCurrent() {
    let rows = Training.rows(session([bench(logged: 4), press]), local: [], current: "ohp")
    XCTAssertEqual(rows.map(\.state), [.done, .current])
    XCTAssertEqual(rows.map(\.done), [4, 0])
  }

  func testSummaryCountsSetsVolumeOpenAndWaiting() {
    let summary = Training.summary(session([bench(), press]), local: [local("bench")])
    XCTAssertEqual(summary.sets, 3)
    XCTAssertEqual(summary.volumeKg, 3 * 80 * 8)
    XCTAssertEqual(summary.openPlanned, 1 + 3)
    XCTAssertEqual(summary.waiting, 1)
  }

  func testSummaryConvertsPounds() {
    let lb = WatchSession.Exercise(
      exerciseId: "curl", name: "Curl", unit: .lb, logged: [.init(weight: 22.0462262, reps: 10)])
    XCTAssertEqual(Training.summary(session([lb]), local: []).volumeKg, 100, accuracy: 0.001)
  }

  func testTheSetLogChangeReadsBack() throws {
    let at = Date(timeIntervalSince1970: 1_765_100_000)
    let change = LocalSet.change(
      key: "k-12345678", sessionId: "s1", exerciseId: "bench", weight: 82.5, reps: 8, unit: .kg, loggedAt: at)
    XCTAssertEqual(change.kind, "set.log")
    XCTAssertEqual(change.fields["loggedAt"], .number(1_765_100_000_000))
    let back = try XCTUnwrap(LocalSet.from(change))
    XCTAssertEqual(back.key, "k-12345678")
    XCTAssertEqual(back.weight, 82.5)
    XCTAssertTrue(back.waiting)
    XCTAssertNil(LocalSet.from(Change(kind: "session.finish", fields: ["sessionId": .string("s1")])))
  }

  func testCrownStepsOnTheIncrementGrid() {
    XCTAssertEqual(Crown.step(80, by: 2.5, steps: 1), 82.5)
    XCTAssertEqual(Crown.step(80, by: 2.5, steps: -2), 75)
    XCTAssertEqual(Crown.step(81, by: 2.5, steps: 0), 80)
    XCTAssertEqual(Crown.step(1, by: 2.5, steps: -3), 0)
    XCTAssertEqual(Crown.step(8, by: 1, steps: 1), 9)
  }

  func testRestCountsDownThenOver() {
    let start = Date(timeIntervalSince1970: 0)
    var rest = Rest(startedAt: start, seconds: 90)
    XCTAssertEqual(rest.remaining(at: start.addingTimeInterval(18)), 72)
    XCTAssertEqual(Rest.clock(72), "1:12")
    XCTAssertFalse(rest.isOver(at: start.addingTimeInterval(89)))
    rest.extend()
    XCTAssertEqual(rest.remaining(at: start.addingTimeInterval(90)), 30)
    XCTAssertTrue(rest.isOver(at: start.addingTimeInterval(120)))
    XCTAssertEqual(rest.overBy(at: start.addingTimeInterval(142)), 22)
    XCTAssertEqual(rest.fraction(at: start.addingTimeInterval(60)), 0.5, accuracy: 0.001)
  }

  func testDecodesTheContractsSession() throws {
    let json = """
      {"version":1,"session":{"id":"s1","name":"Push A","startedAt":1765100000000,"routineId":null,
      "exercises":[{"exerciseId":"e1","name":"Bankdrukken","unit":"kg","step":2.5,"bodyweight":false,"measure":"reps",
      "planned":[{"weight":80,"reps":8}],
      "logged":[{"setId":"x","setNumber":1,"weight":80,"reps":8,"setType":"working","loggedAt":1765100100000}],
      "lastTime":[{"weight":80,"reps":8}]}]}}
      """
    let session = try XCTUnwrap(JSONDecoder().decode(SessionAnswer.self, from: Data(json.utf8)).session)
    XCTAssertEqual(session.exercises.first?.logged.count, 1)
    XCTAssertNil(try JSONDecoder().decode(SessionAnswer.self, from: Data(#"{"version":1,"session":null}"#.utf8)).session)
  }

  func testLoadLineFollowsUnitAndLocale() {
    let nl = Locale(identifier: "nl_NL")
    let en = Locale(identifier: "en_US")
    XCTAssertEqual(LoadFormat.line(weight: 80, reps: 8, unit: .kg, locale: nl), "80 kg × 8")
    XCTAssertEqual(LoadFormat.line(weight: 82.5, reps: 8, unit: .kg, locale: nl), "82,5 kg × 8")
    XCTAssertEqual(LoadFormat.line(weight: 82.5, reps: 8, unit: .kg, locale: en), "82.5 kg × 8")
    XCTAssertEqual(LoadFormat.line(weight: 10, reps: 8, unit: .kg, bodyweight: true, locale: en), "+10 kg × 8")
    XCTAssertEqual(LoadFormat.line(weight: 0, reps: 12, unit: .kg, locale: en), "12")
    XCTAssertEqual(LoadFormat.volume(kg: 5320, locale: nl), "5.320 kg")
  }
}

final class ShellTests: XCTestCase {
  func testOpensStraightIntoARunningSession() {
    XCTAssertEqual(Shell.opening(hasSession: true, last: .today, modules: WatchModule.allCases), .training)
  }

  func testOtherwiseTheLastModuleOrTheList() {
    XCTAssertEqual(Shell.opening(hasSession: false, last: .today, modules: WatchModule.allCases), .today)
    XCTAssertNil(Shell.opening(hasSession: false, last: .today, modules: [.training]))
    XCTAssertNil(Shell.opening(hasSession: false, last: nil, modules: WatchModule.allCases))
  }

  func testStates() {
    XCTAssertEqual(ShellState.of(paired: false, revoked: false, hasCopy: false, loading: false, lastError: nil), .notPaired)
    XCTAssertEqual(ShellState.of(paired: false, revoked: true, hasCopy: false, loading: false, lastError: nil), .revoked)
    XCTAssertEqual(ShellState.of(paired: true, revoked: false, hasCopy: false, loading: true, lastError: nil), .pairing)
    XCTAssertEqual(ShellState.of(paired: true, revoked: false, hasCopy: false, loading: false, lastError: .offline), .error)
    XCTAssertEqual(
      ShellState.of(paired: true, revoked: false, hasCopy: true, loading: false, lastError: .offline), .ready(offline: true))
    XCTAssertEqual(ShellState.of(paired: true, revoked: false, hasCopy: true, loading: false, lastError: nil), .ready(offline: false))
  }

  func testDayQueryIsTheWatchsLocalDay() {
    let zone = TimeZone(identifier: "Europe/Amsterdam")!
    let late = Date(timeIntervalSince1970: 1_765_150_000)  // 7 Dec 2025 23:26 UTC = 8 Dec 00:26 CET
    let query = WatchClient.dayQuery(late, zone)
    XCTAssertEqual(query.first?.value, "2025-12-08")
    XCTAssertEqual(query.last?.value, "60")
  }

  func testPairingReadsTheWatchSettings() {
    let context: [String: Any] = [
      "deviceKey": "fw_" + String(repeating: "ab", count: 32), "siteUrl": "https://x.convex.site",
      "modules": ["training"], "restTap": false,
    ]
    guard case let .paired(pairing) = PhoneContext.read(context) else { return XCTFail("not paired") }
    XCTAssertEqual(pairing.modules, [.training])
    XCTAssertFalse(pairing.restTap)
  }
}

final class ContractTests: XCTestCase {
  func testReadsPoundsAsTheAPISpellsThem() throws {
    let json = #"{"session":{"id":"s","name":null,"startedAt":1,"exercises":[{"exerciseId":"e","name":"Curl","unit":"lbs","step":5}]}}"#
    let session = try XCTUnwrap(JSONDecoder().decode(SessionAnswer.self, from: Data(json.utf8)).session)
    XCTAssertEqual(session.exercises.first?.unit, .lb)
    XCTAssertEqual(session.name, "Training")
    XCTAssertEqual(LoadFormat.load(45, unit: .lb, locale: Locale(identifier: "en_US")), "45 lb")
    let change = LocalSet.change(sessionId: "s", exerciseId: "e", weight: 45, reps: 8, unit: .lb, loggedAt: Date())
    XCTAssertEqual(change.fields["unit"], .string("lbs"))
    XCTAssertEqual(WeightUnit(wire: "lb"), .lb)
  }
}
