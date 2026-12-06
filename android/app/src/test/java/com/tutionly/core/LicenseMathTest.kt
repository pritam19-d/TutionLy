package com.tutionly.core

import com.tutionly.core.LicenseMath.State
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId

class LicenseMathTest {
  private val expiry = LocalDate.parse("2027-06-30")
  private val installBefore = LocalDate.parse("2027-01-31")
  private fun ms(d: String) = LocalDate.parse(d).atStartOfDay(ZoneId.of("UTC")).toInstant().toEpochMilli()
  private fun eval(today: String, latest: String = today, first: String = today, latched: Boolean = false) =
    LicenseMath.evaluate(LocalDate.parse(today), ms(today), ms(latest), LocalDate.parse(first), latched, installBefore, expiry)

  @Test fun usableUpToAndIncludingExpiryDay() {
    assertEquals(State.OK, eval("2027-06-30", first = "2027-01-10"))
    assertEquals(State.EXPIRED, eval("2027-07-01", first = "2027-01-10"))
  }

  @Test fun expiryStaysEvenIfClockMovedBack() {
    assertEquals(State.EXPIRED, eval("2027-05-01", first = "2027-01-10", latched = true))
  }

  @Test fun firstLaunchAfterInstallDeadlineIsBlocked() {
    assertEquals(State.OK, eval("2027-03-01", first = "2027-01-31"))
    assertEquals(State.INSTALL_LATE, eval("2027-03-01", first = "2027-02-01"))
  }

  @Test fun clockMovedBackMoreThanTwoDaysIsBlocked() {
    assertEquals(State.OK, eval("2027-03-01", latest = "2027-03-02", first = "2027-01-10"))
    assertEquals(State.CLOCK_BACK, eval("2027-03-01", latest = "2027-03-05", first = "2027-01-10"))
  }

  @Test fun daysLeft() {
    assertEquals(15L, LicenseMath.daysLeft(LocalDate.parse("2027-06-15"), expiry))
  }
}
