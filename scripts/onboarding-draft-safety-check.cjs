const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const file = 'rork-2026-main/expo/lib/onboarding/onboardingDraft.ts';
const screen = 'rork-2026-main/expo/app/onboarding-profile.tsx';
const project = 'https://fixture.supabase.co', owner = 'fixture-owner', mode = 'live';
const key = (p = project, m = mode, o = owner) => `kurdlove.onboardingDraft.v2:${encodeURIComponent(JSON.stringify([p, m, o]))}`;
const value = () => ({ activeStep: 3, updatedAt: '2026-09-27T12:00:00Z', fields: { bio: 'A local draft.', aboutMe: 'A longer local introduction.', interests: ['Music'], location: 'Oslo, Norway', latitude: 59.91, longitude: 10.75 } });
const envelope = draft => JSON.stringify({ version: 2, project, mode, owner, revision: 1, draft });
const results = [];
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function harness({ records = new Map(), platform = 'web', projectId = project, overrides = {}, locks, timers } = {}) {
  const held = new Set();
  const storage = { async getItem(key) { return records.get(key) ?? null; }, async getAllKeys() { return [...records.keys()]; },
    async setItem(key, raw) { records.set(key, raw); }, ...overrides };
  const protection = draftEncryptionFixture(storage, platform);
  const api = loadSource(file, { imports: {
    './draftEncryption': protection.api,
    'expo-crypto': require('node:crypto'),
    '@react-native-async-storage/async-storage': { default: storage }, 'react-native': { Platform: { OS: platform } },
    '@/lib/messages/chatDraftProject': { getChatDraftProject: () => projectId, isChatDraftProject: value => typeof value === 'string' && /^https:\/\/[a-z.]+$/.test(value) },
  }, globals: { setTimeout: timers ? fn => { timers.push(fn); return timers.length; } : setTimeout, clearTimeout: timers ? () => {} : clearTimeout,
    navigator: { locks: locks === undefined ? { async request(name, _, run) {
      if (held.has(name)) return run(null); held.add(name); try { return await run({ name }); } finally { held.delete(name); }
    } } : locks } } });
  return { records, readRecord: protection.readRecord, create: (overrides = {}) => api.createOnboardingDraftSession({ userId: owner, mode, isCurrent: () => true, ...overrides }) };
}
const source = ts.createSourceFile(screen, fs.readFileSync(path.resolve(__dirname, '..', screen), 'utf8'), ts.ScriptTarget.Latest, true);
function effectContaining(name, globals) {
  const matches = [];
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect' && node.arguments[0]?.getText(source).includes(name)) matches.push(node.arguments[0]);
    ts.forEachChild(node, visit);
  }
  visit(source); assert.equal(matches.length, 1);
  return evaluate('module.exports = ' + matches[0].getText(source), screen, { globals });
}
function callback(name, globals) {
  const { node, source } = variableInitializer(screen, name);
  return evaluate('module.exports = ' + node.getText(source), screen, { globals: { useCallback: fn => fn, ...globals } });
}
function screenHarness(overrides = {}) {
  const calls = [], timers = [], profile = { id: owner, name: 'Server name', birthDate: '1990-01-01', gender: 'female', location: 'Oslo, Norway', latitude: 59.91, longitude: 10.75,
    photos: ['server-photo'], interests: [], kurdishCulture: {}, dating: {} };
  const setters = [...source.text.matchAll(/\b(set\w+)\(/g)].map(m => m[1]).filter(n => n !== 'setTimeout');
  const globals = {
    ...Object.fromEntries(setters.map(name => [name, value => calls.push([name, value])])), profile,
    account: { isCurrent: () => true }, restoredDraftUserRef: { current: null }, draftStorageAvailable: { current: true },
    draftSnapshot: { current: 'previous' }, draftWritesPending: { current: 0 }, profileSaved: { current: false }, savePending: { current: false },
    hasRestoredDraft: true, isSaving: false, activeStep: 3, draftFields: value().fields,
    setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout: () => {},
    firstIncompleteStep: () => 0, birthDateFromAge: () => '', joinList: v => (v ?? []).join(', '),
    draftString: (fields, key, fallback) => fields[key] ?? fallback,
    draftList: (fields, key, fallback) => fields[key] ?? fallback,
    draftOption: (fields, key, fallback, options) => options.includes(fields[key]) ? fields[key] : fallback,
    TONGUE_OPTIONS: [], LOOKING_FOR_OPTIONS: [], RELATIONSHIP_OPTIONS: [], CHILDREN_OPTIONS: [],
    draftSession: { load: async () => ({ draft: value(), hasLegacyDraft: false }), save: async draft => calls.push(['save', draft]) },
    ...overrides,
  };
  return { calls, timers, globals, load: () => effectContaining('draftSession.load', globals)(), save: () => effectContaining('draftSession.save', globals)() };
}
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: scoped roundtrip excludes identity and temporary media`, async () => {
    const h = harness({ platform }), s = h.create(); await s.load();
    await s.save({ ...value(), fields: { ...value().fields, name: 'not-persisted', gender: 'male', birthDate: '2000-01-01', photos: 'blob:private', password: 'not-persisted' } });
    const raw = h.records.get(key()); assert.doesNotMatch(raw, /not-persisted|gender|birthDate|photos|password/);
    assert.deepEqual(JSON.parse(JSON.stringify((await h.create().load()).draft)), value());
    await s.retire(); await s.save(value()); assert.equal((await h.readRecord(key())).draft, null);
  });
  await test('Account, environment and project isolation; legacy is preserved without reading', async () => {
    const legacy = `kurdlove.onboardingDraft.${owner}`, records = new Map([[legacy, 'old private data']]);
    const h = harness({ records, overrides: { async getItem(k) { assert.notEqual(k, legacy); return records.get(k) ?? null; } } });
    const a = h.create(); assert.equal((await a.load()).hasLegacyDraft, true); await a.save(value()); const original = records.get(key());
    for (const s of [h.create({ userId: 'other' }), h.create({ mode: 'local' }), harness({ records, projectId: 'https://other.supabase.co' }).create()]) {
      assert.equal((await s.load()).draft, null); await s.save(value()); await s.retire();
    }
    assert.equal(records.get(key()), original); assert.equal(records.get(legacy), 'old private data');
  });
  const bad = ['', '{bad', 'null', '[]', '{}', 'x'.repeat(65537), envelope({ ...value(), activeStep: 9 }), envelope({ ...value(), activeStep: 1.5 }),
    envelope({ ...value(), updatedAt: 'invalid' }), envelope({ ...value(), fields: [] }),
    ...[{ gender: 'male' }, { photos: 'file:///private' }, { bio: 'x'.repeat(181) }, { interests: [2] }, { latitude: 91, longitude: 20 }, { latitude: 10 }, { bio: {} }].map(fields => envelope({ ...value(), fields })),
    envelope(value()).replace('"revision":1', '"revision":0'), envelope(value()).replace(project, 'other'), envelope(value()).replace('"owner":"fixture-owner"', '"owner":"other"'), envelope(value()).replace('"mode":"live"', '"mode":"local"')];
  for (const [i, raw] of bad.entries()) await test(`Invalid or foreign draft ${i + 1} cannot be overwritten`, async () => {
    const h = harness({ records: new Map([[key(), raw]]) }), s = h.create();
    await assert.rejects(s.load()); await assert.rejects(s.save(value())); await assert.rejects(s.retire()); assert.equal(h.records.get(key()), raw);
  });
  await test('Cross-window compare-and-set and tombstone stop stale resurrection', async () => {
    const h = harness(), a = h.create(), b = h.create(); await a.load(); await b.load();
    await a.save(value()); await a.retire(); const raw = h.records.get(key());
    await assert.rejects(b.save(value()), /another window/); await assert.rejects(b.retire()); assert.equal(h.records.get(key()), raw);
  });
  await test('Pending saves finish before cleanup; queued and late saves cannot resurrect', async () => {
    const gate = deferred(), started = deferred(), records = new Map(); let count = 0;
    const h = harness({ records, overrides: { async setItem(k, raw) { if (++count === 1) { started.resolve(); await gate.promise; } records.set(k, raw); } } });
    const s = h.create(); await s.load(); const first = s.save(value()); await started.promise;
    const queued = s.save(value()), retiring = s.retire(); gate.resolve(); await Promise.all([first, queued, retiring]);
    await s.save(value()); assert.equal(count, 2); assert.equal(JSON.parse(records.get(key())).draft, null);
  });
  for (const phase of ['load', 'save', 'retire']) await test(`Account switch during ${phase} stops subsequent storage writes`, async () => {
    let current = true, hold = false; const gate = deferred(), records = new Map();
    const h = harness({ records, overrides: { async getItem(k) { if (hold) await gate.promise; return records.get(k) ?? null; } } });
    const s = h.create({ isCurrent: () => current });
    if (phase !== 'load') { await s.load(); await s.save(value()); }
    const before = records.get(key()); hold = true;
    const operation = phase === 'load' ? s.load() : phase === 'save' ? s.save(value()) : s.retire();
    const rejected = assert.rejects(operation); await flush(); current = false; gate.resolve(); await rejected;
    assert.equal(records.get(key()), before);
  });
  await test('Lost acknowledgement is accepted only if intended value is present', async () => {
    const records = new Map(), h = harness({ records, overrides: { async setItem(k, raw) { records.set(k, raw); throw Error('Ack'); } } });
    const s = h.create(); await s.load(); await s.save(value()); await s.retire(); assert.equal(JSON.parse(records.get(key())).draft, null);
  });
  await test('Quota failure preserves old data and freezes later writes', async () => {
    const raw = envelope(value()), h = harness({ records: new Map([[key(), raw]]), overrides: { async setItem() { throw Error('Quota'); } } });
    const s = h.create(); await s.load(); await assert.rejects(s.save(value()), /Quota/); await assert.rejects(s.save(value()), /unavailable/); assert.equal(h.records.get(key()), raw);
  });
  await test('Caller mutations cannot alter queued data', async () => {
    const h = harness(), s = h.create(); await s.load(); const v = value(), saving = s.save(v); v.fields.bio = 'changed'; v.fields.interests.push('changed'); await saving;
    assert.deepEqual(JSON.parse(h.records.get(key())).draft, value());
  });
  await test('Missing scope and unavailable web locking fail closed', async () => {
    for (const options of [{ projectId: null }, { locks: null }, { locks: { request: async (_, __, fn) => fn(null) } }]) {
      const h = harness(options); await assert.rejects(h.create().load()); assert.equal(h.records.size, 0);
    }
    for (const account of [{ userId: '' }, { mode: 'unknown' }, { isCurrent: () => false }]) await assert.rejects(harness().create(account).load());
  });
  await test('Cleanup deadline prevents a delayed operation from later clearing data', async () => {
    const gate = deferred(), timers = [], records = new Map(); let hold = false;
    const h = harness({ records, timers, overrides: { async getItem(k) { if (hold) await gate.promise; return records.get(k) ?? null; } } });
    const s = h.create(); await s.load(); await s.save(value()); const raw = records.get(key()); hold = true;
    const rejected = assert.rejects(s.retire(), /timed out/); await flush(); timers[0](); await rejected; hold = false; gate.resolve(); await flush(); assert.equal(records.get(key()), raw);
  });
  await test('Restoration uses server identity and photos, and never mixes old city coordinates', async () => {
    const h = screenHarness({ draftSession: { load: async () => ({ draft: { ...value(), fields: { gender: 'male', birthDate: '2000-01-01', photos: 'blob:bad', location: 'Berlin, Germany' } }, hasLegacyDraft: true }) } });
    h.load(); await flush();
    for (const [name, value] of [['setName', 'Server name'], ['setGender', 'female'], ['setBirthDate', '1990-01-01'], ['setPhotos', 'server-photo'], ['setLatitude', undefined], ['setLongitude', undefined], ['setHasRestoredDraft', true], ['setHasLegacyDraft', true]]) assert.ok(h.calls.some(c => c[0] === name && c[1] === value), name);
  });
  for (const phase of ['timeout', 'unmount', 'account']) await test(`Late hydration after ${phase} cannot replace entered form data`, async () => {
    const gate = deferred(); let current = true;
    const h = screenHarness({ account: { isCurrent: () => current }, draftSession: { load: () => gate.promise } });
    const cleanup = h.load();
    if (phase === 'timeout') h.timers[0](); else if (phase === 'unmount') cleanup(); else current = false;
    const before = h.calls.length; gate.resolve({ draft: value(), hasLegacyDraft: false }); await flush(); assert.equal(h.calls.length, before);
    if (phase === 'timeout') { assert.equal(h.globals.draftStorageAvailable.current, false); assert.ok(h.calls.some(c => c[0] === 'setHasRestoredDraft' && c[1])); }
  });
  await test('Read/write failures warn and disable autosave without erasing form contents', async () => {
    for (const op of ['load', 'save']) {
      const h = screenHarness({ draftSession: { [op]: async () => { throw Error('Storage'); } } });
      if (op === 'load') h.load(); else { h.save(); h.timers[0](); } await flush();
      assert.equal(h.globals.draftStorageAvailable.current, false); assert.ok(h.calls.some(c => c[0] === 'setDraftWarning'));
      const count = h.timers.length; h.save(); assert.equal(h.timers.length, count);
    }
  });
  await test('Unedited hydration does not write; returning to baseline while a write is pending does', async () => {
    const h = screenHarness({ draftSnapshot: { current: null } }); h.save(); assert.equal(h.timers.length, 0); h.save(); assert.equal(h.timers.length, 0);
    h.globals.draftWritesPending.current = 1; h.save(); assert.equal(h.timers.length, 1);
  });
  await test('Scheduled autosave stops immediately after profile submission or account departure', async () => {
    for (const guard of ['account', 'save', 'saved']) {
      let current = true; const h = screenHarness({ account: { isCurrent: () => current } }); h.save();
      if (guard === 'account') current = false; else if (guard === 'save') h.globals.savePending.current = true; else h.globals.profileSaved.current = true;
      h.timers[0](); await flush(); assert.equal(h.calls.some(c => c[0] === 'save'), false);
    }
  });
  await test('Successful profile save remains successful when local cleanup or refresh fails', async () => {
    for (const fail of [false, true]) {
      const calls = [], statuses = [], steps = [], retryPhotos = [], saved = { current: false };
      const photoRetryState = { ownerId: owner, uploads: new Map() };
      const save = callback('saveProfile', { ...require('./lib/picked-image-owner-fixture.cjs').imageOwner(), canSave: true, isSaving: false, savePending: { current: false }, pickerPending: { current: false }, profileSaved: saved,
        account: { isCurrent: () => true }, authUserId: owner, profile: { id: owner }, photoList: ['photo'], setIsSaving: () => {}, setStatus: s => statuses.push(s),
        photoRetryState, joinList: items => items.join(', '), setPhotos: value => retryPhotos.push(value), setActiveStep: value => steps.push(value),
        profilePhotoUploadMessage: error => error.message,
        makePayload: () => ({}), isSupabaseAuthEnabled: () => true, replaceSupabaseProfilePhotos: async (id, photos, progress, retry, state) => {
          assert.equal(id, owner); assert.deepEqual(photos, ['photo']); assert.strictEqual(state, photoRetryState);
          calls.push('photos'); progress(1, 1); retry(['uploaded']); return ['uploaded'];
        },
        updateLiveCurrentUserProfile: async (payload, id, isCurrent) => {
          assert.equal(id, owner); assert.equal(isCurrent(), true);
          assert.deepEqual(Array.from(payload.photos), ['uploaded']); assert.equal(payload.avatar, 'uploaded');
          calls.push('profile'); return { id: owner };
        }, draftStorageAvailable: { current: true },
        draftSession: { retire: async () => { calls.push('retire'); if (fail) throw Error('Cleanup'); } },
        queryClient: { setQueryData: () => calls.push('cache'), invalidateQueries: async () => { throw Error('Offline refresh'); } }, queryKeys: { profiles: {} },
        router: { replace: () => calls.push('navigate') }, showAppAlert: () => calls.push('warning') });
      await save(); await save(); await flush(); assert.equal(saved.current, true);
      assert.deepEqual(calls, ['photos', 'profile', 'retire', 'cache', 'navigate', ...(fail ? ['warning'] : [])]);
      assert.deepEqual(statuses, [null, 'Uploaded 1/1 profile photos.']);
      assert.deepEqual(retryPhotos, ['uploaded']); assert.deepEqual(steps, []);
    }
  });
  for (const type of ['automatic', 'manual']) await test(`Late ${type} city response cannot overwrite a newer request`, async () => {
    const gate = deferred(), calls = [], request = { current: 0 };
    const globals = { account: { isCurrent: () => true }, isLocating: false, isSaving: false, isResolvingManualLocation: false, locationBusyRef: { current: false }, locationRequestIdRef: request, manualLocation: 'Oslo, Norway',
      ...Object.fromEntries(['setIsLocating', 'setShowLocationFallback', 'setLocationStatus', 'setLatitude', 'setLongitude', 'setLocation', 'setManualLocation', 'setIsResolvingManualLocation'].map(n => [n, v => calls.push([n, v])])),
      locatePhone: async () => ({ latitude: 59, longitude: 10 }),
      Platform: { OS: 'ios' }, resolveCityCountry: () => gate.promise, resolveManualCityCountry: () => gate.promise, formatCityCountry: () => 'Old, City' };
    const fn = callback(type === 'automatic' ? 'detectCurrentLocation' : 'findManualLocation', globals);
    const operation = fn(); await flush(); request.current++; const before = calls.length; gate.resolve({ city: 'Old', country: 'City' }); await operation; assert.equal(calls.length, before);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
