package com.tutionly.core

import android.app.KeyguardManager
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/**
 * Uses the phone's own screen lock (PIN / pattern / password / fingerprint / face) through
 * androidx BiometricPrompt with DEVICE_CREDENTIAL. The app never sees or stores credentials.
 */
class AuthModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "TLAuth"
  private val authenticators = BIOMETRIC_WEAK or DEVICE_CREDENTIAL
  @Volatile private var busy = false

  @ReactMethod
  fun availability(promise: Promise) {
    val c = reactApplicationContext
    val secure = c.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true
    val code = BiometricManager.from(c).canAuthenticate(authenticators)
    promise.resolve(when {
      code == BiometricManager.BIOMETRIC_SUCCESS -> "OK"
      !secure -> "NO_DEVICE_LOCK"
      code == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "NO_DEVICE_LOCK"
      // API 29 may report biometric-only errors while device credential still works.
      secure -> "OK"
      else -> "UNAVAILABLE"
    })
  }

  @ReactMethod
  fun authenticate(title: String, subtitle: String, promise: Promise) {
    val activity = reactApplicationContext.currentActivity as? FragmentActivity
    if (activity == null) { promise.reject("NO_ACTIVITY", "App is not in the foreground"); return }
    if (busy) { promise.reject("BUSY", "Authentication already in progress"); return }
    busy = true
    UiThreadUtil.runOnUiThread {
      try {
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity),
          object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
              busy = false; promise.resolve(true)
            }
            override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
              busy = false
              val code = when (errorCode) {
                BiometricPrompt.ERROR_USER_CANCELED, BiometricPrompt.ERROR_NEGATIVE_BUTTON, BiometricPrompt.ERROR_CANCELED -> "CANCELLED"
                BiometricPrompt.ERROR_LOCKOUT, BiometricPrompt.ERROR_LOCKOUT_PERMANENT -> "LOCKOUT"
                BiometricPrompt.ERROR_NO_DEVICE_CREDENTIAL -> "NO_DEVICE_LOCK"
                else -> "ERROR"
              }
              promise.reject(code, errString.toString())
            }
            // onAuthenticationFailed = one unrecognised attempt; the system prompt stays open.
          })
        val info = BiometricPrompt.PromptInfo.Builder()
          .setTitle(title).setSubtitle(subtitle)
          .setAllowedAuthenticators(authenticators)
          .setConfirmationRequired(false)
          .build()
        prompt.authenticate(info)
      } catch (e: Exception) {
        busy = false; promise.reject("ERROR", e.message, e)
      }
    }
  }
}
