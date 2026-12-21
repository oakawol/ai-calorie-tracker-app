import SwiftUI
import WidgetKit

private let appGroup = "group.app.reshape.nutrition.widget"
private let snapshotKey = "oakawol.widget.snapshot.v1"

struct OakawolSnapshot: Codable {
  var date: String
  var caloriesLeft: Double
  var caloriesGoal: Double
  var baseCaloriesGoal: Double?
  var caloriesEaten: Double
  var proteinLeft: Double
  var proteinGoal: Double
  var proteinEaten: Double
  var fiberValue: Double
  var fiberGoal: Double
  var fiberEaten: Double
  var fiberOver: Bool
  var fiberKnown: Bool?
  var dayCutoffHour: Int?
  var caloriesState: String?
  var proteinState: String?
  var fiberState: String?
  var theme: String
  var avatarId: String
  var updatedAt: String

  // No fake nutrition numbers. Empty means open the app first.
  static let placeholder = OakawolSnapshot(
    date: "", caloriesLeft: 0, caloriesGoal: 0, baseCaloriesGoal: nil, caloriesEaten: 0,
    proteinLeft: 0, proteinGoal: 0, proteinEaten: 0,
    fiberValue: 0, fiberGoal: 0, fiberEaten: 0, fiberOver: false, fiberKnown: false,
    dayCutoffHour: 0, caloriesState: "OPEN", proteinState: "OPEN", fiberState: "OPEN",
    theme: "pure_dark", avatarId: "male-01", updatedAt: ""
  )

  var hasData: Bool { !date.isEmpty }
  var cutoffHour: Int { max(0, min(6, dayCutoffHour ?? 0)) }

  // Shown zero always reads DONE, never 0 LEFT or 0 OVER, even
  // for an older snapshot saved before rounding was fixed.
  var caloriesDisplayState: String {
    if Int(caloriesLeft.rounded()) == 0 { return "DONE" }
    return caloriesState ?? (caloriesEaten > caloriesGoal ? "OVER" : caloriesEaten == caloriesGoal ? "DONE" : "LEFT")
  }
  var proteinDisplayState: String {
    if (proteinLeft * 10).rounded() == 0 { return "DONE" }
    return proteinState ?? (proteinEaten > proteinGoal ? "EXTRA" : proteinEaten == proteinGoal ? "DONE" : "LEFT")
  }
  var fiberDisplayState: String {
    if fiberKnown == false { return "UNKNOWN" }
    if (fiberValue * 10).rounded() == 0 { return "DONE" }
    return fiberState ?? (fiberOver ? "EXTRA" : fiberEaten == fiberGoal ? "DONE" : "LEFT")
  }

  func resetForNewDay() -> OakawolSnapshot {
    var copy = self
    copy.caloriesEaten = 0
    // New day reset uses the base goal without step extra.
    // Older snapshots have no base goal and keep the old reset.
    copy.caloriesGoal = copy.baseCaloriesGoal ?? copy.caloriesGoal
    copy.caloriesLeft = copy.caloriesGoal
    copy.proteinEaten = 0
    copy.proteinLeft = copy.proteinGoal
    copy.fiberEaten = 0
    copy.fiberValue = copy.fiberGoal
    copy.fiberOver = false
    copy.fiberKnown = true
    copy.caloriesState = "LEFT"
    copy.proteinState = "LEFT"
    copy.fiberState = "LEFT"
    return copy
  }
}

struct OakawolEntry: TimelineEntry {
  let date: Date
  let snapshot: OakawolSnapshot
}

struct OakawolProvider: TimelineProvider {
  func placeholder(in context: Context) -> OakawolEntry {
    OakawolEntry(date: Date(), snapshot: .placeholder)
  }

  func getSnapshot(in context: Context, completion: @escaping (OakawolEntry) -> Void) {
    completion(OakawolEntry(date: Date(), snapshot: loadSnapshot(for: Date())))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<OakawolEntry>) -> Void) {
    let now = Date()
    let calendar = Calendar.current
    let cutoff = rawSnapshot()?.cutoffHour ?? 0
    let resetAt = calendar.nextDate(after: now, matching: DateComponents(hour: cutoff, minute: 0, second: 5), matchingPolicy: .nextTime) ?? now.addingTimeInterval(3600)
    let current = OakawolEntry(date: now, snapshot: loadSnapshot(for: now))
    let reset = OakawolEntry(date: resetAt, snapshot: loadSnapshot(for: resetAt))
    completion(Timeline(entries: [current, reset], policy: .after(resetAt)))
  }

  private func rawSnapshot() -> OakawolSnapshot? {
    guard
      let defaults = UserDefaults(suiteName: appGroup),
      let json = defaults.string(forKey: snapshotKey),
      let data = json.data(using: .utf8),
      let snapshot = try? JSONDecoder().decode(OakawolSnapshot.self, from: data)
    else { return nil }
    return snapshot
  }

  private func loadSnapshot(for date: Date) -> OakawolSnapshot {
    guard let snapshot = rawSnapshot() else { return .placeholder }
    let diaryDate = Calendar.current.date(byAdding: .hour, value: -snapshot.cutoffHour, to: date) ?? date
    let formatter = DateFormatter()
    formatter.calendar = Calendar.current
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return snapshot.date == formatter.string(from: diaryDate) ? snapshot : snapshot.resetForNewDay()
  }
}

struct WidgetTheme {
  let background: [Color]
  let plank: Color
  let frame: Color
  let text: Color
  let muted: Color
  let button: Color

  static func named(_ name: String) -> WidgetTheme {
    if name == "light" {
      return WidgetTheme(background: [.white, Color(red: 0.96, green: 0.96, blue: 0.96)], plank: Color.black.opacity(0.06), frame: Color.black.opacity(0.16), text: .black, muted: Color.black.opacity(0.62), button: .black)
    }
    return WidgetTheme(background: [.black, Color(red: 0.08, green: 0.08, blue: 0.08)], plank: Color.white.opacity(0.07), frame: Color.white.opacity(0.18), text: .white, muted: Color.white.opacity(0.72), button: .white)
  }
}

struct PlankBackground: View {
  let theme: WidgetTheme
  var body: some View {
    ZStack {
      LinearGradient(colors: theme.background, startPoint: .topLeading, endPoint: .bottomTrailing)
      VStack(spacing: 0) {
        ForEach(0..<6, id: \.self) { _ in
          Rectangle().fill(theme.plank).frame(height: 1)
          Spacer(minLength: 0)
        }
      }
      RoundedRectangle(cornerRadius: 24, style: .continuous)
        .stroke(theme.frame, lineWidth: 3)
        .padding(1.5)
      VStack {
        HStack {
          Nail(); Spacer(); Nail()
        }
        Spacer()
        HStack {
          Nail(); Spacer(); Nail()
        }
      }
      .padding(9)
    }
  }
}

struct Nail: View {
  var body: some View {
    Circle().fill(Color(red: 0.96, green: 0.76, blue: 0.38)).frame(width: 5, height: 5)
      .overlay(Circle().stroke(Color.black.opacity(0.35), lineWidth: 0.7))
  }
}

struct PrimaryLogo: View {
  var body: some View {
    Image("OakawolLogo")
      .resizable()
      .scaledToFit()
      .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
      .accessibilityLabel("Oakawol logo")
  }
}

struct CuteSprite: View {
  let avatarId: String
  var body: some View {
    let female = avatarId.hasPrefix("female")
    ZStack {
      RoundedRectangle(cornerRadius: 7).fill(female ? Color(red: 0.95, green: 0.45, blue: 0.65) : Color(red: 0.20, green: 0.62, blue: 0.45))
        .frame(width: 24, height: 20).offset(y: 14)
      Circle().fill(Color(red: 0.98, green: 0.80, blue: 0.62)).frame(width: 30, height: 30).offset(y: -4)
      Capsule().fill(Color(red: 0.24, green: 0.14, blue: 0.08)).frame(width: 32, height: 13).offset(y: -15)
      if female {
        Circle().fill(Color(red: 0.98, green: 0.55, blue: 0.72)).frame(width: 8, height: 8).offset(x: 13, y: -17)
      }
      Circle().fill(Color.black).frame(width: 4.5, height: 5.5).offset(x: -6, y: -3)
      Circle().fill(Color.black).frame(width: 4.5, height: 5.5).offset(x: 6, y: -3)
      Circle().fill(Color.white).frame(width: 1.6, height: 1.6).offset(x: -5, y: -4.5)
      Circle().fill(Color.white).frame(width: 1.6, height: 1.6).offset(x: 7, y: -4.5)
      Circle().fill(Color(red: 1.0, green: 0.62, blue: 0.70).opacity(0.9)).frame(width: 7, height: 5).offset(x: -10, y: 2)
      Circle().fill(Color(red: 1.0, green: 0.62, blue: 0.70).opacity(0.9)).frame(width: 7, height: 5).offset(x: 10, y: 2)
      Capsule().fill(Color(red: 0.55, green: 0.25, blue: 0.20)).frame(width: 7, height: 3).offset(y: 4)
    }
    .frame(width: 36, height: 44)
  }
}

struct NutrientRing: View {
  let label: String
  let value: String
  let state: String
  let fraction: Double
  let color: Color
  let theme: WidgetTheme
  let compact: Bool

  var body: some View {
    ZStack {
      Circle().stroke(theme.text.opacity(0.14), lineWidth: compact ? 7 : 9)
      Circle()
        .trim(from: 0, to: max(0.015, min(1, fraction)))
        .stroke(color, style: StrokeStyle(lineWidth: compact ? 7 : 9, lineCap: .round))
        .rotationEffect(.degrees(-90))
      VStack(spacing: 1) {
        Text(label).font(.system(size: compact ? 10 : 12, weight: .semibold)).foregroundColor(theme.muted)
        Text(value).font(.system(size: compact ? 18 : 23, weight: .bold, design: .rounded)).foregroundColor(theme.text)
          .minimumScaleFactor(0.72).lineLimit(1)
        Text(state).font(.system(size: compact ? 8 : 10, weight: .bold)).foregroundColor(theme.muted)
      }
      .padding(compact ? 10 : 13)
    }
  }
}

struct WoodButton: View {
  let icon: String
  let label: String
  let url: String
  let theme: WidgetTheme
  var body: some View {
    Link(destination: URL(string: url)!) {
      Image(systemName: icon)
        .font(.system(size: 17, weight: .bold))
        .foregroundColor(Color(red: 0.24, green: 0.15, blue: 0.08))
        .frame(width: 42, height: 36)
        .background(theme.button)
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(theme.frame, lineWidth: 2))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }
    .accessibilityLabel(label)
  }
}

struct OakawolWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: OakawolEntry

  private func fraction(_ eaten: Double, _ goal: Double) -> Double {
    goal > 0 ? max(0, min(1, eaten / goal)) : 0
  }
  private func oneDecimal(_ value: Double) -> String {
    value.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(value)) : String(format: "%.1f", value)
  }

  var body: some View {
    let snap = entry.snapshot
    if family == .accessoryCircular {
      return AnyView(
        Gauge(value: fraction(snap.caloriesEaten, snap.caloriesGoal)) {
          Image(systemName: "flame.fill")
        } currentValueLabel: {
          Text(snap.hasData ? String(Int(snap.caloriesLeft.rounded())) : "?")
            .font(.system(size: 15, weight: .bold, design: .rounded))
            .minimumScaleFactor(0.6)
        }
        .gaugeStyle(.accessoryCircular)
        .widgetURL(URL(string: "reshape://log"))
      )
    }
    if family == .accessoryRectangular {
      return AnyView(
        VStack(alignment: .leading, spacing: 2) {
          Label("Oakawol", systemImage: "flame.fill")
            .font(.system(size: 13, weight: .bold))
          Text(snap.hasData ? "\(Int(snap.caloriesLeft.rounded())) kcal \(snap.caloriesDisplayState.lowercased())" : "Open Oakawol")
            .font(.system(size: 15, weight: .semibold, design: .rounded))
          Text(snap.hasData ? "Protein \(oneDecimal(snap.proteinLeft))g \(snap.proteinDisplayState.lowercased())" : "Calories unknown")
            .font(.system(size: 12))
            .foregroundStyle(.secondary)
        }
        .widgetURL(URL(string: "reshape://log"))
      )
    }
    if family == .accessoryInline {
      return AnyView(
        Text(snap.hasData ? "\(Int(snap.caloriesLeft.rounded())) kcal \(snap.caloriesDisplayState.lowercased()) today" : "Open Oakawol")
          .widgetURL(URL(string: "reshape://log"))
      )
    }
    let theme = WidgetTheme.named(snap.theme)
    let compact = family == .systemSmall
    return AnyView(VStack(spacing: compact ? 6 : 9) {
      if compact {
        NutrientRing(label: "Calories", value: snap.hasData ? String(Int(snap.caloriesLeft.rounded())) : "?", state: snap.hasData ? snap.caloriesDisplayState : "OPEN", fraction: fraction(snap.caloriesEaten, snap.caloriesGoal), color: Color(red: 0.42, green: 0.68, blue: 1.0), theme: theme, compact: true)
      } else {
        HStack(spacing: 12) {
          NutrientRing(label: "Calories", value: snap.hasData ? String(Int(snap.caloriesLeft.rounded())) : "?", state: snap.hasData ? snap.caloriesDisplayState : "OPEN", fraction: fraction(snap.caloriesEaten, snap.caloriesGoal), color: Color(red: 0.42, green: 0.68, blue: 1.0), theme: theme, compact: false)
          NutrientRing(label: "Protein", value: snap.hasData ? oneDecimal(snap.proteinLeft) + "g" : "?", state: snap.hasData ? snap.proteinDisplayState : "OPEN", fraction: fraction(snap.proteinEaten, snap.proteinGoal), color: Color(red: 0.98, green: 0.72, blue: 0.42), theme: theme, compact: false)
          NutrientRing(label: "Fiber", value: !snap.hasData || snap.fiberKnown == false ? "?" : oneDecimal(snap.fiberValue) + "g", state: !snap.hasData ? "OPEN" : snap.fiberKnown == false ? "UNKNOWN" : snap.fiberDisplayState, fraction: snap.fiberKnown == false ? 0 : fraction(snap.fiberEaten, snap.fiberGoal), color: Color(red: 0.55, green: 0.92, blue: 0.58), theme: theme, compact: false)
        }
      }
      HStack(spacing: 7) {
        PrimaryLogo().frame(width: compact ? 25 : 31, height: compact ? 25 : 31)
        if !compact {
          VStack(alignment: .leading, spacing: -2) {
            Text("oakawol").font(.system(size: 20, weight: .heavy, design: .rounded)).foregroundColor(theme.text)
            Text("CALORIE TRACKER").font(.system(size: 7, weight: .bold)).tracking(1.2).foregroundColor(theme.muted)
          }
          CuteSprite(avatarId: snap.avatarId).scaleEffect(0.82).frame(width: 30, height: 37)
        }
        Spacer(minLength: 2)
        WoodButton(icon: "sparkles", label: "AI food log", url: "reshape://log?mode=Search", theme: theme)
        WoodButton(icon: "camera.fill", label: "Photo food log", url: "reshape://log?mode=Photo", theme: theme)
        WoodButton(icon: "mic.fill", label: "Voice food log", url: "reshape://log?mode=Voice", theme: theme)
      }
    }
    .padding(compact ? 12 : 16)
    .containerBackground(for: .widget) { PlankBackground(theme: theme) }
    .widgetURL(URL(string: "reshape://log")))
  }
}

struct OakawolWidget: Widget {
  let kind = "OakawolWidget"
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: OakawolProvider()) { entry in
      OakawolWidgetView(entry: entry)
    }
    .configurationDisplayName("Oakawol Calories")
    .description("Calories protein and fiber left today on Home and Lock Screen with quick food logging.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

@main
struct OakawolWidgetBundle: WidgetBundle {
  var body: some Widget { OakawolWidget() }
}
