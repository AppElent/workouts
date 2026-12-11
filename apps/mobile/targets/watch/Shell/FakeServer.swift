#if DEBUG
  import Foundation

  /// Simulator only: a stand-in for `/watch/v1/*` (`docs/contracts/watch-api.md`)
  /// for screenshots of every state without a deployment.
  /// `simctl launch … -FoundryWatchFake YES` turns it on; add
  /// `-FoundryWatchFakeOffline YES` for no network, `-FoundryWatchFakeRevoked YES`
  /// for a 401, and `-FoundryWatchFakeSession none` to start without a session.
  /// `-FoundryWatchFakeHome over|done|reached|nogoals|noroutines|yesterday`
  /// picks Vandaag's state; `-lastModule today` opens on it.
  /// Compiled out of Release.
  actor FakeServer: HTTPTransport {
    static let shared = FakeServer()
    static var enabled: Bool { UserDefaults.standard.bool(forKey: "FoundryWatchFake") }
    static let pairing = Pairing(
      deviceKey: "fw_" + String(repeating: "0", count: 64), siteUrl: "https://fake.convex.site", units: .kg,
      defaultRestSeconds: 90, locale: "nl")

    private var session: WatchSession?
    private var routines = RoutineList(
      routines: [
        .init(id: "r1", name: "Push A", exerciseCount: 4, lastDoneAt: Date().addingTimeInterval(-6 * 86400).timeIntervalSince1970 * 1000),
        .init(id: "r2", name: "Pull A", exerciseCount: 5, lastDoneAt: Date().addingTimeInterval(-4 * 86400).timeIntervalSince1970 * 1000),
        .init(id: "r3", name: "Benen", exerciseCount: 4, lastDoneAt: Date().addingTimeInterval(-2 * 86400).timeIntervalSince1970 * 1000),
      ],
      recentExercises: [.init(id: "dips", name: "Dips"), .init(id: "curl", name: "Biceps curl")])

    init() {
      session = UserDefaults.standard.string(forKey: "FoundryWatchFakeSession") == "none" ? nil : Self.pushA()
    }

    static func pushA() -> WatchSession {
      WatchSession(
        id: "s1", name: "Push A", startedAt: (Date().timeIntervalSince1970 - 24 * 60) * 1000, routineId: "r1",
        exercises: [
          .init(
            exerciseId: "bench", name: "Bankdrukken", planned: Array(repeating: .init(weight: 80, reps: 8), count: 4),
            logged: [.init(setId: "a", setNumber: 1, weight: 80, reps: 8), .init(setId: "b", setNumber: 2, weight: 80, reps: 8)],
            lastTime: [.init(weight: 77.5, reps: 8)]),
          .init(
            exerciseId: "ohp", name: "Schouderdrukken", planned: Array(repeating: .init(weight: 42.5, reps: 10), count: 3)),
          .init(exerciseId: "incline", name: "Schuine dumbbellpress", planned: Array(repeating: .init(weight: 26, reps: 10), count: 3)),
          .init(exerciseId: "fly", name: "Cable fly", planned: Array(repeating: .init(weight: 15, reps: 12), count: 3)),
        ])
    }

    nonisolated func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
      try await handle(request)
    }

    private func handle(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
      try await Task.sleep(for: .milliseconds(250))
      if UserDefaults.standard.bool(forKey: "FoundryWatchFakeOffline") { throw URLError(.notConnectedToInternet) }
      let url = request.url!
      if UserDefaults.standard.bool(forKey: "FoundryWatchFakeRevoked") { return answer(url, 401, ["kind": "watch:not-signed-in"]) }
      switch url.lastPathComponent {
      case "session": return answer(url, 200, SessionBody(session: session))
      case "routines": return answer(url, 200, routines)
      case "home": return answer(url, 200, home)
      case "changes":
        let body = try JSONDecoder().decode([String: [Change]].self, from: request.httpBody ?? Data())
        return answer(url, 200, ["results": (body["changes"] ?? []).map(apply)])
      default: return answer(url, 404, ["kind": "watch:not-found"])
      }
    }

    private func apply(_ change: Change) -> ChangeResult {
      switch change.kind {
      case "session.start":
        guard session == nil else { return ChangeResult(key: change.key, ok: false, kind: "watch:active-session-exists") }
        session =
          change.fields["routineId"]?.string == nil
          ? WatchSession(id: "s2", name: "Training", startedAt: Date().timeIntervalSince1970 * 1000, exercises: [])
          : Self.pushA()
        return ChangeResult(key: change.key, ok: true, sessionId: session?.id)
      case "set.log":
        guard let current = session, change.fields["sessionId"]?.string == current.id else {
          return ChangeResult(key: change.key, ok: false, kind: "watch:session-ended", message: "Sessie bestaat niet meer")
        }
        guard let set = LocalSet.from(change) else { return ChangeResult(key: change.key, ok: false, kind: "watch:bad-request") }
        session = WatchSession(
          id: current.id, name: current.name, startedAt: current.startedAt, routineId: current.routineId,
          exercises: current.exercises.map { exercise in
            guard exercise.exerciseId == set.exerciseId else { return exercise }
            return .init(
              exerciseId: exercise.exerciseId, name: exercise.name, unit: exercise.unit, step: exercise.step,
              bodyweight: exercise.bodyweight, measure: exercise.measure, planned: exercise.planned,
              logged: exercise.logged + [.init(setId: change.key, setNumber: exercise.logged.count + 1, weight: set.weight, reps: set.reps)],
              lastTime: exercise.lastTime)
          })
        return ChangeResult(key: change.key, ok: true)
      case "exercise.add":
        guard let current = session, let id = change.fields["exerciseId"]?.string else {
          return ChangeResult(key: change.key, ok: false, kind: "watch:not-found")
        }
        let name = routines.recentExercises.first { $0.id == id }?.name ?? id
        session = WatchSession(
          id: current.id, name: current.name, startedAt: current.startedAt, routineId: current.routineId,
          exercises: current.exercises + [
            .init(
              exerciseId: id, name: name, bodyweight: id == "dips",
              lastTime: [.init(weight: 10, reps: 8), .init(weight: 10, reps: 7), .init(weight: 10, reps: 6)])
          ])
        return ChangeResult(key: change.key, ok: true)
      case "session.finish":
        session = nil
        return ChangeResult(key: change.key, ok: true, sessionId: change.fields["sessionId"]?.string)
      default:
        return ChangeResult(key: change.key, ok: false, kind: "watch:bad-request")
      }
    }

    private func answer<T: Encodable>(_ url: URL, _ status: Int, _ body: T) -> (Data, HTTPURLResponse) {
      ((try? JSONEncoder().encode(body)) ?? Data(), HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: nil)!)
    }

    private struct SessionBody: Encodable {
      let session: WatchSession?
    }

    private var home: WatchHome {
      let scenario = UserDefaults.standard.string(forKey: "FoundryWatchFakeHome")
      let over = scenario == "over"
      let day = Date().addingTimeInterval(scenario == "yesterday" ? -86400 : 0)
      let parts = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: day)
      let goals = scenario != "nogoals"
      let protein: Double = over || scenario == "reached" ? 168 : 48
      return WatchHome(
        nutrition: .init(
          date: String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!),
          energy: goals ? .init(goal: 2300, eaten: over ? 2510 : 460, left: over ? -210 : 1840) : nil,
          protein: goals ? .init(goal: 160, direction: "min", eaten: protein, left: 160 - protein) : nil),
        week: .init(sessions: 3, volumeKg: 18240, runs: 1, runMeters: 8200),
        nextRoutine: scenario == "noroutines" ? nil : routines.routines[0],
        doneRoutine: over || scenario == "done" ? .init(id: "r3", name: "Benen", minutes: 52) : nil)
    }
  }
#endif
