import SwiftUI

/// The Training module (APP-1181, `designs/watch/watch_final.md` › Training).
struct TrainingView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    Group {
      if let finished = store.finishedElsewhere {
        FinishedElsewhereView(finished: finished)
      } else if let session = store.session {
        SessionView(session: session)
      } else {
        StartView()
      }
    }
    .alert(
      Text(store.notice ?? ""), isPresented: Binding(get: { store.notice != nil }, set: { if !$0 { store.notice = nil } })
    ) {
      Button("OK", role: .cancel) { store.notice = nil }
    }
  }
}

// MARK: - No session

struct StartView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    List {
      if store.offline {
        Text("Starting needs a connection").font(.footnote).foregroundStyle(Theme.warn)
          .listRowBackground(Color.clear)
      }
      ForEach(store.routines?.routines ?? []) { routine in
        Button {
          Task { await store.start(routineId: routine.id) }
        } label: {
          VStack(alignment: .leading, spacing: 2) {
            Text(routine.name).font(.system(.headline, design: .rounded))
            Text(routineLine(routine)).font(.footnote).foregroundStyle(Theme.muted)
          }
          .frame(maxWidth: .infinity, minHeight: Theme.minTarget, alignment: .leading)
        }
        .disabled(store.busy || store.offline)
        .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(Theme.row))
      }
      Button {
        Task { await store.start(routineId: nil) }
      } label: {
        Label("Empty session", systemImage: "plus")
          .foregroundStyle(Theme.lime)
          .frame(maxWidth: .infinity, minHeight: Theme.minTarget, alignment: .leading)
      }
      .disabled(store.busy || store.offline)
      .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(Theme.row))
    }
    .overlay { if store.busy { ProgressView() } }
    .navigationTitle("Training")
  }

  private func routineLine(_ routine: RoutineList.Routine) -> String {
    let count = String(localized: "\(routine.exerciseCount) exercises")
    guard let last = routine.lastDoneAt else { return count }
    return "\(count) · \(DayLabel.short(Date(timeIntervalSince1970: last / 1000)))"
  }
}

enum DayLabel {
  /// "today", "ma" within a week, else "3 dec".
  static func short(_ date: Date, now: Date = Date()) -> String {
    let calendar = Calendar.current
    if calendar.isDateInToday(date) { return String(localized: "today") }
    if calendar.isDateInYesterday(date) { return String(localized: "yesterday") }
    let days = calendar.dateComponents([.day], from: date, to: now).day ?? 0
    return date.formatted(days < 7 ? .dateTime.weekday(.abbreviated) : .dateTime.day().month(.abbreviated))
  }
}

// MARK: - Running session

struct SessionView: View {
  @EnvironmentObject private var store: WatchStore
  let session: WatchSession
  /// Simulator only (`FakeServer`): `-FoundryWatchFakeScreen adjust|exercises|add|finish`.
  @State private var debugScreen: String?

  var body: some View {
    content
      .navigationDestination(isPresented: debugBinding("adjust")) {
        if let next = Training.next(session, local: store.local, chosen: store.chosenExercise) { AdjustView(next: next) }
      }
      .navigationDestination(isPresented: debugBinding("exercises")) { ExercisesView(session: session) }
      .navigationDestination(isPresented: debugBinding("add")) { AddExerciseView() }
      .navigationDestination(isPresented: debugBinding("finish")) { FinishView(session: session) }
      .onAppear {
        #if DEBUG
          if FakeServer.enabled, debugScreen == nil {
            debugScreen = UserDefaults.standard.string(forKey: "FoundryWatchFakeScreen")
          }
        #endif
      }
  }

  private func debugBinding(_ screen: String) -> Binding<Bool> {
    Binding(get: { debugScreen == screen }, set: { if !$0 { debugScreen = "" } })
  }

  private var content: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let now = context.date
      Group {
        if let rest = store.rest, !rest.isOver(at: now) {
          RestView(rest: rest, now: now, next: Training.next(session, local: store.local, chosen: store.chosenExercise))
        } else {
          NowView(session: session, overBy: store.rest.map { $0.overBy(at: now) })
        }
      }
      // Here, not in RestView: that view is gone the second the rest ends.
      .onChange(of: store.rest?.isOver(at: now) ?? false) { was, over in
        if !was && over { store.restEnded() }
      }
    }
    .navigationTitle(session.name)
    .navigationBarTitleDisplayMode(.inline)
  }
}

/// "Next set (Now)": overline, the planned load, set dots, "Log set".
struct NowView: View {
  @EnvironmentObject private var store: WatchStore
  let session: WatchSession
  /// Seconds since the rest ended: "Rust voorbij · 0:22".
  let overBy: Int?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        if let refused = store.refused { RefusedBanner(refusal: refused) }
        if let overBy {
          Theme.overline(Text("Rest over · \(Rest.clock(overBy))")).foregroundStyle(Theme.lime)
        }
        if let next = Training.next(session, local: store.local, chosen: store.chosenExercise) {
          NextSetCard(next: next)
        } else {
          Text("All planned sets done").font(.system(.headline, design: .rounded))
          NavigationLink {
            FinishView(session: session)
          } label: {
            Text("Finish").font(.system(.body, design: .rounded).weight(.semibold))
              .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
          }
          .buttonStyle(.plain)
          .foregroundStyle(Theme.onLime)
          .background(Theme.lime, in: Capsule())
        }
        NavigationLink {
          ExercisesView(session: session)
        } label: {
          Label("All exercises", systemImage: "list.bullet")
            .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
        }
        .buttonStyle(.plain)
        .background(Theme.control, in: Capsule())
        OfflineFooter()
      }
    }
  }
}

struct NextSetCard: View {
  @EnvironmentObject private var store: WatchStore
  let next: NextSet

  var body: some View {
    let locale = Locale.current
    VStack(alignment: .leading, spacing: 8) {
      Theme.overline(Text("\(next.exercise) · Set \(next.setIndex)/\(next.setCount)"))
        .foregroundStyle(Theme.muted)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      NavigationLink {
        AdjustView(next: next)
      } label: {
        Text(LoadFormat.line(weight: next.weight, reps: next.reps, unit: next.unit, bodyweight: next.bodyweight, locale: locale))
          .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
          .foregroundStyle(Theme.ink)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
          .frame(maxWidth: .infinity, minHeight: Theme.minTarget, alignment: .leading)
      }
      .buttonStyle(.plain)
      .accessibilityHint(Text("Adjust weight and reps"))
      if let last = next.lastTime {
        Text("Last time: \(LoadFormat.repsList(last, locale: locale))").font(.footnote).foregroundStyle(Theme.muted)
      }
      SetDots(dots: next.dots)
      PillButton(title: "Log set") {
        store.logSet(next, weight: next.weight ?? 0, reps: next.reps ?? 0)
      }
      .disabled(next.reps == nil)
    }
  }
}

struct SetDots: View {
  let dots: [NextSet.Dot]

  var body: some View {
    HStack(spacing: 6) {
      ForEach(Array(dots.enumerated()), id: \.offset) { _, dot in
        switch dot {
        case .done: Circle().fill(Theme.lime).frame(width: 8, height: 8)
        case .waiting:
          Circle().strokeBorder(Theme.warn, style: StrokeStyle(lineWidth: 1.5, dash: [2, 2])).frame(width: 8, height: 8)
        case .current: Circle().fill(Theme.ink).frame(width: 8, height: 8)
        case .open: Circle().strokeBorder(Theme.muted, lineWidth: 1.5).frame(width: 8, height: 8)
        }
      }
    }
    .accessibilityHidden(true)
  }
}

/// "Set niet opgeslagen" with the reason; the set is open again.
struct RefusedBanner: View {
  @EnvironmentObject private var store: WatchStore
  let refusal: WatchStore.Refusal

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("Set not saved").font(.system(.headline, design: .rounded)).foregroundStyle(Theme.danger)
      Text("\(refusal.line) · \(refusal.reason)").font(.footnote)
      Button("Remove") { store.refused = nil }
        .font(.footnote.weight(.semibold))
        .foregroundStyle(Theme.danger)
        .frame(minHeight: Theme.minTarget)
    }
    .padding(8)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Theme.danger.opacity(0.15), in: RoundedRectangle(cornerRadius: 10))
  }
}

// MARK: - Adjust with the Crown

struct AdjustView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dismiss) private var dismiss
  let next: NextSet

  enum Field: Hashable {
    case weight
    case reps
  }

  @State private var weight: Double = 0
  @State private var reps: Double = 0
  @FocusState private var focus: Field?

  var body: some View {
    let locale = Locale.current
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Theme.overline(Text("\(next.exercise) · Set \(next.setIndex)/\(next.setCount)"))
          .foregroundStyle(Theme.muted).lineLimit(1)
        HStack(spacing: 6) {
          field(
            .weight,
            label: next.bodyweight ? Text("\(next.unit.symbol) extra") : Text(next.unit.symbol),
            value: LoadFormat.number(weight, locale: locale)
          )
          .digitalCrownRotation(
            $weight, from: 0, through: 1000, by: next.step, sensitivity: .medium, isContinuous: false,
            isHapticFeedbackEnabled: true)
          field(.reps, label: Text("reps"), value: LoadFormat.number(reps, locale: locale))
            .digitalCrownRotation(
              $reps, from: 0, through: 999, by: 1, sensitivity: .low, isContinuous: false, isHapticFeedbackEnabled: true)
        }
        Group {
          if focus == .reps {
            Text("Turn the Digital Crown · step 1")
          } else {
            Text("Turn the Digital Crown · step \(LoadFormat.load(next.step, unit: next.unit, locale: locale))")
          }
        }
        .font(.footnote).foregroundStyle(Theme.muted)
        PillButton(title: "Log set") {
          store.logSet(next, weight: Crown.step(weight, by: next.step, steps: 0), reps: reps.rounded())
          dismiss()
        }
      }
    }
    .navigationTitle("Cancel")
    .navigationBarTitleDisplayMode(.inline)
    .onAppear {
      weight = next.weight ?? 0
      reps = next.reps ?? 0
      focus = .weight
    }
  }

  private func field(_ field: Field, label: Text, value: String) -> some View {
    VStack(spacing: 2) {
      Text(value).font(.system(size: 26, weight: .bold, design: .rounded).monospacedDigit())
        .lineLimit(1).minimumScaleFactor(0.6)
      label.font(.caption2).foregroundStyle(Theme.muted)
    }
    .frame(maxWidth: .infinity, minHeight: 64)
    .background(Theme.control, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(focus == field ? Theme.lime : .clear, lineWidth: 2))
    .focusable()
    .focused($focus, equals: field)
    .onTapGesture { focus = field }
  }
}

// MARK: - Rest

struct RestView: View {
  @EnvironmentObject private var store: WatchStore
  let rest: Rest
  let now: Date
  let next: NextSet?

  var body: some View {
    GeometryReader { geometry in
      VStack(spacing: 6) {
        Theme.overline(Text("Rest")).foregroundStyle(Theme.lime)
        ZStack {
          Circle().stroke(Theme.control, lineWidth: 6)
          Circle()
            .trim(from: 0, to: rest.fraction(at: now))
            .stroke(Theme.lime, style: StrokeStyle(lineWidth: 6, lineCap: .round))
            .rotationEffect(.degrees(-90))
          VStack(spacing: 0) {
            Text(Rest.clock(rest.remaining(at: now)))
              .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
            // "Hierna" only where it fits (45 mm and up).
            if let next, geometry.size.height > 170 {
              Text("Next: \(LoadFormat.line(weight: next.weight, reps: next.reps, unit: next.unit, bodyweight: next.bodyweight, locale: .current))")
                .font(.caption2).foregroundStyle(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
            }
          }
        }
        .padding(.horizontal, 18)
        HStack(spacing: 6) {
          ControlButton(title: "+30 s") { store.rest?.extend() }
          ControlButton(title: "Done", tint: Theme.lime) { store.endRest() }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }
}

// MARK: - All exercises

struct ExercisesView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dismiss) private var dismiss
  let session: WatchSession

  var body: some View {
    let current = Training.next(session, local: store.local, chosen: store.chosenExercise)?.exerciseId
    List {
      ForEach(Training.rows(session, local: store.local, current: current), id: \.exerciseId) { row in
        Button {
          store.chosenExercise = row.exerciseId
          dismiss()
        } label: {
          HStack(spacing: 8) {
            check(row.state)
            VStack(alignment: .leading, spacing: 2) {
              Text(row.name).font(.system(.body, design: .rounded)).lineLimit(1)
              Text(rowLine(row)).font(.footnote).foregroundStyle(Theme.muted).lineLimit(1)
            }
          }
          .frame(minHeight: Theme.minTarget)
        }
        .listRowBackground(
          RoundedRectangle(cornerRadius: 12).fill(row.state == .current ? Theme.sessionTint : Theme.row))
      }
      NavigationLink {
        AddExerciseView()
      } label: {
        Label("Exercise", systemImage: "plus").foregroundStyle(Theme.lime)
      }
      .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(Theme.row))
      NavigationLink {
        FinishView(session: session)
      } label: {
        Text("Finish").font(.system(.body, design: .rounded).weight(.semibold)).foregroundStyle(Theme.lime)
      }
      .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(Theme.row))
    }
    .navigationTitle(session.name)
  }

  private func rowLine(_ row: Training.Row) -> String {
    let count = row.planned > 0 ? "\(row.done)/\(row.planned)" : "\(row.done)"
    guard let load = row.load else { return count }
    return "\(count) · \(LoadFormat.line(weight: load.weight, reps: row.state == .done ? nil : load.reps, unit: row.unit, locale: .current))"
  }

  @ViewBuilder private func check(_ state: Training.Row.State) -> some View {
    switch state {
    case .done:
      Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(Theme.onLime)
        .frame(width: 20, height: 20).background(Theme.lime, in: Circle())
    case .current:
      Circle().fill(Theme.ink).frame(width: 10, height: 10).frame(width: 20, height: 20)
    case .open:
      Circle().strokeBorder(Theme.muted, lineWidth: 1.5).frame(width: 20, height: 20)
    }
  }
}

/// "+ Oefening": recent exercises, no search on the wrist.
struct AddExerciseView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    List {
      if store.routines?.recentExercises.isEmpty ?? true {
        Text("No recent exercises. Add one on your iPhone.").font(.footnote).foregroundStyle(Theme.muted)
      }
      ForEach(store.routines?.recentExercises ?? []) { exercise in
        Button(exercise.name) {
          Task {
            await store.addExercise(exercise.id)
            dismiss()
          }
        }
        .disabled(store.busy)
        .frame(minHeight: Theme.minTarget)
      }
    }
    .overlay { if store.busy { ProgressView() } }
    .navigationTitle("Exercise")
  }
}

// MARK: - Finish

struct FinishView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dismiss) private var dismiss
  let session: WatchSession

  var body: some View {
    let summary = Training.summary(session, local: store.local)
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text("Finish \(session.name)?").font(.system(.headline, design: .rounded))
        Text(
          "\(summary.sets) sets · \(LoadFormat.volume(kg: summary.volumeKg, locale: .current)). The summary is on your iPhone."
        )
        .font(.footnote).foregroundStyle(Theme.muted)
        if summary.openPlanned > 0 {
          Text("\(summary.openPlanned) planned sets not done").font(.footnote).foregroundStyle(Theme.warn)
        }
        if summary.waiting > 0 {
          Text("Send \(summary.waiting) sets first").font(.footnote).foregroundStyle(Theme.warn)
        } else if store.offline {
          Text("Finishing needs a connection").font(.footnote).foregroundStyle(Theme.warn)
        }
        PillButton(title: "Finish", enabled: !store.offline && !store.busy) {
          Task { _ = await store.finish() }
        }
      }
    }
    .navigationTitle(session.name)
    .navigationBarTitleDisplayMode(.inline)
  }
}

/// Finished or cancelled on the phone or the web.
struct FinishedElsewhereView: View {
  @EnvironmentObject private var store: WatchStore
  let finished: WatchStore.Finished

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Text("\(finished.name) is finished").font(.system(.headline, design: .rounded)).multilineTextAlignment(.center)
        Text("On your iPhone. \(finished.sets) sets · \(finished.minutes) min.")
          .font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        ControlButton(title: "OK") {
          store.finishedElsewhere = nil
          store.path = []
        }
      }
    }
  }
}
