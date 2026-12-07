const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const generator = require('./admin-language-source-snapshot.cjs');
const provenance = require('./lib/language-source-provenance.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
const mapping = require('../apps/web/app/admin/language-export.generated.json');
const snapshot = require('../apps/web/app/admin/language-source.generated.json');
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const checks = [];
const check = (name, fn) => { try { fn(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); } };
const file = 'rork-2026-main/expo/app/review-fixture.tsx'.replace('fixture', 'example');
function fixture(text, words = ['Hello', 'Good morning'], extraFiles = []) {
  const rows = words.map(source => ({ id: `runtime.${sha(source)}`, sourceHash: sha(source), source }));
  return { catalog: { sourceHash: sha('catalog'), rows },
    mapping: { catalogHash: sha('catalog'), sourceHash: sha('mapping'), contexts: [{ id: 'original', runtimeId: rows[0].id, file }] },
    inventory: { [generator.inventoryInputs[0]]: 'file,surface,final_disposition\n' + [file, ...extraFiles].map(name => `${name},mobile-app,review`).join('\n'),
      [generator.inventoryInputs[1]]: `files,surfaces\n${file},mobile-app`,
      [generator.inventoryInputs[2]]: JSON.stringify({ schemaVersion: 1, files: [] }) },
    contents: { [file]: text, ...Object.fromEntries(extraFiles.map(name => [name, null])) } };
}
const build = input => generator.createSourceSnapshot(input.catalog, input.mapping, input.inventory, input.contents);
const withDynamic = (input, words, recordedFile = file) => {
  input.mapping.dynamic = words.map(source => ({ id: `dynamic.${sha(source)}`, sourceHash: sha(source), source, files: recordedFile }));
  return input;
};
check('Generated evidence exactly matches current files in the bounded inventory', () => {
  assert.deepEqual(generator.syncSourceSnapshot(true), snapshot);
  assert.ok(snapshot.counts.recoveredUnmappedEntries > 0);
  assert.equal(snapshot.counts.locatedEntries + snapshot.counts.notLocatedEntries, catalog.rows.length);
  assert.equal(snapshot.counts.recoveredUnmappedEntries + snapshot.counts.stillUnmappedEntries, mapping.counts.withoutContext);
});
check('AST captures JSX and literal values with current line, column, hash and deterministic IDs', () => {
  const input = fixture('const a = "Hello";\nconst b = <Text>Good morning</Text>;');
  const result = build(input); assert.equal(result.occurrences.length, 2);
  assert.equal(result.occurrences[1].kind, 'jsx-text'); assert.equal(result.occurrences[1].line, 2);
  assert.equal(result.occurrences[0].column, 11); assert.equal(result.sources[0].sha256, sha(input.contents[file]));
  assert.deepEqual(result, build(input));
});
check('Comments, property keys, import paths, type literals and interpolation fragments are not locations', () => {
  const input = fixture('// Hello\nimport x from "Hello"; type X = "Hello"; const a = { "Hello": 1 }; const b = `Hello ${name}`;');
  assert.equal(build(input).occurrences.length, 0);
});
check('Matching never executes the inspected source', () => {
  const input = fixture('throw new Error("do not execute"); globalThis.translationProbe = 1; const a = "Hello";');
  assert.equal(build(input).occurrences.length, 1); assert.equal(globalThis.translationProbe, undefined);
});
check('Direct rendered line constraints are captured but input limits, handlers and spreads are not inferred', () => {
  const a = build(fixture('const a = <Text numberOfLines={2} ellipsizeMode="tail">Hello</Text>;')).occurrences[0];
  assert.deepEqual(a.render, { maxLines: 2, ellipsizeMode: 'tail' });
  for (const text of ['const a = <TextInput maxLength={10} placeholder="Hello" />;',
    'const a = <Text numberOfLines={2} onPress={() => alert("Hello")}>Other</Text>;',
    'const a = <Text numberOfLines={2} {...props}>Hello</Text>;', 'const a = <Text numberOfLines={unknown}>Hello</Text>;']) {
    assert.equal(build(fixture(text)).occurrences[0].render, null);
  }
});
check('Simple quantity branches link peer IDs without interpreting other conditions as plurals', () => {
  const value = build(fixture('const a = count === 1 ? "Hello" : "Good morning";'));
  assert.equal(value.occurrences[0].quantityBranch.peerId, value.occurrences[1].runtimeId);
  assert.equal(value.occurrences[0].quantityBranch.selector, 'count');
  assert.equal(build(fixture('const a = enabled ? "Hello" : "Good morning";')).occurrences[0].quantityBranch, null);
});
check('Unique whitespace matches are labeled and ambiguous normalized entries are not merged', () => {
  assert.equal(build(fixture('const a = "Good   morning";')).occurrences[0].match, 'unique-whitespace-normalized');
  assert.equal(build(fixture('const a = "Good   morning";', ['Good morning', 'Good  morning'])).occurrences.length, 0);
  assert.equal(build(fixture('const a = "Good morning";', ['Good morning', 'Good  morning'])).occurrences[0].match, 'exact');
});
check('Missing and unsupported files remain explicit and do not become parsed-source proof', () => {
  const missing = file.replace('example', 'missing'), sql = 'supabase/migrations/202001010000_example.sql';
  const input = fixture('const a = "Hello";', undefined, [missing, sql]); input.contents[sql] = 'select \'Hello\';';
  const result = build(input); assert.equal(result.counts.missingFiles, 1); assert.equal(result.counts.unsupportedFiles, 1);
  assert.equal(result.occurrences.length, 1);
});
const configFile = 'rork-2026-main/expo/app.json';
function configFixture(text, words) {
  const input = fixture('', words, [configFile]);
  input.contents[configFile] = text;
  input.mapping.contexts[0].file = configFile;
  return input;
}
check('Named JSON configurations locate values and escaped pointers, not keys or numeric/boolean values', () => {
  const result = build(configFixture('{\n  "Hello": true, "nested": [false, 42, null, {"a/b~c": "Hello"}], "text": "Good morning"\n}'));
  assert.equal(result.counts.jsonConfigFiles, 1); assert.equal(result.counts.jsonConfigOccurrences, 2);
  assert.deepEqual(result.occurrences.map(row => row.jsonPointer), ['/nested/3/a~1b~0c', '/text']);
  assert.equal(result.occurrences[0].line, 2);
  assert.ok(result.occurrences.every(row => row.kind === 'json-string-value' && row.render === null && row.quantityBranch === null));
  assert.equal(result.contexts[0].status, 'found-in-recorded-file');
  assert.deepEqual(build(configFixture('{"Hello": 1, "Good morning": false}')).occurrences, []);
});
check('JSON escape decoding is exact, matching never executes strings and normalized ambiguity remains unresolved', () => {
  const text = 'globalThis.jsonConfigProbe = 1';
  const input = configFixture('{"text":"H\\u0065llo","other":"Good   morning","code":' + JSON.stringify(text) + '}', ['Hello', 'Good morning', text]);
  const result = build(input);
  assert.equal(result.occurrences.length, 3); assert.equal(result.occurrences[0].literalHash, sha('Hello'));
  assert.equal(result.occurrences[1].match, 'unique-whitespace-normalized'); assert.equal(globalThis.jsonConfigProbe, undefined);
  assert.equal(build(configFixture('{"a":"Good   morning"}', ['Good morning', 'Good  morning'])).occurrences.length, 0);
});
check('JSON field identity survives whitespace, key reorder and line movement without conflating repeated values', () => {
  const before = build(configFixture('{"a":"Hello","b":"Hello"}'));
  const after = build(configFixture('\r\n{\n  "b": "Hello",\n  "a": "Hello"\n}'));
  assert.equal(new Set(before.occurrences.map(row => row.id)).size, 2);
  assert.deepEqual(before.occurrences.map(row => row.id).sort(), after.occurrences.map(row => row.id).sort());
  assert.equal(after.occurrences[0].line, 3); assert.notEqual(before.sourceHash, after.sourceHash);
  const removed = build(configFixture('{"b":"Hello"}'));
  assert.equal(removed.occurrences[0].id, before.occurrences[1].id);
});
check('Malformed JSON, duplicate decoded keys, comments, trailing commas and excessive nesting fail closed', () => {
  for (const text of ['{"a": "Hello",}', '{// comment\n"a":"Hello"}', '{a:"Hello"}', '{"a":"Hello","a":"Good morning"}',
    '{"a":"Hello","\\u0061":"Good morning"}', '{"__proto__":"Hello","__proto__":"Hello"}',
    'null', '[]', '"Hello"', '{"a":undefined}', '{"a":NaN}', '{"a\\u0000":"Hello"}',
    '{"a":'.repeat(65) + '"Hello"' + '}'.repeat(65)]) assert.throws(() => build(configFixture(text)), text);
  assert.equal(build(configFixture('{"__proto__":"Hello","constructor":"Good morning"}')).occurrences.length, 2);
  assert.equal({}.jsonConfigProbe, undefined);
});
check('JSON support never follows references, adds files or borrows dynamic registry/resource identity', () => {
  const other = 'rork-2026-main/expo/other.json';
  const input = configFixture('{"$ref":"other.json","value":"Hello"}');
  input.inventory[generator.inventoryInputs[0]] += `\n${other},native-config,review`;
  input.contents[other] = '{"value":"Good morning"}';
  withDynamic(input, ['Hello'], configFile);
  const result = build(input);
  assert.equal(result.counts.unsupportedFiles, 1); assert.equal(result.occurrences.length, 1);
  assert.equal(result.dynamicOccurrences.length, 0); assert.equal(result.counts.notLocatedDynamicEntries, 1);
  input.contents[configFile] = null;
  assert.equal(build(input).counts.jsonConfigFiles, 0); assert.equal(build(input).counts.missingFiles, 1);
});
check('Both real JSON configs are parsed while historical SQL and native delivery remain unresolved', () => {
  const files = [configFile, 'rork-2026-main/expo/public/manifest.webmanifest'];
  assert.equal(snapshot.counts.jsonConfigFiles, 2);
  assert.ok(files.every(file => snapshot.sources.some(row => row.file === file && row.status === 'parsed')));
  assert.ok(snapshot.sources.filter(row => row.status === 'unsupported').every(row => row.file.endsWith('.sql')));
  const actual = snapshot.occurrences.filter(row => row.kind === 'json-string-value');
  assert.equal(actual.length, snapshot.counts.jsonConfigOccurrences);
  for (const row of actual) {
    let value = JSON.parse(fs.readFileSync(row.file, 'utf8'));
    for (const segment of row.jsonPointer.slice(1).split('/')) value = value[segment.replace(/~1/g, '/').replace(/~0/g, '~')];
    assert.equal(sha(value.replace(/\r\n?/g, '\n')), row.literalHash);
  }
  for (const resource of mapping.resources.filter(row => row.file === configFile)) {
    const dictionary = catalog.rows.find(row => row.sourceHash === resource.sourceHash);
    assert.ok(actual.some(row => row.runtimeId === dictionary.id));
    assert.equal(resource.status, 'requires-review-not-active');
    assert.equal(resource.delivery, 'native-build-required');
  }
});
check('Removed occurrences invalidate recorded-file confirmation without deleting catalog entries', () => {
  const input = fixture('const a = "Hello";'), before = build(input);
  input.contents[file] = 'const a = "Good morning";'; const after = build(input);
  assert.equal(before.contexts[0].status, 'found-in-recorded-file'); assert.equal(after.contexts[0].status, 'not-found-in-recorded-file');
  assert.notEqual(before.sourceHash, after.sourceHash); assert.equal(input.catalog.rows.length, 2);
});
check('Line moves are reflected without changing the occurrence ID; repeated literals remain distinct', () => {
  const input = fixture('const a = "Hello"; const b = "Hello";'), before = build(input);
  input.contents[file] = '\n' + input.contents[file]; const after = build(input);
  assert.equal(new Set(before.occurrences.map(row => row.id)).size, 2);
  assert.deepEqual(before.occurrences.map(row => row.id), after.occurrences.map(row => row.id));
  assert.equal(after.occurrences[0].line, before.occurrences[0].line + 1); assert.notEqual(before.sourceHash, after.sourceHash);
});
check('Invalid identity, missing inputs and parse failures stop generation instead of emitting partial evidence', () => {
  const mismatch = fixture('const a = "Hello";'); mismatch.mapping.catalogHash = 'other'; assert.throws(() => build(mismatch));
  const bad = fixture('const a = "Hello";'); bad.catalog.rows[0].source = 'Changed'; assert.throws(() => build(bad));
  const missing = fixture(''); delete missing.contents[file]; assert.throws(() => build(missing));
  assert.throws(() => build(fixture('const a = ;')));
});
check('Traversal paths are rejected and dictionary/test/private fixtures never become source evidence', () => {
  const input = fixture('const a = "Hello";');
  for (const name of ['rork-2026-main/expo/../private.ts', 'C:/secrets.ts', 'supabase/./config.ts']) {
    const invalid = { ...input, inventory: { ...input.inventory, [generator.inventoryInputs[0]]: `file,surface,final_disposition\n${name},mobile-app,review` } };
    assert.throws(() => build(invalid));
  }
  const excluded = fixture('const a = "Hello";', undefined, ['rork-2026-main/expo/lib/i18n/soraniManual.ts',
    'rork-2026-main/expo/lib/localProfiles.ts', 'rork-2026-main/expo/app/example.test.ts']);
  assert.deepEqual(generator.inventoryFiles(excluded.inventory), [file]);
});
check('Source bounds and line ending normalization are enforced', () => {
  assert.throws(() => build(fixture(' '.repeat(2 * 1024 * 1024 + 1))));
  assert.deepEqual(build(fixture('const a = "Hello";\r\n')), build(fixture('const a = "Hello";\n')));
});
check('Real recorded links and occurrences only reference matching catalog entries and inventoried files', () => {
  const rows = new Set(catalog.rows.map(row => row.id)), files = new Set(snapshot.sources.filter(row => row.status === 'parsed').map(row => row.file));
  assert.equal(new Set(snapshot.occurrences.map(row => row.id)).size, snapshot.occurrences.length);
  for (const row of snapshot.occurrences) { assert.ok(rows.has(row.runtimeId)); assert.ok(files.has(row.file)); }
  assert.equal(snapshot.contexts.length, mapping.contexts.length);
  assert.equal(require('./master-scan-runner.cjs').stages.find(row => row.id === 'admin_language_source_reconciliation').risk, 'local');
});
check('Dynamic templates and simple JSX composites retain separate, deterministic source identities', () => {
  const input = withDynamic(fixture('const a = `Hello ${name}`; const b = <Text>Hello {name}</Text>;'), ['Hello {name}']);
  const before = build(input), id = input.mapping.dynamic[0].id;
  assert.equal(before.dynamicOccurrences.length, 2); assert.equal(before.counts.locatedDynamicEntries, 1);
  assert.deepEqual(before.dynamicOccurrences.map(row => row.kind), ['template-expression', 'jsx-composite']);
  assert.ok(before.dynamicOccurrences.every(row => row.entryId === id && row.render === null && row.quantityBranch === null));
  input.contents[file] = '\n' + input.contents[file]; const after = build(input);
  assert.deepEqual(before.dynamicOccurrences.map(row => row.id), after.dynamicOccurrences.map(row => row.id));
  assert.equal(after.dynamicOccurrences[0].line, 2); assert.notEqual(before.sourceHash, after.sourceHash);
});
check('Only literal whitespace is normalized; expression code, including string spacing, stays exact', () => {
  const input = withDynamic(fixture('const a = `Hello   ${name}`;'), ['Hello {name}']);
  assert.equal(build(input).dynamicOccurrences[0].match, 'literal-whitespace-normalized');
  const changedCode = withDynamic(fixture('const a = `Hello ${name === "a  b" ? one : two}`;'), ['Hello {name === "a b" ? one : two}']);
  assert.equal(build(changedCode).dynamicOccurrences.length, 0);
  const exact = withDynamic(changedCode, ['Hello {name === "a  b" ? one : two}']);
  assert.equal(build(exact).dynamicOccurrences[0].match, 'exact');
});
check('Tagged templates, comments, literal lookalikes, composed child elements and unrecorded files are excluded', () => {
  const input = withDynamic(fixture('// Hello {name}\nconst a = tag`Hello ${name}`; const b = "Hello {name}"; const c = <Text>Hello <Text>{name}</Text></Text>;'), ['Hello {name}']);
  assert.equal(build(input).dynamicOccurrences.length, 0);
  const other = file.replace('example', 'other');
  const outside = withDynamic(fixture('const a = `Hello ${name}`;', undefined, [other]), ['Hello {name}'], other);
  assert.equal(build(outside).dynamicOccurrences.length, 0);
});
check('Dynamic matching does not execute expressions and never deletes unresolved entries', () => {
  const input = withDynamic(fixture('const a = `Hello ${(globalThis.dynamicProbe = 1)}`;'), ['Hello {(globalThis.dynamicProbe = 1)}', 'Gone {name}']);
  assert.equal(build(input).dynamicOccurrences.length, 1); assert.equal(globalThis.dynamicProbe, undefined);
  assert.equal(build(input).counts.notLocatedDynamicEntries, 1);
  input.contents[file] = ''; assert.equal(build(input).counts.notLocatedDynamicEntries, 2);
  assert.equal(input.mapping.dynamic.length, 2);
});
check('Malformed dynamic identities and unsafe recorded paths stop generation', () => {
  const input = withDynamic(fixture(''), ['Hello {name}']);
  input.mapping.dynamic.push(input.mapping.dynamic[0]); assert.throws(() => build(input));
  input.mapping.dynamic.pop(); input.mapping.dynamic[0].source = 'Changed'; assert.throws(() => build(input));
  assert.throws(() => build(withDynamic(fixture(''), ['Hello {name}'], 'supabase/../private.ts')));
});
check('Real dynamic locations stay within the prior registry and static evidence remains intact', () => {
  assert.equal(snapshot.counts.occurrences, snapshot.occurrences.length);
  assert.equal(snapshot.counts.locatedDynamicEntries + snapshot.counts.notLocatedDynamicEntries, mapping.dynamic.length);
  assert.equal(new Set(snapshot.dynamicOccurrences.map(row => row.id)).size, snapshot.dynamicOccurrences.length);
  for (const occurrence of snapshot.dynamicOccurrences) {
    const row = mapping.dynamic.find(row => row.id === occurrence.entryId); assert.ok(row);
    assert.ok(row.files.split(' | ').includes(occurrence.file));
    assert.equal(snapshot.sources.find(row => row.file === occurrence.file).status, 'parsed');
  }
});
check('Plain values in the dynamic registry get literal syntax without changing their identity or static evidence', () => {
  const input = withDynamic(fixture('const a = "Hello"; const b = <Text>Hello</Text>; const c = `Hello`;'), ['Hello']);
  const result = build(input), withoutDynamic = build({ ...input, mapping: { ...input.mapping, dynamic: [] } });
  assert.deepEqual(result.occurrences, withoutDynamic.occurrences);
  assert.deepEqual(result.dynamicOccurrences.map(row => row.kind), ['registered-literal', 'registered-jsx-text', 'registered-literal']);
  assert.equal(result.counts.registeredLiteralEntries, 1); assert.equal(result.counts.registeredLiteralOccurrences, 3);
  assert.ok(result.dynamicOccurrences.every(row => row.entryId === input.mapping.dynamic[0].id && row.match === 'exact'
    && row.literalHash === input.mapping.dynamic[0].sourceHash && row.render === null && row.quantityBranch === null));
});
check('Literal registry evidence excludes keys, imports, type literals, tags, comments and approximate spacing', () => {
  const input = withDynamic(fixture('// Hello\nimport a from "Hello"; type X = "Hello"; const b = {"Hello": 1}; const c = tag`Hello`; const d = "Hello   there";'), ['Hello', 'Hello there']);
  assert.equal(build(input).dynamicOccurrences.length, 0);
  const other = file.replace('example', 'other');
  assert.equal(build(withDynamic(fixture('const a = "Hello";', undefined, [other]), ['Hello'], other)).dynamicOccurrences.length, 0);
});
check('Only named production handlers bypass fixture-name exclusion; imports are never followed', () => {
  const api = ['rork-2026-main/expo/lib/api/syntheticComments.ts', 'rork-2026-main/expo/lib/api/syntheticInteractions.ts',
    'rork-2026-main/expo/lib/api/syntheticActivity.ts', 'supabase/functions/admin-create-synthetic-users/index.ts',
    'supabase/functions/admin-generate-curated-synthetic-users/index.ts', 'supabase/functions/admin-upload-synthetic-photo/index.ts'];
  const excluded = ['rork-2026-main/expo/lib/api/syntheticFixtures.ts', 'rork-2026-main/expo/lib/api/syntheticComments.test.ts',
    'rork-2026-main/expo/lib/api/syntheticComments.ts.backup', 'rork-2026-main/expo/lib/syntheticComments.ts',
    'supabase/functions/admin-create-synthetic-users/fixtures.ts', 'supabase/functions/admin-upload-synthetic-photo/index.test.ts'];
  const input = withDynamic(fixture('', undefined, [...api, ...excluded]), ['Hello'], api.join(' | '));
  for (const name of api) input.contents[name] = 'import x from "./syntheticFixtures"; const a = "Hello";';
  const result = build(input);
  assert.deepEqual(result.sources.map(row => row.file), [file, ...api].sort());
  assert.equal(result.dynamicOccurrences.length, api.length);
});
check('Explicit source supplements recover exact dictionary usage without rewriting historical inventories', () => {
  const input = fixture(''), extra = 'rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts';
  const original = JSON.stringify(input.mapping), historical = input.inventory[generator.inventoryInputs[0]];
  input.inventory[generator.inventoryInputs[2]] = JSON.stringify({ schemaVersion: 1,
    files: [{ file: extra, surface: 'mobile-runtime', reason: 'Named dictionary remainder source.' }] });
  input.contents[extra] = 'const notice = "Hello";';
  const result = build(input);
  assert.equal(result.occurrences[0].file, extra); assert.equal(result.occurrences[0].match, 'exact');
  assert.equal(result.inventory.length, 3); assert.equal(JSON.stringify(input.mapping), original);
  assert.equal(input.inventory[generator.inventoryInputs[0]], historical);
  input.contents[extra] = null;
  assert.equal(build(input).counts.missingFiles, 1); assert.equal(build(input).occurrences.length, 0);
});
check('Unlisted files and imports cannot silently expand the source supplement', () => {
  const input = fixture('import x from "./unlisted";');
  input.contents[file.replace('example', 'unlisted')] = 'const notice = "Hello";';
  assert.equal(build(input).occurrences.length, 0); assert.equal(build(input).sources.length, 1);
});
check('Invalid supplements, duplicates, unsupported surfaces, traversal and excluded fixtures fail closed', () => {
  const base = { file: 'rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts', surface: 'mobile-runtime', reason: 'Named source.' };
  for (const supplement of [{ schemaVersion: 2, files: [] }, { schemaVersion: 1, files: [base, base] },
    { schemaVersion: 1, files: [{ ...base, file }] }, { schemaVersion: 1, files: [{ ...base, surface: 'private' }] },
    { schemaVersion: 1, files: [{ ...base, reason: '' }] }, { schemaVersion: 1, files: [{ ...base, file: 'supabase/../private.ts' }] },
    { schemaVersion: 1, files: [{ ...base, file: 'rork-2026-main/expo/lib/syntheticFixtures.ts' }] },
    { schemaVersion: 1, files: Array(101).fill(base) }]) {
    const input = fixture(''); input.inventory[generator.inventoryInputs[2]] = JSON.stringify(supplement);
    assert.throws(() => build(input));
  }
  const missing = fixture(''); delete missing.inventory[generator.inventoryInputs[2]]; assert.throws(() => build(missing));
});
check('Recovered notification and API guard messages remain existing dictionary rows, not approved translations', () => {
  const expected = new Map([
    ['rork-2026-main/expo/lib/notifications/pushRegistrationStorage.ts', [
      'Notification setup could not be verified. Saved data was kept. Contact support before changing it; notifications may still arrive.',
      'Older notification setup cannot be linked to this environment. Saved data was kept. Contact support; notifications may still arrive.',
      'Notification removal is pending. It will retry for this account when connected; notifications may still arrive.']],
    ['rork-2026-main/expo/lib/api/syntheticActivity.ts', ['This is disclosed AI test content and is view-only.']],
    ['supabase/functions/admin-create-synthetic-users/index.ts', ['batch_id is required.',
      'Synthetic user creation/import is disabled in production. Use real users and real onboarding data only.',
      'Only active real super admins can hide synthetic batches.']],
    ['supabase/functions/admin-generate-curated-synthetic-users/index.ts', [
      'Only active real super admins can access synthetic generation controls.',
      'Synthetic user generation is disabled in production. Use real user acquisition and real onboarding data only.']],
    ['supabase/functions/admin-upload-synthetic-photo/index.ts', [
      'Only active real super admins can access synthetic photo controls.',
      'Synthetic profile photo upload is disabled in production. Use real user-owned media only.']],
  ]);
  for (const [file, values] of expected) for (const source of values) {
    const row = catalog.rows.find(row => row.source === source); assert.ok(row);
    assert.ok(snapshot.occurrences.some(value => value.runtimeId === row.id && value.file === file && value.match === 'exact'));
    assert.equal(mapping.contexts.some(value => value.runtimeId === row.id), false);
  }
});
check('Incomplete historical expressions are retained but never fuzzy-matched to current code', () => {
  const input = withDynamic(fixture('const a = `Status ${data.reason}`;'), ['Status {data.rea}']);
  const result = build(input); assert.equal(result.counts.notLocatedDynamicEntries, 1);
  assert.equal(result.dynamicOccurrences.length, 0); assert.equal(input.mapping.dynamic[0].source, 'Status {data.rea}');
});
check('The named iOS backup guard is a separate source occurrence, not a newly recovered dictionary entry', () => {
  const nativeFile = 'rork-2026-main/expo/lib/events/privateEventCoverBackup.ios.ts';
  const row = catalog.rows.find(value => value.source === 'Could not save cover');
  assert.ok(row?.translation);
  const occurrences = snapshot.occurrences.filter(value => value.runtimeId === row.id);
  const native = occurrences.filter(value => value.file === nativeFile);
  assert.equal(native.length, 1); assert.equal(native[0].match, 'exact');
  assert.equal(native[0].kind, 'literal-value');
  assert.equal(native[0].literalHash, row.sourceHash);
  assert.ok(occurrences.some(value => value.file !== nativeFile));
  assert.ok(mapping.contexts.some(value => value.runtimeId === row.id));
  assert.ok(snapshot.sources.some(value => value.file === nativeFile && value.status === 'parsed'));
  assert.equal(occurrences.some(value => value.file === nativeFile.replace('.ios.ts', '.ts')), false);
});
check('Adding a platform occurrence preserves existing evidence and does not imply a newly translated entry', () => {
  const input = fixture('const message = "Hello";');
  const before = build(input), nativeFile = 'rork-2026-main/expo/lib/events/privateEventCoverBackup.ios.ts';
  input.inventory[generator.inventoryInputs[2]] = JSON.stringify({ schemaVersion: 1,
    files: [{ file: nativeFile, surface: 'mobile-runtime', reason: 'Explicit platform source.' }] });
  input.contents[nativeFile] = 'const failure = () => new Error("Hello");';
  const after = build(input);
  assert.deepEqual(after.occurrences.filter(value => value.file === file), before.occurrences);
  assert.equal(after.counts.occurrences, before.counts.occurrences + 1);
  assert.equal(after.counts.locatedEntries, before.counts.locatedEntries);
  assert.equal(after.counts.stillUnmappedEntries, before.counts.stillUnmappedEntries);
  assert.equal(after.counts.recoveredUnmappedEntries, before.counts.recoveredUnmappedEntries);
  assert.notEqual(after.sourceHash, before.sourceHash);
  input.contents[nativeFile] = '// Hello\nexport const policyVersion = 1;';
  const removed = build(input);
  assert.deepEqual(removed.occurrences, before.occurrences);
  assert.equal(removed.counts.locatedEntries, before.counts.locatedEntries);
});
const correction = generator.documentedCorrections[0];
const correctionCode = 'const copy = `Verification was rejected${verificationQuery.data?.rejectionReason ? `: ${verificationQuery.data.rejectionReason}` : "."} Submit a clearer selfie to try again.`;';
function correctionFixture(code = correctionCode, recordedFile = correction.file) {
  const input = withDynamic(fixture('', undefined, [correction.file]), [mapping.dynamic.find(row => row.id === correction.entryId).source], recordedFile);
  input.contents[correction.file] = code;
  return input;
}
check('Named historical correction preserves the original record and proves the exact complete AST expression', () => {
  const input = correctionFixture(), original = JSON.stringify(input.mapping), result = build(input);
  assert.equal(JSON.stringify(input.mapping), original); assert.deepEqual(result.corrections, [correction]);
  assert.equal(result.counts.correctedDynamicEntries, 1); assert.equal(result.counts.notLocatedDynamicEntries, 0);
  const occurrence = result.dynamicOccurrences[0];
  assert.equal(occurrence.entryId, correction.entryId); assert.equal(occurrence.correctionId, correction.id);
  assert.equal(occurrence.literalHash, sha(correction.currentSource)); assert.equal(occurrence.match, 'documented-source-correction');
  assert.equal(occurrence.kind, 'template-expression'); assert.equal(occurrence.render, null);
});
check('Correction stops matching if code, literal spacing or recorded-file ownership changes', () => {
  for (const code of [correctionCode.replace('data?.rejectionReason', 'data?.otherReason'),
    correctionCode.replace('was rejected', 'was  rejected'), correctionCode.replace(' : "."', ' : "!"'), '']) {
    const result = build(correctionFixture(code)); assert.equal(result.counts.notLocatedDynamicEntries, 1);
    assert.equal(result.counts.correctedDynamicEntries, 0); assert.equal(result.dynamicOccurrences.length, 0);
  }
  const wrongFile = correctionFixture(correctionCode, file); assert.equal(build(wrongFile).dynamicOccurrences.length, 0);
  const otherRecord = correctionFixture(); withDynamic(otherRecord, [otherRecord.mapping.dynamic[0].source + ' changed'], correction.file);
  assert.equal(build(otherRecord).dynamicOccurrences.length, 0); assert.equal(build(otherRecord).corrections.length, 0);
});
check('Correction never matches comments, quoted expression lookalikes or tagged templates', () => {
  for (const code of ['// ' + correctionCode, 'const copy = ' + JSON.stringify(correction.currentSource) + ';',
    correctionCode.replace('= `', '= tag`')]) assert.equal(build(correctionFixture(code)).dynamicOccurrences.length, 0);
});
check('Corrected evidence keeps a stable occurrence ID when only line endings or location move', () => {
  const before = build(correctionFixture()), after = build(correctionFixture('\r\n' + correctionCode));
  assert.equal(before.dynamicOccurrences[0].id, after.dynamicOccurrences[0].id);
  assert.equal(after.dynamicOccurrences[0].line, 2); assert.notEqual(before.sourceHash, after.sourceHash);
  assert.deepEqual(before.corrections, after.corrections);
});
check('Reviewed corrections retain the historical export and one occurrence each', () => {
  assert.equal(snapshot.counts.correctedDynamicEntries, 4);
  assert.equal(snapshot.dynamicOccurrences.filter(row => row.correctionId).length, 4);
  assert.equal(mapping.dynamic.find(row => row.id === correction.entryId).sourceHash, correction.recordedSourceHash);
  assert.notEqual(correction.currentSourceHash, correction.recordedSourceHash);
  assert.deepEqual(snapshot.corrections, generator.documentedCorrections);
});
for (const welcomeCorrection of generator.documentedCorrections.slice(1)) {
  check(`Welcome correction is exact, source-bound and preserves ${welcomeCorrection.entryId}`, () => {
    const original = mapping.dynamic.find(row => row.id === welcomeCorrection.entryId);
    const code = 'const label = `' + welcomeCorrection.currentSource.replace(/\{t\(([^)]+)\)\}/g, '${t($1)}') + '`;';
    function inputFor(currentCode, recordedFile = welcomeCorrection.file) {
      const input = withDynamic(fixture('', undefined, [welcomeCorrection.file]), [original.source], recordedFile);
      input.contents[welcomeCorrection.file] = currentCode;
      return input;
    }
    const input = inputFor(code), before = JSON.stringify(input.mapping), result = build(input);
    assert.equal(JSON.stringify(input.mapping), before);
    assert.equal(result.counts.correctedDynamicEntries, 1);
    assert.equal(result.dynamicOccurrences[0].entryId, original.id);
    assert.equal(result.dynamicOccurrences[0].literalHash, sha(welcomeCorrection.currentSource));
    const actual = snapshot.dynamicOccurrences.filter(row => row.entryId === original.id);
    assert.equal(actual.length, 1);
    assert.equal(actual[0].correctionId, welcomeCorrection.id);
    for (const changed of ['', '// ' + code, code.replace('t(', 'other('), code.replace('`', 'tag`'),
      'const label = ' + JSON.stringify(welcomeCorrection.currentSource) + ';']) {
      assert.equal(build(inputFor(changed)).dynamicOccurrences.length, 0);
    }
    assert.equal(build(inputFor(code, file)).dynamicOccurrences.length, 0);
  });
}
let dynamicProvenance;
const provenanceContents = {};
const locatedDynamicIds = new Set(snapshot.dynamicOccurrences.map(row => row.entryId));
const missingDynamicIds = mapping.dynamic.filter(row => !locatedDynamicIds.has(row.id)).map(row => row.id);
const unresolvedDynamicIds = missingDynamicIds.filter(id => id !== provenance.record.id);
check('Only the named retired wrapper is reconciled; its SQL successor is local candidate evidence, not a current occurrence', () => {
  const root = fs.realpathSync(path.resolve(__dirname, '..'));
  for (const { file } of provenance.reviewedSources) {
    const target = path.join(root, file);
    assert.ok(fs.realpathSync(target).startsWith(root + path.sep));
    assert.ok(fs.statSync(target).size <= 2 * 1024 * 1024);
    provenanceContents[file] = fs.readFileSync(target, 'utf8');
  }
  const original = JSON.stringify({ mapping, snapshot });
  dynamicProvenance = provenance.reconcileDynamicProvenance(mapping, snapshot, provenanceContents);
  assert.equal(JSON.stringify({ mapping, snapshot }), original);
  assert.ok(missingDynamicIds.includes(provenance.record.id));
  assert.equal(dynamicProvenance.recordedSourcesNotLocated, missingDynamicIds.length);
  assert.deepEqual(dynamicProvenance.unresolvedDynamicIds, unresolvedDynamicIds);
  assert.equal(dynamicProvenance.retiredFromRecordedSource.length, 1);
  const retired = dynamicProvenance.retiredFromRecordedSource[0];
  assert.equal(retired.entryId, provenance.record.id);
  assert.equal(retired.currentDatabaseVerified, false);
  assert.equal(retired.userVisibleVerified, false);
  assert.equal(retired.runtimeTranslationVerified, false);
  assert.equal(snapshot.dynamicOccurrences.some(row => row.entryId === retired.entryId), false);
  assert.equal(snapshot.sources.some(row => row.file === retired.candidateSuccessor.file), false);
});
check('Any modification, comment-only copy or missing provenance source requires a new review', () => {
  for (const { file } of provenance.reviewedSources) {
    for (const changed of [undefined, '', '// ' + provenance.record.source, provenanceContents[file] + '\n// changed']) {
      assert.throws(() => provenance.reconcileDynamicProvenance(mapping, snapshot, { ...provenanceContents, [file]: changed }));
    }
  }
});
check('Provenance accepts equivalent line endings but does not search unlisted files', () => {
  const contents = Object.fromEntries(Object.entries(provenanceContents).map(([file, text]) => [file, text.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')]));
  assert.deepEqual(provenance.reconcileDynamicProvenance(mapping, snapshot, contents), dynamicProvenance);
  const file = provenance.reviewedSources[0].file;
  contents['supabase/functions/other/index.ts'] = contents[file]; delete contents[file];
  assert.throws(() => provenance.reconcileDynamicProvenance(mapping, snapshot, contents));
});
check('Removing, duplicating or changing any historical registration field invalidates the reconciliation', () => {
  for (const field of Object.keys(provenance.record)) {
    const altered = structuredClone(mapping);
    altered.dynamic.find(row => row.id === provenance.record.id)[field] += ' changed';
    assert.throws(() => provenance.reconcileDynamicProvenance(altered, snapshot, provenanceContents));
  }
  for (const duplicate of [false, true]) {
    const altered = structuredClone(mapping);
    altered.dynamic = duplicate ? [...altered.dynamic, provenance.record] : altered.dynamic.filter(row => row.id !== provenance.record.id);
    assert.throws(() => provenance.reconcileDynamicProvenance(altered, snapshot, provenanceContents));
  }
});
const rehashSnapshot = value => {
  const { sourceHash: _ignored, ...data } = value;
  return { ...data, sourceHash: sha(JSON.stringify(data)) };
};
check('An additional missing entry remains unresolved rather than receiving the named historical exception', () => {
  const entryId = snapshot.dynamicOccurrences.find(row => !row.correctionId).entryId;
  const altered = structuredClone(snapshot);
  altered.dynamicOccurrences = altered.dynamicOccurrences.filter(row => row.entryId !== entryId);
  altered.counts.locatedDynamicEntries--; altered.counts.notLocatedDynamicEntries++;
  const result = provenance.reconcileDynamicProvenance(mapping, rehashSnapshot(altered), provenanceContents);
  assert.deepEqual([...result.unresolvedDynamicIds].sort(), [...unresolvedDynamicIds, entryId].sort());
  assert.equal(result.recordedSourcesNotLocated, missingDynamicIds.length + 1);
});
check('Reappearing source, stale wrapper, bad counts or modified evidence cannot retain historical acceptance', () => {
  const changes = [
    value => value.dynamicOccurrences.push({ entryId: provenance.record.id }),
    value => { value.sources.find(row => row.file === provenance.record.files).sha256 = sha('changed'); },
    value => { value.sources.find(row => row.file === provenance.record.files).status = 'unsupported'; },
    value => { value.sources = value.sources.filter(row => row.file !== provenance.record.files); },
    value => { value.counts.notLocatedDynamicEntries = 0; },
    value => { value.counts.locatedDynamicEntries++; },
    value => { value.mappingHash = sha('other mapping'); },
  ];
  for (const change of changes) {
    const altered = structuredClone(snapshot); change(altered);
    assert.throws(() => provenance.reconcileDynamicProvenance(mapping, rehashSnapshot(altered), provenanceContents));
  }
  const altered = structuredClone(snapshot); altered.counts.notLocatedDynamicEntries = 0;
  assert.throws(() => provenance.reconcileDynamicProvenance(mapping, altered, provenanceContents));
});
const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'),
  scope: 'Inventoried-file AST occurrence reconciliation only; no rendering, human approval, runtime coverage or unused-text deletion.',
  sourceHash: snapshot.sourceHash, counts: snapshot.counts, dynamicProvenance, checks };
if (process.argv.length > 2) { const out = outputPath(process.argv.slice(2)); fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'source-results.json'), JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
