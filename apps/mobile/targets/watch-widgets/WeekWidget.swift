import SwiftUI
import WidgetKit

/// "Deze week": Strength Sessions, their volume, Runs and Rides since Monday.
/// Its tap opens the Vandaag module, which has the week at its foot.
struct WeekWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "week", provider: HomeProvider()) { entry in
      WeekGlanceView(glance: entry.week)
        .widgetURL(WatchLink.today.url)
        .containerBackground(for: .widget) { Look.card }
    }
    .configurationDisplayName(Text("This week"))
    .description(Text("Sessions, volume, runs and rides since Monday."))
    .supportedFamilies([.accessoryRectangular])
  }
}

struct WeekGlanceView: View {
  let glance: Glance.Week

  var body: some View {
    switch glance {
    case .waiting:
      GlanceCard(title: Text("This week"), tint: Look.lime, headline: Text("Open Foundry")) {
        Text("No copy on this watch yet").lineLimit(1).minimumScaleFactor(0.7)
      }
    case let .week(week, current):
      GlanceCard(
        title: current ? Text("This week") : Text("Week of \(monday(week))"), tint: Look.lime,
        headline: Text("\(week.sessions) sessions")
      ) {
        // Nothing but sessions: no second line. Runs and Rides in one line leave
        // no room for their distances.
        Text(verbatim: line(week, distances: week.runs == 0 || week.rides == 0))
          .lineLimit(1).minimumScaleFactor(0.65)
      }
    }
  }

  private func monday(_ week: WatchHome.Week) -> String {
    week.from.flatMap { LocalDay.date($0, calendar: .current) }?.formatted(.dateTime.day().month(.abbreviated)) ?? "–"
  }

  /// "18.240 kg · 1 run 8,2 km".
  private func line(_ week: WatchHome.Week, distances: Bool) -> String {
    var parts: [String] = []
    if let volume = week.volumeKg, volume > 0 { parts.append(LoadFormat.volume(kg: volume, locale: .current)) }
    if week.runs > 0 {
      parts.append(part(String(localized: "\(week.runs) runs"), distances ? week.runMeters : nil))
    }
    if week.rides > 0 {
      parts.append(part(String(localized: "\(week.rides) rides"), distances ? week.rideMeters : nil))
    }
    return parts.joined(separator: " · ")
  }

  private func part(_ count: String, _ meters: Double?) -> String {
    guard let meters, meters > 0 else { return count }
    return "\(count) \(LoadFormat.distance(meters: meters, locale: .current))"
  }
}
