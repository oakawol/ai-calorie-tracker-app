import ActivityKit
import SwiftUI
import WidgetKit

struct ReshapeActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var caloriesRemaining: Int
        var proteinRemaining: Int
        var streak: Int
    }

    var dailyGoalCalories: Int
}

@available(iOS 16.1, *)
struct ReshapeLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: ReshapeActivityAttributes.self) { context in
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Reshape")
                        .font(.caption.bold())
                        .foregroundColor(Color(red: 1.0, green: 0.42, blue: 0.29))
                    Text("\(context.state.caloriesRemaining) kcal left")
                        .font(.title3.bold())
                        .foregroundColor(.white)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 4) {
                    Text("🔥 \(context.state.streak)d")
                        .font(.caption.bold())
                        .foregroundColor(.orange)
                    Text("\(context.state.proteinRemaining)g protein")
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(.green)
                }
            }
            .padding()
            .activityBackgroundTint(Color(red: 0.04, green: 0.04, blue: 0.06))
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text("🔥 \(context.state.streak)d")
                        .font(.caption.bold())
                        .foregroundColor(.orange)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text("\(context.state.proteinRemaining)g P")
                        .font(.caption.bold())
                        .foregroundColor(.green)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text("\(context.state.caloriesRemaining) kcal remaining today")
                        .font(.headline)
                        .foregroundColor(.white)
                }
            } compactLeading: {
                Text("🔥 \(context.state.streak)d")
                    .font(.caption2.bold())
            } compactTrailing: {
                Text("\(context.state.caloriesRemaining)")
                    .font(.caption2.bold())
                    .foregroundColor(Color(red: 1.0, green: 0.42, blue: 0.29))
            } minimal: {
                Text("🔥")
            }
        }
    }
}
