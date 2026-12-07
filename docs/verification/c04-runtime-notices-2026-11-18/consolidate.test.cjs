'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inputs, consolidate, read, cppNoticeHash } = require('./consolidate.cjs');
const fixture = inputs();
test('four runtime groups add twelve texts and catalog the already shipped C++ runtime', async () => {
  const { baseline, evidence } = await fixture;
  const { payload, mappings } = consolidate(baseline, evidence, read);
  assert.equal(payload.components.length, 404); assert.equal(payload.documents.length, 121); assert.equal(mappings.length, 4);
  assert.equal(payload.components.slice(0, 403).filter((c, i) => JSON.stringify(c) !== JSON.stringify(baseline.components[i])).length, 3);
  assert.equal(payload.components[403].name, 'Android NDK libc++ shared runtime');
});
test('all prior documents, component declarations and references remain intact', async () => {
  const { baseline, evidence } = await fixture;
  const { payload } = consolidate(baseline, evidence, read);
  for (const doc of baseline.documents) assert.deepEqual(payload.documents.find((d) => d.id === doc.id), doc);
  assert.deepEqual(payload.components.slice(0, 403).map(({ notices, ...c }) => c), baseline.components.map(({ notices, ...c }) => c));
  for (let i = 0; i < 403; i++) for (const id of baseline.components[i].notices) assert.ok(payload.components[i].notices.includes(id));
});
test('copyright variants, legacy and exception texts, Unicode and zstd alternatives survive', async () => {
  const { baseline, evidence } = await fixture;
  const { payload } = consolidate(baseline, evidence, read);
  const text = payload.documents.map((d) => d.text).join('\n');
  for (const needle of ['LLVM Exceptions', 'University of Illinois/NCSA', 'eXtensible Systems', 'Copyright (c) 1991, 2000, 2001', 'Copyright (c) 1991, 1996', 'UNICODE, INC. LICENSE AGREEMENT', 'You may select, at your option', 'The libc++abi library is dual licensed']) assert.ok(text.includes(needle), needle);
});
test('wrong parent or nested submodule revision is rejected', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.gitlinks.repositories.find((r) => r.repository === 'square/zstd-kmp').links[0].commit = '0'.repeat(40);
  assert.throws(() => consolidate(baseline, bad, read), /Exact submodule Git link/);
  const parent = structuredClone(evidence); parent.hermesRoot.commit = '0'.repeat(40);
  assert.throws(() => consolidate(baseline, parent, read));
});
test('changed archive or incomplete notice bytes fail integrity checks', async () => {
  const { baseline, evidence } = await fixture;
  const archive = evidence.collection.requests.find((r) => r.url.includes('codeload.github.com/facebook/hermes')).file;
  assert.throws(() => consolidate(baseline, evidence, (f) => f === archive ? Buffer.from('altered') : read(f)), /Evidence bytes/);
  const text = evidence.extraction.entries.find((r) => r.path === 'external/llvh/LICENSE.txt').file;
  assert.throws(() => consolidate(baseline, evidence, (f) => f === text ? read(f).subarray(0, 100) : read(f)), /Evidence bytes/);
});
test('both C++ ABI matches and original NDK notice are mandatory', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.cpp.rows[0].strippedSha256 = '0'.repeat(64);
  assert.throws(() => consolidate(baseline, bad, read));
  const missing = structuredClone(evidence); missing.cpp.rows.pop();
  assert.throws(() => consolidate(baseline, missing, read));
  const notice = `docs/verification/c04-runtime-notices-2026-11-18/sources/${cppNoticeHash}.txt`;
  assert.throws(() => consolidate(baseline, evidence, (f) => f === notice ? Buffer.from('Apache only') : read(f)));
});
test('conditional, desktop-only and test texts are not presented as Android bindings', async () => {
  const { baseline, evidence } = await fixture;
  const { payload, mappings } = consolidate(baseline, evidence, read);
  for (const file of ['external/asmjit/asmjit/LICENSE.md', 'doc/icu_license.txt', 'zstd-kmp/native/include/LICENSE']) {
    const row = evidence.extraction.entries.find((r) => r.path === file);
    assert.ok(row); assert.ok(!payload.documents.some((d) => d.id === row.sha256));
  }
  assert.ok(!mappings.some((m) => /benchmark|crashpad/.test(m.owner)));
});
test('missing shipped native owner evidence and removed license alternative fail', async () => {
  const { baseline, evidence } = await fixture;
  const bad = structuredClone(evidence); bad.nativeLibraries = bad.nativeLibraries.filter((r) => !r.entry.endsWith('/libsentry.so'));
  assert.throws(() => consolidate(baseline, bad, read));
  const missing = structuredClone(evidence); missing.collection.requests = missing.collection.requests.filter((r) => !r.url.endsWith('/COPYING'));
  assert.throws(() => consolidate(baseline, missing, read));
});
test('result is deterministic, idempotent and contains no private local paths', async () => {
  const { baseline, evidence } = await fixture;
  const first = consolidate(baseline, evidence, read);
  assert.deepEqual(first.output, consolidate(baseline, evidence, read).output);
  assert.deepEqual(first.output, consolidate(first.payload, evidence, read).output);
  assert.doesNotMatch(first.output.toString(), /C:\\\\Users\\\\Lallo|SENTRY_AUTH_TOKEN|SUPABASE_SERVICE_ROLE_KEY/);
});
