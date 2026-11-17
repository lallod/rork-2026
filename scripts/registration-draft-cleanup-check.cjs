const assert = require('node:assert/strict');
const fs = require('node:fs');
const { harness, key, project, legacyKey, value, flush } = require('./registration-draft-safety-check.cjs');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const results = [], uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const envelope = (draft = value(), revision = 1) => JSON.stringify({ version: 2, project, revision, draft });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function uiFunction(name, globals) {
  const source = ts.createSourceFile('ui.tsx', fs.readFileSync('rork-2026-main/expo/components/RegistrationDraftCleanup.tsx', 'utf8'), ts.ScriptTarget.Latest, true);
  const matches = [];
  function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === name) matches.push(node); ts.forEachChild(node, visit); }
  visit(source); assert.equal(matches.length, 1);
  return evaluate(`${matches[0].getText(source)}\nmodule.exports = ${name};`, 'ui.tsx', { globals });
}
function uiFixture(h) {
  const state = { review: null, notice: null, busy: false, legacy: false, current: true, cleared: 0 }, timers = [];
  const globals = { generation: { current: 0 }, pending: { current: false }, scopeCurrent: () => state.current,
    setBusy: v => { state.busy = v; }, setReview: v => { state.review = v; }, setNotice: v => { state.notice = v; }, setLegacy: v => { state.legacy = v; },
    onCleared: () => { state.cleared++; }, reviewRegistrationDraft: h.review,
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
  };
  return { state, timers, run: remove => uiFunction('run', { ...globals, review: state.review })(remove), cancel: () => uiFunction('cancel', globals)() };
}
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: explicit damaged-copy clear and fresh session preserve reset identity`, async () => {
    const h = harness({ platform, records: new Map([[key(project), '{PRIVATE-BYTES']]) });
    const review = await h.review(() => true);
    assert.equal(review.hasDraft, true); assert.equal(review.damaged, true); assert.equal(review.updatedAt, null);
    assert.doesNotMatch(JSON.stringify(review), /PRIVATE-BYTES/); assert.equal(h.records.get(key(project)), '{PRIVATE-BYTES');
    await review.clear(); const repaired = await h.readRecord(key(project));
    assert.equal(repaired.draft, null); assert.match(repaired.resetId, uuid); assert.equal(repaired.revision, 1);
    await assert.rejects(review.clear()); const next = h.create(); assert.equal((await next.load()).draft, null);
    await next.save(value()); assert.equal((await h.readRecord(key(project))).resetId, repaired.resetId);
    await next.retire(); assert.equal((await h.readRecord(key(project))).resetId, repaired.resetId);
  });
  await test('Valid review exposes timestamp only, clears exact snapshot and blocks stale writers', async () => {
    const h = harness({ records: new Map([[key(project), envelope()]]) }); const stale = h.create(); await stale.load();
    const review = await h.review(() => true); assert.equal(review.damaged, false); assert.equal(review.updatedAt, value().updatedAt);
    assert.doesNotMatch(JSON.stringify(review), /Fixture|fixture@example|1995|acceptedLegal/);
    await review.clear(); assert.equal(JSON.parse(h.records.get(key(project))).revision, 2);
    await assert.rejects(stale.save(value()), /another window/);
  });
  for (const raw of ['', '{broken', 'null', '[]', 'true', '{}', envelope({ ...value(), password: 'DO-NOT-RESTORE' }),
    envelope({ ...value(), acceptedLegalPolicies: 'true' }), envelope({ ...value(), gender: 'bad' }), envelope(value(), 0),
    envelope(value(), Number.MAX_SAFE_INTEGER), JSON.stringify({ ...JSON.parse(envelope()), resetId: 'bad' })]) {
    await test(`Ordinary load rejects; explicit damaged review can discard (${results.length})`, async () => {
      const h = harness({ records: new Map([[key(project), raw]]) }); await assert.rejects(h.create().load());
      const review = await h.review(() => true); assert.equal(review.damaged, true); assert.equal(h.records.get(key(project)), raw);
      await review.clear(); assert.equal(JSON.parse(h.records.get(key(project))).draft, null);
      assert.doesNotMatch(h.records.get(key(project)), /DO-NOT-RESTORE/);
    });
  }
  for (const raw of [envelope().replace(project, 'https://other.supabase.co'), envelope().replace('"version":2', '"version":3'),
    JSON.stringify({ ...JSON.parse(envelope()), owner: 'unproven' }), JSON.stringify({ ...JSON.parse(envelope()), userId: 'unproven' }), 'x'.repeat(8193)]) {
    await test(`Foreign, account-bound, future or oversized bytes are preserved (${results.length})`, async () => {
      const h = harness({ records: new Map([[key(project), raw]]) }); await assert.rejects(h.review(() => true));
      assert.equal(h.records.get(key(project)), raw);
    });
  }
  await test('Legacy, foreign project, noncanonical and profile draft addresses are never read or changed', async () => {
    const untouched = [legacyKey, key('https://other.supabase.co'), key(project).replaceAll('%3A', '%3a'), 'kurdlove.onboardingDraft.v2:other'];
    const records = new Map(untouched.map(k => [k, 'PRIVATE'])); records.set(key(project), '{broken'); const reads = [];
    const h = harness({ records, overrides: { async getItem(k) { reads.push(k); return records.get(k) ?? null; } } });
    const review = await h.review(() => true); assert.equal(review.hasLegacyDraft, true); await review.clear();
    for (const k of untouched) { assert.equal(records.get(k), 'PRIVATE'); assert.ok(!reads.includes(k)); }
  });
  await test('Missing and empty drafts cannot be cleared; no marker is invented by review', async () => {
    for (const raw of [null, envelope(null)]) {
      const h = harness({ records: new Map(raw ? [[key(project), raw]] : []) }); const before = [...h.records];
      const review = await h.review(() => true); assert.equal(review.hasDraft, false); await assert.rejects(review.clear());
      assert.deepEqual([...h.records], before);
    }
  });
  await test('Old empty snapshot cannot regain authority after damaged-copy reset (ABA)', async () => {
    const h = harness({ records: new Map([[key(project), envelope(null)]]) }); const stale = h.create(); await stale.load();
    h.records.set(key(project), '{broken'); await (await h.review(() => true)).clear();
    const repaired = h.records.get(key(project)); assert.notEqual(repaired, envelope(null));
    await assert.rejects(stale.save(value())); assert.equal(h.records.get(key(project)), repaired);
    h.records.set(key(project), '{second broken'); await (await h.review(() => true)).clear();
    assert.notEqual(JSON.parse(h.records.get(key(project))).resetId, JSON.parse(repaired).resetId);
  });
  await test('Auth cleanup can acknowledge an explicitly discarded empty record without rewriting it', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }), failed = h.create();
    await assert.rejects(failed.load()); await (await h.review(() => true)).clear();
    const before = h.records.get(key(project)); await failed.retire();
    assert.equal(h.records.get(key(project)), before); await failed.save(value()); assert.equal(h.records.get(key(project)), before);
  });
  await test('Read-only cleanup acknowledgement rejects newer drafts and absent/unproven markers', async () => {
    for (const replacement of [null, envelope(null), envelope(value())]) {
      const h = harness({ records: new Map([[key(project), '{broken']]) }), failed = h.create(); await assert.rejects(failed.load());
      await (await h.review(() => true)).clear();
      if (replacement === null) h.records.delete(key(project)); else h.records.set(key(project), replacement);
      await assert.rejects(failed.retire()); assert.equal(h.records.get(key(project)) ?? null, replacement);
    }
    const h = harness({ records: new Map([[key(project), '{broken']]) }), failed = h.create(); await assert.rejects(failed.load());
    await (await h.review(() => true)).clear(); const fresh = h.create(); await fresh.load(); await fresh.save(value());
    const before = h.records.get(key(project)); await assert.rejects(failed.retire()); assert.equal(h.records.get(key(project)), before);
  });
  await test('An expired auth scope cannot acknowledge a repaired empty record', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }), failed = h.create(); await assert.rejects(failed.load());
    await (await h.review(() => true)).clear(); const before = h.records.get(key(project));
    await assert.rejects(failed.retire(() => false)); assert.equal(h.records.get(key(project)), before);
  });
  await test('Actual auth completion suppresses false cleanup warning only while repaired record stays empty', async () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/auth.tsx', 'finishLiveAuthSession');
    for (const newer of [false, true]) {
      const h = harness({ records: new Map([[key(project), '{broken']]) }), failed = h.create(); await assert.rejects(failed.load());
      await (await h.review(() => true)).clear();
      if (newer) { const next = h.create(); await next.load(); await next.save(value()); }
      const before = h.records.get(key(project)), calls = [];
      const account = { accessToken: 'fixture', assertCurrent: () => {}, isCurrent: () => true, dispose: () => calls.push('dispose') };
      const finish = evaluate('module.exports = ' + node.getText(source), 'auth.tsx', { globals: {
        useCallback: callback => callback, draftEdited: { current: false }, draftStorageAvailable: { current: true },
        isSupabaseAuthEnabled: () => true, captureSupabaseAccount: async () => account, draftSession: failed,
        activateLiveSession: () => calls.push('activate'), queryClient: {}, router: { replace: route => calls.push(route) },
        setTimeout: callback => callback(), showAppAlert: () => calls.push('warning'),
      } });
      await finish({ token: 'fixture', user: { id: 'fixture', role: 'user', onboardingComplete: true } });
      assert.deepEqual(calls, ['activate', '/', ...(newer ? ['warning'] : []), 'dispose']);
      assert.equal(h.records.get(key(project)), before);
    }
  });
  await test('Changed bytes since review cannot be discarded by old confirmation', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }); const review = await h.review(() => true);
    h.records.set(key(project), envelope()); await assert.rejects(review.clear(), /another window/);
    assert.equal(h.records.get(key(project)), envelope()); await assert.rejects(review.clear());
  });
  await test('Expired scope before review or clear leaves bytes unchanged', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }); await assert.rejects(h.review(() => false));
    let current = true; const review = await h.review(() => current); current = false; await assert.rejects(review.clear());
    assert.equal(h.records.get(key(project)), '{broken');
  });
  await test('Scope departure during pre-write read prevents removal', async () => {
    const records = new Map([[key(project), '{broken']]); let current = true, armed = false;
    const h = harness({ records, overrides: { async getItem(k) { if (armed) current = false; return records.get(k) ?? null; } } });
    const review = await h.review(() => current); armed = true; await assert.rejects(review.clear()); assert.equal(records.get(key(project)), '{broken');
  });
  for (const crypto of [{ randomUUID() { throw Error('Unavailable'); } }, { randomUUID: () => 'invalid' }]) await test('Failed reset identity generation preserves original bytes', async () => {
    const h = harness({ crypto, records: new Map([[key(project), '{broken']]) }); const review = await h.review(() => true);
    await assert.rejects(review.clear()); assert.equal(h.records.get(key(project)), '{broken');
  });
  await test('Read/storage-key errors are not misclassified as damaged content', async () => {
    for (const method of ['getItem', 'getAllKeys']) {
      const h = harness({ records: new Map([[key(project), '{broken']]), overrides: { async [method]() { throw Error('Disk'); } } });
      await assert.rejects(h.review(() => true), /Disk/); assert.equal(h.records.get(key(project)), '{broken');
    }
  });
  for (const kind of ['quota', 'silent', 'other-value']) await test(`${kind}: failed write cannot report removal`, async () => {
    const records = new Map([[key(project), '{broken']]);
    const h = harness({ records, overrides: { async setItem(k) { if (kind === 'quota') throw Error('Quota'); if (kind === 'other-value') records.set(k, 'newer'); } } });
    const review = await h.review(() => true); await assert.rejects(review.clear());
    assert.equal(records.get(key(project)), kind === 'other-value' ? 'newer' : '{broken'); await assert.rejects(review.clear());
  });
  await test('Lost acknowledgement accepted only after exact write-back verification', async () => {
    const records = new Map([[key(project), '{broken']]); const h = harness({ records, overrides: { async setItem(k, raw) { records.set(k, raw); throw Error('Ack lost'); } } });
    await (await h.review(() => true)).clear(); assert.equal(JSON.parse(records.get(key(project))).draft, null);
  });
  await test('Expired cleanup timeout blocks a late pre-write read', async () => {
    const records = new Map([[key(project), '{broken']]), gate = deferred(), entered = deferred(), timers = []; let armed = false;
    const h = harness({ records, timers, overrides: { async getItem(k) { if (armed) { entered.resolve(); await gate.promise; } return records.get(k) ?? null; } } });
    const review = await h.review(() => true); armed = true; const clearing = assert.rejects(review.clear(), /timed out/);
    await entered.promise; timers[0](); await clearing; gate.resolve(); await flush(); assert.equal(records.get(key(project)), '{broken');
  });
  await test('Two real module instances share a browser lock and cannot remove a newer record', async () => {
    const records = new Map([[key(project), '{broken']]), held = new Set(), gate = deferred(), entered = deferred();
    const locks = { async request(name, _, run) { if (held.has(name)) return run(null); held.add(name); try { return await run({}); } finally { held.delete(name); } } };
    const a = harness({ records, locks, overrides: { async setItem(k, raw) { entered.resolve(); await gate.promise; records.set(k, raw); } } });
    const b = harness({ records, locks }); const first = await a.review(() => true), second = await b.review(() => true);
    const clearing = first.clear(); await entered.promise; await assert.rejects(second.clear(), /busy/); gate.resolve(); await clearing;
    assert.equal(JSON.parse(records.get(key(project))).draft, null);
  });
  await test('UI needs review, cancel preserves data and success alone invokes parent notification', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }), ui = uiFixture(h);
    await ui.run(true); assert.equal(ui.state.cleared, 0); await ui.run(false); assert.equal(ui.state.review.damaged, true);
    ui.cancel(); await ui.run(true); assert.equal(h.records.get(key(project)), '{broken'); assert.equal(ui.state.cleared, 0);
    await ui.run(false); await ui.run(true); assert.equal(ui.state.cleared, 1); assert.equal(ui.state.notice.error, false);
  });
  await test('UI conflict cannot notify successful removal', async () => {
    const h = harness({ records: new Map([[key(project), '{broken']]) }), ui = uiFixture(h); await ui.run(false);
    h.records.set(key(project), envelope()); await ui.run(true); assert.equal(ui.state.cleared, 0); assert.equal(ui.state.notice.error, true);
  });
  await test('UI duplicate taps and focus departure cannot clear a pending review', async () => {
    const records = new Map([[key(project), '{broken']]), gate = deferred(), entered = deferred(); let armed = false;
    const h = harness({ records, overrides: { async getItem(k) { if (armed) { entered.resolve(); await gate.promise; } return records.get(k) ?? null; } } }), ui = uiFixture(h);
    await ui.run(false); armed = true; const request = ui.run(true); await entered.promise; await ui.run(true); ui.state.current = false;
    gate.resolve(); await request; assert.equal(records.get(key(project)), '{broken'); assert.equal(ui.state.cleared, 0);
  });
  await test('UI bounded review timeout ignores late results and permits retry', async () => {
    const records = new Map([[key(project), '{broken']]), gate = deferred(), entered = deferred(); let armed = true;
    const h = harness({ records, overrides: { async getItem(k) { if (armed) { entered.resolve(); await gate.promise; } return records.get(k) ?? null; } } }), ui = uiFixture(h);
    const request = ui.run(false); await entered.promise; ui.timers[0](); await request;
    assert.equal(ui.state.notice.error, true); assert.equal(ui.state.busy, false); armed = false; gate.resolve(); await flush();
    assert.equal(ui.state.review, null); await ui.run(false); assert.equal(ui.state.review.damaged, true);
  });
  await test('UI is guest-only, focus/foreground-bound and absent during auth/recovery', async () => {
    const ui = fs.readFileSync('rork-2026-main/expo/components/RegistrationDraftCleanup.tsx', 'utf8');
    assert.match(ui, /!focused \|\| !foreground.active/); assert.match(ui, /!access.hasLoadedStoredAccess \|\| access.hasSessionRestoreError/);
    assert.match(ui, /access.hasLiveAuthSession \|\| access.authUserId \|\| access.verifiedAuthUserId/);
    const auth = fs.readFileSync('rork-2026-main/expo/app/auth.tsx', 'utf8');
    assert.match(auth, /draftWarning && hasRestoredDraft && !isBusy && !isRecovering/);
    assert.match(auth, /onCleared=\{\(\) => setDraftWarning\(/);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
