#if DEBUG
  import SwiftUI
  import WidgetKit

  // Every complication in every family and state (APP-1183), for Xcode's canvas.

  private let over = Sample.home(
    energy: .init(goal: 2300, eaten: 2510, left: -210), protein: .init(goal: 160, direction: "min", eaten: 168, left: -8))
  private let states: [WatchHome?] = [
    Sample.home(), over, Sample.home(energy: nil), Sample.home(energy: nil, protein: nil),
    Sample.home(day: Date().addingTimeInterval(-86400)), nil,
  ]

  #Preview("Today circular", as: .accessoryCircular) {
    TodayWidget()
  } timeline: {
    for home in states { HomeEntry(date: Date(), home: home) }
  }

  #Preview("Today rectangular", as: .accessoryRectangular) {
    TodayWidget()
  } timeline: {
    for home in states { HomeEntry(date: Date(), home: home) }
  }

  #Preview("Week", as: .accessoryRectangular) {
    WeekWidget()
  } timeline: {
    HomeEntry(date: Date(), home: Sample.home())
    HomeEntry(
      date: Date(),
      home: Sample.home(
        week: .init(sessions: 5, volumeKg: 118_240, runs: 3, runMeters: 32400, rides: 2, rideMeters: 84000)))
    HomeEntry(date: Date(), home: Sample.home(week: .init(from: "2026-11-30", sessions: 1)))
    HomeEntry(date: Date(), home: nil)
  }

  #Preview("Start", as: .accessoryCircular) {
    StartWidget()
  } timeline: {
    StartEntry(date: Date())
  }
#endif
