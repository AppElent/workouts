import SwiftUI
import WidgetKit

/// Foundry's complications (APP-1183, `designs/watch/watch_final.md` ›
/// Complications and Smart Stack): Over vandaag, Deze week and Start. They draw
/// the copy the watch app keeps in the app group and make no call of their own.
/// The rest timer in the Smart Stack is the iPhone's Live Activity
/// (`src/features/strength-session/data/live-activity-layout.tsx`).
@main
struct FoundryWidgets: WidgetBundle {
  var body: some Widget {
    TodayWidget()
    WeekWidget()
    StartWidget()
  }
}

// MARK: - The copy

struct HomeEntry: TimelineEntry {
  let date: Date
  let home: WatchHome?

  var day: Glance.Day { Glance.day(home, now: date, calendar: .current) }
  var week: Glance.Week { Glance.week(home, now: date, calendar: .current) }
}

/// The watch app reloads this after every answer and every wipe; on its own it
/// moves on at midnight and reads the copy again every hour.
struct HomeProvider: TimelineProvider {
  private var copy: WatchHome? { AppGroup.directory().flatMap { HomeCopy(directory: $0).read() } }

  func placeholder(in context: Context) -> HomeEntry {
    HomeEntry(date: Date(), home: Sample.home())
  }

  func getSnapshot(in context: Context, completion: @escaping (HomeEntry) -> Void) {
    // The face editor shows what the complication looks like, also unpaired.
    completion(HomeEntry(date: Date(), home: copy ?? (context.isPreview ? Sample.home() : nil)))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<HomeEntry>) -> Void) {
    let now = Date()
    let home = copy
    completion(
      Timeline(
        entries: Glance.moments(from: now, calendar: .current).map { HomeEntry(date: $0, home: home) },
        policy: .after(Glance.reload(after: now))))
  }
}

/// The design's own numbers, for the face editor and the previews.
enum Sample {
  static func home(
    day: Date = Date(), energy: WatchHome.Goal? = .init(goal: 2300, eaten: 460, left: 1840),
    protein: WatchHome.Goal? = .init(goal: 160, direction: "min", eaten: 48, left: 112),
    week: WatchHome.Week = .init(sessions: 3, volumeKg: 18240, runs: 1, runMeters: 8200)
  ) -> WatchHome {
    let parts = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: day)
    return WatchHome(
      nutrition: .init(
        date: String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!), energy: energy, protein: protein),
      week: week)
  }
}

// MARK: - Look

/// `targets/watch/Shell/Theme.swift`, as far as the complications need it.
enum Look {
  static let lime = Color(red: 0xC8 / 255, green: 0xF7 / 255, blue: 0x3C / 255)
  static let muted = Color(red: 0x9B / 255, green: 0xA0 / 255, blue: 0x95 / 255)
  static let danger = Color(red: 0xFF / 255, green: 0x6B / 255, blue: 0x6B / 255)
  static let energy = Color(red: 0xFF / 255, green: 0x9F / 255, blue: 0x0A / 255)
  static let card = Color(red: 0x1A / 255, green: 0x1C / 255, blue: 0x18 / 255)

  static func whole(_ value: Double) -> String { LoadFormat.whole(value, locale: .current) }

  /// "gisteren", "ma" within a week, else "3 dec".
  static func day(_ date: Date, now: Date) -> String {
    let calendar = Calendar.current
    let days = calendar.dateComponents([.day], from: date, to: calendar.startOfDay(for: now)).day ?? 0
    if days == 1 { return String(localized: "yesterday") }
    return date.formatted(
      (2..<7).contains(days) ? .dateTime.weekday(.abbreviated) : .dateTime.day().month(.abbreviated))
  }
}

/// The rectangle all three lines share: overline, headline, detail.
struct GlanceCard<Detail: View>: View {
  let title: Text
  let tint: Color
  let headline: Text
  var headlineTint: Color = .white
  /// Too wide to shrink in place, also on two lines.
  var isWide = false
  let detail: Detail?

  var body: some View {
    Group {
      if detail == nil, !isWide {
        card(.title3)
      } else {
        // With three lines, or with a wide headline on two, the face cuts the
        // headline off before `minimumScaleFactor` shrinks it, so the first style
        // that fits is drawn.
        ViewThatFits(in: .horizontal) {
          card(.title3)
          card(.headline)
          card(.footnote)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }

  /// Only the headline has an ideal width: the other lines shrink to fit.
  private func card(_ style: Font.TextStyle) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      title.font(.system(.caption2, design: .rounded).weight(.semibold)).textCase(.uppercase)
        .foregroundStyle(tint).lineLimit(1).minimumScaleFactor(0.8).widgetAccentable()
        .frame(idealWidth: 0, maxWidth: .infinity, alignment: .leading)
      headline.font(.system(style, design: .rounded).weight(.bold).monospacedDigit())
        .foregroundStyle(headlineTint).lineLimit(1).minimumScaleFactor(0.6)
      if let detail {
        detail.font(.system(.footnote, design: .rounded).monospacedDigit()).foregroundStyle(Look.muted)
          .frame(idealWidth: 0, maxWidth: .infinity, alignment: .leading)
      }
    }
  }
}
