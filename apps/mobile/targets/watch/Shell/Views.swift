import SwiftUI
import WidgetKit

/// The shell (`designs/watch/watch_final.md` › Shell): the pairing states,
/// then the module list, opening straight into a running session.
struct RootView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    Group {
      switch store.shellState {
      case .notPaired:
        MessageView(title: "Open Foundry on your iPhone", detail: "Then your watch pairs by itself.")
      case .pairing:
        VStack(spacing: 8) {
          ProgressView()
          MessageView(title: "Pairing…", detail: "Your iPhone is sending the details.")
        }
      case .revoked:
        MessageView(
          title: "This watch is unpaired",
          detail: "Pair again in Foundry on your iPhone, under Profile › Apple Watch.")
      case .error:
        ScrollView {
          VStack(spacing: 10) {
            MessageView(
              title: "Not updated", detail: "Foundry can't be reached and this watch has no copy yet.")
            ControlButton(title: "Try again") { Task { await store.refresh() } }
          }
        }
      case .ready:
        NavigationStack(path: $store.path) {
          ModuleListView()
            .navigationDestination(for: WatchModule.self) { module in
              switch module {
              case .training: TrainingView()
              case .today: TodayView()
              }
            }
        }
      }
    }
    .task { await store.refresh() }
    .onChange(of: scenePhase) { _, phase in
      switch phase {
      case .active: Task { await store.refresh() }
      case .background: store.leave()
      default: break
      }
    }
    .onOpenURL { url in
      if let link = WatchLink(url: url) { store.open(link) }
    }
    .onContinueUserActivity(NSUserActivityTypeLiveActivity) { _ in store.openSession() }
    .onChange(of: store.hasCopy) { _, hasCopy in
      if hasCopy { openFirst() }
    }
    .onAppear { if store.hasCopy { openFirst() } }
  }

  /// Straight into a running session, else the last used module.
  private func openFirst() {
    guard store.path.isEmpty, !store.linked,
      let module = Shell.opening(hasSession: store.session != nil, last: store.lastModule, modules: store.modules)
    else { return }
    store.path = [module]
  }
}

struct MessageView: View {
  let title: LocalizedStringKey
  let detail: LocalizedStringKey

  var body: some View {
    VStack(spacing: 6) {
      Text(title).font(.headline).multilineTextAlignment(.center)
      Text(detail).font(.footnote).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
    }
    .padding(.horizontal, 4)
  }
}

/// "Offline", or "Offline · 2 sets waiting" with sets in the outbox.
struct OfflineFooter: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    if store.offline || store.waitingCount > 0 {
      Group {
        if store.waitingCount > 0 {
          Text("Offline · \(store.waitingCount) sets waiting")
        } else {
          Text("Offline")
        }
      }
      .font(.footnote)
      .foregroundStyle(Theme.warn)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Title "Foundry": Training and Vandaag, as the phone's switches say.
struct ModuleListView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    List {
      if store.modules.contains(.training) {
        NavigationLink(value: WatchModule.training) { trainingRow }
          .listRowBackground(
            RoundedRectangle(cornerRadius: 12).fill(store.session == nil ? Theme.row : Theme.sessionTint))
      }
      if store.modules.contains(.today) {
        NavigationLink(value: WatchModule.today) {
          ModuleRow(icon: "flame.fill", title: "Today", summary: todaySummary, tile: Theme.energy)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 12).fill(Theme.row))
      }
      OfflineFooter().listRowBackground(Color.clear)
    }
    .navigationTitle("Foundry")
    .onChange(of: store.path) { _, path in
      if let module = path.first { store.lastModule = module }
    }
  }

  @ViewBuilder private var trainingRow: some View {
    if let session = store.session {
      TimelineView(.periodic(from: .now, by: 1)) { context in
        ModuleRow(
          icon: "dumbbell.fill", title: LocalizedStringKey(session.name),
          summary: Text(store.runningLine(session, now: context.date)), summaryTint: Theme.lime)
      }
    } else {
      ModuleRow(icon: "dumbbell.fill", title: "Training", summary: trainingSummary)
    }
  }

  private var trainingSummary: Text {
    if let routine = store.home?.nextRoutine ?? store.routines?.routines.first {
      return Text("\(routine.name) · \(routine.exerciseCount) exercises")
    }
    return Text("Empty session")
  }

  /// "Nog 1.840 kcal · 112 g eiwit"; large text keeps to the kcal.
  private var todaySummary: Text {
    let locale = Locale.current
    // A copy from another day says so instead of passing for today.
    if let stale = Today.staleDay(store.home, now: Date(), calendar: .current) {
      return Text("As of \(DayLabel.short(stale))")
    }
    let protein = store.home?.nutrition?.protein
    guard let energy = store.home?.nutrition?.energy else {
      guard let protein else { return Text("Set goals on your iPhone") }
      guard case let .left(grams) = Today.protein(protein) else { return Text("Protein reached") }
      return Text("\(protein.leftMark + LoadFormat.whole(grams, locale: locale)) g protein left")
    }
    guard case let .left(left) = Today.progress(energy) else { return EnergyText.full(energy) }
    let kcal = energy.leftMark + LoadFormat.whole(left, locale: locale)
    guard let protein, !typeSize.isAccessibilitySize else { return Text("\(kcal) kcal left today") }
    guard case let .left(grams) = Today.protein(protein) else { return Text("\(kcal) kcal left · protein reached") }
    return Text("\(kcal) kcal · \(protein.leftMark + LoadFormat.whole(grams, locale: locale)) g protein left")
  }
}

struct ModuleRow: View {
  let icon: String
  let title: LocalizedStringKey
  let summary: Text
  var summaryTint: Color = Theme.muted
  var tile: Color = Theme.lime
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    HStack(spacing: 10) {
      // Large text: the tile drops, rows grow.
      if !typeSize.isAccessibilitySize {
        Image(systemName: icon)
          .font(.system(size: 16, weight: .semibold))
          .foregroundStyle(Theme.onLime)
          .frame(width: 32, height: 32)
          .background(tile, in: RoundedRectangle(cornerRadius: 9))
      }
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.system(.headline, design: .rounded))
        summary.font(.footnote).foregroundStyle(summaryTint).lineLimit(typeSize.isAccessibilitySize ? 1 : 2)
      }
    }
    .frame(minHeight: Theme.minTarget)
  }
}
