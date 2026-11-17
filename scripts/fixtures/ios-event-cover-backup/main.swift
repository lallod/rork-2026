import Foundation

enum CheckError: Error { case failed(String) }
let manager = FileManager.default
let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let owner = String(repeating: "a", count: 64)
let secondOwner = String(repeating: "b", count: 64)
let filename = String(repeating: "c", count: 64) + ".jpg"
let bytes = Data([255, 216, 255, 1, 2, 3])
var results: [[String: String]] = []

func expect(_ condition: Bool, _ message: String) throws {
  if !condition { throw CheckError.failed(message) }
}
func rejected(_ run: () throws -> Void) throws {
  do { try run() } catch { return }
  throw CheckError.failed("Expected refusal")
}
func excluded(_ url: URL) throws -> Bool {
  var fresh = url
  fresh.removeAllCachedResourceValues()
  return try fresh.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true
}
func clearFlag(_ url: URL) throws {
  var resource = url
  var values = URLResourceValues()
  values.isExcludedFromBackup = false
  try resource.setResourceValues(values)
}
func fixture() throws -> (URL, URL, PrivateEventCoverBackup) {
  let documents = output.appendingPathComponent(UUID().uuidString, isDirectory: true)
  try manager.createDirectory(at: documents, withIntermediateDirectories: false)
  return (documents, documents.appendingPathComponent(PrivateEventCoverBackup.directoryName),
    PrivateEventCoverBackup(documents: { documents }))
}
func test(_ name: String, _ run: () throws -> Void) {
  do { try run(); results.append(["name": name, "status": "PASS"]) }
  catch { results.append(["name": name, "status": "FAIL", "detail": String(describing: error)]) }
}

test("Empty startup does not create storage") {
  let (_, root, policy) = try fixture()
  try policy.protectExistingStorage()
  try expect(!manager.fileExists(atPath: root.path), "Startup created a directory")
}
test("New root and owner are both excluded; repeat preparation is idempotent") {
  let (documents, root, policy) = try fixture()
  try policy.prepareDirectory(owner: owner)
  try policy.prepareDirectory(owner: owner)
  try expect(try excluded(root), "Root flag missing")
  try expect(try excluded(root.appendingPathComponent(owner)), "Owner flag missing")
  try expect(try !excluded(documents), "Policy widened to all Documents")
}
test("Upgrade protects every old owner, image, scratch and marker without changing bytes") {
  let (_, root, policy) = try fixture()
  for identity in [owner, secondOwner] {
    let directory = root.appendingPathComponent(identity)
    try manager.createDirectory(at: directory, withIntermediateDirectories: true)
    for name in [filename, "old.part", ".managed", "legacy-unknown-marker"] {
      try bytes.write(to: directory.appendingPathComponent(name))
    }
  }
  try policy.protectExistingStorage()
  for identity in [owner, secondOwner] {
    let directory = root.appendingPathComponent(identity)
    try expect(try excluded(directory), "Old owner missing flag")
    for file in try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil) {
      try expect(try excluded(file), "Old file missing flag")
      try expect(try Data(contentsOf: file) == bytes, "File content changed")
    }
  }
}
test("Scratch creation, write and move can each reapply and verify the resource flag") {
  let (_, root, policy) = try fixture()
  try policy.prepareDirectory(owner: owner)
  let directory = root.appendingPathComponent(owner)
  let scratchName = UUID().uuidString.lowercased() + ".part"
  let scratch = directory.appendingPathComponent(scratchName)
  try Data().write(to: scratch)
  try policy.protectFile(owner: owner, name: scratchName)
  try expect(try excluded(scratch), "Empty scratch unprotected")
  try bytes.write(to: scratch, options: .atomic)
  try clearFlag(scratch)
  try policy.protectFile(owner: owner, name: scratchName)
  try expect(try excluded(scratch), "Written scratch unprotected")
  let target = directory.appendingPathComponent(filename)
  try manager.moveItem(at: scratch, to: target)
  try clearFlag(target)
  try policy.protectFile(owner: owner, name: filename)
  try expect(try excluded(target), "Moved target unprotected")
  try expect(try Data(contentsOf: target) == bytes, "Moved content changed")
}
test("A replaced file and reset parent flags are restored on reuse") {
  let (_, root, policy) = try fixture()
  try policy.prepareDirectory(owner: owner)
  let directory = root.appendingPathComponent(owner), target = directory.appendingPathComponent(filename)
  try bytes.write(to: target)
  try policy.protectFile(owner: owner, name: filename)
  try bytes.write(to: target, options: .atomic)
  try clearFlag(root); try clearFlag(directory); try clearFlag(target)
  try policy.protectFile(owner: owner, name: filename)
  for url in [root, directory, target] { try expect(try excluded(url), "Flag not restored") }
}
for level in ["root", "owner", "file"] {
  test("Rejects a symbolic link at \(level), preserving the outside target") {
    let (documents, root, policy) = try fixture()
    let outside = documents.appendingPathComponent("outside")
    if level == "file" { try bytes.write(to: outside) }
    else { try manager.createDirectory(at: outside, withIntermediateDirectories: false) }
    var link = root
    if level != "root" {
      try manager.createDirectory(at: root, withIntermediateDirectories: false)
      link = root.appendingPathComponent(owner)
    }
    if level == "file" {
      try manager.createDirectory(at: link, withIntermediateDirectories: false)
      link = link.appendingPathComponent(filename)
    }
    try manager.createSymbolicLink(at: link, withDestinationURL: outside)
    try rejected { try policy.protectExistingStorage() }
    try rejected { try policy.prepareDirectory(owner: owner) }
    try expect(try !excluded(outside), "Outside target was changed")
    try expect(manager.fileExists(atPath: link.path), "Symlink deleted")
  }
}
test("Refused startup is retried after an invalid item is removed") {
  let (_, root, policy) = try fixture()
  let invalid = root.appendingPathComponent("unexpected")
  try manager.createDirectory(at: invalid, withIntermediateDirectories: true)
  try rejected { try policy.protectExistingStorage() }
  try rejected { try policy.prepareDirectory(owner: owner) }
  try manager.removeItem(at: invalid)
  try policy.prepareDirectory(owner: owner)
  try expect(try excluded(root.appendingPathComponent(owner)), "Retry did not protect owner")
}
test("Unknown nested directories are not followed, deleted or treated as protected files") {
  let (_, root, policy) = try fixture()
  let nested = root.appendingPathComponent(owner).appendingPathComponent("unexpected")
  try manager.createDirectory(at: nested, withIntermediateDirectories: true)
  try rejected { try policy.protectExistingStorage() }
  try expect(manager.fileExists(atPath: nested.path), "Unknown directory was deleted")
}
test("Missing file is refused without creating private data") {
  let (_, root, policy) = try fixture()
  try policy.prepareDirectory(owner: owner)
  try rejected { try policy.protectFile(owner: owner, name: filename) }
  try expect(try manager.contentsOfDirectory(atPath: root.appendingPathComponent(owner).path).isEmpty,
    "Missing file was created")
}
for invalid in ["../" + owner, owner + "\n", owner.uppercased(), "", "owner", owner + "/child"] {
  test("Refuses malformed owner: \(invalid.debugDescription)") {
    let (_, root, policy) = try fixture()
    try rejected { try policy.prepareDirectory(owner: invalid) }
    try expect(!manager.fileExists(atPath: root.path), "Invalid owner created storage")
  }
}
for invalid in ["../" + filename, filename + "\n", filename + "\u{2028}", filename + "\u{2029}",
  filename + "?x=1", "unknown.jpg", filename + "/x"] {
  test("Refuses malformed filename: \(invalid.debugDescription)") {
    let (_, root, policy) = try fixture()
    try rejected { try policy.protectFile(owner: owner, name: invalid) }
    try expect(!manager.fileExists(atPath: root.path), "Invalid name created storage")
  }
}

let report: [String: Any] = ["kind": "Native Foundation resource attributes, not a device backup/restore test",
  "total": results.count, "passed": results.filter { $0["status"] == "PASS" }.count, "results": results]
let data = try JSONSerialization.data(withJSONObject: report, options: [.prettyPrinted, .sortedKeys])
try data.write(to: output.appendingPathComponent("native-results.json"))
print(String(decoding: data, as: UTF8.self))
if results.contains(where: { $0["status"] != "PASS" }) { exit(1) }
