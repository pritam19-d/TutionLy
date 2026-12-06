package com.tutionly.core

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SmsMessage
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/** Runs the full native pipeline: billing generation -> reminder planning -> dispatch -> next alarm. */
object Engine {
  private const val TAG = "TutionLy"

  @Synchronized
  fun runAll(ctx: Context): Int {
    val db = Db.get(ctx)
    if (!Db.isReady(db)) return 0
    // Expired / out-of-date licence or a clock moved back: no billing and no SMS in the background either.
    if (!License.check(ctx).usable) return 0
    BillingEngine.sync(db)
    SmsEngine.planReminders(db)
    val n = SmsEngine.dispatchDue(ctx, db)
    AlarmScheduler.scheduleNext(ctx)
    return n
  }

  fun runSafely(ctx: Context) = try { runAll(ctx) } catch (e: Exception) { Log.e(TAG, "engine run failed", e); 0 }

  /** Persistent safety net: periodic WorkManager job (survives process death, reboot and app updates). */
  fun ensureScheduled(ctx: Context) {
    val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).build()
    WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("tutionly-sync", ExistingPeriodicWorkPolicy.KEEP, req)
    Thread { runSafely(ctx) }.start()
  }
}

class SyncWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
  override fun doWork(): Result {
    Engine.runSafely(applicationContext)
    return Result.success()
  }
}

/** Timely trigger for the next scheduled SMS (inexact, allowed while idle, needs no special permission). */
object AlarmScheduler {
  fun scheduleNext(ctx: Context) {
    val db = Db.get(ctx)
    val now = System.currentTimeMillis()
    val next = db.rawQuery("SELECT MIN(scheduled_at) FROM sms_events WHERE status='PENDING' AND scheduled_at>?", arrayOf(now.toString()))
      .use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }
    val am = ctx.getSystemService(AlarmManager::class.java)
    val pi = PendingIntent.getBroadcast(ctx, 7001, Intent(ctx, AlarmReceiver::class.java),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    if (next == null) am.cancel(pi) else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi)
  }
}

class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val pending = goAsync()
    Thread { try { Engine.runSafely(ctx.applicationContext) } finally { pending.finish() } }.start()
  }
}

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIMEZONE_CHANGED, Intent.ACTION_TIME_CHANGED ->
        Engine.ensureScheduled(ctx.applicationContext)
    }
  }
}

/** Receives Android's per-part send / delivery results. SENT only after RESULT_OK for every part. */
class SmsResultReceiver : BroadcastReceiver() {
  companion object {
    const val ACTION_SENT = "com.tutionly.SMS_SENT"
    const val ACTION_DELIVERED = "com.tutionly.SMS_DELIVERED"

    fun reason(code: Int): String = when (code) {
      SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "Generic failure (check balance / network)"
      SmsManager.RESULT_ERROR_NO_SERVICE -> "No mobile service"
      SmsManager.RESULT_ERROR_NULL_PDU -> "Invalid message"
      SmsManager.RESULT_ERROR_RADIO_OFF -> "Radio off (airplane mode?)"
      SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "Android SMS sending limit exceeded"
      SmsManager.RESULT_ERROR_SHORT_CODE_NOT_ALLOWED -> "Short code not allowed"
      SmsManager.RESULT_ERROR_SHORT_CODE_NEVER_ALLOWED -> "Short code never allowed"
      else -> "Android SMS error $code"
    }
  }

  override fun onReceive(ctx: Context, intent: Intent) {
    val id = intent.getLongExtra("id", -1)
    if (id < 0) return
    val code = resultCode
    val pending = goAsync()
    Thread {
      try {
        val db = Db.get(ctx)
        val now = System.currentTimeMillis()
        if (intent.action == ACTION_SENT) {
          if (code == Activity.RESULT_OK) {
            db.execSQL("UPDATE sms_events SET parts_sent=parts_sent+1, updated_at=? WHERE id=?", arrayOf<Any>(now, id))
          } else {
            db.execSQL("UPDATE sms_events SET parts_failed=parts_failed+1, failure_reason=?, updated_at=? WHERE id=?",
              arrayOf<Any>(reason(code), now, id))
          }
          db.execSQL("""UPDATE sms_events SET
              status = CASE WHEN parts_failed>0 THEN 'FAILED' WHEN parts_sent>=parts_total THEN 'SENT' ELSE status END,
              sent_at = CASE WHEN parts_failed=0 AND parts_sent>=parts_total THEN ? ELSE sent_at END
              WHERE id=? AND status='SENDING'""", arrayOf<Any>(now, id))
          if (code != Activity.RESULT_OK) Notifier.failed(ctx)
        } else if (intent.action == ACTION_DELIVERED) {
          val pdu = intent.getByteArrayExtra("pdu")
          val format = intent.getStringExtra("format")
          val ok = pdu != null && SmsMessage.createFromPdu(pdu, format)?.status == 0
          if (ok) {
            db.execSQL("UPDATE sms_events SET parts_delivered=parts_delivered+1 WHERE id=?", arrayOf<Any>(id))
            db.execSQL("UPDATE sms_events SET status='DELIVERED', delivered_at=?, updated_at=? WHERE id=? AND status='SENT' AND parts_delivered>=parts_total",
              arrayOf<Any>(now, now, id))
          }
        }
      } catch (e: Exception) {
        Log.e("TutionLy", "sms result", e)
      } finally { pending.finish() }
    }.start()
  }
}

/** Notifications never contain names, numbers or amounts. */
object Notifier {
  private const val CH = "sms_status"
  fun failed(ctx: Context) {
    if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
    val nm = ctx.getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CH, "SMS status", NotificationManager.IMPORTANCE_DEFAULT))
    val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
    val pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_IMMUTABLE)
    val n = NotificationCompat.Builder(ctx, CH)
      .setSmallIcon(android.R.drawable.stat_notify_error)
      .setContentTitle("Tution.ly")
      .setContentText("An SMS could not be sent. Open the app to review and retry.")
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setContentIntent(pi).setAutoCancel(true).build()
    nm.notify(1001, n)
  }
}
