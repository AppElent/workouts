import SwiftUI
import WidgetKit

/// "Over vandaag": what is left of today's kcal and protein. Its tap opens the
/// Vandaag module.
struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: HomeProvider()) { entry in
      TodayGlanceView(entry: entry)
        .widgetURL(WatchLink.today.url)
        .containerBackground(for: .widget) { Look.card }
    }
    .configurationDisplayName(Text("Left today"))
    .description(Text("Calories and protein left of today's goals."))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular])
  }
}

struct TodayGlanceView: View {
  let entry: HomeEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    if family == .accessoryRectangular {
      rectangle
    } else {
      GoalCircle(day: entry.day, now: entry.date)
    }
  }

  @ViewBuilder private var rectangle: some View {
    switch entry.day {
    case .waiting:
      GlanceCard(
        title: Text("Left today"), tint: Look.energy, headline: Text("Open Foundry"),
        detail: Text("No copy on this watch yet").lineLimit(1).minimumScaleFactor(0.7))
    case .noGoals:
      GlanceCard(
        title: Text("Left today"), tint: Look.energy, headline: Text("No nutrition goal yet"),
        detail: Text("Set goals on your iPhone").lineLimit(1).minimumScaleFactor(0.7))
    case let .goals(energy, protein, stale):
      let over = energy.map { GoalText.isOver($0) } ?? false
      GlanceCard(
        title: stale.map { Text("As of \(Look.day($0, now: entry.date))") } ?? Text("Left today"), tint: Look.energy,
        headline: energy.map(GoalText.energy) ?? protein.map(GoalText.protein) ?? Text(verbatim: "–"),
        headlineTint: over ? Look.danger : .white, isWide: over,
        detail: energy == nil ? nil : protein.map { GoalText.protein($0).lineLimit(1).minimumScaleFactor(0.7) })
    }
  }
}

/// A goal in the complication's few words.
enum GoalText {
  static func isOver(_ goal: WatchHome.Goal) -> Bool {
    if case .over = Today.progress(goal) { return true }
    return false
  }

  /// "1.840 kcal", "+210 kcal te veel", "Doel gehaald".
  static func energy(_ goal: WatchHome.Goal) -> Text {
    switch Today.progress(goal) {
    case let .left(kcal): Text(verbatim: "\(goal.leftMark)\(Look.whole(kcal)) kcal")
    case let .over(kcal): Text("+\(Look.whole(kcal)) kcal over")
    case .reached: Text("Goal reached")
    }
  }

  /// "112 g eiwit", "Eiwit gehaald".
  static func protein(_ goal: WatchHome.Goal) -> Text {
    guard case let .left(grams) = Today.protein(goal) else { return Text("Protein reached") }
    return Text("\(goal.leftMark + Look.whole(grams)) g protein")
  }
}

/// The ring, filled by what was eaten as in the Vandaag module: kcal, or
/// protein when that is the only goal.
struct GoalCircle: View {
  let day: Glance.Day
  let now: Date

  var body: some View {
    switch day {
    case .waiting: ring(nil, Text("KCAL"), label: Text("Open Foundry")) { number("–") }
    case .noGoals: ring(nil, Text("KCAL"), label: Text("No nutrition goal yet")) { number("–") }
    case let .goals(energy?, _, stale):
      ring(energy, caption(Text("KCAL"), stale), label: label(GoalText.energy(energy), stale)) {
        switch Today.progress(energy) {
        case let .left(kcal): number(plain(kcal))
        case let .over(kcal): surplus("+" + plain(kcal))
        case .reached: check
        }
      }
      .opacity(stale == nil ? 1 : 0.6)
    case let .goals(nil, protein?, stale):
      ring(protein, caption(Text("PROTEIN"), stale), label: label(GoalText.protein(protein), stale), limit: false) {
        if case let .left(grams) = Today.protein(protein) { number(plain(grams) + " g") } else { check }
      }
      .opacity(stale == nil ? 1 : 0.6)
    case .goals: EmptyView()
    }
  }

  /// Ungrouped, as in the design: five characters do not fit the ring.
  private func plain(_ value: Double) -> String { String(Int(value.rounded())) }

  private func caption(_ text: Text, _ stale: Date?) -> Text {
    stale.map { Text(Look.day($0, now: now)) } ?? text
  }

  private func label(_ text: Text, _ stale: Date?) -> Text {
    stale.map { Text("As of \(Look.day($0, now: now))") + Text(verbatim: ", ") + text }
      ?? Text("Left today") + Text(verbatim: ", ") + text
  }

  /// The face cuts "+1210" off before `minimumScaleFactor` shrinks it, so the
  /// first size that fits is drawn. "+210" does shrink in place.
  @ViewBuilder private func surplus(_ text: String) -> some View {
    if text.count <= 4 {
      number(text, Look.danger)
    } else {
      ViewThatFits(in: .horizontal) {
        number(text, Look.danger)
        number(text, Look.danger, size: 13)
        number(text, Look.danger, size: 11)
      }
    }
  }

  private func number(_ text: String, _ color: Color = .white, size: CGFloat = 15) -> some View {
    Text(verbatim: text).font(.system(size: size, weight: .bold, design: .rounded).monospacedDigit())
      .foregroundStyle(color).lineLimit(1).minimumScaleFactor(0.6)
  }

  private var check: some View {
    Image(systemName: "checkmark").font(.system(size: 14, weight: .bold)).foregroundStyle(Look.energy)
  }

  /// `limit`: past this goal is too much, so the ring turns to danger.
  private func ring(
    _ goal: WatchHome.Goal?, _ caption: Text, label: Text, limit: Bool = true, @ViewBuilder value: () -> some View
  ) -> some View {
    let over = limit && goal.map { GoalText.isOver($0) } ?? false
    return ZStack {
      // By opacity: a tinted face draws every opaque colour white.
      Circle().stroke((over ? Look.danger : Look.energy).opacity(0.22), lineWidth: 4.5)
      Circle()
        .trim(from: 0, to: goal.map(Today.fraction) ?? 0)
        .stroke(over ? Look.danger : Look.energy, style: StrokeStyle(lineWidth: 4.5, lineCap: .round))
        .rotationEffect(.degrees(-90))
        .widgetAccentable()
      VStack(spacing: -1) {
        value()
        caption.font(.system(size: 8, weight: .semibold, design: .rounded)).foregroundStyle(Look.muted)
          .lineLimit(1).minimumScaleFactor(0.6)
      }
      .padding(.horizontal, 6)
    }
    .padding(2.25)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label)
  }
}
