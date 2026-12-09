package expo.modules.kurdlovestorage

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class StorageProcessGuardModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KurdLoveStorageProcessGuard")
    Constants("policyVersion" to 1)
    Function("isReady") { StorageProcessGuard.lease.isReady() }
    Function("recoverySummary") {
      mapOf(
        "ready" to StorageProcessGuard.lease.isReady(),
        "recovered" to StorageProcessGuard.lease.recoveredCount(),
        "preserved" to StorageProcessGuard.lease.preservedCount()
      )
    }
  }
}
