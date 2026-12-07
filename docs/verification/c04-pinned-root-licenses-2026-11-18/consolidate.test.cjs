'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { consolidate, inputs, read } = require('./consolidate.cjs');
const fixture = inputs();
const run = (input = fixture, reader = read) => consolidate(input.baseline, input.bindings, input.collection, reader);
const clone = () => structuredClone(fixture);

test('45 exact source bindings close only their technical root-text gaps', () => {
  const result = run();
  assert.equal(result.mapped.length, 45);
  assert.equal(result.remaining.length, 3);
  assert.equal(result.payload.components.length, 403);
  assert.equal(result.excluded.length, 1);
});
test('all previous documents and component references are preserved byte for byte', () => {
  const { payload } = run();
  for (const doc of fixture.baseline.documents) assert.deepEqual(payload.documents.find((d) => d.id === doc.id), doc);
  for (let i = 0; i < payload.components.length; i++) assert.ok(fixture.baseline.components[i].notices.every((id) => payload.components[i].notices.includes(id)));
});
test('provider contracts and three missing roots remain unchanged', () => {
  const result = run();
  const unresolved = new Set([...result.remaining, ...fixture.bindings.resolutions.filter((r) => r.status.startsWith('NON_OSS')).map((r) => r.coordinate)]);
  assert.equal(unresolved.size, 23);
  for (let i = 0; i < result.payload.components.length; i++) {
    const c = result.payload.components[i];
    if (unresolved.has(`${c.name}:${c.version}`)) assert.deepEqual(c, fixture.baseline.components[i]);
  }
});
test('composite licenses, patent terms and earlier replay conditions stay intact', () => {
  const { payload, mapped } = run();
  const docs = new Map(payload.documents.map((d) => [d.id, d.text]));
  const text = (fragment) => mapped.find((m) => m.coordinate.includes(fragment)).documentIds.map((id) => docs.get(id)).join('\n');
  assert.match(text('glide:glide:'), /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/);
  assert.match(text('glide:glide:'), /NEUQUANT/);
  assert.match(text('bolts-tasks'), /terminate, automatically and without notice/);
  assert.match(text('avif.android'), /Independent JPEG Group/);
  const replay = payload.components.find((c) => c.name === 'io.sentry:sentry-android-replay');
  assert.deepEqual(replay.notices.slice(0, fixture.baseline.components.find((c) => c.name === replay.name).notices.length), fixture.baseline.components.find((c) => c.name === replay.name).notices);
});
test('the example-only Yoga restriction is evidence, not a library notice', () => {
  const result = run();
  const example = result.excluded[0];
  assert.equal(example.path, 'LICENSE-examples');
  assert.ok(!result.payload.documents.some((d) => d.id === example.sha256));
});
test('root text corruption is rejected', () => {
  const file = fixture.collection.groups[0].texts[0].file;
  assert.throws(() => run(fixture, (p) => p === file ? Buffer.from('changed') : read(p)), /Root text hash/);
});
test('cached API response corruption is rejected', () => {
  const file = fixture.collection.requests.find((r) => r.file).file;
  assert.throws(() => run(fixture, (p) => p === file ? Buffer.from('{}') : read(p)), /API metadata hash/);
});
test('wrong commit or coordinate is rejected instead of licensing another version', () => {
  let input = clone();
  input.collection.groups[0].commit = '0'.repeat(40);
  assert.throws(() => run(input), /Reviewed commit binding/);
  input = clone();
  input.collection.groups[0].components[0] = 'com.facebook.infer.annotation:infer-annotation:0.19.0';
  assert.throws(() => run(input), /Component version/);
});
test('missing patent file and unpinned download URL fail closed', () => {
  let input = clone();
  input.collection.groups.find((g) => g.key === 'bolts').texts.pop();
  assert.throws(() => run(input), /Required root files/);
  input = clone();
  input.collection.groups[0].texts[0].url = 'https://raw.githubusercontent.com/meta/infer/main/LICENSE';
  assert.throws(() => run(input), /Pinned text URL/);
});
test('consolidation is deterministic and idempotent with no dangling references', () => {
  const result = run();
  assert.deepEqual(run({ ...fixture, baseline: result.payload }).output, result.output);
  assert.deepEqual(run().output, result.output);
  assert.ok(!result.output.includes(Buffer.from('docs/verification/')));
});
