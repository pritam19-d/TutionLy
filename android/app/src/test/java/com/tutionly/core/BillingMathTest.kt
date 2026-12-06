package com.tutionly.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneOffset

class BillingMathTest {
  private fun d(s: String) = LocalDate.parse(s)
  private fun start(j: String, i: Int) = BillingMath.cycleStart(d(j), i).toString()
  private fun end(j: String, i: Int) = BillingMath.cycleEnd(d(j), i).toString()

  @Test fun anniversaryExample() {
    assertEquals("2026-11-25" to "2026-12-24", start("2026-11-25", 0) to end("2026-11-25", 0))
    assertEquals("2026-12-25" to "2027-01-24", start("2026-11-25", 1) to end("2026-11-25", 1))
    assertEquals("2027-01-25" to "2027-02-24", start("2026-11-25", 2) to end("2026-11-25", 2))
    assertEquals("2026-12-25", BillingMath.dueDate(d("2026-11-25"), 0).toString())
  }

  @Test fun monthEndClampingDoesNotDrift() {
    assertEquals("2027-02-28", start("2027-01-31", 1))
    assertEquals("2027-03-31", start("2027-01-31", 2))
    assertEquals("2027-04-30", start("2027-01-31", 3))
    assertEquals("2027-02-27", end("2027-01-31", 0))
    assertEquals("2027-03-30", end("2027-01-31", 1))
    assertEquals("2027-02-28", start("2027-01-29", 1))
    assertEquals("2027-03-30", start("2027-01-30", 2))
  }

  @Test fun leapYears() {
    assertEquals("2028-02-29", start("2028-01-31", 1))
    assertEquals("2029-02-28", start("2028-02-29", 12))
    assertEquals("2032-02-29", start("2028-02-29", 48))
  }

  @Test fun contiguousCycles() {
    for (j in listOf("2027-01-31", "2028-02-29", "2026-11-25", "2026-08-30")) for (i in 0 until 40)
      assertEquals(BillingMath.cycleStart(d(j), i + 1), BillingMath.cycleEnd(d(j), i).plusDays(1))
  }

  @Test fun planGeneratesOnlyStartedCycles() {
    val plan = BillingMath.plan(d("2026-11-25"), d("2026-11-25"), true, emptySet(), d("2027-01-25"))
    assertEquals(listOf(0, 1, 2), plan)
    assertEquals(listOf(0, 1), BillingMath.plan(d("2026-11-25"), d("2026-11-25"), true, emptySet(), d("2027-01-24")))
  }

  @Test fun planNeverDuplicates() {
    assertEquals(listOf(2), BillingMath.plan(d("2026-11-25"), d("2026-11-25"), true, setOf(0, 1), d("2027-01-30")))
    assertEquals(emptyList<Int>(), BillingMath.plan(d("2026-11-25"), d("2026-11-25"), true, setOf(0, 1, 2), d("2027-01-30")))
  }

  @Test fun pausedStudentsGetNoCharges() {
    assertEquals(emptyList<Int>(), BillingMath.plan(d("2026-11-25"), d("2026-11-25"), false, setOf(0), d("2027-06-01")))
  }

  @Test fun resumeSkipsPausedMonths() {
    // Cycles 0,1 existed; paused; resumed 3 Feb 2027 → cycle for 25 Jan skipped, next is 25 Feb (index 3).
    assertEquals(listOf(3, 4), BillingMath.plan(d("2026-11-25"), d("2027-02-03"), true, setOf(0, 1), d("2027-03-26")))
  }

  @Test fun futureJoiningDateCreatesNothing() {
    assertTrue(BillingMath.plan(d("2027-05-01"), d("2027-05-01"), true, emptySet(), d("2027-04-30")).isEmpty())
  }

  @Test fun reminderScheduling() {
    val t = SmsEngine.reminderTime(d("2026-12-24"), 1, LocalTime.of(9, 0), ZoneOffset.ofHoursMinutes(5, 30))
    assertEquals(java.time.OffsetDateTime.parse("2026-12-25T09:00+05:30").toInstant().toEpochMilli(), t)
    val t0 = SmsEngine.reminderTime(d("2026-12-24"), 0, LocalTime.of(18, 30), ZoneOffset.UTC)
    assertEquals(java.time.OffsetDateTime.parse("2026-12-24T18:30Z").toInstant().toEpochMilli(), t0)
  }

  @Test fun recipientFallback() {
    assertEquals("9000000001", SmsEngine.resolveRecipient("PARENT", "9000000001", "9000000002"))
    assertEquals("9000000002", SmsEngine.resolveRecipient("PARENT", "", "9000000002"))
    assertEquals("9000000002", SmsEngine.resolveRecipient("STUDENT", "9000000001", "9000000002"))
    assertEquals("9000000001", SmsEngine.resolveRecipient("STUDENT", "9000000001", " "))
  }

  @Test fun templateRendering() {
    val msg = Templates.render(Templates.REMINDER, mapOf(
      "parent_name" to "Rajesh", "student_name" to "Aarav", "amount" to Templates.money(1500),
      "balance" to Templates.money(150000), "teacher_name" to "Arindam"))
    assertEquals("Dear Rajesh, Aarav has completed another month of tuition. Monthly fee: ₹1,500. Previous outstanding balance: ₹1,50,000. Kindly make the payment. Thank you. - Arindam", msg)
    assertEquals("{x} 1", Templates.render("{x} {a}", mapOf("a" to "1")))
  }
}
