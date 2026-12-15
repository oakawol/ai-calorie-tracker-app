import ExpoModulesCore
import UIKit

public class AppIconSwitcherModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppIconSwitcher")
    AsyncFunction("getIcon") { (promise: Promise) in
      DispatchQueue.main.async {
        promise.resolve(UIApplication.shared.alternateIconName ?? "default")
      }
    }
    AsyncFunction("setIcon") { (slug: String, promise: Promise) in
      DispatchQueue.main.async {
        guard UIApplication.shared.supportsAlternateIcons else {
          promise.reject("E_ICON_UNSUPPORTED", "Alternate icons are not supported on this device")
          return
        }
        let name: String? = slug == "default" ? nil : slug
        if UIApplication.shared.alternateIconName == name {
          promise.resolve(slug)
          return
        }
        UIApplication.shared.setAlternateIconName(name) { error in
          if let error {
            promise.reject("E_ICON_SWITCH", error.localizedDescription)
          } else {
            promise.resolve(slug)
          }
        }
      }
    }
  }
}
