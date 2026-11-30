const fs = require('fs');
const path = require('path');
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withEntitlementsPlist,
  withMainApplication,
  withProjectBuildGradle,
} = require('@expo/config-plugins');
const {
  generateCryptoModuleKt,
  generateBiometricDeviceModuleKt,
  generateAutofillStoreKt,
  generateAutofillServiceKt,
  generateAutofillAuthActivityKt,
  generateAutofillModuleKt,
  generateAutofillServiceXml,
  generateSyncWorkerKt,
  generateSyncModuleKt,
  generateDriveSafModuleKt,
  generateNativePackageKt,
} = require('./nativeModulesTemplates');

const APP_GROUP = 'group.com.vellum.life';
const WIDGET_PACKAGE = 'com.vellum.app.widgets';

const WIDGET_SPECS = [
  {
    name: 'QuickAddWidgetProvider',
    layout: 'widget_quick_add',
    previewLayout: 'widget_preview_quick_add',
    previewDrawable: 'widget_preview_quick_add',
    info: 'widget_quick_add_info',
    label: 'MySpace · Quick Capture',
    minWidth: '180dp',
    minHeight: '110dp',
    minResizeWidth: '140dp',
    minResizeHeight: '100dp',
    targetCellWidth: 3,
    targetCellHeight: 2,
    deepLink: 'myspace://note',
    kindKey: 'quick_add',
    defaultBody: 'Tap to capture a new note, journal, memory or list in MySpace',
  },
  {
    name: 'PinnedNoteWidgetProvider',
    layout: 'widget_pinned_note',
    previewLayout: 'widget_preview_pinned_note',
    previewDrawable: 'widget_preview_pinned_note',
    info: 'widget_pinned_note_info',
    label: 'MySpace · Pinned Note',
    minWidth: '180dp',
    minHeight: '110dp',
    minResizeWidth: '140dp',
    minResizeHeight: '100dp',
    targetCellWidth: 3,
    targetCellHeight: 2,
    deepLink: 'myspace://notes',
    kindKey: 'pinned_note',
    defaultBody: 'Pin an important note in MySpace to view it here',
  },
  {
    name: 'DailyJournalWidgetProvider',
    layout: 'widget_daily_journal',
    previewLayout: 'widget_preview_daily_journal',
    previewDrawable: 'widget_preview_daily_journal',
    info: 'widget_daily_journal_info',
    label: 'MySpace · Daily Journal',
    minWidth: '180dp',
    minHeight: '110dp',
    minResizeWidth: '140dp',
    minResizeHeight: '100dp',
    targetCellWidth: 3,
    targetCellHeight: 2,
    deepLink: 'myspace://journal',
    kindKey: 'daily_journal',
    defaultBody: 'Take a calm moment to reflect and save today’s gratitude',
  },
  {
    name: 'StickyNotesWidgetProvider',
    layout: 'widget_sticky_notes',
    previewLayout: 'widget_preview_sticky_notes',
    previewDrawable: 'widget_preview_sticky_notes',
    info: 'widget_sticky_notes_info',
    label: 'MySpace · Sticky Note',
    minWidth: '110dp',
    minHeight: '110dp',
    minResizeWidth: '110dp',
    minResizeHeight: '110dp',
    targetCellWidth: 2,
    targetCellHeight: 2,
    deepLink: 'myspace://stickies',
    kindKey: 'sticky_notes',
    defaultBody: 'Tap to jot down a bright sticky reminder',
  },
  {
    name: 'ChecklistWidgetProvider',
    layout: 'widget_checklist',
    previewLayout: 'widget_preview_checklist',
    previewDrawable: 'widget_preview_checklist',
    info: 'widget_checklist_info',
    label: 'MySpace · Checklist',
    minWidth: '180dp',
    minHeight: '110dp',
    minResizeWidth: '140dp',
    minResizeHeight: '100dp',
    targetCellWidth: 3,
    targetCellHeight: 2,
    deepLink: 'myspace://checklists',
    kindKey: 'checklist',
    defaultBody: 'Track everyday tasks and groceries privately',
  },
  {
    name: 'CalendarMonthWidgetProvider',
    layout: 'widget_calendar',
    previewLayout: 'widget_preview_calendar',
    previewDrawable: 'widget_preview_calendar',
    info: 'widget_calendar_info',
    label: 'MySpace · Calendar',
    minWidth: '250dp',
    minHeight: '160dp',
    minResizeWidth: '180dp',
    minResizeHeight: '140dp',
    targetCellWidth: 4,
    targetCellHeight: 3,
    deepLink: 'myspace://calendar',
    kindKey: 'calendar',
    defaultBody: 'View your month dates, notes & events at a glance',
  },
  {
    name: 'CalendarEventsWidgetProvider',
    layout: 'widget_calendar_events',
    previewLayout: 'widget_preview_calendar_events',
    previewDrawable: 'widget_preview_calendar_events',
    info: 'widget_calendar_events_info',
    label: 'MySpace · Upcoming Events',
    minWidth: '250dp',
    minHeight: '130dp',
    minResizeWidth: '180dp',
    minResizeHeight: '100dp',
    targetCellWidth: 4,
    targetCellHeight: 2,
    deepLink: 'myspace://calendar',
    kindKey: 'calendar_events',
    defaultBody: 'Your upcoming schedule & reminders from MySpace',
  },
  {
    name: 'QuickMemoryWidgetProvider',
    layout: 'widget_quick_memory',
    previewLayout: 'widget_preview_quick_memory',
    previewDrawable: 'widget_preview_quick_memory',
    info: 'widget_quick_memory_info',
    label: 'MySpace · Quick Memory',
    minWidth: '110dp',
    minHeight: '110dp',
    minResizeWidth: '110dp',
    minResizeHeight: '110dp',
    targetCellWidth: 2,
    targetCellHeight: 2,
    deepLink: 'myspace://journal',
    kindKey: 'quick_memory',
    defaultBody: 'Capture a photo, place or moment from today',
  },
];

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function generateAndroidBridgeModule() {
  return `package ${WIDGET_PACKAGE}

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class VellumWidgetBridgeModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "VellumWidgetBridge"

  @ReactMethod
  fun updateWidgetSnapshot(snapshotJson: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(WIDGET_PREFS, Context.MODE_PRIVATE)
      prefs.edit().putString(WIDGET_SNAPSHOT_KEY, snapshotJson).apply()
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("WIDGET_WRITE_ERR", e)
    }
  }

  @ReactMethod
  fun refreshAllWidgets(promise: Promise) {
    try {
      val manager = AppWidgetManager.getInstance(reactContext)
      val providers = listOf(
        QuickAddWidgetProvider::class.java,
        PinnedNoteWidgetProvider::class.java,
        DailyJournalWidgetProvider::class.java,
        StickyNotesWidgetProvider::class.java,
        ChecklistWidgetProvider::class.java,
        CalendarMonthWidgetProvider::class.java,
        CalendarEventsWidgetProvider::class.java,
        QuickMemoryWidgetProvider::class.java
      )
      for (cls in providers) {
        val ids = manager.getAppWidgetIds(ComponentName(reactContext, cls))
        if (ids.isNotEmpty()) {
          val intent = Intent(reactContext, cls).apply {
            action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
            putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
          }
          reactContext.sendBroadcast(intent)
        }
      }
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("WIDGET_REFRESH_ERR", e)
    }
  }

  companion object {
    const val WIDGET_PREFS = "vellum_widget_store"
    const val WIDGET_SNAPSHOT_KEY = "snapshot_json"
  }
}
`;
}

function generateAndroidPackage() {
  return `package ${WIDGET_PACKAGE}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class VellumWidgetBridgePackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(VellumWidgetBridgeModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
`;
}

function generateAndroidBaseHelper() {
  return `package ${WIDGET_PACKAGE}

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews
import com.vellum.app.R
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object VellumWidgetRenderer {

  fun render(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    layoutRes: Int,
    kindKey: String,
    defaultTitle: String,
    defaultBody: String,
    deepLink: String
  ) {
    val views = RemoteViews(context.packageName, layoutRes)
    val prefs = context.getSharedPreferences(VellumWidgetBridgeModule.WIDGET_PREFS, Context.MODE_PRIVATE)
    val raw = prefs.getString(VellumWidgetBridgeModule.WIDGET_SNAPSHOT_KEY, null)

    var title = defaultTitle
    var body = defaultBody
    var bgColor = if (kindKey == "sticky_notes") "#FFF3B0" else "#FAF6EE"
    var textColor = "#262019"
    var accentColor = "#B57424"
    var customBgSet = false

    if (raw != null) {
      try {
        val root = JSONObject(raw)
        val configs = root.optJSONArray("configs")
        var showPreview = true
        if (configs != null) {
          for (i in 0 until configs.length()) {
            val c = configs.getJSONObject(i)
            if (c.optString("kind") == kindKey) {
              val userBg = c.optString("backgroundColor", bgColor)
              if (userBg.isNotEmpty() && !userBg.equals("#FAF6EE", true) && !userBg.equals("#FAF8F4", true)) {
                bgColor = userBg
                customBgSet = true
              }
              showPreview = c.optBoolean("showPreview", true)
              val theme = c.optString("theme", "light")
              if (theme == "dark" || bgColor.equals("#1B1D27", true)) {
                textColor = "#F3F4FA"
                accentColor = "#E8B168"
              }
              break
            }
          }
        }

        when (kindKey) {
          "quick_add" -> {
            title = "MySpace · Quick Capture"
            body = "Note · Journal · Memory · Checklist"
          }
          "pinned_note" -> {
            title = "MySpace · Pinned Note"
            val pn = root.optJSONObject("pinnedNote")
            if (pn != null) {
              val isProt = pn.optBoolean("isProtected", false)
              title = pn.optString("title", "Pinned Note")
              body = if (isProt) "Locked — tap to unlock in MySpace"
                     else if (showPreview) pn.optString("excerpt", defaultBody)
                     else "Preview hidden for privacy"
            }
          }
          "daily_journal" -> {
            title = "MySpace · Daily Journal"
            body = if (showPreview) root.optString("dailyJournalPrompt", defaultBody) else "Tap to reflect privately"
          }
          "sticky_notes" -> {
            val st = root.optJSONObject("stickyNote")
            if (st != null) {
              title = st.optString("title", "Sticky Note")
              body = if (showPreview) st.optString("content", defaultBody) else "Sticky preview hidden"
              bgColor = st.optString("colorHex", "#FFF3B0")
              textColor = "#26231C"
            }
          }
          "checklist" -> {
            val chk = root.optJSONObject("checklist")
            if (chk != null) {
              title = "${'$'}{chk.optString("title", "Checklist")} (${'$'}{chk.optInt("done", 0)}/${'$'}{chk.optInt("total", 0)})"
              if (showPreview) {
                val arr = chk.optJSONArray("items")
                if (arr != null && arr.length() > 0) {
                  val sb = StringBuilder()
                  for (j in 0 until minOf(3, arr.length())) {
                    val item = arr.getJSONObject(j)
                    sb.append(if (item.optBoolean("done")) "☑ " else "☐ ")
                    sb.append(item.optString("text"))
                    if (j < minOf(3, arr.length()) - 1) sb.append("\\n")
                  }
                  body = sb.toString()
                }
              } else {
                body = "Checklist preview hidden"
              }
            }
          }
          "calendar" -> {
            val todayFormatted = SimpleDateFormat("EEEE, MMM d", Locale.getDefault()).format(Date())
            title = "MySpace · ${'$'}todayFormatted"
            val evs = root.optJSONArray("upcomingEvents")
            if (evs != null && evs.length() > 0) {
              val sb = StringBuilder()
              for (j in 0 until minOf(3, evs.length())) {
                val ev = evs.getJSONObject(j)
                sb.append("• ").append(ev.optString("dateISO")).append(" ").append(ev.optString("title"))
                if (j < minOf(3, evs.length()) - 1) sb.append("\\n")
              }
              body = sb.toString()
            } else {
              body = "No events scheduled · Tap to open Calendar"
            }
          }
          "calendar_events" -> {
            title = "MySpace · Upcoming Events"
            val evs = root.optJSONArray("upcomingEvents")
            if (evs != null && evs.length() > 0) {
              val sb = StringBuilder()
              for (j in 0 until minOf(3, evs.length())) {
                val ev = evs.getJSONObject(j)
                sb.append("• ").append(ev.optString("dateISO")).append(" ").append(ev.optString("title"))
                if (j < minOf(3, evs.length()) - 1) sb.append("\\n")
              }
              body = sb.toString()
            } else {
              body = "Clear schedule ahead · Tap to plan"
            }
          }
          "quick_memory" -> {
            title = "MySpace · Quick Memory"
            body = "Tap to preserve a photo, place or moment"
          }
        }
      } catch (_: Exception) {
      }
    }

    try {
      if (kindKey == "sticky_notes") {
        views.setInt(R.id.widget_container, "setBackgroundResource", R.drawable.widget_bg_sticky)
      } else if (customBgSet) {
        views.setInt(R.id.widget_container, "setBackgroundColor", Color.parseColor(bgColor))
      } else {
        views.setInt(R.id.widget_container, "setBackgroundResource", R.drawable.widget_bg_skeuo)
      }
      views.setTextColor(R.id.widget_title, Color.parseColor(accentColor))
      views.setTextColor(R.id.widget_body, Color.parseColor(textColor))
    } catch (_: Exception) {
    }

    views.setTextViewText(R.id.widget_title, title)
    views.setTextViewText(R.id.widget_body, body)

    val launchIntent = Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pi = PendingIntent.getActivity(
      context,
      appWidgetId,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    views.setOnClickPendingIntent(R.id.widget_container, pi)
    appWidgetManager.updateAppWidget(appWidgetId, views)
  }
}
`;
}

function generateProviderKt(spec) {
  return `package ${WIDGET_PACKAGE}

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import com.vellum.app.R

class ${spec.name} : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (appWidgetId in appWidgetIds) {
      VellumWidgetRenderer.render(
        context = context,
        appWidgetManager = appWidgetManager,
        appWidgetId = appWidgetId,
        layoutRes = R.layout.${spec.layout},
        kindKey = "${spec.kindKey}",
        defaultTitle = "${spec.label}",
        defaultBody = "${spec.defaultBody}",
        deepLink = "${spec.deepLink}"
      )
    }
  }
}
`;
}

function generateBgSkeuoXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFFDF8" />
    <stroke android:width="1.5dp" android:color="#DFD5C2" />
    <corners android:radius="20dp" />
</shape>
`;
}

function generateBgStickyXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#FFF3B0" />
    <stroke android:width="1.5dp" android:color="#E8D782" />
    <corners android:radius="18dp" />
</shape>
`;
}

function generatePillSkeuoXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
    <solid android:color="#F4EEE2" />
    <stroke android:width="1dp" android:color="#E4DAC6" />
    <corners android:radius="12dp" />
</shape>
`;
}

function xmlEscape(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generateLayoutXml(spec) {
  const bgDrawable = spec.kindKey === 'sticky_notes' ? '@drawable/widget_bg_sticky' : '@drawable/widget_bg_skeuo';
  return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/widget_container"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="14dp"
    android:background="${bgDrawable}">

    <TextView
        android:id="@+id/widget_title"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="${xmlEscape(spec.label)}"
        android:textSize="13sp"
        android:textStyle="bold"
        android:textColor="#B57424"
        android:maxLines="1"
        android:ellipsize="end" />

    <TextView
        android:id="@+id/widget_body"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="6dp"
        android:text="${xmlEscape(spec.defaultBody)}"
        android:textSize="12.5sp"
        android:lineSpacingExtra="2dp"
        android:textColor="#262019"
        android:maxLines="5"
        android:ellipsize="end" />
</LinearLayout>
`;
}

function generatePreviewLayoutXml(spec) {
  switch (spec.kindKey) {
    case 'quick_add':
      return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="14dp"
    android:background="@drawable/widget_bg_skeuo">
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="MYSPACE · QUICK CAPTURE"
        android:textSize="11sp"
        android:textStyle="bold"
        android:textColor="#B57424" />
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:orientation="horizontal">
        <TextView
            android:layout_width="0dp"
            android:layout_weight="1"
            android:layout_height="wrap_content"
            android:layout_marginEnd="6dp"
            android:padding="10dp"
            android:background="@drawable/widget_pill_skeuo"
            android:text="+ Note"
            android:textStyle="bold"
            android:textSize="12sp"
            android:textColor="#262019" />
        <TextView
            android:layout_width="0dp"
            android:layout_weight="1"
            android:layout_height="wrap_content"
            android:padding="10dp"
            android:background="@drawable/widget_pill_skeuo"
            android:text="+ Journal"
            android:textStyle="bold"
            android:textSize="12sp"
            android:textColor="#262019" />
    </LinearLayout>
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="6dp"
        android:orientation="horizontal">
        <TextView
            android:layout_width="0dp"
            android:layout_weight="1"
            android:layout_height="wrap_content"
            android:layout_marginEnd="6dp"
            android:padding="10dp"
            android:background="@drawable/widget_pill_skeuo"
            android:text="+ Memory"
            android:textStyle="bold"
            android:textSize="12sp"
            android:textColor="#262019" />
        <TextView
            android:layout_width="0dp"
            android:layout_weight="1"
            android:layout_height="wrap_content"
            android:padding="10dp"
            android:background="@drawable/widget_pill_skeuo"
            android:text="+ Checklist"
            android:textStyle="bold"
            android:textSize="12sp"
            android:textColor="#262019" />
    </LinearLayout>
</LinearLayout>
`;
    case 'checklist':
      return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="14dp"
    android:background="@drawable/widget_bg_skeuo">
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="MYSPACE · CHECKLIST"
        android:textSize="11sp"
        android:textStyle="bold"
        android:textColor="#3E8473" />
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="4dp"
        android:text="Today's Focus"
        android:textSize="14sp"
        android:textStyle="bold"
        android:textColor="#262019" />
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="6dp"
        android:text="☑ Review project notes\n☐ Pick up groceries\n☐ Evening reading"
        android:textSize="12sp"
        android:lineSpacingExtra="3dp"
        android:textColor="#554B3E" />
</LinearLayout>
`;
    case 'sticky_notes':
      return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="14dp"
    android:background="@drawable/widget_bg_sticky">
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="STICKY NOTE"
        android:textSize="10.5sp"
        android:textStyle="bold"
        android:textColor="#8A6B16" />
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="6dp"
        android:text="Quick Reminder\n• Bring notebook\n• Tea at 5 PM"
        android:textSize="12.5sp"
        android:lineSpacingExtra="2dp"
        android:textColor="#26231C" />
</LinearLayout>
`;
    case 'calendar':
      return `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="14dp"
    android:background="@drawable/widget_bg_skeuo">
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:text="MYSPACE · CALENDAR"
        android:textSize="11sp"
        android:textStyle="bold"
        android:textColor="#B57424" />
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="4dp"
        android:text="Month Overview"
        android:textSize="14sp"
        android:textStyle="bold"
        android:textColor="#262019" />
    <TextView
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp"
        android:padding="10dp"
        android:background="@drawable/widget_pill_skeuo"
        android:text="M  T  W  T  F  S  S\nEvents, linked notes &amp; tasks synced daily"
        android:textSize="11.5sp"
        android:lineSpacingExtra="3dp"
        android:textColor="#554B3E" />
</LinearLayout>
`;
    default:
      return generateLayoutXml(spec);
  }
}

function generateProviderInfoXml(spec, v31) {
  const v31Attrs = v31
    ? `
    android:targetCellWidth="${spec.targetCellWidth}"
    android:targetCellHeight="${spec.targetCellHeight}"
    android:previewLayout="@layout/${spec.previewLayout}"`
    : '';
  return `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="${spec.minWidth}"
    android:minHeight="${spec.minHeight}"
    android:minResizeWidth="${spec.minResizeWidth}"
    android:minResizeHeight="${spec.minResizeHeight}"
    android:updatePeriodMillis="1800000"
    android:initialLayout="@layout/${spec.layout}"
    android:previewImage="@drawable/${spec.previewDrawable}"${v31Attrs}
    android:resizeMode="horizontal|vertical"
    android:widgetCategory="home_screen" />
`;
}

function generateIosSwiftWidgets() {
  return `import WidgetKit
import SwiftUI

struct VellumSnapshot: Codable {
  struct PinnedNote: Codable { let id: String; let title: String; let excerpt: String; let isProtected: Bool }
  struct StickyNote: Codable { let id: String; let title: String; let content: String; let colorHex: String }
  struct Checklist: Codable { let id: String; let title: String; let done: Int; let total: Int }
  struct EventItem: Codable { let id: String; let title: String; let dateISO: String; let timeStart: String? }
  let pinnedNote: PinnedNote?
  let stickyNote: StickyNote?
  let checklist: Checklist?
  let upcomingEvents: [EventItem]?
  let dailyJournalPrompt: String?
}

func loadVellumSnapshot() -> VellumSnapshot? {
  guard let defaults = UserDefaults(suiteName: "${APP_GROUP}"),
        let raw = defaults.string(forKey: "vellum_widget_snapshot"),
        let data = raw.data(using: .utf8) else { return nil }
  return try? JSONDecoder().decode(VellumSnapshot.self, from: data)
}

struct VellumSimpleEntry: TimelineEntry {
  let date: Date
  let title: String
  let body: String
  let link: String
}

struct VellumProvider: TimelineProvider {
  let kindKey: String
  let defaultTitle: String
  let defaultBody: String
  let link: String

  func placeholder(in context: Context) -> VellumSimpleEntry {
    VellumSimpleEntry(date: Date(), title: defaultTitle, body: defaultBody, link: link)
  }

  func getSnapshot(in context: Context, completion: @escaping (VellumSimpleEntry) -> ()) {
    completion(buildEntry())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<VellumSimpleEntry>) -> ()) {
    let entry = buildEntry()
    completion(Timeline(entries: [entry], policy: .atEnd))
  }

  private func buildEntry() -> VellumSimpleEntry {
    let snap = loadVellumSnapshot()
    switch kindKey {
    case "pinned_note":
      if let pn = snap?.pinnedNote {
        let body = pn.isProtected ? "Locked — unlock inside MySpace" : pn.excerpt
        return VellumSimpleEntry(date: Date(), title: pn.title, body: body, link: link)
      }
    case "daily_journal":
      return VellumSimpleEntry(date: Date(), title: "Daily Journal", body: snap?.dailyJournalPrompt ?? defaultBody, link: link)
    case "sticky_notes":
      if let st = snap?.stickyNote {
        return VellumSimpleEntry(date: Date(), title: st.title, body: st.content, link: link)
      }
    case "checklist":
      if let chk = snap?.checklist {
        return VellumSimpleEntry(date: Date(), title: chk.title, body: "\\(chk.done)/\\(chk.total) completed", link: link)
      }
    case "calendar", "calendar_events":
      if let ev = snap?.upcomingEvents?.first {
        return VellumSimpleEntry(date: Date(), title: "Upcoming", body: "\\(ev.dateISO) · \\(ev.title)", link: link)
      }
    default: break
    }
    return VellumSimpleEntry(date: Date(), title: defaultTitle, body: defaultBody, link: link)
  }
}

struct VellumWidgetView: View {
  let entry: VellumSimpleEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(entry.title).font(.headline).lineLimit(1)
      Text(entry.body).font(.caption).foregroundColor(.secondary).lineLimit(4)
      Spacer()
    }
    .padding()
    .widgetURL(URL(string: entry.link))
  }
}

@main
struct VellumWidgetBundle: WidgetBundle {
  var body: some Widget {
    QuickAddVellumWidget()
    PinnedNoteVellumWidget()
    DailyJournalVellumWidget()
    StickyVellumWidget()
    ChecklistVellumWidget()
    CalendarMonthMySpaceWidget()
    CalendarVellumWidget()
    QuickMemoryVellumWidget()
  }
}

struct QuickAddVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuickAddVellumWidget", provider: VellumProvider(kindKey: "quick_add", defaultTitle: "Quick Capture", defaultBody: "Tap to create note, journal or checklist", link: "myspace://note")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Quick Capture")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
struct PinnedNoteVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "PinnedNoteVellumWidget", provider: VellumProvider(kindKey: "pinned_note", defaultTitle: "Pinned Note", defaultBody: "Pin a note to show it here", link: "myspace://notes")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Pinned Note")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
struct DailyJournalVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "DailyJournalVellumWidget", provider: VellumProvider(kindKey: "daily_journal", defaultTitle: "Daily Journal", defaultBody: "Capture a reflection today", link: "myspace://journal")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Daily Journal")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
struct StickyVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "StickyVellumWidget", provider: VellumProvider(kindKey: "sticky_notes", defaultTitle: "Sticky Note", defaultBody: "Quick sticky reminder", link: "myspace://stickies")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Sticky Notes")
      .supportedFamilies([.systemSmall])
  }
}
struct ChecklistVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "ChecklistVellumWidget", provider: VellumProvider(kindKey: "checklist", defaultTitle: "Checklist", defaultBody: "Everyday tasks", link: "myspace://checklists")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Checklist")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
struct CalendarMonthMySpaceWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "CalendarMonthMySpaceWidget", provider: VellumProvider(kindKey: "calendar", defaultTitle: "Calendar", defaultBody: "Your monthly dates & notes", link: "myspace://calendar")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Calendar")
      .supportedFamilies([.systemMedium, .systemLarge])
  }
}
struct CalendarVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "CalendarVellumWidget", provider: VellumProvider(kindKey: "calendar_events", defaultTitle: "Upcoming", defaultBody: "Your calendar events", link: "myspace://calendar")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Upcoming Events")
      .supportedFamilies([.systemMedium, .systemLarge])
  }
}
struct QuickMemoryVellumWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "QuickMemoryVellumWidget", provider: VellumProvider(kindKey: "quick_memory", defaultTitle: "Memory Spark", defaultBody: "Save a moment from today", link: "myspace://journal")) { VellumWidgetView(entry: $0) }
      .configurationDisplayName("MySpace · Quick Memory")
      .supportedFamilies([.systemSmall])
  }
}
`;
}

const withVellumWidgets = (config) => {
  // 1. Register / update all 8 Android AppWidgetProviders in AndroidManifest.xml
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const app = manifest.application?.[0];
    if (!app) return mod;

    manifest.queries = manifest.queries || [];
    let qBlock = manifest.queries[0];
    if (!qBlock) {
      qBlock = { intent: [] };
      manifest.queries.push(qBlock);
    }
    qBlock.intent = qBlock.intent || [];
    const hasLauncherQuery = qBlock.intent.some((i) =>
      (i.action || []).some((a) => a.$?.['android:name'] === 'android.intent.action.MAIN'),
    );
    if (!hasLauncherQuery) {
      qBlock.intent.push({
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
      });
    }
    app.receiver = app.receiver || [];
    for (const spec of WIDGET_SPECS) {
      const className = `${WIDGET_PACKAGE}.${spec.name}`;
      const existing = app.receiver.find((r) => r.$?.['android:name'] === className);
      if (existing) {
        existing.$['android:label'] = spec.label;
      } else {
        app.receiver.push({
          $: {
            'android:name': className,
            'android:exported': 'true',
            'android:label': spec.label,
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.appwidget.provider',
                'android:resource': `@xml/${spec.info}`,
              },
            },
          ],
        });
      }
    }

    // 1b. Register MySpace native AutofillService & AuthActivity
    app.service = app.service || [];
    const afServiceName = 'com.vellum.app.autofill.MySpaceAutofillService';
    if (!app.service.some((s) => s.$?.['android:name'] === afServiceName)) {
      app.service.push({
        $: {
          'android:name': afServiceName,
          'android:label': 'MySpace Vault',
          'android:permission': 'android.permission.BIND_AUTOFILL_SERVICE',
          'android:exported': 'true',
        },
        'intent-filter': [
          {
            action: [{ $: { 'android:name': 'android.service.autofill.AutofillService' } }],
          },
        ],
        'meta-data': [
          {
            $: {
              'android:name': 'android.autofill',
              'android:resource': '@xml/autofill_service_config',
            },
          },
        ],
      });
    }

    app.activity = app.activity || [];
    const afAuthActivity = 'com.vellum.app.autofill.MySpaceAutofillAuthActivity';
    if (!app.activity.some((a) => a.$?.['android:name'] === afAuthActivity)) {
      app.activity.push({
        $: {
          'android:name': afAuthActivity,
          'android:exported': 'false',
          'android:theme': '@style/Theme.AppCompat.Translucent.NoTitleBar',
        },
      });
    }

    // 1c. Register Google OAuth reversed client ID scheme on MainActivity when configured
    const gClient = String(mod.extra?.googleAndroidClientId || '').trim();
    if (gClient.endsWith('.apps.googleusercontent.com')) {
      const reversedScheme = `com.googleusercontent.apps.${gClient.slice(0, -'.apps.googleusercontent.com'.length)}`;
      const mainAct = app.activity.find((a) => a.$?.['android:name'] === '.MainActivity');
      if (mainAct) {
        mainAct['intent-filter'] = mainAct['intent-filter'] || [];
        const hasScheme = mainAct['intent-filter'].some((f) =>
          (f.data || []).some((d) => d.$?.['android:scheme'] === reversedScheme),
        );
        if (!hasScheme) {
          mainAct['intent-filter'].push({
            action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
            category: [
              { $: { 'android:name': 'android.intent.category.DEFAULT' } },
              { $: { 'android:name': 'android.intent.category.BROWSABLE' } },
            ],
            data: [{ $: { 'android:scheme': reversedScheme, 'android:path': '/oauth2redirect' } }],
          });
        }
      }
    }
    return mod;
  });

  // 2. Register VellumWidgetBridgePackage & MySpaceNativePackage inside MainApplication.kt
  config = withMainApplication(config, (mod) => {
    let contents = mod.modResults.contents;
    if (!contents.includes('VellumWidgetBridgePackage')) {
      contents = contents.replace(
        'import com.facebook.react.PackageList',
        `import com.facebook.react.PackageList\nimport ${WIDGET_PACKAGE}.VellumWidgetBridgePackage\nimport com.vellum.app.MySpaceNativePackage`,
      );
      contents = contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n              add(VellumWidgetBridgePackage())\n              add(MySpaceNativePackage())',
      );
      mod.modResults.contents = contents;
    } else if (!contents.includes('MySpaceNativePackage')) {
      contents = contents.replace(
        'import com.facebook.react.PackageList',
        `import com.facebook.react.PackageList\nimport com.vellum.app.MySpaceNativePackage`,
      );
      contents = contents.replace(
        'add(VellumWidgetBridgePackage())',
        'add(VellumWidgetBridgePackage())\n              add(MySpaceNativePackage())',
      );
      mod.modResults.contents = contents;
    }
    return mod;
  });

  // 2b. Keep Windows CMake/Ninja paths short for native C++ libs
  config = withProjectBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      mod.modResults.contents += `
subprojects { subproject ->
  subproject.plugins.withId("com.android.library") {
    subproject.android {
      externalNativeBuild {
        cmake {
          buildStagingDirectory = file("\${rootProject.projectDir}/../.b/\${Integer.toHexString(subproject.name.hashCode()).take(4)}")
        }
      }
      defaultConfig {
        externalNativeBuild {
          cmake {
            arguments("-DCMAKE_OBJECT_PATH_MAX=256")
          }
        }
      }
    }
  }
}
`;
    }
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        "namespace 'com.vellum.app'",
        `namespace 'com.vellum.app'
    externalNativeBuild {
        cmake {
            buildStagingDirectory = file("\${rootProject.projectDir}/../.b/a")
        }
    }`,
      );
      mod.modResults.contents = mod.modResults.contents.replace(
        'versionName "1.0.0"',
        `versionName "1.0.0"
        externalNativeBuild {
            cmake {
                arguments("-DCMAKE_OBJECT_PATH_MAX=256")
            }
        }`,
      );
    }
    if (!mod.modResults.contents.includes('androidx.work:work-runtime-ktx')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        'implementation("com.facebook.react:react-android")',
        `implementation("com.facebook.react:react-android")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.8.1")`,
      );
    }
    return mod;
  });

  // 3. Write Android Kotlin Providers, Bridge, Light-Skeuomorphic Layouts & Picker Previews
  config = withDangerousMod(config, [
    'android',
    (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const androidRoot = mod.modRequest.platformProjectRoot;
      const widgetSrcDir = path.join(
        androidRoot,
        'app/src/main/java/com/vellum/app/widgets',
      );
      const drawableDir = path.join(androidRoot, 'app/src/main/res/drawable');
      const drawableNodpiDir = path.join(androidRoot, 'app/src/main/res/drawable-nodpi');
      const layoutDir = path.join(androidRoot, 'app/src/main/res/layout');
      const xmlDir = path.join(androidRoot, 'app/src/main/res/xml');
      const xmlV31Dir = path.join(androidRoot, 'app/src/main/res/xml-v31');

      ensureDir(widgetSrcDir);
      ensureDir(drawableDir);
      ensureDir(drawableNodpiDir);
      ensureDir(layoutDir);
      ensureDir(xmlDir);
      ensureDir(xmlV31Dir);

      fs.writeFileSync(
        path.join(widgetSrcDir, 'VellumWidgetBridgeModule.kt'),
        generateAndroidBridgeModule(),
      );
      fs.writeFileSync(
        path.join(widgetSrcDir, 'VellumWidgetBridgePackage.kt'),
        generateAndroidPackage(),
      );
      fs.writeFileSync(
        path.join(widgetSrcDir, 'VellumWidgetRenderer.kt'),
        generateAndroidBaseHelper(),
      );

      fs.writeFileSync(path.join(drawableDir, 'widget_bg_skeuo.xml'), generateBgSkeuoXml());
      fs.writeFileSync(path.join(drawableDir, 'widget_bg_sticky.xml'), generateBgStickyXml());
      fs.writeFileSync(path.join(drawableDir, 'widget_pill_skeuo.xml'), generatePillSkeuoXml());

      const previewAssetRoot = path.join(projectRoot, 'assets', 'widget_previews');

      for (const spec of WIDGET_SPECS) {
        fs.writeFileSync(
          path.join(widgetSrcDir, `${spec.name}.kt`),
          generateProviderKt(spec),
        );
        fs.writeFileSync(
          path.join(layoutDir, `${spec.layout}.xml`),
          generateLayoutXml(spec),
        );
        fs.writeFileSync(
          path.join(layoutDir, `${spec.previewLayout}.xml`),
          generatePreviewLayoutXml(spec),
        );
        fs.writeFileSync(
          path.join(xmlDir, `${spec.info}.xml`),
          generateProviderInfoXml(spec, false),
        );
        fs.writeFileSync(
          path.join(xmlV31Dir, `${spec.info}.xml`),
          generateProviderInfoXml(spec, true),
        );

        const pngSrc = path.join(previewAssetRoot, `${spec.previewDrawable}.png`);
        if (fs.existsSync(pngSrc)) {
          fs.copyFileSync(
            pngSrc,
            path.join(drawableNodpiDir, `${spec.previewDrawable}.png`),
          );
        }
      }

      const proguardFile = path.join(androidRoot, 'app/proguard-rules.pro');
      if (fs.existsSync(proguardFile)) {
        const pg = fs.readFileSync(proguardFile, 'utf8');
        const requiredRules = [
          '-keep class com.vellum.app.widgets.** { *; }',
          '-keepclassmembers class com.vellum.app.widgets.** { *; }',
          '-keep class com.vellum.app.security.** { *; }',
          '-keep class com.vellum.app.autofill.** { *; }',
          '-keep class com.vellum.app.sync.** { *; }',
          '-keep class com.vellum.app.MySpaceNativePackage { *; }',
          '-keep class androidx.work.** { *; }',
          '-keep class * extends androidx.room.RoomDatabase { *; }',
          '-keep class androidx.startup.** { *; }',
        ];
        const missing = requiredRules.filter((r) => !pg.includes(r));
        if (missing.length > 0) {
          fs.writeFileSync(proguardFile, `${pg.trimEnd()}\n${missing.join('\n')}\n`);
        }
      }

      // Write MySpace native Kotlin modules (Crypto, Biometrics, Autofill, WorkManager Sync)
      const baseKotlinDir = path.join(androidRoot, 'app/src/main/java/com/vellum/app');
      const secDir = path.join(baseKotlinDir, 'security');
      const afDir = path.join(baseKotlinDir, 'autofill');
      const syncDir = path.join(baseKotlinDir, 'sync');
      const valuesDir = path.join(androidRoot, 'app/src/main/res/values');
      const valuesV31Dir = path.join(androidRoot, 'app/src/main/res/values-v31');
      ensureDir(secDir);
      ensureDir(afDir);
      ensureDir(syncDir);
      ensureDir(valuesDir);
      ensureDir(valuesV31Dir);

      fs.writeFileSync(path.join(secDir, 'MySpaceCryptoModule.kt'), generateCryptoModuleKt());
      fs.writeFileSync(path.join(secDir, 'MySpaceBiometricDeviceModule.kt'), generateBiometricDeviceModuleKt());
      fs.writeFileSync(path.join(afDir, 'MySpaceAutofillStore.kt'), generateAutofillStoreKt());
      fs.writeFileSync(path.join(afDir, 'MySpaceAutofillService.kt'), generateAutofillServiceKt());
      fs.writeFileSync(path.join(afDir, 'MySpaceAutofillAuthActivity.kt'), generateAutofillAuthActivityKt());
      fs.writeFileSync(path.join(afDir, 'MySpaceAutofillModule.kt'), generateAutofillModuleKt());
      fs.writeFileSync(path.join(syncDir, 'MySpaceSyncWorker.kt'), generateSyncWorkerKt());
      fs.writeFileSync(path.join(syncDir, 'MySpaceSyncModule.kt'), generateSyncModuleKt());
      fs.writeFileSync(path.join(syncDir, 'MySpaceDriveSafModule.kt'), generateDriveSafModuleKt());
      fs.writeFileSync(path.join(baseKotlinDir, 'MySpaceNativePackage.kt'), generateNativePackageKt());
      fs.writeFileSync(path.join(xmlDir, 'autofill_service_config.xml'), generateAutofillServiceXml());

      // Fix SplashScreen drawable & themes cleanly (removes default geometric template)
      fs.writeFileSync(
        path.join(drawableDir, 'splashscreen.xml'),
        `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/splashscreen_background"/>
  <item>
    <bitmap android:gravity="center" android:src="@drawable/splashscreen_logo"/>
  </item>
</layer-list>
`,
      );
      const staleBgXml = path.join(drawableDir, 'ic_launcher_background.xml');
      if (fs.existsSync(staleBgXml)) fs.unlinkSync(staleBgXml);

      fs.writeFileSync(
        path.join(valuesDir, 'styles.xml'),
        `<resources xmlns:tools="http://schemas.android.com/tools">
  <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
    <item name="android:editTextBackground">@drawable/rn_edit_text_material</item>
    <item name="colorPrimary">@color/colorPrimary</item>
    <item name="android:statusBarColor">@android:color/transparent</item>
    <item name="android:navigationBarColor">@android:color/transparent</item>
  </style>
  <style name="Theme.App.SplashScreen" parent="AppTheme">
    <item name="android:windowBackground">@drawable/splashscreen</item>
  </style>
  <style name="Theme.AppCompat.Translucent.NoTitleBar" parent="Theme.AppCompat.Light.NoActionBar">
    <item name="android:windowIsTranslucent">true</item>
    <item name="android:windowBackground">@android:color/transparent</item>
    <item name="android:windowNoTitle">true</item>
    <item name="android:backgroundDimEnabled">false</item>
  </style>
</resources>
`,
      );
      fs.writeFileSync(
        path.join(valuesV31Dir, 'styles.xml'),
        `<resources>
  <style name="Theme.App.SplashScreen" parent="AppTheme">
    <item name="android:windowBackground">@drawable/splashscreen</item>
    <item name="android:windowSplashScreenBackground">@color/splashscreen_background</item>
    <item name="android:windowSplashScreenAnimatedIcon">@drawable/splashscreen_logo</item>
  </style>
</resources>
`,
      );
      return mod;
    },
  ]);

  // 4. Write iOS WidgetKit Swift bundle & App Group entitlement
  config = withEntitlementsPlist(config, (mod) => {
    mod.modResults['com.apple.security.application-groups'] = [APP_GROUP];
    return mod;
  });

  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      const iosRoot = mod.modRequest.platformProjectRoot;
      const widgetDir = path.join(iosRoot, 'VellumWidgets');
      ensureDir(widgetDir);
      fs.writeFileSync(
        path.join(widgetDir, 'VellumWidgets.swift'),
        generateIosSwiftWidgets(),
      );
      fs.writeFileSync(
        path.join(widgetDir, 'VellumWidgetBridge.swift'),
        `import Foundation
import WidgetKit

@objc(VellumWidgetBridge)
class VellumWidgetBridge: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc func updateWidgetSnapshot(_ snapshotJson: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    if let defaults = UserDefaults(suiteName: "${APP_GROUP}") {
      defaults.set(snapshotJson, forKey: "vellum_widget_snapshot")
      defaults.synchronize()
    }
    resolve(nil)
  }

  @objc func refreshAllWidgets(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    if #available(iOS 14.0, *) {
      WidgetCenter.shared.reloadAllTimelines()
    }
    resolve(nil)
  }
}
`,
      );
      fs.writeFileSync(
        path.join(widgetDir, 'VellumWidgetBridge.m'),
        `#import <React/RCTBridgeModule.h>
@interface RCT_EXTERN_MODULE(VellumWidgetBridge, NSObject)
RCT_EXTERN_METHOD(updateWidgetSnapshot:(NSString *)snapshotJson resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(refreshAllWidgets:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
@end
`,
      );
      return mod;
    },
  ]);

  return config;
};

module.exports = withVellumWidgets;
