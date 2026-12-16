import Foundation
import SwiftUI
import WatchKit
import WidgetKit

/// The watch's state (APP-1180, APP-1181): the pairing from the Keychain, the
/// offline copy of the last answers, the outbox, and the Training screen's
/// own state (rest, chosen exercise, banners).
@MainActor
final class WatchStore: ObservableObject {
  @Published private(set) var pairing: Pairing?
  /// A 401 or 403 wiped everything: "Deze watch is ontkoppeld".
  @Published private(set) var revoked = false
  @Published private(set) var session: WatchSession?
  /// `session` came from an answer (now or saved), so "no session" is known.
  @Published private(set) var hasCopy = false
  @Published private(set) var routines: RoutineList?
  @Published private(set) var home: WatchHome?
  /// Sets done on the watch that the server has not shown back yet.
  @Published private(set) var local: [LocalSet] = []
  @Published private(set) var loading = false
  /// Why the last refresh did not answer; nil once one did.
  @Published private(set) var lastError: WatchAPIError?
  /// A start, add or finish is on its way.
  @Published private(set) var busy = false

  @Published var path: [WatchModule] = []
  @Published var rest: Rest?
  /// The exercise picked in "All exercises"; nil follows the plan.
  @Published var chosenExercise: String?
  @Published var refused: Refusal?
  @Published var finishedElsewhere: Finished?
  /// A one-line notice: "Starten kan alleen online", …
  @Published var notice: LocalizedStringResource?

  struct Refusal: Equatable {
    let line: String
    let reason: String
  }

  struct Finished: Equatable {
    let name: String
    let sets: Int
    let minutes: Int
  }

  private let directory: URL
  /// In the app group, where the complications read it (APP-1183).
  private let homeCopy: HomeCopy
  /// Where builds before the complications kept it; nil without an app group.
  private let oldHomeCopy: HomeCopy?
  private let outbox: Outbox
  private var finishedHere: String?
  private var retryTask: Task<Void, Never>?
  private var refreshAgain = false
  /// What the last phone context set off, or the refresh that follows another,
  /// for a background wake to wait on.
  private var received: Task<Void, Never>?
  /// A complication or the Live Activity opened the app: the link decides the
  /// screen, not the last used module.
  private(set) var linked = false
  /// What the Start complication opened on the saved copy, until an answer
  /// says whether a session really runs.
  private var startOpened: [WatchModule]?

  init() {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    directory = base.appendingPathComponent("foundry-watch", isDirectory: true)
    let shared = AppGroup.directory()
    homeCopy = HomeCopy(directory: shared ?? directory)
    oldHomeCopy = shared == nil ? nil : HomeCopy(directory: directory)
    if let oldHomeCopy, homeCopy.adopt(oldHomeCopy) { WidgetCenter.shared.reloadAllTimelines() }
    outbox = Outbox(file: directory.appendingPathComponent("outbox.json"))
    var stored = KeyStore.load()
    #if DEBUG
      if FakeServer.enabled { stored = stored ?? FakeServer.pairing }
    #endif
    pairing = stored
    // Never the key itself: only whether one was read.
    NSLog("[watch] pairing from keychain: \(stored == nil ? "none" : "present")")
    if stored != nil { loadCopy() }
    Task { await self.readOutbox() }
  }

  var modules: [WatchModule] { pairing?.modules ?? WatchModule.allCases }

  var shellState: ShellState {
    ShellState.of(paired: pairing != nil, revoked: revoked, hasCopy: hasCopy, loading: loading, lastError: lastError)
  }

  var offline: Bool { lastError != nil && lastError != .keyRevoked }
  var waitingCount: Int { local.filter(\.waiting).count }
  var lastModule: WatchModule? {
    get { UserDefaults.standard.string(forKey: "lastModule").flatMap(WatchModule.init(rawValue:)) }
    set { UserDefaults.standard.set(newValue?.rawValue, forKey: "lastModule") }
  }

  // MARK: - Pairing

  /// `sentAt`: when the phone sent it. The same pairing with a newer time means
  /// that something changed on the phone (`nudgeWatch`); with the time already
  /// seen it is the context this launch got before.
  func receive(_ message: PhoneMessage, sentAt: Double? = nil) {
    let seen = UserDefaults.standard.double(forKey: "lastContextAt")
    if let sentAt { UserDefaults.standard.set(sentAt, forKey: "lastContextAt") }
    switch message {
    case let .paired(next):
      guard next != pairing else {
        if let sentAt, sentAt > seen { received = Task { await refresh() } }
        return
      }
      let newKey = next.deviceKey != pairing?.deviceKey
      do {
        try KeyStore.save(next)
        if newKey { wipeLocal() }
        pairing = next
        revoked = false
        NSLog("[watch] pairing stored in keychain")
        let outbox = outbox
        received = Task {
          // The old key's outbox is gone before the new key sends anything.
          if newKey { await outbox.wipe() }
          await refresh()
        }
      } catch {
        NSLog("[watch] could not store the pairing: \(error)")
      }
    case .unpaired:
      KeyStore.delete()
      pairing = nil
      wipeLocal()
      NSLog("[watch] pairing removed")
    case let .ignored(reason):
      NSLog("[watch] ignored a phone context: bad \(reason)")
    }
  }

  /// Waits until what the phone sent is fetched and kept, so a background wake
  /// does not end before the complications have the new numbers.
  func settle() async {
    var waited: Task<Void, Never>?
    while true {
      if let received, received != waited {
        await received.value
        waited = received
      } else if loading || refreshAgain {
        guard (try? await Task.sleep(for: .milliseconds(100))) != nil else { return }
      } else {
        return
      }
    }
  }

  private func revoke() {
    KeyStore.delete()
    pairing = nil
    wipeLocal()
    revoked = true
    NSLog("[watch] key refused: wiped key, copy and outbox")
  }

  private func wipeLocal() {
    let outbox = outbox
    Task { await outbox.wipe() }
    LocalFile.remove(directory.appendingPathComponent("session.json"))
    LocalFile.remove(directory.appendingPathComponent("routines.json"))
    homeCopy.remove()
    oldHomeCopy?.remove()
    WidgetCenter.shared.reloadAllTimelines()
    session = nil
    routines = nil
    home = nil
    hasCopy = false
    local = []
    rest = nil
    chosenExercise = nil
    refused = nil
    finishedElsewhere = nil
    lastError = nil
    path = []
  }

  /// An answer counts only for the key it was asked with: a request still
  /// out when the phone unpairs or pairs another account is dropped.
  private func isCurrent(_ client: WatchClient) -> Bool {
    pairing?.deviceKey == client.pairing.deviceKey
  }

  private var client: WatchClient? {
    #if DEBUG
      if FakeServer.enabled { return pairing.map { WatchClient(pairing: $0, transport: FakeServer.shared) } }
    #endif
    return pairing.map { WatchClient(pairing: $0, transport: URLSession.shared) }
  }

  // MARK: - Copy

  private func loadCopy() {
    if let data = LocalFile.read(directory.appendingPathComponent("session.json")),
      let answer = try? JSONDecoder().decode(SessionAnswer.self, from: data)
    {
      session = answer.session
      hasCopy = true
    }
    if let data = LocalFile.read(directory.appendingPathComponent("routines.json")) {
      routines = try? JSONDecoder().decode(RoutineList.self, from: data)
    }
    // The old one is still there only when it could not be moved.
    home = homeCopy.read() ?? oldHomeCopy?.read()
  }

  private func save(_ data: Data, _ name: String) {
    try? LocalFile.write(data, to: directory.appendingPathComponent(name))
  }

  private func readOutbox() async {
    let pending = await outbox.pending.compactMap(LocalSet.from)
    local = pending + local.filter { !$0.waiting }
  }

  // MARK: - Refresh

  /// Sends what waits, then reads the session, the routines and the home
  /// summaries again. Offline keeps the copy and says so.
  func refresh() async {
    guard let client else { return }
    guard !loading else {
      // A set logged during a refresh goes out right after it.
      refreshAgain = true
      return
    }
    loading = true
    defer {
      loading = false
      if refreshAgain {
        refreshAgain = false
        // Kept, so `settle()` also waits before this one has started.
        received = Task { await refresh() }
      }
    }
    await flush(client)
    guard isCurrent(client) else { return }
    do {
      let (data, fresh) = try await client.session()
      guard isCurrent(client) else { return }
      noteFinishedElsewhere(fresh)
      correctStart(hasSession: fresh != nil)
      session = fresh
      hasCopy = true
      save(data, "session.json")
      // Sets the server now shows itself.
      local.removeAll { !$0.waiting }
      if let chosen = chosenExercise, fresh?.exercises.contains(where: { $0.exerciseId == chosen }) != true {
        chosenExercise = nil
      }
      if fresh == nil { rest = nil }
      lastError = nil
      let (routineData, list) = try await client.routines()
      guard isCurrent(client) else { return }
      routines = list
      save(routineData, "routines.json")
      let (homeData, summary) = try await client.home()
      guard isCurrent(client) else { return }
      home = summary
      // Only a copy the complications can read counts as up to date.
      if (try? homeCopy.write(homeData)) != nil { HourlyRefresh.schedule(.fetched) }
      WidgetCenter.shared.reloadAllTimelines()
    } catch let error as WatchAPIError {
      if isCurrent(client) { handle(error) }
    } catch {
      // Cancelled: the screen went away.
    }
    #if DEBUG
      debugLogSets()
      debugStart()
    #endif
  }

  private func handle(_ error: WatchAPIError) {
    if error == .keyRevoked {
      revoke()
    } else {
      lastError = error
      if case let .rateLimited(retryAfter) = error {
        scheduleRetry(after: max(20, retryAfter))
      } else {
        scheduleRetry()
      }
    }
  }

  /// Offline, or sets the server could not take yet: try again in a while,
  /// not in a loop.
  private func scheduleRetry(after seconds: TimeInterval = 20) {
    retryTask?.cancel()
    retryTask = Task { [weak self] in
      try? await Task.sleep(for: .seconds(seconds))
      guard !Task.isCancelled else { return }
      await self?.refresh()
    }
  }

  /// Not while another session runs: that one is what the wearer came for.
  private func noteFinishedElsewhere(_ fresh: WatchSession?) {
    if fresh != nil { finishedElsewhere = nil }
    guard let old = session, fresh?.id != old.id else { return }
    defer { finishedHere = nil }
    guard fresh == nil, finishedHere != old.id else { return }
    let summary = Training.summary(old, local: local)
    let minutes = Int(Date().timeIntervalSince1970 - old.startedAt / 1000) / 60
    finishedElsewhere = Finished(name: old.name, sets: summary.sets, minutes: max(0, minutes))
  }

  private func flush(_ client: WatchClient) async {
    guard await outbox.count > 0 else { return }
    let outcome = await outbox.flush { changes in try await client.send(changes) }
    guard isCurrent(client) else { return }
    for result in outcome.applied {
      if let index = local.firstIndex(where: { $0.key == result.key }) { local[index].waiting = false }
    }
    for result in outcome.rejected {
      guard let index = local.firstIndex(where: { $0.key == result.key }) else { continue }
      let set = local.remove(at: index)
      refused = Refusal(
        line: LoadFormat.line(weight: set.weight, reps: set.reps, unit: set.unit, locale: .current),
        reason: result.message ?? String(localized: "The server refused it."))
    }
    if let stopped = outcome.stoppedBy {
      handle(stopped)
    } else if await outbox.count > 0 {
      // `watch:failed` keeps a set waiting; it goes again by itself.
      scheduleRetry()
    }
  }

  // MARK: - Links

  /// A tap on a complication.
  func open(_ link: WatchLink) {
    linked = true
    path = Shell.path(for: link, hasSession: session != nil, modules: modules)
    startOpened = link == .start ? path : nil
    // The copy may be behind either way. Opening the app refreshes too; while
    // that runs, this asks once more after it.
    if link == .start { Task { await refresh() } }
  }

  /// Start leads to the running session, or to the list without one.
  private func correctStart(hasSession: Bool) {
    guard let opened = startOpened else { return }
    startOpened = nil
    guard let right = Shell.corrected(path, opened: opened, hasSession: hasSession, modules: modules) else { return }
    path = right
    // The wearer asked to start, not how the last session ended.
    if !hasSession { finishedElsewhere = nil }
  }

  /// A tap on the session's Live Activity in the Smart Stack. The phone runs
  /// the session, so Training opens even when this watch has not fetched it yet.
  func openSession() {
    linked = true
    startOpened = nil
    path = Shell.path(for: .start, hasSession: true, modules: modules)
  }

  func leave() { linked = false }

  // MARK: - Training

  /// "Log set": counts at once, goes out through the outbox (choice 5A),
  /// and starts the rest.
  func logSet(_ next: NextSet, weight: Double, reps: Double) {
    guard let session else { return }
    startOpened = nil
    let change = LocalSet.change(
      sessionId: session.id, exerciseId: next.exerciseId, weight: weight, reps: reps, unit: next.unit,
      loggedAt: Date(), plannedReps: next.plannedReps)
    let set = LocalSet(
      key: change.key, sessionId: session.id, exerciseId: next.exerciseId, weight: weight, reps: reps,
      unit: next.unit, waiting: true, plannedReps: next.plannedReps)
    local.append(set)
    rest = Rest(startedAt: Date(), seconds: pairing?.defaultRestSeconds ?? 90)
    refused = nil
    // Done with the chosen exercise's plan: follow the plan again.
    // An exercise without a plan (added on the watch) stays chosen.
    if let chosen = chosenExercise, let exercise = session.exercises.first(where: { $0.exerciseId == chosen }),
      !exercise.planned.isEmpty,
      Training.remaining(exercise, local: local).isEmpty
    {
      chosenExercise = nil
    }
    let outbox = outbox
    Task {
      do {
        try await outbox.enqueue(change)
      } catch {
        NSLog("[watch] could not keep a set in the outbox: \(error)")
      }
      await refresh()
    }
  }

  func endRest() { rest = nil }

  #if DEBUG
    private var debugLogged = false
    private var debugStarted = false
    /// Simulator only: `-FoundryWatchFakeLog N` logs N planned sets after the
    /// first answer, `-FoundryWatchFakeRestOver S` moves the rest S seconds past its end.
    private func debugLogSets() {
      guard FakeServer.enabled, !debugLogged, let session else { return }
      debugLogged = true
      let count = UserDefaults.standard.integer(forKey: "FoundryWatchFakeLog")
      for _ in 0..<count {
        guard let next = Training.next(self.session ?? session, local: local, chosen: chosenExercise) else { break }
        logSet(next, weight: next.weight ?? 0, reps: next.reps ?? 0)
      }
      let over = UserDefaults.standard.integer(forKey: "FoundryWatchFakeRestOver")
      if over > 0, let current = rest {
        rest = Rest(startedAt: Date().addingTimeInterval(-TimeInterval(current.seconds + over)), seconds: current.seconds)
      }
      if let chosen = UserDefaults.standard.string(forKey: "FoundryWatchFakeChoose") { chosenExercise = chosen }
    }

    /// Simulator only: `-FoundryWatchFakeStart YES` taps Vandaag's "Start" after the
    /// first answer, `-FoundryWatchFakeToday YES` opens Vandaag during a session.
    private func debugStart() {
      if FakeServer.enabled, UserDefaults.standard.bool(forKey: "FoundryWatchFakeToday") { path = [.today] }
      guard FakeServer.enabled, !debugStarted, UserDefaults.standard.bool(forKey: "FoundryWatchFakeStart") else { return }
      debugStarted = true
      startFromToday(routineId: home?.nextRoutine?.id)
    }
  #endif

  /// Sends one change now; start, add and finish need the server's answer.
  private func sendNow(_ change: Change) async -> ChangeResult? {
    guard let client else { return nil }
    busy = true
    defer { busy = false }
    do {
      let results = try await client.send([change])
      guard isCurrent(client) else { return nil }
      lastError = nil
      return results.first
    } catch let error as WatchAPIError {
      if isCurrent(client) { handle(error) }
      return nil
    } catch {
      return nil
    }
  }

  func start(routineId: String?) async {
    var fields: [String: JSONValue] = [:]
    if let routineId { fields["routineId"] = .string(routineId) }
    guard let result = await sendNow(Change(kind: "session.start", fields: fields)) else {
      notice = "Starting needs a connection"
      return
    }
    if !result.ok, result.kind != "watch:active-session-exists" {
      notice = LocalizedStringResource(stringLiteral: result.message ?? "")
    }
    chosenExercise = nil
    rest = nil
    await refresh()
  }

  /// "Start" in Vandaag: opens Training, which shows the start and its refusal.
  func startFromToday(routineId: String?) {
    startOpened = nil
    finishedElsewhere = nil
    path = [.training]
    Task { await start(routineId: routineId) }
  }

  /// "Bezig · 24:10 · rust 0:48".
  func runningLine(_ session: WatchSession, now: Date) -> String {
    let elapsed = Rest.clock(max(0, Int(now.timeIntervalSince1970 - session.startedAt / 1000)))
    if let rest, !rest.isOver(at: now) {
      return String(localized: "Running · \(elapsed) · rest \(Rest.clock(rest.remaining(at: now)))")
    }
    return String(localized: "Running · \(elapsed)")
  }

  func addExercise(_ id: String) async {
    guard let session else { return }
    let change = Change(
      kind: "exercise.add", fields: ["sessionId": .string(session.id), "exerciseId": .string(id)])
    guard let result = await sendNow(change) else {
      notice = "Adding needs a connection"
      return
    }
    if result.ok {
      chosenExercise = id
    } else if let message = result.message {
      notice = LocalizedStringResource(stringLiteral: message)
    }
    await refresh()
  }

  /// Finishes the session (choice 6A). Sends what waits first; only online
  /// and with nothing left waiting.
  func finish() async -> Bool {
    if waitingCount > 0, let client { await flush(client) }
    guard let session, waitingCount == 0 else {
      notice = "Finishing needs a connection"
      return false
    }
    let change = Change(
      kind: "session.finish",
      fields: [
        "sessionId": .string(session.id),
        "endTime": .number((Date().timeIntervalSince1970 * 1000).rounded()),
      ])
    guard let result = await sendNow(change) else {
      notice = "Finishing needs a connection"
      return false
    }
    guard result.ok || result.kind == "watch:session-ended" else {
      notice = LocalizedStringResource(stringLiteral: result.message ?? "")
      return false
    }
    finishedHere = session.id
    rest = nil
    chosenExercise = nil
    path = []
    await refresh()
    return true
  }

  /// The wrist tap at the end of the rest, when "Tik bij einde rust" is on.
  func restEnded() {
    guard pairing?.restTap ?? true else { return }
    WKInterfaceDevice.current().play(.notification)
  }
}
