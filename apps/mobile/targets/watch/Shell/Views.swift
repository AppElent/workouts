import SwiftUI

/// The spike's screens: "Not paired" until the phone's key arrives, then the
/// active session's "Next set (Now)" (`designs/watch/watch_final.md`).
struct RootView: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    NavigationStack {
      if let pairing = store.pairing {
        if let session = store.session, let next = NextSet.of(session) {
          NextSetView(session: session.name, next: next, pairing: pairing)
        } else {
          MessageView(title: "No active session", detail: "Start a session on your iPhone.")
        }
      } else {
        MessageView(title: "Open Foundry on your iPhone", detail: "Then your watch pairs by itself.")
      }
    }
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

/// Mirrors the phone's Now card: overline exercise · set n/m, the planned load
/// and reps, a dot per set (done lime, current white) and the "Log set" pill.
struct NextSetView: View {
  let session: String
  let next: NextSet
  let pairing: Pairing

  private var locale: Locale { Locale(identifier: pairing.locale) }

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text("\(next.exercise) · Set \(next.setIndex)/\(next.setCount)")
        .font(.system(.caption2, design: .rounded).weight(.semibold))
        .textCase(.uppercase)
        .foregroundStyle(Theme.muted)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
      Text(LoadFormat.line(kg: next.kg, reps: next.reps, unit: pairing.units, locale: locale))
        .font(.system(size: 30, weight: .bold, design: .rounded).monospacedDigit())
        .foregroundStyle(Theme.ink)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
      SetDots(dots: next.dots)
      Spacer(minLength: 0)
      Button {
        // Logging a set is APP-1181; the spike only draws the pill.
      } label: {
        Text("Log set")
          .font(.system(.body, design: .rounded).weight(.semibold))
          .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
      }
      .buttonStyle(.plain)
      .foregroundStyle(Theme.onLime)
      .background(Theme.lime, in: Capsule())
    }
    .navigationTitle(session)
    .navigationBarTitleDisplayMode(.inline)
  }
}

struct SetDots: View {
  let dots: [NextSet.Dot]

  var body: some View {
    HStack(spacing: 6) {
      ForEach(Array(dots.enumerated()), id: \.offset) { _, dot in
        if dot == .open {
          Circle().strokeBorder(Theme.muted, lineWidth: 1.5).frame(width: 8, height: 8)
        } else {
          Circle().fill(dot == .done ? Theme.lime : Theme.ink).frame(width: 8, height: 8)
        }
      }
    }
    .accessibilityHidden(true)
  }
}
