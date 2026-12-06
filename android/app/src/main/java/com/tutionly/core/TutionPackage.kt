package com.tutionly.core

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

class TutionPackage : BaseReactPackage() {
  private val names = listOf("TLDatabase", "TLSms", "TLAuth", "TLSystem", "TLPdf", "TLLicense")

  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = when (name) {
    "TLDatabase" -> DbModule(reactContext)
    "TLSms" -> SmsModule(reactContext)
    "TLAuth" -> AuthModule(reactContext)
    "TLSystem" -> SystemModule(reactContext)
    "TLPdf" -> PdfModule(reactContext)
    "TLLicense" -> LicenseModule(reactContext)
    else -> null
  }

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    names.associateWith { ReactModuleInfo(it, it, false, false, false, false) }
  }
}
