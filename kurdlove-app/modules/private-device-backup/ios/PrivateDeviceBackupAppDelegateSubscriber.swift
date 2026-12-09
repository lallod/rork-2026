import ExpoModulesCore
import UIKit

public final class PrivateDeviceBackupAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // An upgrade must protect old files even when their owner never opens a form.
    // Failures are retried by the module; private saves cannot silently bypass them.
    try? PrivateEventCoverBackup.shared.protectExistingStorage()
    return true
  }
}
