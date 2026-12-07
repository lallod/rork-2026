package expo.modules.kurdlovestorage

import android.app.Application
import android.content.Context
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

internal object StorageProcessGuard {
  val lease = StorageProcessLease { file ->
    try {
      !OsConstants.S_ISLNK(Os.lstat(file.absolutePath).st_mode)
    } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) true else throw error
    }
  }
}

class StorageProcessGuardPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(object : ApplicationLifecycleListener {
      override fun onCreate(application: Application) {
        StorageProcessGuard.lease.start(application.filesDir)
      }
    })
}
