const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const ts = require('typescript');
const { parse } = require('csv-parse/sync');
const { createInMemoryInventory, changedInventoryFiles, acceptedInventoryChanges } = require('./lib/in-memory-i18n-inventory.cjs');

const root = path.resolve(__dirname, '..');
const results = [];
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const snapshot = () => Object.fromEntries(fs.readdirSync(path.join(root, 'docs/i18n'))
  .filter(name => fs.statSync(path.join(root, 'docs/i18n', name)).isFile())
  .map(name => [name, digest(fs.readFileSync(path.join(root, 'docs/i18n', name)))]));
const before = snapshot();
const fixtures = new Map([
  [path.join(root, 'rork-2026-main/expo/app/example.tsx'), 'export const Example = () => <Text accessibilityLabel="Save">Hello</Text>;'],
  [path.join(root, 'rork-2026-main/expo/app.json'), '{"expo":{"name":"KurdLove","description":"Meet your community"}}'],
]);
const readPaths = new Set();
const sourceFs = {
  existsSync(file) {
    return fixtures.has(file) || [...fixtures.keys()].some(key => key.startsWith(file + path.sep));
  },
  readFileSync(file) {
    readPaths.add(file);
    assert.ok(fixtures.has(file), `Unexpected fixture read: ${file}`);
    return fixtures.get(file);
  },
  readdirSync(dir) {
    const entries = new Map();
    for (const key of fixtures.keys()) {
      if (!key.startsWith(dir + path.sep)) continue;
      const [name, ...rest] = key.slice(dir.length + 1).split(path.sep);
      entries.set(name, { name, isDirectory: () => rest.length > 0 });
    }
    return [...entries.values()];
  },
  writeFileSync() { throw new Error('Real filesystem writes are forbidden'); },
  mkdirSync() { throw new Error('Real directory creation is forbidden'); },
};
function check(name, run) {
  run();
  results.push({ name, passed: true });
}
let failLog = false;
const inventory = createInMemoryInventory({ root, sourceFs, log() { if (failLog) throw new Error('Injected interruption'); } });
check('Construction performs no generation or writes', () => {
  assert.deepEqual(inventory.names(), []);
  assert.equal(readPaths.size, 0);
});
check('Actual generator parses bounded TSX and JSON fixtures in memory', () => {
  inventory.run();
  const csv = inventory.read('translation-source-occurrences.csv');
  for (const text of ['Save', 'Hello', 'Meet your community']) assert.ok(csv.includes(text));
  assert.equal(readPaths.size, fixtures.size);
  assert.ok(inventory.names().includes('translation-source-inventory-summary.md'));
});
check('CSV outputs are deterministic on repeated validation', () => {
  const previous = Object.fromEntries(inventory.names().filter(name => name.endsWith('.csv')).map(name => [name, digest(inventory.read(name))]));
  inventory.run();
  assert.deepEqual(Object.fromEntries(inventory.names().filter(name => name.endsWith('.csv')).map(name => [name, digest(inventory.read(name))])), previous);
});
check('Failure after generation never accepts partial output', () => {
  const previous = Object.fromEntries(inventory.names().map(name => [name, inventory.read(name)]));
  fixtures.set(path.join(root, 'rork-2026-main/expo/app/example.tsx'), 'export const Example = () => <Text>Changed fixture</Text>;');
  failLog = true;
  assert.throws(() => inventory.run(), /Injected interruption/);
  assert.deepEqual(Object.fromEntries(inventory.names().map(name => [name, inventory.read(name)])), previous);
  failLog = false;
});
check('A successful retry accepts only its in-memory result', () => {
  inventory.run();
  assert.ok(inventory.read('translation-source-occurrences.csv').includes('Changed fixture'));
  assert.throws(() => inventory.read('missing.csv'), /Missing inventory output/);
});
check('Backend error comparisons do not hide identical visible text', () => {
  const source = [
    'if (error.message === "Please wait 15 minutes before creating another export") retry();',
    'if (error.message !== "Please wait 15 minutes before creating another export") fail();',
    'throw new Error("Please wait 15 minutes before creating another export");',
    'const label = "Please wait 15 minutes before creating another export";',
    'if (member.message === "Please wait 15 minutes before creating another export") show();',
    'const message = error.message || "Please wait 15 minutes before creating another export";',
  ].join('\n');
  const file = 'rork-2026-main/expo/lib/api/dataExport.ts';
  fixtures.set(path.join(root, file), source);
  inventory.run();
  const rows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })
    .filter(row => row.file === file);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.slice(0, 2).map(row => [row.disposition, row.reason]), [
    ['exclude', 'backend-error-message-comparison'], ['exclude', 'backend-error-message-comparison'],
  ]);
  assert.ok(rows.slice(2).every(row => row.disposition !== 'exclude'));
  assert.equal(rows[2].disposition, 'translate');
  fixtures.set(path.join(root, 'rork-2026-main/expo/lib/api/other.ts'), source);
  inventory.run();
  const others = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })
    .filter(row => row.file.endsWith('/api/other.ts'));
  assert.equal(others.length, 6);
  assert.ok(others.every(row => row.disposition !== 'exclude'));
});
check('Waitlist comparisons never exempt visible labels, assignments or other files', () => {
  const file = 'rork-2026-main/expo/app/event-waitlist.tsx';
  const other = 'rork-2026-main/expo/app/other-waitlist.tsx';
  const source = [
    'const a = <Text>{first.own?.status === "waitlisted" ? "waitlisted" : "Waiting"}</Text>;',
    'const b = <Button accessibilityLabel={first.own?.status !== "waitlisted" ? "waitlisted" : "Ready"} />;',
    'const message = action === "admit" ? "admit" : action === "leave" ? "leave" : "Ready";',
    'const otherMessage = mode === "admit" ? "admit" : "leave";',
    'const state = { message: "leave" };',
  ].join('\n');
  fixtures.set(path.join(root, file), source); fixtures.set(path.join(root, other), source); inventory.run();
  const rows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true });
  const owned = rows.filter(row => row.file === file && ['waitlisted', 'admit', 'leave'].includes(row.source_text));
  assert.equal(owned.length, 12);
  assert.equal(owned.filter(row => row.reason === 'event-waitlist-state-comparison' && row.disposition === 'exclude').length, 4);
  assert(owned.filter(row => row.reason !== 'event-waitlist-state-comparison').every(row => row.disposition !== 'exclude'));
  assert(rows.filter(row => row.file === other && ['waitlisted', 'admit', 'leave'].includes(row.source_text)).every(row => row.disposition !== 'exclude'));
});
check('Native module identifiers remain audited without hiding identical visible labels', () => {
  const file = 'rork-2026-main/expo/components/NativeMapFixture.tsx';
  fixtures.set(path.join(root, file), [
    'const optional = requireOptionalNativeModule<Capability>("KurdLoveMapCapabilities");',
    'const required = requireNativeModule("KurdLoveMapCapabilities");',
    'const label = <Text>{"KurdLoveMapCapabilities"}</Text>;',
    'const unavailable = <Text>{"Map unavailable"}</Text>;',
  ].join('\n'));
  inventory.run();
  const rows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })
    .filter(row => row.file === file);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map(row => row.disposition), ['exclude', 'exclude', 'translate', 'translate']);
  assert.equal(rows[0].reason, 'technical-call-argument:requireOptionalNativeModule');
  assert.equal(rows[1].reason, 'technical-call-argument:requireNativeModule');
});
check('Shared message-media failures are translated only in their reviewed context', () => {
  const file = 'rork-2026-main/expo/lib/supabase/messageMedia.ts';
  const otherFile = 'rork-2026-main/expo/lib/supabase/otherMedia.ts';
  const source = [
    'const failure = kind === "image" ? "Image attachment failed" : "Voice message failed";',
    'const unrelated = kind === "image" ? "Image attachment failed" : "Voice message failed";',
    'const failure = "Unreviewed media failure";',
  ].join('\n');
  fixtures.set(path.join(root, file), source);
  fixtures.set(path.join(root, otherFile), source);
  inventory.run();
  const allRows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true });
  const rows = allRows.filter(row => row.file === file && row.source_text !== 'image');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.slice(0, 2).map(row => [row.disposition, row.reason]), [
    ['translate', 'named-runtime-display-label'], ['translate', 'named-runtime-display-label'],
  ]);
  assert.ok(rows.slice(2).every(row => row.disposition === 'review'));
  const others = allRows.filter(row => row.file === otherFile && row.source_text !== 'image');
  assert.equal(others.length, 5);
  assert.ok(others.every(row => row.disposition === 'review'));
});
check('Service error placement tokens never hide matching visible labels', () => {
  const file = 'rork-2026-main/expo/app/service-profile.tsx';
  const otherFile = 'rork-2026-main/expo/app/other-service.tsx';
  const source = 'const UI = () => <View>{contactErrorLocation === "offering" ? <Text>{"offering"}</Text> : null}{otherLocation === "offering" ? <Text>Ready</Text> : null}</View>;';
  fixtures.set(path.join(root, file), source);
  fixtures.set(path.join(root, otherFile), source);
  inventory.run();
  const allRows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true });
  const rows = allRows.filter(row => row.file === file && row.source_text === 'offering');
  assert.deepEqual(rows.map(row => row.disposition), ['exclude', 'translate', 'translate']);
  assert.equal(rows[0].reason, 'service-contact-error-location');
  const others = allRows.filter(row => row.file === otherFile && row.source_text === 'offering');
  assert.equal(others.length, 3);
  assert.ok(others.every(row => row.disposition === 'translate'));
});
check('Freshness check rejects missing or changed files without rewriting them', () => {
  const accepted = new Map(inventory.names().map(name => [path.join(root, 'docs/i18n', name), inventory.read(name)]));
  const acceptedFs = { existsSync: file => accepted.has(file), readFileSync: file => accepted.get(file) };
  assert.deepEqual(changedInventoryFiles(inventory, path.join(root, 'docs/i18n'), acceptedFs), []);
  const csv = inventory.names().filter(name => name.endsWith('.csv'));
  const first = path.join(root, 'docs/i18n', csv[0]);
  accepted.set(first, accepted.get(first).replace(/\n/g, '\r\n'));
  assert.deepEqual(changedInventoryFiles(inventory, path.join(root, 'docs/i18n'), acceptedFs), []);
  accepted.set(first, 'Changed accepted file');
  accepted.delete(path.join(root, 'docs/i18n', csv[1]));
  assert.deepEqual(changedInventoryFiles(inventory, path.join(root, 'docs/i18n'), acceptedFs), csv.slice(0, 2));
  assert.equal(accepted.get(first), 'Changed accepted file');
});
check('A reviewed current fingerprint cannot accept changed history or new drift', () => {
  const directory = path.join(root, 'docs/i18n');
  const accepted = new Map(inventory.names().filter(name => name.endsWith('.csv')).map(name => [path.join(directory, name), 'historical ' + name]));
  const readFs = { existsSync: file => accepted.has(file), readFileSync: file => accepted.get(file) };
  const fingerprint = { schemaVersion: 1, files: inventory.names().filter(name => name.endsWith('.csv')).map(name => ({
    name, historicalSha256: digest(accepted.get(path.join(directory, name))), currentSha256: digest(inventory.read(name)),
  })) };
  const count = fingerprint.files.length;
  assert.equal(acceptedInventoryChanges(inventory, directory, null, readFs).length, count);
  assert.deepEqual(acceptedInventoryChanges(inventory, directory, fingerprint, readFs), []);
  const tampered = JSON.parse(JSON.stringify(fingerprint));
  tampered.files[0].currentSha256 = '0'.repeat(64);
  assert.equal(acceptedInventoryChanges(inventory, directory, tampered, readFs).length, count);
  tampered.files[0] = tampered.files[1];
  assert.equal(acceptedInventoryChanges(inventory, directory, tampered, readFs).length, count);
  assert.equal(acceptedInventoryChanges(inventory, directory, { ...fingerprint, files: fingerprint.files.slice(1) }, readFs).length, count);
  const first = path.join(directory, fingerprint.files[0].name);
  accepted.set(first, 'altered historical translation source');
  assert.equal(acceptedInventoryChanges(inventory, directory, fingerprint, readFs).length, count);
  accepted.delete(first);
  assert.equal(acceptedInventoryChanges(inventory, directory, fingerprint, readFs).length, count);
});
check('JSON line and column positions preserve the previous scanner semantics', () => {
  for (const newline of ['\n', '\r\n']) {
    const value = JSON.stringify({ expo: { name: 'Repeated name', description: 'Repeated name', escaped: 'Quote " and line\nnext', tail: 'Last label' } }, null, 2).replace(/\n/g, newline);
    const file = path.join(root, 'rork-2026-main/expo/app.json');
    fixtures.set(file, value); inventory.run();
    const rows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true }).filter(row => row.file.endsWith('/app.json'));
    let offset = 0;
    for (const text of Object.values(JSON.parse(value).expo)) {
      const at = value.indexOf(JSON.stringify(text), offset); offset = at + JSON.stringify(text).length;
      const prefix = value.slice(0, at), line = prefix.split(/\r?\n/).length, column = at - prefix.lastIndexOf('\n');
      assert.ok(rows.some(row => Number(row.line) === line && Number(row.column) === column));
    }
    assert.equal(rows.length, 4);
  }
});
check('CRLF and LF source contexts produce identical normalized fingerprints', () => {
  const file = path.join(root, 'rork-2026-main/expo/app/line-ending-fixture.tsx');
  const source = 'const [\n first,\n second\n] = ["First label", "Second label"];\nconst text = factory(\n "Nested label"\n).call("Another label");\n';
  const hashes = () => {
    inventory.run();
    return Object.fromEntries(inventory.names().filter(name => name.endsWith('.csv')).map(name => [name, digest(inventory.read(name).replace(/\r\n/g, '\n'))]));
  };
  try {
    fixtures.set(file, source);
    const baseline = hashes();
    fixtures.set(file, source.replace(/\n/g, '\r\n'));
    assert.deepEqual(hashes(), baseline);
  } finally {
    fixtures.delete(file);
  }
});
check('Reviewed syntax exclusions retain visible labels with the same words', () => {
  const examples = new Map([
    ['rork-2026-main/expo/lib/media/mediaUploadRecovery.ts', 'const message = typeof value === "object" ? value.message : null; if (message === "Draft changed while saving") retry(); const label = "object"; throw new Error("Draft changed while saving");'],
    ['rork-2026-main/expo/app/(tabs)/profile/index.tsx', 'const aboutRows = [["About me", member.bio, "original"]]; const a = <Text>{"original"}</Text>;'],
    ['rork-2026-main/expo/app/story-viewer.tsx', 'const storyNameIsLabel = "isOwn" in story; const label = "isOwn";'],
    ['rork-2026-main/expo/lib/profile/profileDisplay.ts', 'const RELIGIOUS_LABELS = { moderate: "Moderately Religious" };'],
    ['supabase/functions/_shared/providerEmailBinding.ts', 'const shape = { tags: "h2,p,link", label: "h2,p,link" };'],
    ['rork-2026-main/expo/lib/auth/googleWebOAuth.web.ts', 'const FAILURE = "Could not sign in with Google"; const storageKey = `kurdlove.google.pkce.${new URL(url).hostname}`;'],
    ['rork-2026-main/expo/lib/onboarding/cityLookup.ts', 'const LOCATION_DENIED = "Allow location access to detect your city automatically.";'],
    ['rork-2026-main/expo/lib/stories/storyPublicationJournal.ts', 'if (["Draft storage unavailable"].includes(String(message))) retry(); const label = "Draft storage unavailable";'],
    ['rork-2026-main/expo/lib/release/nativeReleasePolicy.ts', 'type State = { reason: "unavailable" }; const label = "unavailable";'],
  ]);
  for (const [file, source] of examples) fixtures.set(path.join(root, file), source);
  inventory.run();
  const rows = parse(inventory.read('translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true });
  const assertPair = (file, text, reason) => {
    const matches = rows.filter(row => row.file === file && row.source_text === text);
    assert.equal(matches.length, 2, `${file}: ${text}`);
    assert.equal(matches.filter(row => row.reason === reason && row.disposition === 'exclude').length, 1);
    assert.equal(matches.filter(row => row.disposition === 'translate').length, 1);
  };
  assertPair([...examples.keys()][0], 'object', 'typeof-comparison-enum');
  assertPair([...examples.keys()][0], 'Draft changed while saving', 'internal-draft-error-matcher');
  assertPair([...examples.keys()][1], 'original', 'member-text-provenance-tag');
  assertPair([...examples.keys()][2], 'isOwn', 'story-property-presence-test');
  assertPair([...examples.keys()][4], 'h2,p,link', 'provider-email-structure-signature');
  assertPair([...examples.keys()][7], 'Draft storage unavailable', 'internal-draft-error-matcher');
  assertPair([...examples.keys()][8], 'unavailable', 'release-decision-type-discriminant');
  for (const text of ['Moderately Religious', 'Could not sign in with Google', 'Allow location access to detect your city automatically.']) {
    assert.ok(rows.some(row => row.source_text === text && row.disposition === 'translate' && row.reason === 'named-runtime-display-label'));
  }
});

// Supply tiny generator programs to exercise output/import boundaries directly.
function withGenerator(source, fixtureFs = sourceFs) {
  const module = { exports: {} };
  const imports = {
    'node:fs': { readFileSync: () => source },
    'node:path': path, 'node:crypto': crypto, 'node:vm': vm, typescript: ts,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'lib/in-memory-i18n-inventory.cjs'), 'utf8'), {
    module, Buffer, console,
    require: name => { assert.ok(Object.hasOwn(imports, name)); return imports[name]; },
  });
  return module.exports.createInMemoryInventory({ root, sourceFs: fixtureFs, log() {} });
}
check('Inventory fingerprints do not depend on host language or directory order', () => {
  const generator = fs.readFileSync(path.join(__dirname, 'i18n-source-inventory.cjs'), 'utf8');
  const added = [
    ['rork-2026-main/expo/app/Zeta.tsx', 'const labels = ["Same label", "a", "aa", "z", "\\u00e4", "\\u00e5", "\\u0626"];'],
    ['rork-2026-main/expo/app/alpha.tsx', 'const label = "Same label";'],
    ['supabase/migrations/200001010001_a.sql', 'create table public.locale_fixture (\n  label text\n);'],
    ['supabase/migrations/200001010002_b.sql', 'create table public.locale_fixture (\n  label text\n);'],
  ];
  for (const [file, source] of added) fixtures.set(path.join(root, file), source);
  const fingerprints = item => {
    item.run();
    return Object.fromEntries(item.names().filter(name => name.endsWith('.csv')).map(name => [name, digest(item.read(name))]));
  };
  try {
    const baseline = fingerprints(withGenerator(generator));
    for (const locale of ['en', 'nb', 'tr']) {
      const prefix = `const hostCompare = String.prototype.localeCompare; String.prototype.localeCompare = function (other) { return hostCompare.call(this, other, ${JSON.stringify(locale)}); };\n`;
      assert.deepEqual(fingerprints(withGenerator(prefix + generator)), baseline, `Host locale ${locale}`);
    }
    assert.deepEqual(fingerprints(withGenerator(generator, {
      ...sourceFs, readdirSync: (...args) => sourceFs.readdirSync(...args).reverse(),
    })), baseline, 'Reversed directory enumeration');
  } finally {
    for (const [file] of added) fixtures.delete(path.join(root, file));
  }
});
check('Writes and directory creation outside output scope are rejected', () => {
  for (const statement of ["fs.writeFileSync(path.join(__dirname, '../outside.txt'), 'bad', 'utf8')", "fs.mkdirSync(path.join(__dirname, '../outside'))"]) {
    const item = withGenerator(`const fs=require('node:fs'), path=require('node:path'); ${statement};`);
    assert.throws(() => item.run(), /outside output directory/);
    assert.deepEqual([...item.names()], []);
  }
});
check('Unexpected imports, mutation APIs and encodings are rejected', () => {
  assert.throws(() => withGenerator("require('node:child_process')").run(), /Unexpected inventory import/);
  assert.throws(() => withGenerator("require('node:fs').unlinkSync('anything')").run(), /not a function/);
  assert.throws(() => withGenerator("require('node:fs').writeFileSync('anything', 'value', 'utf16le')").run(), /Unexpected inventory encoding/);
});
check('Main inventory test uses the isolated runner and memory reads', () => {
  const source = ts.createSourceFile('test.cjs', fs.readFileSync(path.join(__dirname, 'i18n-source-inventory-test.cjs'), 'utf8'), ts.ScriptTarget.Latest, true);
  let runs = 0, memoryReads = 0, freshnessChecks = 0;
  function visit(node) {
    if (ts.isCallExpression(node)) {
      assert.notEqual(node.getText(source), 'require(inventoryScript)');
      if (node.expression.getText(source) === 'inventory.run') runs++;
      if (node.expression.getText(source) === 'inventory.read') memoryReads++;
      if (node.expression.getText(source) === 'changedInventoryFiles') freshnessChecks++;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(runs, 1);
  assert.equal(memoryReads, 3);
  assert.equal(freshnessChecks, 1);
});
check('Every existing inventory file remains byte-identical', () => {
  assert.deepEqual(snapshot(), before);
});
console.log(JSON.stringify({ checks: results.length, passed: results.length, boundedFixtureFiles: fixtures.size, protectedFiles: Object.keys(before).length, results }, null, 2));
