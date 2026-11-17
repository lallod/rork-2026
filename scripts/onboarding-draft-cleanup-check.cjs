const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const file = 'rork-2026-main/expo/lib/onboarding/onboardingDraft.ts';
const component = 'rork-2026-main/expo/components/OnboardingDraftCleanup.tsx';
const P = 'https://fixture.supabase.co', Q = 'https://other.supabase.co', owner = 'fixture-owner';
const scope = (p = P, m = 'live', o = owner) => encodeURIComponent(JSON.stringify([p, m, o]));
const key = (...args) => 'kurdlove.onboardingDraft.v2:' + scope(...args);
const marker = (...args) => 'kurdlove.onboardingDraft.deleted.v1:' + scope(...args);
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
const draft = () => ({ activeStep: 2, updatedAt: '2026-09-27T12:00:00Z', fields: { bio: 'Private draft text', interests: ['Music'] } });
const envelope = (revision = 1) => JSON.stringify({ version: 2, project: P, mode: 'live', owner, revision, draft: draft() });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function fixture(platform = 'web') {
  const records = new Map(), calls = [], held = new Set(), state = { hook: async () => {} };
  const storage = {
    async getItem(k) { calls.push(['read', k]); await state.hook('read', k); return records.get(k) ?? null; },
    async getAllKeys() { calls.push(['keys']); await state.hook('keys'); return [...records.keys()]; },
    async setItem(k, raw) { calls.push(['write', k]); await state.hook('write', k); records.set(k, raw); await state.hook('written', k); },
    async removeItem(k) { calls.push(['remove', k]); await state.hook('remove', k); records.delete(k); await state.hook('removed', k); },
  };
  const validator = value => { try { return typeof value === 'string' && value === new URL(value).origin && ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; } };
  const protection = draftEncryptionFixture(storage, platform);
  const runtime = (project = P, crypto = require('node:crypto')) => loadSource(file, { imports: {
    './draftEncryption': protection.reload(),
    'expo-crypto': crypto,
    '@react-native-async-storage/async-storage': { default: storage },
    'react-native': { Platform: { OS: platform } },
    '@/lib/messages/chatDraftProject': { getChatDraftProject: () => project, isChatDraftProject: validator },
  }, globals: { setTimeout, clearTimeout, navigator: { locks: { async request(name, _, run) {
    if (held.has(name)) return run(null); held.add(name); try { return await run({ name }); } finally { held.delete(name); }
  } } } } });
  const account = (extra = {}) => ({ userId: owner, mode: 'live', isCurrent: () => true, ...extra });
  const api = runtime();
  return { api, runtime, account, records, calls, state, protection, readRecord: protection.readRecord };
}
function uiFunction(name, globals) {
  const source = ts.createSourceFile(component, fs.readFileSync(component, 'utf8'), ts.ScriptTarget.Latest, true);
  let target;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === name) target = node; ts.forEachChild(node, visit); };
  visit(source); assert.ok(target);
  return evaluate('module.exports = ' + target.getText(source), component, { globals });
}
function uiFixture(api, account) {
  const state = { review: null, notice: null, busy: false, legacy: false, current: true }, timers = [];
  const globals = { account, onCleared: undefined, generation: { current: 0 }, pending: { current: false }, scopeCurrent: () => state.current,
    setBusy: v => { state.busy = v; }, setReview: v => { state.review = v; }, setNotice: v => { state.notice = v; }, setLegacy: v => { state.legacy = v; },
    reviewOnboardingDraft: api.reviewOnboardingDraft,
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
  };
  return { state, timers, globals, run: remove => uiFunction('run', { ...globals, review: state.review })(remove), cancel: () => uiFunction('cancel', globals)() };
}
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: review is read-only; confirmation clears only reviewed draft and prevents stale saves`, async () => {
    const f = fixture(platform); f.records.set(key(), envelope()); f.records.set(key(Q), 'other project'); f.records.set(key(P, 'local'), 'local'); f.records.set(key(P, 'live', 'other'), 'other owner');
    const s = f.api.createOnboardingDraftSession(f.account()); await s.load();
    const before = [...f.records], review = await f.api.reviewOnboardingDraft(f.account());
    assert.equal(review.hasDraft, true); assert.deepEqual([...f.records], before);
    await review.clear(); assert.equal((await f.readRecord(key())).draft, null);
    assert.equal((await f.readRecord(key())).revision, 2); assert.equal(f.records.get(key(Q)), 'other project');
    await assert.rejects(review.clear()); await assert.rejects(s.save(draft()));
    assert.equal(f.records.get(key(P, 'local')), 'local'); assert.equal(f.records.get(key(P, 'live', 'other')), 'other owner');
  });
  await test('Cancel, account departure and expired review do not remove data', async () => {
    const f = fixture(); f.records.set(key(), envelope()); let current = true;
    const review = await f.api.reviewOnboardingDraft(f.account({ isCurrent: () => current })); current = false;
    await assert.rejects(review.clear()); assert.equal(f.records.get(key()), envelope());
    const ui = uiFixture(f.api, f.account()); await ui.run(false); ui.cancel(); await ui.run(true); assert.equal(f.records.get(key()), envelope());
  });
  await test('Changes since review require a new confirmation', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const review = await f.api.reviewOnboardingDraft(f.account());
    const newer = envelope(2); f.records.set(key(), newer); await assert.rejects(review.clear(), /another window/); assert.equal(f.records.get(key()), newer);
  });
  await test('Empty/tombstone cannot be cleared and legacy is never opened', async () => {
    const f = fixture(), legacy = 'kurdlove.onboardingDraft.' + owner; f.records.set(legacy, 'private older data');
    for (const raw of [null, JSON.stringify({ ...JSON.parse(envelope()), draft: null })]) {
      if (raw) f.records.set(key(), raw);
      const review = await f.api.reviewOnboardingDraft(f.account()); assert.equal(review.hasDraft, false); assert.equal(review.hasLegacyDraft, true); await assert.rejects(review.clear());
    }
    assert.equal(f.calls.some(c => c[0] === 'read' && c[1] === legacy), false); assert.equal(f.records.get(legacy), 'private older data');
  });
  for (const raw of [JSON.stringify({ ...JSON.parse(envelope()), owner: 'other' })]) await test('Explicit review preserves mismatched ownership', async () => {
    const f = fixture(); f.records.set(key(), raw); await assert.rejects(f.api.reviewOnboardingDraft(f.account())); assert.equal(f.records.get(key()), raw);
  });
  await test('Review of a damaged owned draft does not remove or reveal it', async () => {
    const f = fixture(); f.records.set(key(), '{private broken bytes');
    const review = await f.api.reviewOnboardingDraft(f.account()); assert.equal(review.damaged, true);
    assert.equal(f.records.get(key()), '{private broken bytes'); assert.doesNotMatch(JSON.stringify(review), /private broken/);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: deletion capture is inert; accepted deletion removes canonical owned data only`, async () => {
    const f = fixture(platform); f.records.set(key(), '{damaged owned draft'); f.records.set(key(Q), 'foreign'); f.records.set(key(P, 'local'), 'local');
    const before = [...f.records], remove = f.api.captureOnboardingDraftDeletion(owner); assert.deepEqual([...f.records], before); assert.equal(f.calls.length, 0);
    await remove(); assert.equal(f.records.has(key()), false); assert.equal(f.records.get(marker()), deleted);
    assert.equal(f.records.get(key(Q)), 'foreign'); assert.equal(f.records.get(key(P, 'local')), 'local');
    const next = f.runtime(); await assert.rejects(next.createOnboardingDraftSession(f.account()).load()); assert.equal(await next.retryOnboardingDraftDeletions(), true);
  });
  for (const id of ['', null, ' owner ', 'x'.repeat(129), 'owner\n']) await test(`Invalid owner ${String(id).length} cannot touch storage`, async () => {
    const f = fixture(); assert.throws(() => f.api.captureOnboardingDraftDeletion(id)); assert.equal(f.calls.length, 0);
  });
  for (const project of [null, 'not-a-project', 'https://fixture.supabase.co/path']) await test('Invalid project cannot capture deletion', async () => {
    const f = fixture(); assert.throws(() => f.runtime(project).captureOnboardingDraftDeletion(owner)); assert.equal(f.calls.length, 0);
  });
  for (const kind of ['legacy', 'noncanonical', 'malformed']) await test(`Unproven ${kind} data retained with cleanup pending`, async () => {
    const f = fixture(), other = kind === 'legacy' ? 'kurdlove.onboardingDraft.' + owner : kind === 'noncanonical' ? key().replaceAll('%3A', '%3a') : 'kurdlove.onboardingDraft.v2:%invalid';
    f.records.set(key(), envelope()); f.records.set(other, 'keep'); await assert.rejects(f.api.captureOnboardingDraftDeletion(owner)());
    assert.equal(f.records.has(key()), false); assert.equal(f.records.get(other), 'keep'); assert.equal(await f.runtime().retryOnboardingDraftDeletions(), false);
    assert.equal(f.calls.some(c => c[0] === 'read' && c[1] === other), false);
  });
  await test('Foreign markers are not opened; corrupt marker blocks reuse but cannot erase', async () => {
    const f = fixture(); f.records.set(marker(Q), deleted); f.records.set(marker(), '{}'); f.records.set(key(), envelope());
    assert.equal(await f.api.retryOnboardingDraftDeletions(), false); assert.equal(f.records.get(key()), envelope());
    await assert.rejects(f.api.createOnboardingDraftSession(f.account()).load()); assert.equal(f.calls.some(c => c[0] === 'read' && c[1] === marker(Q)), false);
  });
  for (const phase of ['write', 'remove', 'keys']) await test(`Failed ${phase} stays pending and can recover`, async () => {
    const f = fixture(); f.records.set(key(), envelope());
    f.state.hook = async type => { if (type === phase) throw Error('disk'); };
    await assert.rejects(f.api.captureOnboardingDraftDeletion(owner)()); await assert.rejects(f.api.createOnboardingDraftSession(f.account()).load());
    f.state.hook = async () => {}; assert.equal(await (phase === 'write' ? f.api : f.runtime()).retryOnboardingDraftDeletions(), true); assert.equal(f.records.has(key()), false);
  });
  await test('Lost write/delete acknowledgements accepted only after verification', async () => {
    const f = fixture(); f.records.set(key(), envelope()); f.state.hook = async type => { if (['written', 'removed'].includes(type)) throw Error('ack'); };
    await f.api.captureOnboardingDraftDeletion(owner)(); assert.equal(f.records.has(key()), false);
  });
  await test('Silent storage failures cannot report successful deletion', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const remove = f.records.delete.bind(f.records); f.records.delete = () => false;
    await assert.rejects(f.api.captureOnboardingDraftDeletion(owner)()); assert.equal(await f.runtime().retryOnboardingDraftDeletions(), false);
    f.records.delete = remove; assert.equal(await f.runtime().retryOnboardingDraftDeletions(), true);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: in-flight stale writer cannot revive accepted deletion`, async () => {
    const f = fixture(platform), gate = deferred(), entered = deferred(); f.records.set(key(), envelope());
    const s = f.api.createOnboardingDraftSession(f.account()); await s.load();
    f.state.hook = async (type, k) => { if (type === 'write' && k === key()) { entered.resolve(); await gate.promise; } };
    const saving = assert.rejects(s.save(draft())); await entered.promise;
    const remove = f.runtime().captureOnboardingDraftDeletion(owner)(); const settled = remove.catch(() => {}); await tick(); gate.resolve(); await saving; await settled;
    f.state.hook = async () => {}; assert.equal(await f.runtime().retryOnboardingDraftDeletions(), true); assert.equal(f.records.has(key()), false);
  });
  for (const live of [true, false]) await test(`${live ? 'Supabase' : 'API'} only validated deletion receipt runs captured cleanup`, async () => {
    const f = fixture(); f.records.set(key(), envelope());
    const auth = authFixture({ live, userId: owner, onboardingDraft: f.api });
    const rejected = assert.rejects(auth.api.deleteLiveAccount(owner, () => true)); await tick(); auth.response.resolve({ data: { deleted: false } }); await rejected;
    assert.equal(f.records.get(key()), envelope()); assert.equal(f.records.has(marker()), false);
    const ok = authFixture({ live, userId: owner, onboardingDraft: f.api }); const request = ok.api.deleteLiveAccount(owner, () => true); await tick();
    ok.response.resolve(live ? { data: { data: deletionReceipt() }, error: null } : { data: { deleted: true, userId: owner } }); await request;
    assert.equal(f.records.has(key()), false); assert.equal(f.records.get(marker()), deleted);
  });
  await test('Accepted deletion clears original owner after account switch, never replacement owner', async () => {
    const f = fixture(); f.records.set(key(), envelope()); f.records.set(key(P, 'live', 'replacement'), 'keep');
    const auth = authFixture({ userId: owner, onboardingDraft: f.api }); let current = true;
    const request = auth.api.deleteLiveAccount(owner, () => current); await tick(); auth.switchUser('replacement'); current = false;
    auth.response.resolve({ data: { data: deletionReceipt() }, error: null }); assert.equal(await request, false); assert.equal(f.records.has(key()), false); assert.equal(f.records.get(key(P, 'live', 'replacement')), 'keep');
  });
  await test('Cleanup failure does not misreport accepted server deletion; pending status retained', async () => {
    const f = fixture(); f.records.set(key(), envelope()); f.state.hook = async type => { if (type === 'remove') throw Error('disk'); };
    const status = loadSource('rork-2026-main/expo/lib/privacy/localCleanupStatus.ts');
    const auth = authFixture({ userId: owner, onboardingDraft: f.api, cleanupStatus: status }); const request = auth.api.deleteLiveAccount(owner, () => true); await tick();
    auth.response.resolve({ data: { data: deletionReceipt() }, error: null }); await request; assert.equal(status.getLocalCleanupStatus(), 'pending'); assert.ok(auth.calls.some(c => c[0] === 'logout'));
  });
  await test('UI requires review, supports cancel/review/confirm, does not expose draft text', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const ui = uiFixture(f.api, f.account());
    await ui.run(true); assert.equal(f.records.get(key()), envelope()); await ui.run(false); assert.equal(ui.state.review.hasDraft, true); ui.cancel(); assert.equal(ui.state.review, null);
    await ui.run(false); await ui.run(true); assert.equal(ui.state.notice.error, false); assert.equal(JSON.parse(f.records.get(key())).draft, null);
    assert.doesNotMatch(JSON.stringify(ui.state), /Private draft text/);
  });
  await test('UI failure, duplicate tap and expired confirmation are safe', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const ui = uiFixture(f.api, f.account());
    await ui.run(false); const gate = deferred(), entered = deferred();
    f.state.hook = async type => { if (type === 'read') { entered.resolve(); await gate.promise; } };
    const one = ui.run(true); await entered.promise; await ui.run(true); ui.state.current = false; gate.resolve(); await one; assert.equal(f.records.get(key()), envelope());
  });
  await test('UI timeout expires a late read and allows another review', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const gate = deferred(), entered = deferred();
    f.state.hook = async type => { if (type === 'read') { entered.resolve(); await gate.promise; } };
    const ui = uiFixture(f.api, f.account()), request = ui.run(false); await entered.promise; ui.timers[0](); await request;
    assert.equal(ui.state.notice.error, true); assert.equal(ui.state.busy, false); gate.resolve(); await tick(); assert.equal(ui.state.review, null);
    f.state.hook = async () => {}; await ui.run(false); assert.equal(ui.state.review.hasDraft, true);
  });
  await test('Deletion after explicit review prevents a confirmation from recreating even a tombstone', async () => {
    const f = fixture(); f.records.set(key(), envelope()); const review = await f.api.reviewOnboardingDraft(f.account());
    await f.api.captureOnboardingDraftDeletion(owner)(); await assert.rejects(review.clear()); assert.equal(f.records.has(key()), false);
  });
  await test('A stalled draft cleanup cannot block accepted account deletion sign-out', async () => {
    const gate = deferred(), status = loadSource('rork-2026-main/expo/lib/privacy/localCleanupStatus.ts');
    const auth = authFixture({ cleanupStatus: status, setTimeout: fn => setTimeout(fn, 0),
      onboardingDraft: { captureOnboardingDraftDeletion: () => () => gate.promise } });
    const request = auth.api.deleteLiveAccount('fixture-a', () => true); await tick();
    auth.response.resolve({ data: { data: deletionReceipt() }, error: null }); await request;
    assert.ok(auth.calls.some(c => c[0] === 'logout')); assert.equal(status.getLocalCleanupStatus(), 'checking');
    gate.reject(Error('disk')); await tick(); assert.equal(status.getLocalCleanupStatus(), 'pending');
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, key, marker, envelope, owner, P, Q };
