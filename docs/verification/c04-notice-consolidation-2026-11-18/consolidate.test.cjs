const { test } = require('node:test');
const assert = require('node:assert/strict');
const { consolidate, inputs, read, hash } = require('./consolidate.cjs');
const source = inputs();
const build = (input = source, reader = read) => consolidate(input.baseline, input.bindings, input.supplement, reader);

test('preserves all component metadata and every original document/binding', () => {
  const next = build().payload;
  assert.equal(next.components.length, 403);
  for (const original of source.baseline.documents) assert.deepEqual(next.documents.find((x) => x.id === original.id), original);
  assert.equal(source.baseline.documents.length, 75);
});

test('208 verified full-text mappings are present, without closing 48 root gaps or 20 contracts', () => {
  const result = build();
  assert.equal(result.accepted.length, 208);
  assert.equal(result.pending.filter((x) => x.status === 'UNRESOLVED').length, 48);
  assert.equal(result.pending.filter((x) => x.status.startsWith('NON_OSS')).length, 20);
  for (const row of result.accepted) {
    const component = result.payload.components.find((x) => `${x.name}:${x.version}` === row.coordinate);
    assert.ok(row.documentIds.every((id) => component.notices.includes(id)));
  }
});

test('eight source notices keep their original bytes and additional replay condition', () => {
  const result = build();
  assert.equal(result.occurrences.length, 8);
  const replay = result.occurrences.filter((x) => x.coordinate.includes('sentry-android-replay'));
  assert.equal(replay.length, 3);
  for (const row of replay) {
    const text = result.payload.documents.find((x) => x.id === row.documentId).text;
    assert.match(text, /In addition to the standard MIT license/);
    assert.match(text, /explicitly ask the user for permission/);
    assert.match(text, /only use the records to\s*\*?\s*debug your app/);
    assert.equal(hash(Buffer.from(text)), row.documentId);
  }
});

test('unresolved provider declarations and the standard-navigation gap are not rewritten', () => {
  const result = build();
  const names = new Set(result.pending.filter((x) => x.status.startsWith('NON_OSS')).map((x) => x.coordinate));
  for (const original of source.baseline.components.filter((x) => names.has(`${x.name}:${x.version}`) || x.name === 'standard-navigation')) {
    assert.deepEqual(result.payload.components.find((x) => x.ecosystem === original.ecosystem && x.name === original.name && x.version === original.version), original);
  }
});

test('generation is deterministic and merging twice adds no duplicate text or references', () => {
  const a = build();
  assert.deepEqual(a.output, build().output);
  const b = build({ ...source, baseline: a.payload });
  assert.deepEqual(b.output, a.output);
  assert.equal(b.changedComponents.length, 0);
});

test('rejects corrupt supplemental bytes before producing a payload', () => {
  const target = source.supplement.archives.flatMap((x) => x.candidates).find((x) => x.kind.startsWith('LEADING')).file;
  assert.throws(() => build(source, (file) => file === target ? Buffer.from('corrupt') : read(file)), /Source text hash/);
});

test('rejects unknown component identities and changed declarations', () => {
  const altered = structuredClone(source);
  altered.bindings.resolutions[0].coordinate = 'unknown:library:1';
  assert.throws(() => build(altered), /Unknown component/);
  const changed = structuredClone(source);
  changed.bindings.resolutions[0].declared[0].name = 'Unexpected';
  assert.throws(() => build(changed), /Declaration unchanged/);
});

test('rejects missing documents, unrecognized statuses and invented text on unresolved items', () => {
  const missing = structuredClone(source);
  const ref = missing.bindings.resolutions.find((x) => x.licenseTexts.some((t) => t.existingPayloadDocumentId));
  ref.licenseTexts[0] = { existingPayloadDocumentId: '0'.repeat(64), sha256: '0'.repeat(64) };
  assert.throws(() => build(missing), /Missing reused document/);
  const status = structuredClone(source);
  status.bindings.resolutions[0].status = 'ASSUMED_COMPLETE';
  assert.throws(() => build(status), /Unknown resolution status/);
  const unresolved = structuredClone(source);
  unresolved.bindings.resolutions.find((x) => x.status === 'UNRESOLVED').licenseTexts.push({});
  assert.throws(() => build(unresolved), /Do not promote unresolved/);
});
