package com.tutionly.core

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

data class SimInfo(val slot: Int, val subId: Int, val label: String, val carrier: String, val number: String)

object Templates {
  const val REMINDER =
    "Dear {parent_name}, {student_name} has completed another month of tuition. Monthly fee: ₹{amount}. Previous outstanding balance: ₹{balance}. Kindly make the payment. Thank you. - {teacher_name}"
  const val CONFIRMATION =
    "Dear {parent_name}, we have received ₹{paid_amount} for {student_name}'s tuition fees ({billing_period}). {status_line} Thank you. - {teacher_name}"

  private val re = Regex("\\{([a-z_]+)\\}")
  fun render(t: String, values: Map<String, String>): String =
    re.replace(t) { m -> values[m.groupValues[1]] ?: m.value }

  /** Indian digit grouping (1,50,000), independent of device locale data. Mirrors groupIN in format.ts. */
  fun money(v: Long): String {
    val digits = Math.abs(v).toString()
    val out = if (digits.length <= 3) digits else {
      val head = digits.dropLast(3)
      head.reversed().chunked(2).joinToString(",").reversed() + "," + digits.takeLast(3)
    }
    return if (v < 0) "-$out" else out
  }
  private val df = DateTimeFormatter.ofPattern("dd MMM yyyy", Locale.ENGLISH)
  fun date(iso: String): String = try { LocalDate.parse(iso).format(df) } catch (e: Exception) { iso }
}

object SmsEngine {
  const val MAX_STALE_PENDING_MS = 3L * 24 * 3600 * 1000
  const val SENDING_TIMEOUT_MS = 30L * 60 * 1000

  fun hasSmsPermission(ctx: Context) =
    ctx.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED

  @SuppressLint("MissingPermission")
  fun sims(ctx: Context): List<SimInfo> {
    if (ctx.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return emptyList()
    val sm = ctx.getSystemService(SubscriptionManager::class.java) ?: return emptyList()
    return (sm.activeSubscriptionInfoList ?: emptyList()).map {
      SimInfo(it.simSlotIndex, it.subscriptionId, "SIM ${it.simSlotIndex + 1}", it.carrierName?.toString() ?: "",
        try { @Suppress("DEPRECATION") it.number ?: "" } catch (e: Exception) { "" })
    }.sortedBy { it.slot }
  }

  /** Sends at most once per event: claim PENDING -> SENDING atomically, results arrive in SmsResultReceiver. */
  fun reminderTime(endDate: LocalDate, offset: Int, time: LocalTime, zone: ZoneId = ZoneId.systemDefault()): Long =
    endDate.plusDays(offset.toLong()).atTime(time).atZone(zone).toInstant().toEpochMilli()

  private fun parseTime(s: String): LocalTime = try { LocalTime.parse(s) } catch (e: Exception) { LocalTime.of(9, 0) }

  /** Creates (idempotently) and re-times pending REMINDER events. */
  fun planReminders(db: SQLiteDatabase, now: Long = System.currentTimeMillis()) {
    if (Db.setting(db, "reminders_enabled", "0") != "1") return
    val enabledAt = Db.setting(db, "reminders_enabled_at", now.toString()).toLongOrNull() ?: now
    val offset = Db.setting(db, "reminder_offset", "1").toIntOrNull()?.coerceIn(0, 60) ?: 1
    val time = parseTime(Db.setting(db, "reminder_time", "09:00"))
    val remindPaid = Db.setting(db, "remind_paid", "0") == "1"
    val today = Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).toLocalDate()
    data class C(val id: Long, val studentId: Long, val end: LocalDate, val status: String, val studentOn: Boolean)
    val cycles = Db.rows(db,
      """SELECT c.id, c.student_id, c.end_date, c.status, s.sms_reminders FROM billing_cycles c
         JOIN students s ON s.id=c.student_id
         WHERE s.archived_at IS NULL AND c.end_date >= ?""",
      arrayOf(today.minusDays(offset.toLong() + 7).toString())) {
      C(it.getLong(0), it.getLong(1), LocalDate.parse(it.getString(2)), it.getString(3), it.getInt(4) == 1)
    }
    db.beginTransaction()
    try {
      for (c in cycles) {
        val at = reminderTime(c.end, offset, time)
        val key = "REM:${c.id}"
        // Re-time an existing pending reminder (settings or time-zone changed).
        db.execSQL("UPDATE sms_events SET scheduled_at=?, updated_at=? WHERE event_key=? AND status='PENDING' AND scheduled_at<>?",
          arrayOf<Any>(at, now, key, at))
        if (!c.studentOn || (c.status == "PAID" && !remindPaid)) continue
        if (at < enabledAt || at < now - MAX_STALE_PENDING_MS) continue
        db.execSQL(
          "INSERT OR IGNORE INTO sms_events(event_key,type,student_id,cycle_id,status,scheduled_at,created_at,updated_at) VALUES(?,'REMINDER',?,?,'PENDING',?,?,?)",
          arrayOf<Any>(key, c.studentId, c.id, at, now, now))
      }
      db.setTransactionSuccessful()
    } finally { db.endTransaction() }
  }

  private fun fail(db: SQLiteDatabase, id: Long, reason: String, status: String = "FAILED") {
    db.execSQL("UPDATE sms_events SET status=?, failure_reason=?, updated_at=? WHERE id=?",
      arrayOf<Any>(status, reason, System.currentTimeMillis(), id))
  }

  fun resolveRecipient(pref: String, parentPhone: String, studentPhone: String): String {
    val p = parentPhone.trim(); val s = studentPhone.trim()
    return if (pref == "STUDENT") s.ifEmpty { p } else p.ifEmpty { s }
  }

  @Synchronized
  fun dispatchDue(ctx: Context, db: SQLiteDatabase, now: Long = System.currentTimeMillis()): Int {
    // Submissions that never reported back (process killed): never resend automatically.
    db.execSQL("UPDATE sms_events SET status='FAILED', failure_reason='No send confirmation from Android. Check SMS app before retrying.', updated_at=? WHERE status='SENDING' AND updated_at < ?",
      arrayOf<Any>(now, now - SENDING_TIMEOUT_MS))
    db.execSQL("UPDATE sms_events SET status='CANCELLED', failure_reason='Expired (not sent within 3 days of schedule)', updated_at=? WHERE status='PENDING' AND type='REMINDER' AND scheduled_at < ?",
      arrayOf<Any>(now, now - MAX_STALE_PENDING_MS))

    val remindersOn = Db.setting(db, "reminders_enabled", "0") == "1"
    val confirmOn = Db.setting(db, "confirmations_enabled", "0") == "1"
    data class E(val id: Long, val type: String, val studentId: Long, val cycleId: Long?, val message: String?)
    val due = Db.rows(db,
      "SELECT id,type,student_id,cycle_id,message FROM sms_events WHERE status='PENDING' AND scheduled_at<=? ORDER BY scheduled_at LIMIT 40",
      arrayOf(now.toString())) {
      E(it.getLong(0), it.getString(1), it.getLong(2), if (it.isNull(3)) null else it.getLong(3), it.getString(4))
    }
    var submitted = 0
    for (e in due) {
      if (e.type == "REMINDER" && !remindersOn) continue // stays pending; may expire
      if (e.type == "PAYMENT" && !confirmOn) { fail(db, e.id, "Payment confirmations are disabled", "CANCELLED"); continue }
      // Atomic claim: guarantees a single submission even with concurrent worker/alarm/app runs.
      val claim = db.compileStatement("UPDATE sms_events SET status='SENDING', attempts=attempts+1, updated_at=? WHERE id=? AND status='PENDING'")
      claim.bindLong(1, now); claim.bindLong(2, e.id)
      val claimed = claim.executeUpdateDelete() == 1
      claim.close()
      if (!claimed) continue
      try {
        if (sendOne(ctx, db, e.id, e.type, e.studentId, e.cycleId, e.message)) submitted++
      } catch (ex: Exception) {
        fail(db, e.id, "Send error: ${ex.message ?: ex.javaClass.simpleName}")
      }
    }
    return submitted
  }

  private fun sendOne(ctx: Context, db: SQLiteDatabase, id: Long, type: String, studentId: Long, cycleId: Long?, stored: String?): Boolean {
    val prefix = if (type == "REMINDER") "reminder" else "confirmation"
    if (!hasSmsPermission(ctx)) { fail(db, id, "SMS permission not granted"); return false }
    data class St(val name: String, val parent: String, val sp: String, val pp: String, val archived: Boolean, val remOn: Boolean, val confOn: Boolean, val pref: String)
    val st = Db.rows(db, "SELECT name,parent_name,student_phone,parent_phone,archived_at,sms_reminders,sms_confirmations,recipient_pref FROM students WHERE id=?",
      arrayOf(studentId.toString())) {
      St(it.getString(0), it.getString(1) ?: "", it.getString(2) ?: "", it.getString(3) ?: "", !it.isNull(4), it.getInt(5) == 1, it.getInt(6) == 1, it.getString(7) ?: "DEFAULT")
    }.firstOrNull() ?: run { fail(db, id, "Student not found", "CANCELLED"); return false }
    if (st.archived) { fail(db, id, "Student archived", "CANCELLED"); return false }
    if (type == "REMINDER" && !st.remOn) { fail(db, id, "Reminders disabled for this student", "CANCELLED"); return false }
    if (type == "PAYMENT" && !st.confOn) { fail(db, id, "Confirmations disabled for this student", "CANCELLED"); return false }
    // WELCOME: explicitly confirmed by the teacher in the UI, so automation toggles do not apply.

    val teacher = Db.setting(db, "teacher_name", "Teacher")
    val message: String = if (type == "REMINDER") {
      val cyc = Db.rows(db, "SELECT fee, amount_paid, status, due_date, start_date, end_date FROM billing_cycles WHERE id=?", arrayOf(cycleId.toString())) {
        listOf(it.getLong(0).toString(), it.getLong(1).toString(), it.getString(2), it.getString(3), it.getString(4), it.getString(5))
      }.firstOrNull() ?: run { fail(db, id, "Billing cycle not found", "CANCELLED"); return false }
      if (cyc[2] == "PAID" && Db.setting(db, "remind_paid", "0") != "1") { fail(db, id, "Cycle already paid", "CANCELLED"); return false }
      val prev = Db.rows(db, "SELECT COALESCE(SUM(fee-amount_paid),0) FROM billing_cycles WHERE student_id=? AND id<>? AND start_date<=date('now','localtime')",
        arrayOf(studentId.toString(), cycleId.toString())) { it.getLong(0) }.first()
      val thisOut = cyc[0].toLong() - cyc[1].toLong()
      Templates.render(Db.setting(db, "reminder_template", Templates.REMINDER), mapOf(
        "student_name" to st.name, "parent_name" to st.parent.ifBlank { "Parent" },
        "amount" to Templates.money(cyc[0].toLong()), "balance" to Templates.money(prev),
        "total_due" to Templates.money(prev + thisOut), "due_date" to Templates.date(cyc[3]),
        "billing_period" to "${Templates.date(cyc[4])} - ${Templates.date(cyc[5])}",
        "center_name" to Db.setting(db, "center_name", "").ifBlank { teacher }, "teacher_name" to teacher))
    } else stored ?: run { fail(db, id, "Missing message text"); return false }

    val recipient = if (type == "WELCOME") resolveRecipient("PARENT", st.pp, st.sp) else {
      val globalPref = Db.setting(db, "${prefix}_recipient", "PARENT")
      resolveRecipient(if (st.pref == "DEFAULT") globalPref else st.pref, st.pp, st.sp)
    }
    val digits = recipient.filter { it.isDigit() }
    if (digits.length < 10) { fail(db, id, "No valid mobile number"); return false }

    // SIM selection – never silently switches SIMs unless fallback is explicitly configured.
    val simPref = Db.setting(db, "${prefix}_sim", "DEFAULT")
    var simLabel = "Default SIM"
    val manager: SmsManager = if (simPref.startsWith("SLOT:")) {
      val slot = simPref.removePrefix("SLOT:").toIntOrNull() ?: -1
      val sim = sims(ctx).firstOrNull { it.slot == slot }
      when {
        sim != null -> { simLabel = "${sim.label} ${sim.carrier}".trim(); managerFor(ctx, sim.subId) }
        Db.setting(db, "sim_fallback", "NONE") == "DEFAULT" -> { simLabel = "Default SIM (SIM ${slot + 1} unavailable)"; defaultManager(ctx) }
        else -> { fail(db, id, "Selected SIM ${slot + 1} is unavailable"); return false }
      }
    } else defaultManager(ctx)

    val parts = manager.divideMessage(message)
    val now = System.currentTimeMillis()
    db.execSQL("UPDATE sms_events SET message=?, recipient=?, sim_used=?, parts_total=?, parts_sent=0, parts_failed=0, parts_delivered=0, failure_reason=NULL, updated_at=? WHERE id=?",
      arrayOf<Any>(message, recipient, simLabel, parts.size, now, id))
    val sent = ArrayList<PendingIntent>(); val delivered = ArrayList<PendingIntent>()
    for (i in parts.indices) {
      sent.add(resultIntent(ctx, SmsResultReceiver.ACTION_SENT, id, i))
      delivered.add(resultIntent(ctx, SmsResultReceiver.ACTION_DELIVERED, id, i))
    }
    if (parts.size == 1) manager.sendTextMessage(recipient, null, parts[0], sent[0], delivered[0])
    else manager.sendMultipartTextMessage(recipient, null, parts, sent, delivered)
    return true
  }

  private fun resultIntent(ctx: Context, action: String, id: Long, part: Int): PendingIntent {
    val i = Intent(ctx, SmsResultReceiver::class.java).setAction(action).putExtra("id", id).putExtra("part", part)
    val code = ((id % 1_000_000) * 100 + part).toInt() * (if (action == SmsResultReceiver.ACTION_SENT) 1 else -1)
    return PendingIntent.getBroadcast(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
  }

  @Suppress("DEPRECATION")
  private fun defaultManager(ctx: Context): SmsManager =
    if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(SmsManager::class.java) else SmsManager.getDefault()

  @Suppress("DEPRECATION")
  private fun managerFor(ctx: Context, subId: Int): SmsManager =
    if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(SmsManager::class.java).createForSubscriptionId(subId)
    else SmsManager.getSmsManagerForSubscriptionId(subId)
}
