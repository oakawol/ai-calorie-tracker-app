import ExpoModulesCore
import Foundation
import WidgetKit

public class OakawolWidgetModule: Module {
  private let appGroup = "group.app.reshape.nutrition.widget"
  private let snapshotKey = "oakawol.widget.snapshot.v1"

  public func definition() -> ModuleDefinition {
    Name("OakawolWidget")

    Function("setSnapshot") { (json: String) -> Bool in
      guard let defaults = UserDefaults(suiteName: self.appGroup) else { return false }
      defaults.set(json, forKey: self.snapshotKey)
      defaults.synchronize()
      if #available(iOS 14.0, *) {
        WidgetCenter.shared.reloadTimelines(ofKind: "OakawolWidget")
      }
      return true
    }
  }
}
