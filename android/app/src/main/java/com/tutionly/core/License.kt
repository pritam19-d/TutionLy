package com.tutionly.core

import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.tutionly.BuildConfig
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * Offline usage licence. INSTALL_BEFORE and APP_EXPIRY come from TutionLy/.env at build time (BuildConfig);
 * a renewal is simply a new build with a later date, installed over the app (data is kept).
 *
 *  - INSTALL_LATE: first launch of this install happened after INSTALL_BEFORE.
 *  - EXPIRED:      today is after APP_EXPIRY. Once seen, it stays expired for this APP_EXPIRY even if the clock is moved back.
 *  - CLOCK_BACK:   the phone clock is more than 2 days earlier than the latest time this app has seen
 *                  (own records + data timestamps). Clears as soon as the date is corrected.
 */
object LicenseMath {
  enum class State { OK, INSTALL_LATE, EXPIRED, CLOCK_BACK }
  const val CLOCK_TOLERANCE_MS = 2L * 24 * 3600 * 1000
  const val WARN_DAYS = 15L

  fun evaluate(
    today: LocalDate, nowMs: Long, latestSeenMs: Long, firstSeen: LocalDate,
    expiredLatched: Boolean, installBefore: LocalDate, expiry: LocalDate,
  ): State = when {
    expiredLatched || today.isAfter(expiry) -> State.EXPIRED
    nowMs < latestSeenMs - CLOCK_TOLERANCE_MS -> State.CLOCK_BACK
    firstSeen.isAfter(installBefore) -> State.INSTALL_LATE
    else -> State.OK
  }

  fun daysLeft(today: LocalDate, expiry: LocalDate): Long = ChronoUnit.DAYS.between(today, expiry)
}

object License {
  private const val PREFS = "tutionly_licence"
  data class Status(val state: LicenseMath.State, val daysLeft: Long) { val usable get() = state == LicenseMath.State.OK }

  /** Evaluates and records what was seen. Called on app start/resume and before any background SMS work. */
  @Synchronized
  fun check(ctx: Context, nowMs: Long = System.currentTimeMillis()): Status {
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val zone = ZoneId.systemDefault()
    val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
    val expiry = LocalDate.parse(BuildConfig.APP_EXPIRY)
    val installBefore = LocalDate.parse(BuildConfig.INSTALL_BEFORE)

    val firstSeen = prefs.getString("first_seen", null)?.let { LocalDate.parse(it) } ?: today
    val latestSeen = maxOf(prefs.getLong("latest_seen", 0L), latestDataTimestamp(ctx))
    val latched = prefs.getString("expired_for", null) == BuildConfig.APP_EXPIRY

    val state = LicenseMath.evaluate(today, nowMs, latestSeen, firstSeen, latched, installBefore, expiry)
    val edit = prefs.edit()
    if (!prefs.contains("first_seen")) edit.putString("first_seen", firstSeen.toString())
    if (state != LicenseMath.State.CLOCK_BACK && nowMs > latestSeen) edit.putLong("latest_seen", nowMs)
    if (state == LicenseMath.State.EXPIRED) edit.putString("expired_for", BuildConfig.APP_EXPIRY)
    edit.apply()
    return Status(state, LicenseMath.daysLeft(today, expiry))
  }

  /** Newest timestamp written by the app itself: a clock set before it means the date was moved back. */
  private fun latestDataTimestamp(ctx: Context): Long = try {
    val db = Db.get(ctx)
    if (!Db.isReady(db)) 0L else Db.rows(db,
      """SELECT MAX(v) FROM (
           SELECT MAX(updated_at) AS v FROM students UNION ALL
           SELECT MAX(updated_at) FROM payments UNION ALL
           SELECT MAX(updated_at) FROM sms_events)""", null) { if (it.isNull(0)) 0L else it.getLong(0) }.firstOrNull() ?: 0L
  } catch (e: Exception) { 0L }
}

/** JS access: status plus the renewal contact compiled in from .env. */
class LicenseModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TLLicense"

  @ReactMethod
  fun status(promise: Promise) {
    try {
      val s = License.check(reactApplicationContext)
      promise.resolve(Arguments.createMap().apply {
        putString("state", s.state.name)
        putDouble("daysLeft", s.daysLeft.toDouble())
        putBoolean("warn", s.usable && s.daysLeft <= LicenseMath.WARN_DAYS)
        putString("expiry", BuildConfig.APP_EXPIRY)
        putString("installBefore", BuildConfig.INSTALL_BEFORE)
        putString("mailTo", BuildConfig.CONTACT_MAIL)
        putString("mobile", BuildConfig.CONTACT_MOBILE)
      })
    } catch (e: Exception) {
      promise.reject("E_LICENCE", e.message, e)
    }
  }
}
