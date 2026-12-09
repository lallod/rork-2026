const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { prepare, APP_DIRECTORY, LEGACY_DIRECTORY } = require("./rork-app-path.cjs");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "kurdlove-app-path-"));
  const app = path.join(root, APP_DIRECTORY);
  const legacy = path.join(root, LEGACY_DIRECTORY);
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, "package.json"), JSON.stringify({ main: "expo-router/entry" }));
  fs.writeFileSync(path.join(app, "source.txt"), "original app\n");
  t.after(() => {
    // Unlink directory links first. Cleanup can never traverse an outside target.
    const parent = path.dirname(legacy);
    for (const candidate of [legacy, parent, app]) {
      let stat;
      try { stat = fs.lstatSync(candidate); } catch (e) { if (e.code !== "ENOENT") throw e; }
      if (stat?.isSymbolicLink()) {
        if (process.platform === "win32") fs.rmdirSync(candidate);
        else fs.unlinkSync(candidate);
      }
    }
    const resolved = path.resolve(root);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith("kurdlove-app-path-"));
    fs.rmSync(resolved, { recursive: true });
  });
  return { root, app, legacy };
}

test("creates one compatibility path; edits reach the single canonical source", (t) => {
  const f = fixture(t);
  assert.equal(prepare(f.root).status, "created");
  assert.equal(fs.realpathSync(f.legacy), fs.realpathSync(f.app));
  fs.writeFileSync(path.join(f.legacy, "source.txt"), "edited once\n");
  assert.equal(fs.readFileSync(path.join(f.app, "source.txt"), "utf8"), "edited once\n");
  assert.equal(prepare(f.root).status, "verified");
  assert.equal(prepare(f.root, "check").status, "verified");
});

test("check mode does not create a missing link", (t) => {
  const f = fixture(t);
  assert.throws(() => prepare(f.root, "check"), /prepare the compatibility path/);
  assert.equal(fs.existsSync(f.legacy), false);
});

test("removal is idempotent and preserves all canonical app files", (t) => {
  const f = fixture(t);
  prepare(f.root);
  assert.equal(prepare(f.root, "remove").status, "removed");
  assert.equal(fs.existsSync(f.legacy), false);
  assert.equal(fs.readFileSync(path.join(f.app, "source.txt"), "utf8"), "original app\n");
  assert.equal(prepare(f.root, "remove").status, "removed");
  assert.equal(prepare(f.root).status, "created");
});

test("existing old app directory and untracked files are never replaced", (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.legacy, { recursive: true });
  fs.writeFileSync(path.join(f.legacy, "keep.txt"), "local data");
  assert.throws(() => prepare(f.root), /contains real files/);
  assert.throws(() => prepare(f.root, "remove"), /contains real files/);
  assert.equal(fs.readFileSync(path.join(f.legacy, "keep.txt"), "utf8"), "local data");
});

test("ordinary files at the old path are never replaced", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.dirname(f.legacy));
  fs.writeFileSync(f.legacy, "unrelated file");
  assert.throws(() => prepare(f.root), /contains real files/);
  assert.equal(fs.readFileSync(f.legacy, "utf8"), "unrelated file");
});

test("links to another directory are rejected and untouched", (t) => {
  const f = fixture(t);
  const other = path.join(f.root, "other");
  fs.mkdirSync(other);
  fs.mkdirSync(path.dirname(f.legacy));
  fs.symlinkSync(other, f.legacy, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => prepare(f.root), /points somewhere else/);
  assert.throws(() => prepare(f.root, "remove"), /points somewhere else/);
  assert.equal(fs.realpathSync(f.legacy), fs.realpathSync(other));
});

test("broken compatibility links are rejected without replacement", (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.dirname(f.legacy));
  fs.symlinkSync(path.join(f.root, "missing"), f.legacy, process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => prepare(f.root), /link is broken/);
  assert.equal(fs.lstatSync(f.legacy).isSymbolicLink(), true);
});

test("a redirected compatibility parent is rejected before any write", (t) => {
  const f = fixture(t);
  const other = path.join(f.root, "other");
  fs.mkdirSync(other);
  fs.symlinkSync(other, path.dirname(f.legacy), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => prepare(f.root), /compatibility parent/);
  assert.deepEqual(fs.readdirSync(other), []);
});

test("an unrelated package cannot become the canonical app", (t) => {
  const f = fixture(t);
  fs.writeFileSync(path.join(f.app, "package.json"), JSON.stringify({ main: "other" }));
  assert.throws(() => prepare(f.root), /expected Expo application/);
  assert.equal(fs.existsSync(f.legacy), false);
});
