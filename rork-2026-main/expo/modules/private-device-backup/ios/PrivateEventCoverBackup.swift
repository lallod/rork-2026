import Foundation

enum PrivateEventCoverBackupError: Error {
  case unavailable
}

final class PrivateEventCoverBackup {
  static let shared = PrivateEventCoverBackup()
  static let directoryName = "kurdlove-event-covers-v1"
  private let manager = FileManager.default
  private let lock = NSLock()
  private let documents: () throws -> URL
  private var existingStorageProtected = false

  init(documents: @escaping () throws -> URL = {
    try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
      appropriateFor: nil, create: false)
  }) {
    self.documents = documents
  }

  func protectExistingStorage() throws {
    lock.lock()
    defer { lock.unlock() }
    existingStorageProtected = false
    try protectExistingStorageWithinLock()
  }

  func prepareDirectory(owner: String) throws {
    guard Self.isOwner(owner) else { throw PrivateEventCoverBackupError.unavailable }
    lock.lock()
    defer { lock.unlock() }
    if !existingStorageProtected { try protectExistingStorageWithinLock() }
    _ = try ownerDirectory(owner, create: true)
  }

  func protectFile(owner: String, name: String) throws {
    guard Self.isOwner(owner), Self.isImageFile(name) else {
      throw PrivateEventCoverBackupError.unavailable
    }
    lock.lock()
    defer { lock.unlock() }
    if !existingStorageProtected { try protectExistingStorageWithinLock() }
    let directory = try ownerDirectory(owner, create: false)
    let file = directory.appendingPathComponent(name, isDirectory: false)
    try requireType(file, directory: false)
    try excludeAndVerify(file)
  }

  private static func isOwner(_ value: String) -> Bool {
    value.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil && value.utf8.count == 64
  }

  private static func isImageFile(_ value: String) -> Bool {
    let pattern = "^(?:[a-f0-9]{64}\\.jpg|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.part)$"
    return (value.utf8.count == 68 || value.utf8.count == 41)
      && value.range(of: pattern, options: .regularExpression) != nil
  }

  private func rootURL() throws -> URL {
    // iOS may spell the container path through /var or /private/var. Resolve only
    // the system-provided Documents parent, never a caller-controlled path.
    let parent = try documents().standardizedFileURL.resolvingSymlinksInPath()
    try requireType(parent, directory: true)
    return parent.appendingPathComponent(Self.directoryName, isDirectory: true)
  }

  private func ownerDirectory(_ owner: String, create: Bool) throws -> URL {
    let root = try rootURL()
    try ensureDirectory(root, create: create)
    try excludeAndVerify(root)
    let directory = root.appendingPathComponent(owner, isDirectory: true)
    try ensureDirectory(directory, create: create)
    try excludeAndVerify(directory)
    return directory
  }

  private func ensureDirectory(_ url: URL, create: Bool) throws {
    do {
      try requireType(url, directory: true)
    } catch {
      guard create, Self.isMissing(error) else { throw error }
      // The parent already exists and is protected before any private bytes are written.
      try manager.createDirectory(at: url, withIntermediateDirectories: false, attributes: nil)
      try requireType(url, directory: true)
    }
  }

  private func protectExistingStorageWithinLock() throws {
    let root = try rootURL()
    do { try requireType(root, directory: true) }
    catch {
      if Self.isMissing(error) { existingStorageProtected = true; return }
      throw error
    }
    try excludeAndVerify(root)
    for directory in try manager.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) {
      guard Self.isOwner(directory.lastPathComponent) else { throw PrivateEventCoverBackupError.unavailable }
      try requireType(directory, directory: true)
      try excludeAndVerify(directory)
      // Include existing scratch and empty ownership markers. Never follow links
      // or descend into an unexpected folder while migrating older app storage.
      for file in try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
        try requireType(file, directory: false)
        try excludeAndVerify(file)
      }
    }
    existingStorageProtected = true
  }

  private func requireType(_ url: URL, directory: Bool) throws {
    let attributes = try manager.attributesOfItem(atPath: url.path)
    guard attributes[.type] as? FileAttributeType == (directory ? .typeDirectory : .typeRegular),
      url.standardizedFileURL.path == url.resolvingSymlinksInPath().standardizedFileURL.path else {
      throw PrivateEventCoverBackupError.unavailable
    }
  }

  private func excludeAndVerify(_ url: URL) throws {
    var resource = url
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try resource.setResourceValues(values)
    // Do not trust a cached read or a successful setter without the resource flag.
    resource.removeAllCachedResourceValues()
    guard try resource.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true else {
      throw PrivateEventCoverBackupError.unavailable
    }
  }

  private static func isMissing(_ error: Error) -> Bool {
    let value = error as NSError
    return value.domain == NSCocoaErrorDomain &&
      (value.code == NSFileNoSuchFileError || value.code == NSFileReadNoSuchFileError)
  }
}
