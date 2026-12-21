package app.reshape.nutrition

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

class OakawolWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { updateWidget(context, manager, it) }
  }

  private fun updateWidget(context: Context, manager: AppWidgetManager, id: Int) {
    val views = RemoteViews(context.packageName, R.layout.oakawol_widget)
    val prefs = context.getSharedPreferences("oakawol_widget", Context.MODE_PRIVATE)
    val raw = prefs.getString("oakawol.widget.snapshot.v1", null)
    val json = try { if (raw == null) JSONObject() else JSONObject(raw) } catch (_: Exception) { JSONObject() }
    val hasSnapshot = raw != null && json.optString("date").isNotEmpty()
    val cutoff = json.optInt("dayCutoffHour", 0).coerceIn(0, 6)
    val diaryNow = Calendar.getInstance().apply { add(Calendar.HOUR_OF_DAY, -cutoff) }
    val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(diaryNow.time)
    val sameDay = hasSnapshot && json.optString("date") == today
    fun value(key: String, fallback: Double): Double = if (sameDay) json.optDouble(key, fallback) else fallback
    val caloriesGoal = json.optDouble("caloriesGoal", 1873.0)
    val proteinGoal = json.optDouble("proteinGoal", 110.0)
    val fiberGoal = json.optDouble("fiberGoal", 30.0)
    // No snapshot means unknown. Never show sample nutrition numbers.
    views.setTextViewText(R.id.widget_calories, if (hasSnapshot) value("caloriesLeft", caloriesGoal).toInt().toString() else "?")
    views.setTextViewText(R.id.widget_calories_state, when {
      !hasSnapshot -> "OPEN"
      sameDay && json.has("caloriesState") -> json.optString("caloriesState", "LEFT")
      sameDay && json.optDouble("caloriesEaten") > caloriesGoal -> "OVER"
      sameDay && json.optDouble("caloriesEaten") == caloriesGoal -> "DONE"
      else -> "LEFT"
    })
    views.setTextViewText(R.id.widget_protein, if (hasSnapshot) trim(value("proteinLeft", proteinGoal)) + "g" else "?")
    views.setTextViewText(R.id.widget_protein_state, when {
      !hasSnapshot -> "OPEN"
      sameDay && json.has("proteinState") -> json.optString("proteinState", "LEFT")
      sameDay && json.optDouble("proteinEaten") > proteinGoal -> "EXTRA"
      sameDay && json.optDouble("proteinEaten") == proteinGoal -> "DONE"
      else -> "LEFT"
    })
    val fiberKnown = !sameDay || !json.has("fiberKnown") || json.optBoolean("fiberKnown", true)
    views.setTextViewText(R.id.widget_fiber, if (hasSnapshot && fiberKnown) trim(value("fiberValue", fiberGoal)) + "g" else "?")
    views.setTextViewText(R.id.widget_fiber_state, when {
      !hasSnapshot -> "OPEN"
      !fiberKnown -> "UNKNOWN"
      sameDay && json.has("fiberState") -> json.optString("fiberState", "LEFT")
      sameDay && json.optBoolean("fiberOver") -> "EXTRA"
      sameDay && json.optDouble("fiberEaten") == fiberGoal -> "DONE"
      else -> "LEFT"
    })
    views.setOnClickPendingIntent(R.id.widget_ai, linkIntent(context, "reshape://log?mode=Search", 1))
    views.setOnClickPendingIntent(R.id.widget_camera, linkIntent(context, "reshape://log?mode=Photo", 2))
    views.setOnClickPendingIntent(R.id.widget_voice, linkIntent(context, "reshape://log?mode=Voice", 3))
    views.setOnClickPendingIntent(R.id.widget_root, linkIntent(context, "reshape://log", 4))
    manager.updateAppWidget(id, views)
  }

  private fun trim(value: Double): String = if (value % 1.0 == 0.0) value.toInt().toString() else String.format(Locale.US, "%.1f", value)

  private fun linkIntent(context: Context, url: String, requestCode: Int): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}
