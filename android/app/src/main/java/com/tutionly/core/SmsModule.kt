package com.tutionly.core

import android.Manifest
import android.content.pm.PackageManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.util.concurrent.Executors

class SmsModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TLSms"
  private val bg = Executors.newSingleThreadExecutor()

  @ReactMethod
  fun status(promise: Promise) {
    val c = reactApplicationContext
    promise.resolve(Arguments.createMap().apply {
      putBoolean("telephony", c.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY_MESSAGING))
      putBoolean("sendSms", c.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED)
      putBoolean("phoneState", c.checkSelfPermission(Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED)
    })
  }

  @ReactMethod
  fun getSims(promise: Promise) {
    try {
      val arr = Arguments.createArray()
      for (s in SmsEngine.sims(reactApplicationContext)) arr.pushMap(Arguments.createMap().apply {
        putInt("slot", s.slot); putInt("subId", s.subId); putString("label", s.label)
        putString("carrier", s.carrier); putString("number", s.number)
      })
      promise.resolve(arr)
    } catch (e: Exception) { promise.reject("E_SIM", e.message, e) }
  }

  /** Billing generation only (fast, called by the UI before reading financial data). */
  @ReactMethod
  fun syncBilling(promise: Promise) = bg.execute {
    try { promise.resolve(BillingEngine.sync(Db.get(reactApplicationContext)).toDouble()) }
    catch (e: Exception) { promise.reject("E_BILLING", e.message, e) }
  }

  /** Full pipeline: billing, reminder planning, dispatch of due SMS, next alarm. */
  @ReactMethod
  fun runEngine(promise: Promise) = bg.execute {
    try { promise.resolve(Engine.runAll(reactApplicationContext).toDouble()) }
    catch (e: Exception) { promise.reject("E_ENGINE", e.message, e) }
  }

  @ReactMethod
  fun ensureScheduled(promise: Promise) {
    Engine.ensureScheduled(reactApplicationContext)
    promise.resolve(true)
  }
}
