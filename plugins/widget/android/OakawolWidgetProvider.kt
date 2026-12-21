package app.reshape.nutrition

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import kotlin.math.roundToInt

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
    // Android ditto iOS: same theme, same avatar, same diary day
    // cutoff from the shared snapshot. Native widget code, so this
    // ships in a new APK and IPA, never in an OTA update.
    val lightTheme = json.optString("theme") == "light"
    val avatarId = json.optString("avatarId", "male-01")
    val femaleAvatar = avatarId.startsWith("female")
    val textColor = Color.parseColor(if (lightTheme) "#000000" else "#FFFFFF")
    val mutedColor = Color.parseColor(if (lightTheme) "#9E000000" else "#B8FFFFFF")
    views.setInt(R.id.widget_root, "setBackgroundResource",
      if (lightTheme) R.drawable.oakawol_widget_background_light else R.drawable.oakawol_widget_background)
    // Ring images are drawn below from the real eaten fraction.
    // A static full ring would claim goal done at any amount.
    for (id in listOf(R.id.widget_calories, R.id.widget_protein, R.id.widget_fiber, R.id.widget_brand)) {
      views.setTextColor(id, textColor)
    }
    for (id in listOf(
      R.id.widget_calories_label, R.id.widget_calories_state,
      R.id.widget_protein_label, R.id.widget_protein_state,
      R.id.widget_fiber_label, R.id.widget_fiber_state,
    )) {
      views.setTextColor(id, mutedColor)
    }
    val buttonBackground = if (lightTheme) R.drawable.oakawol_widget_button_light else R.drawable.oakawol_widget_button_dark
    for (id in listOf(R.id.widget_ai, R.id.widget_camera, R.id.widget_voice)) {
      views.setInt(id, "setBackgroundResource", buttonBackground)
    }
    views.setTextColor(R.id.widget_ai, Color.parseColor(if (lightTheme) "#FFFFFF" else "#3D2712"))
    views.setInt(R.id.widget_avatar, "setBackgroundResource",
      if (femaleAvatar) R.drawable.oakawol_avatar_female else R.drawable.oakawol_avatar_male)
    views.setContentDescription(R.id.widget_avatar, "Your avatar")
    val cutoff = json.optInt("dayCutoffHour", 0).coerceIn(0, 6)
    val diaryNow = Calendar.getInstance().apply { add(Calendar.HOUR_OF_DAY, -cutoff) }
    val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(diaryNow.time)
    val sameDay = hasSnapshot && json.optString("date") == today
    fun value(key: String, fallback: Double): Double = if (sameDay) json.optDouble(key, fallback) else fallback
    val caloriesGoal = json.optDouble("caloriesGoal", 1873.0)
    // New day reset uses the base goal without step extra.
    // Older snapshots have no base goal and keep the old reset.
    val baseCaloriesGoal = if (json.has("baseCaloriesGoal")) json.optDouble("baseCaloriesGoal", caloriesGoal) else caloriesGoal
    val proteinGoal = json.optDouble("proteinGoal", 110.0)
    val fiberGoal = json.optDouble("fiberGoal", 30.0)
    // No snapshot means unknown. Never show sample nutrition numbers.
    // Shown zero always reads DONE, never 0 LEFT or 0 OVER, even
    // for an older snapshot saved before rounding was fixed.
    val caloriesLeft = value("caloriesLeft", baseCaloriesGoal)
    val proteinLeft = value("proteinLeft", proteinGoal)
    val fiberLeft = value("fiberValue", fiberGoal)
    val fiberKnown = !sameDay || !json.has("fiberKnown") || json.optBoolean("fiberKnown", true)
    views.setTextViewText(R.id.widget_calories, if (hasSnapshot) caloriesLeft.roundToInt().toString() else "?")
    views.setTextViewText(R.id.widget_calories_state, when {
      !hasSnapshot -> "OPEN"
      caloriesLeft.roundToInt() == 0 -> "DONE"
      sameDay && json.has("caloriesState") -> json.optString("caloriesState", "LEFT")
      sameDay && json.optDouble("caloriesEaten") > caloriesGoal -> "OVER"
      sameDay && json.optDouble("caloriesEaten") == caloriesGoal -> "DONE"
      else -> "LEFT"
    })
    views.setTextViewText(R.id.widget_protein, if (hasSnapshot) trim(proteinLeft) + "g" else "?")
    views.setTextViewText(R.id.widget_protein_state, when {
      !hasSnapshot -> "OPEN"
      trim(proteinLeft) == "0" || trim(proteinLeft) == "0.0" -> "DONE"
      sameDay && json.has("proteinState") -> json.optString("proteinState", "LEFT")
      sameDay && json.optDouble("proteinEaten") > proteinGoal -> "EXTRA"
      sameDay && json.optDouble("proteinEaten") == proteinGoal -> "DONE"
      else -> "LEFT"
    })
    views.setTextViewText(R.id.widget_fiber, if (hasSnapshot && fiberKnown) trim(fiberLeft) + "g" else "?")
    views.setTextViewText(R.id.widget_fiber_state, when {
      !hasSnapshot -> "OPEN"
      !fiberKnown -> "UNKNOWN"
      trim(fiberLeft) == "0" || trim(fiberLeft) == "0.0" -> "DONE"
      sameDay && json.has("fiberState") -> json.optString("fiberState", "LEFT")
      sameDay && json.optBoolean("fiberOver") -> "EXTRA"
      sameDay && json.optDouble("fiberEaten") == fiberGoal -> "DONE"
      else -> "LEFT"
    })
    // Android ditto iOS ring fraction: eaten over goal, clamped,
    // with the same small minimum arc. New day and unknown fiber
    // start at zero. Native widget code, so this ships in a new
    // APK, never in an OTA update.
    fun ringFraction(eatenKey: String, goal: Double): Double {
      if (!hasSnapshot || !sameDay || goal <= 0) return 0.0
      return (json.optDouble(eatenKey, 0.0) / goal).coerceIn(0.0, 1.0)
    }
    views.setImageViewBitmap(
      R.id.widget_ring_calories_image,
      ringBitmap(ringFraction("caloriesEaten", caloriesGoal), "#6BA8FF", lightTheme),
    )
    views.setImageViewBitmap(
      R.id.widget_ring_protein_image,
      ringBitmap(ringFraction("proteinEaten", proteinGoal), "#F9B86B", lightTheme),
    )
    views.setImageViewBitmap(
      R.id.widget_ring_fiber_image,
      ringBitmap(if (fiberKnown) ringFraction("fiberEaten", fiberGoal) else 0.0, "#8CEB94", lightTheme),
    )
    views.setOnClickPendingIntent(R.id.widget_ai, linkIntent(context, "reshape://log?mode=Search", 1))
    views.setOnClickPendingIntent(R.id.widget_camera, linkIntent(context, "reshape://log?mode=Photo", 2))
    views.setOnClickPendingIntent(R.id.widget_voice, linkIntent(context, "reshape://log?mode=Voice", 3))
    views.setOnClickPendingIntent(R.id.widget_root, linkIntent(context, "reshape://log", 4))
    manager.updateAppWidget(id, views)
  }

  private fun ringBitmap(fraction: Double, color: String, lightTheme: Boolean): Bitmap {
    // Keep each bitmap small. Three large bitmaps in one widget
    // update can pass the Android binder size limit.
    val size = 192
    val stroke = 14f
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    val center = size / 2f
    val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.FILL
      this.color = Color.parseColor(if (lightTheme) "#FFFFFF" else "#141414")
    }
    canvas.drawCircle(center, center, center - stroke / 2f, fillPaint)
    val bounds = RectF(stroke / 2f, stroke / 2f, size - stroke / 2f, size - stroke / 2f)
    val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = stroke
      this.color = Color.parseColor(if (lightTheme) "#24000000" else "#24FFFFFF")
    }
    canvas.drawArc(bounds, 0f, 360f, false, trackPaint)
    val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeWidth = stroke
      strokeCap = Paint.Cap.ROUND
      this.color = Color.parseColor(color)
    }
    val sweep = (fraction.coerceIn(0.0, 1.0).coerceAtLeast(0.015) * 360.0).toFloat()
    canvas.drawArc(bounds, -90f, sweep, false, arcPaint)
    return bitmap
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
