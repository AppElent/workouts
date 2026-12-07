import Foundation
import XCTest

@testable import FoundryWatchCore

/// The watch's own client and outbox against a real deployment (APP-1180).
/// Skipped unless `FOUNDRY_WATCH_E2E_KEY`, `FOUNDRY_WATCH_E2E_SITE` and
/// `FOUNDRY_WATCH_E2E_EXERCISE` are set: a key from `watch.pair` for a
/// throwaway user on a dev or worktree deployment, never production. Run with
/// `scripts/watch-e2e.sh`. It finishes any session the user has running.
final class LiveTests: XCTestCase {
  private var env: [String: String] { ProcessInfo.processInfo.environment }

  private func client() throws -> WatchClient {
    guard let key = env["FOUNDRY_WATCH_E2E_KEY"], let site = env["FOUNDRY_WATCH_E2E_SITE"] else {
      throw XCTSkip("no live deployment")
    }
    let pairing = Pairing(deviceKey: key, siteUrl: site, units: .kg, defaultRestSeconds: 90, locale: "nl")
    return WatchClient(pairing: pairing, transport: URLSession.shared)
  }

  private func finishAny(_ client: WatchClient) async throws {
    guard let running = try await client.session().session else { return }
    let results = try await client.send([
      Change(kind: "session.finish", fields: ["sessionId": .string(running.id)])
    ])
    XCTAssertEqual(results.first?.ok, true, "\(results)")
  }

  func testPairStartLogFinish() async throws {
    let client = try client()
    guard let exerciseId = env["FOUNDRY_WATCH_E2E_EXERCISE"] else { throw XCTSkip("no exercise") }
    try await finishAny(client)

    // Start an empty session and add the exercise.
    let started = try await client.send([Change(kind: "session.start", fields: [:])])
    XCTAssertEqual(started.first?.ok, true, "\(started)")
    let current = try await client.session().session
    let session = try XCTUnwrap(current)
    let added = try await client.send([
      Change(kind: "exercise.add", fields: ["sessionId": .string(session.id), "exerciseId": .string(exerciseId)])
    ])
    XCTAssertEqual(added.first?.ok, true, "\(added)")

    // Log a set through the outbox, as "Log set" does, then send it again:
    // the key makes the second one a no-op.
    let file = FileManager.default.temporaryDirectory.appendingPathComponent("live-outbox-\(UUID()).json")
    defer { try? FileManager.default.removeItem(at: file) }
    let outbox = Outbox(file: file)
    let change = LocalSet.change(
      sessionId: session.id, exerciseId: exerciseId, weight: 82.5, reps: 8, unit: .kg, loggedAt: Date())
    try await outbox.enqueue(change)
    let outcome = await outbox.flush { changes in try await client.send(changes) }
    XCTAssertEqual(outcome.applied.count, 1, "\(outcome)")
    XCTAssertNil(outcome.stoppedBy)
    let again = try await client.send([change])
    XCTAssertEqual(again.first?.ok, true, "\(again)")

    let reread = try await client.session().session
    let read = try XCTUnwrap(reread)
    let exercise = try XCTUnwrap(read.exercises.first { $0.exerciseId == exerciseId })
    XCTAssertEqual(exercise.logged.count, 1)
    XCTAssertEqual(exercise.logged.first?.weight, 82.5)
    XCTAssertEqual(exercise.logged.first?.reps, 8)
    let next = try XCTUnwrap(Training.next(read, local: [], chosen: exerciseId))
    XCTAssertEqual(next.weight, 82.5)

    _ = try await client.routines()
    let home = try await client.home().home
    XCTAssertEqual(home.session?.id, read.id)
    XCTAssertEqual(home.session?.setsLogged, 1)

    // Finish on the watch.
    let finished = try await client.send([
      Change(
        kind: "session.finish",
        fields: ["sessionId": .string(session.id), "endTime": .number((Date().timeIntervalSince1970 * 1000).rounded())])
    ])
    XCTAssertEqual(finished.first?.ok, true, "\(finished)")
    let after = try await client.session().session
    XCTAssertNil(after)
  }

  func testAnUnknownKeyIsRefused() async throws {
    let real = try client()
    let fake = Pairing(
      deviceKey: "fw_" + String(repeating: "0", count: 64), siteUrl: real.pairing.siteUrl, units: .kg,
      defaultRestSeconds: 90, locale: "nl")
    let client = WatchClient(pairing: fake, transport: URLSession.shared)
    do {
      _ = try await client.session()
      XCTFail("an unknown key was let in")
    } catch let error as WatchAPIError {
      XCTAssertEqual(error, .keyRevoked)
    }
  }
}
