package com.tutionly.core

import android.app.Activity
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.ContactsContract
import android.provider.OpenableColumns
import android.provider.Settings
import android.view.WindowManager
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import java.io.File
import java.time.LocalDate
import java.time.LocalTime

/** Window security, native pickers, Storage Access Framework and Android sharing. */
class SystemModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx), ActivityEventListener {
  override fun getName() = "TLSystem"

  private class Pending(val promise: Promise, val write: String?, val copyFrom: String?, val contact: Boolean = false)
  private val pending = HashMap<Int, Pending>()
  private var nextCode = 4100

  init { ctx.addActivityEventListener(this) }

  @ReactMethod
  fun setSecure(on: Boolean, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.resolve(false); return }
    UiThreadUtil.runOnUiThread {
      if (on && !com.tutionly.BuildConfig.QA_SCREENSHOTS) a.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
      else a.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
      promise.resolve(true)
    }
  }

  @ReactMethod
  fun pickDate(initial: String?, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.resolve(null); return }
    val d = try { LocalDate.parse(initial) } catch (e: Exception) { LocalDate.now() }
    UiThreadUtil.runOnUiThread {
      var done = false
      val dlg = DatePickerDialog(a, { _, y, m, day ->
        done = true; promise.resolve(LocalDate.of(y, m + 1, day).toString())
      }, d.year, d.monthValue - 1, d.dayOfMonth)
      dlg.setOnDismissListener { if (!done) { done = true; promise.resolve(null) } }
      dlg.show()
    }
  }

  @ReactMethod
  fun pickTime(initial: String?, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.resolve(null); return }
    val t = try { LocalTime.parse(initial) } catch (e: Exception) { LocalTime.of(9, 0) }
    UiThreadUtil.runOnUiThread {
      var done = false
      val dlg = TimePickerDialog(a, { _, h, m ->
        done = true; promise.resolve(String.format("%02d:%02d", h, m))
      }, t.hour, t.minute, true)
      dlg.setOnDismissListener { if (!done) { done = true; promise.resolve(null) } }
      dlg.show()
    }
  }

  /** Save text content or a cached file to a user-chosen location (SAF). Resolves the uri or null if cancelled. */
  @ReactMethod
  fun saveDocument(fileName: String, mime: String, content: String?, sourcePath: String?, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.reject("NO_ACTIVITY", "No activity"); return }
    val code = nextCode++
    pending[code] = Pending(promise, content, sourcePath)
    val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
      .putExtra(Intent.EXTRA_TITLE, fileName)
    a.startActivityForResult(i, code)
  }

  /** Pick a document and read it as UTF-8 text. Resolves {name, content} or null. */
  @ReactMethod
  fun openDocument(promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.reject("NO_ACTIVITY", "No activity"); return }
    val code = nextCode++
    pending[code] = Pending(promise, null, null)
    val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
      .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain", "application/octet-stream"))
    a.startActivityForResult(i, code)
  }

  /**
   * System contact picker (phone numbers). Android grants temporary read access to the one picked entry,
   * so no READ_CONTACTS permission is needed and nothing else in the address book is readable.
   * Resolves {name, number} or null if cancelled.
   */
  @ReactMethod
  fun pickContact(promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.reject("NO_ACTIVITY", "No activity"); return }
    val code = nextCode++
    pending[code] = Pending(promise, null, null, contact = true)
    try {
      a.startActivityForResult(Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI), code)
    } catch (e: Exception) {
      pending.remove(code)
      promise.reject("NO_PICKER", "No contacts app available", e)
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    val p = pending.remove(requestCode) ?: return
    val uri: Uri? = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) { p.promise.resolve(null); return }
    Thread {
      try {
        val cr = reactApplicationContext.contentResolver
        if (p.contact) {
          val cols = arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER)
          val out = cr.query(uri, cols, null, null, null)?.use {
            if (it.moveToFirst()) Arguments.createMap().apply {
              putString("name", it.getString(0) ?: "")
              putString("number", it.getString(1) ?: "")
            } else null
          }
          p.promise.resolve(out)
        } else if (p.write != null || p.copyFrom != null) {
          cr.openOutputStream(uri, "wt")!!.use { out ->
            if (p.write != null) out.write(p.write.toByteArray(Charsets.UTF_8))
            else File(p.copyFrom!!).inputStream().use { it.copyTo(out) }
          }
          p.promise.resolve(uri.toString())
        } else {
          var name = "backup.json"; var size = 0L
          cr.query(uri, null, null, null, null)?.use {
            if (it.moveToFirst()) {
              val ni = it.getColumnIndex(OpenableColumns.DISPLAY_NAME); if (ni >= 0) name = it.getString(ni)
              val si = it.getColumnIndex(OpenableColumns.SIZE); if (si >= 0) size = it.getLong(si)
            }
          }
          if (size > 50L * 1024 * 1024) throw IllegalArgumentException("File is too large")
          val text = cr.openInputStream(uri)!!.use { it.readBytes().toString(Charsets.UTF_8) }
          p.promise.resolve(Arguments.createMap().apply { putString("name", name); putString("content", text) })
        }
      } catch (e: Exception) { p.promise.reject("E_IO", e.message, e) }
    }.start()
  }

  override fun onNewIntent(intent: Intent) {}

  @ReactMethod
  fun writeCacheFile(name: String, content: String, promise: Promise) {
    try {
      val dir = File(reactApplicationContext.cacheDir, "exports").apply { mkdirs() }
      val f = File(dir, name.replace(Regex("[^A-Za-z0-9._-]"), "_"))
      f.writeText(content, Charsets.UTF_8)
      promise.resolve(f.absolutePath)
    } catch (e: Exception) { promise.reject("E_IO", e.message, e) }
  }

  @ReactMethod
  fun shareFile(path: String, mime: String, title: String, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.reject("NO_ACTIVITY", "No activity"); return }
    try {
      val uri = FileProvider.getUriForFile(a, "${a.packageName}.files", File(path))
      val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      a.startActivity(Intent.createChooser(send, title))
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("E_SHARE", e.message, e) }
  }

  @ReactMethod
  fun batteryOptimized(promise: Promise) {
    val pm = reactApplicationContext.getSystemService(PowerManager::class.java)
    promise.resolve(!(pm?.isIgnoringBatteryOptimizations(reactApplicationContext.packageName) ?: false))
  }

  @ReactMethod
  fun openSettings(which: String, promise: Promise) {
    val a = reactApplicationContext.currentActivity ?: run { promise.resolve(false); return }
    val i = when (which) {
      "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
      "security" -> Intent(Settings.ACTION_SECURITY_SETTINGS)
      "date" -> Intent(Settings.ACTION_DATE_SETTINGS)
      else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${a.packageName}"))
    }
    try { a.startActivity(i); promise.resolve(true) } catch (e: Exception) { promise.resolve(false) }
  }
}
