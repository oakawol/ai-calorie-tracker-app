package app.oakawol.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OakawolWidgetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OakawolWidget")

    Function("setSnapshot") { json: String ->
      val context = appContext.reactContext ?: return@Function false
      context.getSharedPreferences("oakawol_widget", Context.MODE_PRIVATE)
        .edit()
        .putString("oakawol.widget.snapshot.v1", json)
        .apply()
      val manager = AppWidgetManager.getInstance(context)
      val component = ComponentName(context.packageName, "app.reshape.nutrition.OakawolWidgetProvider")
      val ids = manager.getAppWidgetIds(component)
      if (ids.isNotEmpty()) {
        val intent = Intent(context, Class.forName("app.reshape.nutrition.OakawolWidgetProvider")).apply {
          action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
          putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        }
        context.sendBroadcast(intent)
      }
      true
    }
  }
}
