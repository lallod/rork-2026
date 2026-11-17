const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fixture, profile, CURRENT } = require('./local-profile-encryption-check.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { variableInitializer, evaluate, loadSource } = require('./lib/isolated-source-test.cjs');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const results = [];

async function appFixture(platform, queryClient) {
  const f = fixture(platform), original = profile({ bio: 'Original bio', location: 'Original city', avatar: '', photos: [] });
  await f.api.saveLocalCurrentUser(original);
  const state = { cache: original, override: null, current: true, resets: 0, recoveries: [], writes: [] };
  if (queryClient) {
    queryClient.setQueryData(['local-current'], original);
    Object.defineProperty(state, 'cache', { get: () => queryClient.getQueryData(['local-current']),
      set: value => queryClient.setQueryData(['local-current'], value) });
  }
  const { node, source } = variableInitializer('rork-2026-main/expo/contexts/AppDataContext.tsx', 'updateCurrentUser');
  const update = evaluate(`module.exports = ${node.arguments[0].getText(source)}`, 'profile-commit-callback.ts', { globals: {
    account: { isCurrent: () => state.current }, usingLiveData: false, dataSourceMode: 'local',
    localCurrentUserQueryKey: ['local-current'], currentUserOverrideForMode: null,
    localCurrentUser: original, liveCurrentUser: undefined, authUserId: null,
    mutationRevision: { current: 0 }, isSameLiveUserId: (a, b) => a === b,
    queryClient: { getQueryData: () => state.cache, setQueryData: (_key, value) => { state.cache = value; },
      resetQueries: async options => {
        assert.equal(options.exact, true); assert.equal(options.queryKey[0], 'local-current'); state.resets++;
        if (queryClient) await queryClient.resetQueries(options);
        else state.cache = undefined;
      } },
    setCurrentUserOverride: value => { state.override = value; },
    saveLocalCurrentUser: (...args) => { const pending = f.api.saveLocalCurrentUser(...args); state.writes.push(pending); return pending; },
    fetchLocalCurrentUser: (...args) => { const pending = f.api.fetchLocalCurrentUser(...args); state.recoveries.push(pending); return pending; },
  } });
  const settle = async () => {
    await Promise.allSettled(state.writes); await tick();
    await Promise.allSettled(state.recoveries); await tick();
  };
  return { f, original, state, update, settle };
}

async function nativeFixture(platform) {
  const covers = await coverFixture(platform), dispatched = deferred();
  const state = { observe: false, current: true, beforeDispatch: async () => {} };
  const coverStorage = { createLocalEventCoverStorage(storage) {
    const native = covers.files.storage.createLocalEventCoverStorage(storage), write = native.setItemWithCoverSource;
    native.setItemWithCoverSource = async (...args) => {
      if (state.observe) await state.beforeDispatch();
      const pending = write(...args); if (state.observe) dispatched.resolve(); return pending;
    };
    return native;
  } };
  const protection = draftEncryptionFixture(covers.storage, platform, new Map(), { coverStorage });
  const f = fixture(platform, { ...covers, protection });
  const block = async () => {
    const entered = deferred(), release = deferred(); let pending;
    // Hold the actual lock after candidate authentication, immediately before native dispatch.
    state.beforeDispatch = async () => {
      pending = covers.files.ownership.withLocalEventCoverAccess(async () => { entered.resolve(); await release.promise; });
      await entered.promise;
    };
    return async () => { release.resolve(); await pending; };
  };
  return { ...covers, f, protection, state, dispatched, block };
}

async function test(name, run) {
  let timer;
  try {
    await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 8000); })]);
    results.push({ name, status: 'PASS' });
  } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}

async function main() {
  for (const platform of ['ios', 'android', 'web']) {
    for (const fail of [false, true]) await test(`${platform}: overlapping local edits; second save ${fail ? 'fails and reloads disk' : 'succeeds with both edits'}`, async () => {
      const a = await appFixture(platform), entered = deferred(), release = deferred(); let paused = false;
      a.f.state.hook = async phase => {
        if (phase === 'get' && !paused) { paused = true; entered.resolve(); await release.promise; }
        if (phase === 'set' && fail) throw Error('Disk unavailable');
      };
      a.update({ bio: 'First edit' }); await entered.promise;
      a.update({ location: 'Second city' }); release.resolve(); await a.settle();
      const disk = await a.f.protection.readRecord(CURRENT);
      assert.equal(a.state.cache.bio, disk.bio); assert.equal(a.state.cache.location, disk.location);
      assert.equal(a.state.override.user.bio, fail ? a.original.bio : 'First edit');
      assert.equal(a.state.cache.location, fail ? a.original.location : 'Second city');
    });
    await test(`${platform}: lost write acknowledgement recovers persisted authority without a blind retry`, async () => {
      const a = await appFixture(platform);
      a.f.state.hook = async phase => { if (phase === 'ack') throw Error('Lost acknowledgement'); };
      const initialWrites = a.f.calls.filter(row => row[0] === 'set').length;
      a.update({ bio: 'Actually persisted' }); await a.settle();
      assert.equal(a.state.cache.bio, (await a.f.protection.readRecord(CURRENT)).bio);
      assert.equal(a.state.cache.bio, 'Actually persisted');
      assert.equal(a.f.calls.filter(row => row[0] === 'set').length, initialWrites + 1);
    });
    await test(`${platform}: unreadable recovery clears optimistic state and resets only the local query`, async () => {
      const a = await appFixture(platform); let failed = false;
      a.f.state.hook = async phase => {
        if (phase === 'set') { failed = true; throw Error('Disk unavailable'); }
        if (phase === 'get' && failed) throw Error('Read unavailable');
      };
      a.update({ bio: 'Never saved' }); await a.settle();
      assert.equal(a.state.resets, 1); assert.equal(a.state.override, null); assert.equal(a.state.cache, undefined);
    });
    for (const departure of ['account', 'newer-edit']) await test(`${platform}: delayed recovery cannot overwrite ${departure}`, async () => {
      const a = await appFixture(platform), entered = deferred(), release = deferred(); let failed = false, paused = false;
      a.f.state.hook = async phase => {
        if (phase === 'set' && !failed) { failed = true; throw Error('Disk unavailable'); }
        if (phase === 'get' && failed && !paused) { paused = true; entered.resolve(); await release.promise; }
      };
      a.update({ bio: 'Failed edit' });
      await Promise.allSettled(a.state.writes); await tick();
      assert.equal(a.state.recoveries.length, 1, 'Failed local saves must reload persisted data');
      await entered.promise;
      if (departure === 'account') { a.state.current = false; a.state.cache = profile({ id: 'other', bio: 'Other account' }); }
      else a.update({ bio: 'Newer edit' });
      release.resolve(); await a.settle();
      assert.equal(a.state.cache.bio, departure === 'account' ? 'Other account' : 'Newer edit');
      assert.equal(a.state.resets, 0);
    });
    await test(`${platform}: recovery never adopts a different stored local identity`, async () => {
      const a = await appFixture(platform);
      a.f.state.hook = async phase => { if (phase === 'set') {
        a.f.memory.set(CURRENT, JSON.stringify(profile({ id: 'other' }))); throw Error('Changed owner');
      } };
      a.update({ bio: 'Failed edit' }); await a.settle();
      assert.equal(a.state.resets, 1); assert.equal(a.state.override, null); assert.equal(a.state.cache, undefined);
    });
  }
  for (const platform of ['ios', 'android']) {
    for (const mode of ['write', 'migration']) await test(`${platform}: canceled ${mode} waiting for native lock leaves bytes and cover claims unchanged`, async () => {
      const n = await nativeFixture(platform), p = profile({ bio: 'Original', avatar: '', photos: [] });
      if (mode === 'write') await n.f.api.saveLocalCurrentUser(p);
      else n.memory.set(CURRENT, JSON.stringify(p));
      const original = n.memory.get(CURRENT), release = await n.block();
      n.state.observe = true;
      const operation = mode === 'write'
        ? n.f.api.saveLocalCurrentUser(profile({ bio: 'Canceled', avatar: n.uri, photos: [n.uri] }), () => n.state.current)
        : n.f.api.fetchLocalCurrentUser(() => n.state.current);
      const result = assert.rejects(operation, /Could not load profile/);
      await n.dispatched.promise; n.state.current = false; await release(); await result;
      assert.equal(n.memory.get(CURRENT), original);
      await n.lease.release(); assert.equal((await n.collect()).removed, 1);
    });
    await test(`${platform}: changed snapshot while waiting for native lock is preserved`, async () => {
      const n = await nativeFixture(platform), original = '{}', replacement = '{"replacement":true}', key = 'snapshot-review';
      n.memory.set(key, original); const release = await n.block(); n.state.observe = true;
      const result = assert.rejects(n.protection.api.writeDraftRecord(key, original, '{"next":true}', 10000, () => {}));
      await n.dispatched.promise; n.memory.set(key, replacement); await release(); await result;
      assert.equal(n.memory.get(key), replacement);
    });
    await test(`${platform}: successful queued write retains actual managed cover`, async () => {
      const n = await nativeFixture(platform), release = await n.block(); n.state.observe = true;
      const pending = n.f.api.saveLocalCurrentUser(profile({ avatar: n.uri, photos: [n.uri] }), () => n.state.current);
      await n.dispatched.promise; await release(); await pending; await n.lease.release();
      assert.equal((await n.collect()).removed, 0);
      assert.equal((await n.protection.readRecord(CURRENT)).avatar, n.uri);
    });
  }
  await test('web: guard refusal inside cover writer is not reconciled as a successful equal-value write', async () => {
    const memory = new Map([['key', '{}']]); let checks = 0, writes = 0;
    const storage = { getItem: async key => memory.get(key) ?? null, removeItem: async key => { memory.delete(key); },
      setItem: async (key, value) => { writes++; memory.set(key, value); } };
    const f = draftEncryptionFixture(storage, 'web');
    await assert.rejects(f.api.writeDraftRecord('key', '{}', '{}', 1000, () => { if (++checks === 2) throw Error('Canceled'); }), /Canceled/);
    assert.equal(writes, 0); assert.equal(memory.get('key'), '{}');
  });
  await test('web: ordinary cover storage calls retain their existing signatures', async () => {
    const memory = new Map(), storage = { getItem: async key => memory.get(key) ?? null,
      setItem: async (key, value) => { memory.set(key, value); }, removeItem: async key => { memory.delete(key); } };
    const api = loadSource('rork-2026-main/expo/lib/events/localEventCoverStorage.ts').createLocalEventCoverStorage(storage);
    await api.setItemWithCoverSource('source', 'value', '{}');
    await api.setItemWithCoverReferences('refs', 'another', []);
    assert.equal(memory.get('source'), 'value'); assert.equal(memory.get('refs'), 'another');
  });
  await test('actual QueryClient: failed recovery clears optimistic data, refetches and preserves other queries', async () => {
    const { QueryClient, QueryObserver } = require('../rork-2026-main/expo/node_modules/@tanstack/react-query');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    const a = await appFixture('ios', client);
    client.setQueryData(['unrelated'], 'keep');
    const observer = new QueryObserver(client, { queryKey: ['local-current'], staleTime: Infinity,
      queryFn: () => a.f.api.fetchLocalCurrentUser(() => a.state.current) });
    const unsubscribe = observer.subscribe(() => {});
    try {
      let failed = false;
      a.f.state.hook = async phase => {
        if (phase === 'set') { failed = true; throw Error('Write unavailable'); }
        if (phase === 'get' && failed) throw Error('Read unavailable');
      };
      a.update({ bio: 'Never saved' }); await a.settle();
      for (let attempts = 0; client.getQueryState(['local-current']).fetchStatus === 'fetching' && attempts < 100; attempts++) await tick();
      assert.equal(client.getQueryData(['local-current']), undefined);
      assert.equal(client.getQueryState(['local-current']).status, 'error');
      assert.equal(client.getQueryData(['unrelated']), 'keep');
      assert.equal(a.state.override, null); assert.equal(a.state.resets, 1);
    } finally { unsubscribe(); client.clear(); }
  });
  const output = { checkedAt: new Date().toISOString(), scope: 'B05 two local-profile integration fixes; actual source with simulated native storage',
    total: results.length, passed: results.filter(row => row.status === 'PASS').length, results };
  if (process.argv.includes('--save-evidence') || process.argv.includes('--baseline')) {
    const folder = 'docs/verification/b05-local-profile-commit-2026-10-04'; fs.mkdirSync(folder, { recursive: true });
    output.sources = ['rork-2026-main/expo/contexts/AppDataContext.tsx', 'rork-2026-main/expo/lib/events/localEventCoverStorage.ts',
      'rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
      'scripts/local-profile-commit-check.cjs'].map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    fs.writeFileSync(path.join(folder, process.argv.includes('--baseline') ? 'baseline.json' : 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify(output, null, 2)); if (output.passed !== output.total) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
