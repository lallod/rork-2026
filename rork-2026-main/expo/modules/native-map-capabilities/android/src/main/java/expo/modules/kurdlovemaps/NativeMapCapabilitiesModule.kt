package expo.modules.kurdlovemaps

import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NativeMapCapabilitiesModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KurdLoveMapCapabilities")
    Constants { mapOf("googleMapsConfigured" to hasGoogleMapsConfiguration()) }
  }

  private fun hasGoogleMapsConfiguration(): Boolean {
    val context = appContext.reactContext ?: return false
    return try {
      val info = context.packageManager.getApplicationInfo(
        context.packageName,
        PackageManager.GET_META_DATA
      )
      !info.metaData?.getString("com.google.android.geo.API_KEY").isNullOrBlank()
    } catch (_: Exception) {
      false
    }
  }
}
