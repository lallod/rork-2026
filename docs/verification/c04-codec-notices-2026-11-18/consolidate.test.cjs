'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inputs, consolidate, read } = require('./consolidate.cjs');
const fixture = inputs();
test('three exact source recipe groups add nine texts to three existing owners', async () => {
  const { baseline, evidence } = await fixture;
  const result = consolidate(baseline, evidence, read);
  assert.equal(result.payload.components.length, 403);
  assert.equal(result.payload.documents.length, 109);
  assert.equal(result.mappings.length, 3);
  assert.equal(result.payload.components.filter((c, i) => JSON.stringify(c) !== JSON.stringify(baseline.components[i])).length, 3);
});
test('all 100 previous texts and every prior declaration and reference survive', async () => {
  const { baseline, evidence } = await fixture;
  const { payload } = consolidate(baseline, evidence, read);
  for (const doc of baseline.documents) assert.deepEqual(payload.documents.find((d) => d.id === doc.id), doc);
  assert.deepEqual(payload.components.map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < baseline.components.length; i++) for (const id of baseline.components[i].notices) assert.ok(payload.components[i].notices.includes(id));
});
test('IJG acknowledgement, SIMD conditions, GIF copyright and WebP patents are retained', async () => {
  const { baseline, evidence } = await fixture;
  const { payload } = consolidate(baseline, evidence, read);
  const text = payload.documents.map((d) => d.text).join('\n');
  for (const needle of ['This software is based in part on the work of the Independent JPEG Group.\n', 'MIYASAKA Masaru', 'Otto Moerbeek', 'Additional IP Rights Grant', 'The GIFLIB distribution is Copyright']) assert.ok(text.includes(needle), needle);
});
test('changed source bytes and a wrong codec commit are rejected', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.collection.pins.find((p) => p.repository === 'webmproject/libwebp').commit = '0'.repeat(40);
  assert.throws(() => consolidate(baseline, bad, read), /Pinned codec commit/);
  const file = evidence.collection.requests.find((r) => r.url.endsWith('/README.ijg')).file;
  assert.throws(() => consolidate(baseline, evidence, (f) => f === file ? Buffer.from('shortened') : read(f)), /Source hash/);
});
test('missing patents or the separately named GIF contributor fails', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.collection.requests = bad.collection.requests.filter((r) => !r.url.endsWith('/PATENTS'));
  assert.throws(() => consolidate(baseline, bad, read), /Successful exact source/);
  const badGif = structuredClone(evidence); badGif.extraction.sources = badGif.extraction.sources.filter((r) => !r.member.endsWith('openbsd-reallocarray.c'));
  assert.throws(() => consolidate(baseline, badGif, read));
});
test('missing shipped ABI evidence or wrong Fresco version fails', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.nativeLibraries = bad.nativeLibraries.filter((n) => !n.entry.endsWith('/libgifimage.so'));
  assert.throws(() => consolidate(baseline, bad, read));
  const wrong = structuredClone(evidence); wrong.fresco.observedRef = 'v3.5.0';
  assert.throws(() => consolidate(baseline, wrong, read));
});
test('downloaded PNG is not mislabeled as a linked component', async () => {
  const { baseline, evidence } = await fixture;
  const { payload, mappings } = consolidate(baseline, evidence, read);
  assert.ok(!mappings.some((m) => m.dependency === 'png'));
  assert.ok(!payload.documents.some((d) => d.id === 'bf5e22b9dce8464064ae17a48ea1133c3369ac9e1d80ef9e320e5219aa14ea9b'));
});
test('output is deterministic and idempotent without private local paths', async () => {
  const { baseline, evidence } = await fixture;
  const first = consolidate(baseline, evidence, read);
  assert.deepEqual(first.output, consolidate(baseline, evidence, read).output);
  assert.deepEqual(first.output, consolidate(first.payload, evidence, read).output);
  assert.doesNotMatch(first.output.toString(), /C:\\\\Users\\\\Lallo|SENTRY_AUTH_TOKEN|SUPABASE_SERVICE_ROLE_KEY/);
});
