import SwiftUI
import WidgetKit

struct StartEntry: TimelineEntry {
  let date: Date
}

struct StartProvider: TimelineProvider {
  func placeholder(in context: Context) -> StartEntry { StartEntry(date: Date()) }
  func getSnapshot(in context: Context, completion: @escaping (StartEntry) -> Void) {
    completion(StartEntry(date: Date()))
  }
  func getTimeline(in context: Context, completion: @escaping (Timeline<StartEntry>) -> Void) {
    completion(Timeline(entries: [StartEntry(date: Date())], policy: .never))
  }
}

/// The Foundry glyph: opens the running session, or the module list.
struct StartWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "start", provider: StartProvider()) { _ in
      StartGlanceView()
        .widgetURL(WatchLink.start.url)
        .containerBackground(for: .widget) { Look.card }
    }
    .configurationDisplayName(Text("Start"))
    .description(Text("Opens your session, or Foundry."))
    .supportedFamilies([.accessoryCircular])
  }
}

struct StartGlanceView: View {
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    ZStack {
      // A tinted face draws every opaque fill white.
      if mode == .fullColor { Circle().fill(Look.card) } else { AccessoryWidgetBackground() }
      Image(systemName: "dumbbell.fill").font(.system(size: 20, weight: .semibold)).foregroundStyle(Look.lime)
        .widgetAccentable()
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Open Foundry"))
  }
}
