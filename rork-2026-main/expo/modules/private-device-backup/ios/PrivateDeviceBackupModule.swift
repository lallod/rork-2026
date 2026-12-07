import ExpoModulesCore

private final class PrivateDeviceBackupUnavailable: Exception {
  override var reason: String { "Private file storage is unavailable" }
}

public final class PrivateDeviceBackupModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KurdLovePrivateDeviceBackup")
    Constants(["policyVersion": 1])

    Function("prepareDirectory") { (owner: String) -> Bool in
      do { try PrivateEventCoverBackup.shared.prepareDirectory(owner: owner); return true }
      catch { throw PrivateDeviceBackupUnavailable() }
    }

    Function("protectFile") { (owner: String, name: String) -> Bool in
      do { try PrivateEventCoverBackup.shared.protectFile(owner: owner, name: name); return true }
      catch { throw PrivateDeviceBackupUnavailable() }
    }
  }
}
