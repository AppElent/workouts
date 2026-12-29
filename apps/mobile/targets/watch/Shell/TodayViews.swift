import SwiftUI

/// The Vandaag module (APP-1182, `designs/watch/watch_final.md` › Vandaag):
/// what is left of today's Nutrition Goals, the routine to start, and this
/// week. Read only, from `GET /watch/v1/home` or its offline copy.
struct TodayView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    let stale = Today.staleDay(store.home, now: Date(), calendar: .current)
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        // First, not last: a 41 mm watch has no room left under the start row.
        OfflineFooter()
        if let stale {
          Text("As of \(DayLabel.short(stale))").font(.footnote).foregroundStyle(Theme.warn)
        }
        NutritionSummary(nutrition: store.home?.nutrition)
        StartRowView(row: Today.startRow(store.home, session: store.session, stale: stale != nil))
        if let week = store.home?.week {
          Text("This week \(weekLine(week))").font(.footnote).foregroundStyle(Theme.muted)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .navigationTitle("Today")
  }

  /// "2 sessions · 1 run · 1 ride": sessions always, the others when there are any.
  private func weekLine(_ week: WatchHome.Week) -> String {
    var parts = [String(localized: "\(week.sessions) sessions")]
    if week.runs > 0 { parts.append(String(localized: "\(week.runs) runs")) }
    if week.rides > 0 { parts.append(String(localized: "\(week.rides) rides")) }
    return dotted(parts)
  }
}

/// "Laatst ma · 4 oefeningen": a narrow line breaks after the dot, not inside a part.
private func dotted(_ parts: [String]) -> String {
  parts.map { $0.replacingOccurrences(of: " ", with: "\u{00A0}") }.joined(separator: "\u{00A0}· ")
}

/// The kcal ring with protein and the total beside it.
private struct NutritionSummary: View {
  let nutrition: WatchHome.Nutrition?
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let energy = nutrition?.energy
    let protein = nutrition?.protein
    if energy == nil && protein == nil {
      MessageView(title: "No nutrition goal yet", detail: "Set your goals on your iPhone, under Nutrition › Goals.")
        .frame(maxWidth: .infinity)
    } else {
      // Large text: the ring drops, its words go on a line of their own.
      let large = typeSize.isAccessibilitySize
      HStack(spacing: 10) {
        if let energy, !large { EnergyRing(goal: energy) }
        VStack(alignment: .leading, spacing: 2) {
          if let energy, large {
            EnergyText.full(energy).font(.system(.headline, design: .rounded))
              .foregroundStyle(EnergyText.isOver(energy) ? Theme.danger : Theme.ink)
          }
          if let protein { proteinText(protein) }
          if let energy {
            Text("\(energy.eatenMark + whole(energy.eaten)) of \(whole(energy.goal)) kcal")
              .foregroundStyle(Theme.muted)
          }
        }
        .font(.system(.footnote, design: .rounded))
      }
      .padding(.horizontal, 2)
    }
  }

  private func proteinText(_ goal: WatchHome.Goal) -> Text {
    if case let .left(grams) = Today.protein(goal) { return Text("**\(goal.leftMark + whole(grams)) g** protein left") }
    return Text("Protein reached").bold()
  }

  private func whole(_ value: Double) -> String { LoadFormat.whole(value, locale: .current) }
}

/// The kcal goal in words, for the ring, its VoiceOver label and the module list.
enum EnergyText {
  static func isOver(_ goal: WatchHome.Goal) -> Bool {
    if case .over = Today.progress(goal) { return true }
    return false
  }

  /// "1.840 kcal over", "+210 kcal te veel", "Doel gehaald".
  static func full(_ goal: WatchHome.Goal) -> Text {
    switch Today.progress(goal) {
    case let .left(kcal): Text("\(goal.leftMark + LoadFormat.whole(kcal, locale: .current)) kcal left")
    case let .over(kcal): Text("+\(LoadFormat.whole(kcal, locale: .current)) kcal over")
    case .reached: Text("Goal reached")
    }
  }
}

/// Orange while there is room, danger over the goal; never the lime of actions.
private struct EnergyRing: View {
  let goal: WatchHome.Goal

  var body: some View {
    let over = EnergyText.isOver(goal)
    ZStack {
      Circle().stroke(Theme.control, lineWidth: 7)
      Circle()
        .trim(from: 0, to: Today.fraction(goal))
        .stroke(over ? Theme.danger : Theme.energy, style: StrokeStyle(lineWidth: 7, lineCap: .round))
        .rotationEffect(.degrees(-90))
      VStack(spacing: 0) {
        switch Today.progress(goal) {
        case let .left(kcal):
          value(goal.leftMark + LoadFormat.whole(kcal, locale: .current), Theme.ink)
          caption("kcal left")
        case let .over(kcal):
          value("+" + LoadFormat.whole(kcal, locale: .current), Theme.danger)
          caption("kcal over")
        case .reached:
          Image(systemName: "checkmark").font(.system(size: 20, weight: .bold)).foregroundStyle(Theme.energy)
        }
      }
      .padding(.horizontal, 9)
    }
    .padding(3.5)
    .frame(width: 78, height: 78)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(EnergyText.full(goal))
  }

  private func value(_ text: String, _ color: Color) -> some View {
    Text(text).font(.system(size: 17, weight: .bold, design: .rounded).monospacedDigit())
      .foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.6)
  }

  private func caption(_ text: LocalizedStringKey) -> some View {
    Text(text).font(.system(size: 11)).foregroundStyle(Theme.muted).lineLimit(1).minimumScaleFactor(0.7)
  }
}

/// The rotation's next routine (or the one not done longest) with "Start", the
/// one done today, the running session, or "Empty session" without routines.
private struct StartRowView: View {
  @EnvironmentObject private var store: WatchStore
  let row: Today.StartRow

  var body: some View {
    switch row {
    case let .running(session):
      if training {
        Button {
          store.path = [.training]
        } label: {
          TimelineView(.periodic(from: .now, by: 1)) { context in
            card(session.name, store.runningLine(session, now: context.date), detailTint: Theme.lime, fill: Theme.sessionTint)
          }
        }
        .buttonStyle(.plain)
      }
    case let .done(routine):
      card(routine.name, doneLine(routine)).accessibilityElement(children: .combine)
    case let .start(routine):
      if training { startButton(routine.name, startLine(routine), routineId: routine.id) }
    case .empty:
      if training { startButton(String(localized: "Empty session"), nil, routineId: nil) }
    }
  }

  /// Nothing to start when the phone took Training off this watch.
  private var training: Bool { store.modules.contains(.training) }

  /// Offline the row stays readable (it is part of the copy) but starts nothing.
  @ViewBuilder private func startButton(_ title: String, _ detail: String?, routineId: String?) -> some View {
    if store.offline || store.busy {
      card(title, detail).accessibilityElement(children: .combine)
    } else {
      Button {
        store.startFromToday(routineId: routineId)
      } label: {
        card(title, detail) {
          Text("Start").font(.system(.body, design: .rounded).weight(.semibold)).foregroundStyle(Theme.lime)
        }
      }
      .buttonStyle(.plain)
    }
  }

  private func card(
    _ title: String, _ detail: String?, detailTint: Color = Theme.muted, fill: Color = Theme.row,
    @ViewBuilder trailing: () -> some View = { EmptyView() }
  ) -> some View {
    HStack(spacing: 8) {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(.system(.headline, design: .rounded)).lineLimit(2)
        if let detail { Text(detail).font(.footnote).foregroundStyle(detailTint) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      trailing()
    }
    .padding(.horizontal, 10)
    .padding(.vertical, 6)
    .frame(minHeight: Theme.minTarget)
    .background(fill, in: RoundedRectangle(cornerRadius: 12))
    .contentShape(RoundedRectangle(cornerRadius: 12))
  }

  /// "Volgende · 2 van 3 · 4 oefeningen" in a rotation, else "Laatst ma ·
  /// 4 oefeningen"; never done: the count alone.
  private func startLine(_ routine: RoutineList.Routine) -> String {
    let count = String(localized: "\(routine.exerciseCount) exercises")
    if let rotation = routine.rotation {
      return dotted([String(localized: "Next up \(rotation.position) of \(rotation.total)"), count])
    }
    guard let last = routine.lastDoneAt else { return count }
    return dotted([String(localized: "Last \(DayLabel.short(Date(timeIntervalSince1970: last / 1000)))"), count])
  }

  /// "Vandaag gedaan · 52 min".
  private func doneLine(_ routine: WatchHome.DoneRoutine) -> String {
    let done = String(localized: "Done today")
    guard let minutes = routine.minutes else { return done }
    return dotted([done, String(localized: "\(minutes) min")])
  }
}
