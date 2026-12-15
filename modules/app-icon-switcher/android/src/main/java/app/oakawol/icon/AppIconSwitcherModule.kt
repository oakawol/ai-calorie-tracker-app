package app.oakawol.icon

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class AppIconSwitcherModule : Module() {
  private val icons = listOf(
    "default", "theme-midnight-farm", "theme-stardew-night", "theme-parchment-day", "theme-matcha-forest", "diwali", "holi", "eid", "christmas", "new-year", "independence-day", "republic-day", "raksha-bandhan", "janmashtami", "navratri", "halloween", "mango-summer", "monsoon", "winter", "makar-sankranti", "lohri", "pongal", "basant-panchami", "maha-shivratri", "ram-navami", "hanuman-jayanti", "ganesh-chaturthi", "durga-puja", "dussehra", "valentine", "ramadan", "eid-al-adha"
  )
  override fun definition() = ModuleDefinition {
    Name("AppIconSwitcher")
    AsyncFunction("setIcon") { slug: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("App context unavailable")
      require(slug in icons) { "Unknown icon" }
      val pm = context.packageManager
      icons.forEach { item ->
        val component = ComponentName(context.packageName, context.packageName + ".icon." + item.replace('-', '_'))
        pm.setComponentEnabledSetting(
          component,
          if (item == slug) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
          PackageManager.DONT_KILL_APP
        )
      }
      slug
    }
  }
}
