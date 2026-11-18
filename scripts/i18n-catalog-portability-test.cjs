const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(__dirname, "i18n-build-sorani-catalog.cjs"), "utf8");
const catalogPath = path.join(root, "docs/i18n/legacy-sorani-source-catalog.csv");
const runtimePath = path.join(root, "rork-2026-main/expo/lib/i18n/soraniLegacy.generated.ts");
const worklistPath = path.join(root, "docs/i18n/translation-review-worklist.csv");
const headers = ["source_text", "sorani", "legacy_key", "legacy_files"];
const csv = (rows) => rows.map((row) => row.map((value) => `"${value.replace(/"/g, '""')}"`).join(",")).join("\n") + "\n";

function build(catalog, options = {}) {
  const files = new Map([[worklistPath, '"final_disposition","file","source_text"\n']]);
  for (const [file, content] of options.existing ?? []) files.set(file, content);
  if (catalog !== undefined) files.set(catalogPath, catalog);
  if (options.captureFiles) options.captureFiles(files);
  const writes = new Map();
  const fakeFs = {
    mkdirSync() {},
    existsSync: (file) => files.has(file),
    readFileSync(file) {
      if (!files.has(file)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: "ENOENT" });
      return files.get(file);
    },
    readdirSync() { throw new Error("Unexpected dependency on an external directory"); },
    writeFileSync: (file, content) => {
      if (options.failWrites) throw new Error('write denied');
      files.set(file, content);
    },
    renameSync: (from, to) => {
      if (options.failRename) throw new Error('replacement denied');
      assert.ok(files.has(from));
      files.set(to, files.get(from)); writes.set(to, files.get(from)); files.delete(from);
    },
    unlinkSync: file => files.delete(file),
  };
  const module = { exports: {} };
  vm.runInNewContext(source + '\nmodule.exports.result = module.exports.main(runOptions);', {
    module,
    runOptions: { checkOnly: options.checkOnly, worklist: options.worklist },
    __dirname,
    require: (name) => {
      if (name === "fs") return fakeFs;
      if (name === "path") return path;
      if (name === "node:crypto") return crypto;
      throw new Error(`Unexpected dependency: ${name}`);
    },
    console: { log() {} },
  }, { timeout: 5000 });
  if (options.result) options.result(module.exports.result);
  assert.equal(writes.has(catalogPath), false, "The source catalog must not overwrite itself");
  if (options.capture) options.capture(writes);
  return writes.get(runtimePath) ?? files.get(runtimePath);
}

// Model a fresh checkout: only committed catalog input exists, no legacy SQL tree.
const committedCatalog = fs.readFileSync(catalogPath, "utf8");
function runtimeValues(runtime) {
  const context = {};
  vm.runInNewContext(runtime.replace("export const soraniLegacyTranslations: Record<string, string> =", "globalThis.result ="), context, { timeout: 1000 });
  return JSON.parse(JSON.stringify(context.result));
}
const expectedRuntime = fs.readFileSync(runtimePath, "utf8");
const canonicalExpected = Object.fromEntries(Object.entries(runtimeValues(expectedRuntime)).map(([key, value]) => [key, value.replace(/\r\n/g, "\n")]));
const unixCatalog = committedCatalog.replace(/\r\n/g, "\n");
assert.deepEqual(runtimeValues(build(unixCatalog)), canonicalExpected, "All existing runtime translations must be preserved regardless of host collation order");
assert.deepEqual(runtimeValues(build(unixCatalog.replace(/\n/g, "\r\n"))), canonicalExpected, "Windows and Linux catalog checkouts must generate identical text values");
const sorani = "\u0633\u06b5\u0627\u0648\n\u062c\u06cc\u0647\u0627\u0646";
const quotedCatalog = csv([headers, ['Hello, "world"', sorani, "test.greeting", "historical.sql"]]);
const quotedRuntime = build(quotedCatalog);
let generated;
build(quotedCatalog, { capture: writes => { generated = writes; } });
assert.equal(build(quotedCatalog, { existing: generated, failWrites: true }), quotedRuntime, 'Identical generated outputs do not need write access');
const stale = new Map(generated); stale.set(runtimePath, 'outdated');
assert.throws(() => build(quotedCatalog, { existing: stale, failWrites: true }), /write denied/, 'Changed outputs still propagate write failures');
let changed;
assert.equal(build(quotedCatalog, { existing: stale, capture: writes => { changed = writes; } }), quotedRuntime);
assert.deepEqual([...changed.keys()], [runtimePath], 'Only changed output is rewritten');
let preserved;
assert.throws(() => build(quotedCatalog, { existing: stale, failRename: true, captureFiles: files => { preserved = files; } }), /replacement denied/);
assert.equal(preserved.get(runtimePath), 'outdated', 'Failed replacement preserves the complete previous artifact');
assert.equal([...preserved.keys()].some(file => file.endsWith('.tmp')), false, 'Failed replacement removes only its temporary artifact');
assert.ok(quotedRuntime.includes(`${JSON.stringify('Hello, "world"')}: ${JSON.stringify(sorani)}`));
assert.throws(() => build(undefined), /ENOENT|catalog/i, "Missing source data must fail closed");
assert.throws(() => build(csv([headers])), /empty|entries/i, "An empty catalog must fail closed");
assert.throws(() => build(csv([["wrong"], ["value"]])), /header|column/i);
assert.throws(() => build(csv([headers, ["Hello", "", "test", "source.sql"]])), /invalid|translation/i);
assert.throws(() => build(csv([headers, ["Hello", sorani, "a", "a.sql"], ["Hello", sorani, "b", "b.sql"]])), /duplicate/i);
assert.throws(() => build(quotedCatalog.slice(0, -2)), /unterminated|quoted/i);
let current;
const currentWorklist = csv([
  ['final_disposition', 'file', 'source_text', 'surface', 'kinds', 'property_or_context'],
  ['translate', 'rork-2026-main/expo/app/fixture.tsx', 'A new untranslated screen message', 'mobile-app', 'jsx-text', ''],
]);
build(quotedCatalog, { checkOnly: true, worklist: currentWorklist, failWrites: true,
  result: result => { current = result; }, capture: writes => assert.equal(writes.size, 0) });
assert.equal(current.summary.activeSourcesMissing, 1, 'Current unseen text must fail coverage even when the historical worklist is empty');
assert.equal(current.missing[0].source, 'A new untranslated screen message');
const reviewedInternals = [
  ['AbortError', 'rork-2026-main/expo/lib/api/profiles.ts', 'name'],
  ['incoming-likes', 'rork-2026-main/expo/app/_layout.tsx', 'name'],
  ['privacyPreferences', 'rork-2026-main/expo/app/(tabs)/swipe/index.tsx', 'RESETTABLE_DATING_FILTERS'],
  ['dialect', 'rork-2026-main/expo/app/swipe-filters.tsx', 'options'],
  ['Incoming likes unavailable', 'rork-2026-main/expo/lib/api/incomingLikes.ts', ''],
  ['Could not confirm report', 'rork-2026-main/expo/lib/api/reports.ts', ''],
  ['Event search cancelled', 'rork-2026-main/expo/lib/events/eventDiscoveryRead.ts', 'reject'],
  ['Event search timed out', 'rork-2026-main/expo/lib/events/eventDiscoveryRead.ts', 'reject'],
  ['small', 'rork-2026-main/expo/app/my-services.tsx', 'size'],
  ['Could not confirm service removal', 'rork-2026-main/expo/lib/api/serviceRemoval.ts', 'invalid'],
  ['Could not confirm owned service profiles', 'rork-2026-main/expo/lib/api/services.ts', ''],
  ['ltr', 'rork-2026-main/expo/app/event-updates.tsx', 'writingDirection'],
  ['Event update was not sent.', 'rork-2026-main/expo/lib/api/eventUpdates.ts', 'super'],
  ['Camera interruption state unavailable', 'rork-2026-main/expo/lib/media/cameraInterruption.ts', 'failure'],
  ['Request aborted', 'rork-2026-main/expo/lib/supabase/client.ts', 'error'],
];
function inspectSources(rows) {
  let result;
  const worklist = csv([
    ['final_disposition', 'file', 'source_text', 'surface', 'kinds', 'property_or_context'],
    ...rows.map(([source, file, property, kind = 'string-literal']) => ['translate', file, source, 'mobile-app', kind, property]),
  ]);
  build(quotedCatalog, { checkOnly: true, worklist, failWrites: true,
    result: value => { result = value; }, capture: writes => assert.equal(writes.size, 0) });
  return result.summary;
}
for (const internal of reviewedInternals) {
  const [source, file, property] = internal;
  assert.equal(inspectSources([internal]).activeSourcesExcludedTechnical, 1, `${source}: only the reviewed internal context is excluded`);
  for (const visible of [
    [source, 'rork-2026-main/expo/app/fixture.tsx', property],
    [source, file, 'label'],
    [source, file, property, 'jsx-text'],
  ]) {
    assert.equal(inspectSources([visible]).activeSourcesMissing, 1, `${source}: another context must still require translation`);
    assert.equal(inspectSources([internal, visible]).activeSourcesMissing, 1, `${source}: an internal occurrence must not hide a visible occurrence`);
  }
}
const cancelled = ['Event search cancelled', 'rork-2026-main/expo/lib/events/eventDiscoveryRead.ts', ''];
const rejected = [...cancelled]; rejected[2] = 'reject';
assert.equal(inspectSources([cancelled, rejected]).activeSourcesExcludedTechnical, 1);
assert.equal(inspectSources([cancelled, rejected, [cancelled[0], cancelled[1], 'label']]).activeSourcesMissing, 1);
for (const kind of ['image', 'audio']) {
  const row = [`Could not save message ${kind} metadata`, 'rork-2026-main/expo/lib/supabase/messageMedia.ts', 'errorLabel'];
  assert.equal(inspectSources([row]).activeSourcesTranslatedDynamically, 1);
  assert.equal(inspectSources([[row[0] + ' unexpectedly', row[1], row[2]]]).activeSourcesMissing, 1);
}
console.log(`Sorani catalog portability passed: committed runtime parity, seven malformed/quoted-input cases, ${reviewedInternals.length * 7 + 2} scoped internal-context checks and four exact dynamic-label checks; no legacy directory dependency.`);
