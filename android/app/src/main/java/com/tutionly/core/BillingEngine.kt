package com.tutionly.core

import android.database.sqlite.SQLiteDatabase
import java.time.LocalDate
import java.time.YearMonth

/**
 * Anniversary billing.
 *
 * Policy (single, consistent):
 *  - Cycle i starts on the joining day-of-month, i months after the joining month.
 *    When that month is shorter, the day is CLAMPED to the month's last day
 *    (31 Jan -> 28/29 Feb -> 31 Mar). Clamping never drifts: every cycle is computed
 *    from the original joining date, never from the previous cycle.
 *  - Cycle end = next cycle start - 1 day. Due date = next cycle start (the day the month completes).
 *  - A cycle is created once its start date has arrived (start <= today) while the student is ACTIVE.
 *  - Pause: no new cycles are created while paused. Existing cycles are kept.
 *  - Resume: billing_resume_from = resume date; cycles whose start date falls before it
 *    (i.e. during the pause) are skipped; billing continues on the next anniversary.
 *  - Duplicates are impossible: UNIQUE(student_id, cycle_index) + INSERT OR IGNORE.
 */
object BillingMath {
  fun cycleStart(join: LocalDate, i: Int): LocalDate {
    val ym = YearMonth.from(join).plusMonths(i.toLong())
    return ym.atDay(minOf(join.dayOfMonth, ym.lengthOfMonth()))
  }

  fun cycleEnd(join: LocalDate, i: Int): LocalDate = cycleStart(join, i + 1).minusDays(1)

  fun dueDate(join: LocalDate, i: Int): LocalDate = cycleStart(join, i + 1)

  fun plan(join: LocalDate, resumeFrom: LocalDate, active: Boolean, existing: Set<Int>, today: LocalDate): List<Int> {
    if (!active) return emptyList()
    val out = ArrayList<Int>()
    var i = 0
    while (i < 2400) {
      val s = cycleStart(join, i)
      if (s.isAfter(today)) break
      if (!s.isBefore(resumeFrom) && i !in existing) out.add(i)
      i++
    }
    return out
  }
}

object BillingEngine {
  /** Generates all missing cycles up to [today]. Returns number of cycles created. */
  @Synchronized
  fun sync(db: SQLiteDatabase, today: LocalDate = LocalDate.now()): Int {
    data class S(val id: Long, val join: LocalDate, val resume: LocalDate, val fee: Long)
    val students = Db.rows(db,
      "SELECT id, joining_date, billing_resume_from, monthly_fee FROM students WHERE archived_at IS NULL AND status='ACTIVE'", null) {
      S(it.getLong(0), LocalDate.parse(it.getString(1)), LocalDate.parse(it.getString(2)), it.getLong(3))
    }
    var created = 0
    val now = System.currentTimeMillis()
    db.beginTransaction()
    try {
      for (s in students) {
        val existing = Db.rows(db, "SELECT cycle_index FROM billing_cycles WHERE student_id=?", arrayOf(s.id.toString())) { it.getInt(0) }.toSet()
        for (i in BillingMath.plan(s.join, s.resume, true, existing, today)) {
          val st = db.compileStatement(
            "INSERT OR IGNORE INTO billing_cycles(student_id,cycle_index,start_date,end_date,due_date,fee,amount_paid,status,created_at) VALUES(?,?,?,?,?,?,0,'UNPAID',?)")
          st.bindLong(1, s.id); st.bindLong(2, i.toLong())
          st.bindString(3, BillingMath.cycleStart(s.join, i).toString())
          st.bindString(4, BillingMath.cycleEnd(s.join, i).toString())
          st.bindString(5, BillingMath.dueDate(s.join, i).toString())
          st.bindLong(6, s.fee); st.bindLong(7, now)
          if (st.executeInsert() != -1L) created++
          st.close()
        }
      }
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
    return created
  }
}
