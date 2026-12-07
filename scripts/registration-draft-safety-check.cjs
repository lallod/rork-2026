const assert = require('node:assert/strict');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const file = 'rork-2026-main/expo/lib/onboarding/registrationDraft.ts';
const legacyKey = 'kurdlove.authRegistrationDraft';
const project = 'https://fixture.supabase.co';
const key = value => `kurdlove.authRegistrationDraft.v2:${encodeURIComponent(value)}`;
const value = () => ({ mode: 'register', displayName: 'Fixture', gender: 'female', birthDate: '1995-01-01',
  email: 'fixture@example.invalid', acceptedLegalPolicies: false, acceptedSensitiveData: false,
  acceptedPolicyVersion: '2026-08-02', pendingEmailConfirmation: false, pendingEmailAddress: '', updatedAt: '2026-09-27T12:00:00Z' });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function harness({ records = new Map(), platform = 'web', projectId = project, overrides = {}, locks, timers, crypto = require('node:crypto'), secrets = new Map() } = {}) {
  const held = new Set();
  const storage = {
    async getItem(key) { return records.get(key) ?? null; },
    async getAllKeys() { return [...records.keys()]; },
    async setItem(key, raw) { records.set(key, raw); },
    ...overrides,
  };
  const protection = draftEncryptionFixture(storage, platform, secrets);
  const api = loadSource(file, { imports: {
    './draftEncryption': protection.api,
    '@react-native-async-storage/async-storage': { default: storage },
    'react-native': { Platform: { OS: platform } },
    'expo-crypto': crypto,
    '@/lib/messages/chatDraftProject': { getChatDraftProject: () => projectId },
  }, globals: { setTimeout: timers ? callback => { timers.push(callback); return timers.length; } : setTimeout, clearTimeout: timers ? () => {} : clearTimeout,
    navigator: { locks: locks === undefined ? { async request(name, _, run) {
      if (held.has(name)) return run(null);
      held.add(name); try { return await run({ name }); } finally { held.delete(name); }
    } } : locks },
  } });
  return { records, storage, protection, readRecord: protection.readRecord, create: api.createAuthRegistrationDraftSession, review: api.reviewRegistrationDraft };
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: allowlisted roundtrip and PII-free retirement`, async () => {
    const h = harness({ platform }); const s = h.create();
    assert.equal((await s.load()).draft, null);
    await s.save({ ...value(), password: 'DO-NOT-SAVE', token: 'DO-NOT-SAVE', photoUris: ['private-photo'] });
    assert.doesNotMatch(h.records.get(key(project)), /DO-NOT-SAVE|photoUris/);
    assert.deepEqual(JSON.parse(JSON.stringify((await h.create().load()).draft)), value());
    await s.retire();
    const stored = await h.readRecord(key(project));
    assert.equal(stored.draft, null); assert.equal(stored.revision, 2);
    const retired = h.records.get(key(project));
    await s.save(value()); assert.equal(h.records.get(key(project)), retired);
  });
  await test('Projects never load or erase one another or unscoped legacy data', async () => {
    const records = new Map([[legacyKey, '{"email":"old@example.invalid","acceptedLegalPolicies":true}']]);
    const h = harness({ records }); const s = h.create();
    const loaded = await s.load(); assert.equal(loaded.draft, null); assert.equal(loaded.hasLegacyDraft, true);
    await s.save(value()); const original = records.get(key(project));
    const other = harness({ records, projectId: 'https://other.supabase.co' }).create();
    assert.equal((await other.load()).draft, null); await other.save({ ...value(), displayName: 'Other' }); await other.retire();
    assert.equal(records.get(key(project)), original); assert.ok(records.has(legacyKey));
  });
  const envelope = draft => JSON.stringify({ version: 2, project, revision: 1, draft });
  for (const raw of ['', '{broken', 'null', '[]', '{}', envelope({ ...value(), password: 'secret' }),
    envelope({ ...value(), acceptedLegalPolicies: 'true' }), envelope({ ...value(), email: ['wrong'] }),
    envelope({ ...value(), gender: 'invalid' }), envelope({ ...value(), updatedAt: 'bad' }),
    envelope(value()).replace(project, 'https://other.supabase.co'), envelope(value()).replace('"revision":1', '"revision":0'), 'x'.repeat(8193)]) {
    await test(`Malformed or foreign draft is preserved (${results.length})`, async () => {
      const h = harness({ records: new Map([[key(project), raw]]) }); const s = h.create();
      await assert.rejects(s.load()); await assert.rejects(s.save(value())); await assert.rejects(s.retire());
      assert.equal(h.records.get(key(project)), raw);
    });
  }
  await test('Two sessions cannot silently overwrite one another', async () => {
    const h = harness(); const a = h.create(), b = h.create(); await a.load(); await b.load();
    await a.save(value()); const original = h.records.get(key(project));
    await assert.rejects(b.save({ ...value(), displayName: 'Stale' }), /another window/);
    await assert.rejects(b.retire()); assert.equal(h.records.get(key(project)), original);
  });
  await test('A previously empty stale tab cannot resurrect a retired draft', async () => {
    const h = harness(); const a = h.create(), stale = h.create(); await a.load(); await stale.load();
    await a.save(value()); await a.retire();
    await assert.rejects(stale.save(value()), /another window/);
    assert.equal(JSON.parse(h.records.get(key(project))).draft, null);
  });
  await test('Pending writes finish before cleanup and queued late writes are ignored', async () => {
    let release, started;
    const gate = new Promise(resolve => { release = resolve; });
    const writing = new Promise(resolve => { started = resolve; });
    const records = new Map(); let calls = 0;
    const h = harness({ records, overrides: { async setItem(key, raw) {
      if (++calls === 1) { started(); await gate; } records.set(key, raw);
    } } }); const s = h.create(); await s.load();
    const save = s.save(value()); await writing;
    const queued = s.save({ ...value(), displayName: 'Later' }); const retire = s.retire();
    release(); await Promise.all([save, queued, retire]);
    assert.equal(JSON.parse(records.get(key(project))).draft, null); assert.equal(calls, 2);
  });
  await test('Lost write acknowledgement is accepted only for the exact intended value', async () => {
    const records = new Map(); const h = harness({ records, overrides: { async setItem(key, raw) { records.set(key, raw); throw Error('Ack lost'); } } });
    const s = h.create(); await s.load(); await s.save(value()); await s.retire();
    assert.equal(JSON.parse(records.get(key(project))).draft, null);
  });
  await test('Quota errors freeze the session without replacing persisted data', async () => {
    const records = new Map([[key(project), envelope(value())]]);
    const h = harness({ records, overrides: { async setItem() { throw Error('Quota'); } } });
    const s = h.create(); await s.load(); await assert.rejects(s.save(value()), /Quota/);
    await assert.rejects(s.save(value()), /unavailable/); assert.equal(records.get(key(project)), envelope(value()));
  });
  await test('Missing project, unavailable web locks and occupied lock fail closed', async () => {
    for (const options of [{ projectId: null }, { locks: null }, { locks: { request: async (_, __, run) => run(null) } }]) {
      const h = harness(options); const s = h.create(); await assert.rejects(s.load());
      await assert.rejects(s.save(value())); assert.equal(h.records.size, 0);
    }
  });
  await test('Caller mutation after save cannot change the queued snapshot', async () => {
    const h = harness(); const s = h.create(); await s.load(); const draft = value();
    const saved = s.save(draft); draft.displayName = 'Changed'; await saved;
    assert.equal(JSON.parse(h.records.get(key(project))).draft.displayName, 'Fixture');
  });
  await test('Timed out cleanup cannot later mutate storage', async () => {
    let release; let hold = false; const timers = [], records = new Map();
    const h = harness({ records, timers, overrides: { async getItem(key) { if (hold) await new Promise(done => { release = done; }); return records.get(key) ?? null; } } });
    const s = h.create(); await s.load(); await s.save(value()); const original = records.get(key(project));
    hold = true; const retirement = s.retire(); const rejected = assert.rejects(retirement, /timed out/);
    await flush(); timers[0](); await rejected; hold = false; release(); await flush();
    assert.equal(records.get(key(project)), original);
  });
  await test('Cleanup failure does not turn successful sign-in into an auth failure', async () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/auth.tsx', 'finishLiveAuthSession');
    for (const fails of [false, true]) {
      const calls = []; const account = { accessToken: 'fixture', assertCurrent: () => {}, isCurrent: () => true, dispose: () => calls.push('dispose') };
      const finish = evaluate('module.exports = ' + node.getText(source), 'auth.tsx', { globals: {
        useCallback: callback => callback, draftEdited: { current: false }, draftStorageAvailable: { current: true },
        isSupabaseAuthEnabled: () => true, captureSupabaseAccount: async () => account,
        draftSession: { retire: async guard => { assert.ok(guard()); calls.push('retire'); if (fails) throw Error('Storage'); } },
        activateLiveSession: () => calls.push('activate'), queryClient: {}, router: { replace: route => calls.push(route) },
        setTimeout: callback => callback(), showAppAlert: () => calls.push('warning'),
      } });
      await finish({ token: 'fixture', user: { id: 'fixture', role: 'user', onboardingComplete: true } });
      assert.deepEqual(calls, ['retire', 'activate', '/', ...(fails ? ['warning'] : []), 'dispose']);
    }
  });
  await test('An expired account guard cannot clear registration data', async () => {
    const h = harness(); const s = h.create(); await s.load(); await s.save(value());
    const original = h.records.get(key(project));
    await assert.rejects(s.retire(() => false), /session expired/);
    assert.equal(h.records.get(key(project)), original);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { harness, key, project, legacyKey, value, flush };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
