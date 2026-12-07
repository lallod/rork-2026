const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, variableInitializer, ts, loadSource } = require('./lib/isolated-source-test.cjs');
const { PostAccessStore } = loadSource('rork-2026-main/expo/lib/feed/postAccessStore.ts');
const apiFile = 'rork-2026-main/expo/lib/api/profiles.ts';
const parsed = ts.createSourceFile(apiFile, fs.readFileSync(apiFile, 'utf8'), ts.ScriptTarget.Latest, true);
const apiNode = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'followLiveProfile');
const results = [];
const same = (a, b) => typeof a === 'string' && a.length > 0 && a === b;
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function transport(options = {}) {
  const access = new PostAccessStore(async (userId, ids) => ({ ids, accessToken: userId + '-token' }));
  access.configure('owner', true); access.watch('owner', ['post']);
  let current = true;
  const calls = [];
  const leave = () => { current = false; };
  const assertCurrent = () => { if (!current) throw Error('Not signed in'); };
  const chain = {
    update(value) { calls.push(['update', value]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    upsert(value, config) { calls.push(['upsert', value, config]); return this; },
    then(resolve, reject) {
      if (options.leaveAfterWrite) leave();
      return Promise.resolve(options.writeGate).then(() => ({ error: options.writeError ?? null })).then(resolve, reject);
    },
  };
  const globals = {
    suspendPostAccess: userId => access.pause(userId),
    isSameLiveUserId: same,
    isSupabaseAuthEnabled: () => Boolean(options.supabase),
    captureSupabaseAccount: async userId => {
      calls.push(['capture', userId]);
      if (userId !== 'owner') throw Error('Not signed in');
      if (options.leaveAfterCapture) leave();
      return { userId, accessToken: 'owner-token', assertCurrent, dispose() { calls.push(['dispose']); } };
    },
    createAccountSupabaseClient: token => {
      assert.equal(token, 'owner-token');
      return { from(table) { calls.push(['from', table]); return chain; } };
    },
    fetchSyntheticProfileEngagement: async (ids, owner) => {
      assert.deepEqual(Array.from(ids), ['peer']); assert.equal(owner, 'owner');
      if (options.leaveAfterRead) leave();
      return new Map(options.synthetic ? [['peer', {}]] : []);
    },
    setSyntheticProfileInteraction: async (...args) => {
      calls.push(['synthetic', ...args]);
      if (options.leaveAfterWrite) leave();
      return { enabled: args[2] };
    },
    captureApiAuthScope: async () => {
      if (options.leaveAfterCapture) leave();
      return { token: options.noToken ? '' : 'owner-token', isCurrent: () => current };
    },
    requestJson: async (path, init) => {
      assert.equal(init.headers.Authorization, 'Bearer owner-token');
      calls.push(['request', path, init]);
      if (path === '/api/auth/me') {
        if (options.leaveAfterRead) leave();
        return { user: { id: options.foreignOwner ? 'other' : 'owner' } };
      }
      if (options.leaveAfterWrite) leave();
      if (options.writeError) throw options.writeError;
      return options.response ?? { data: { profileId: 'peer', actorId: 'owner', following: JSON.parse(init.body).following } };
    },
  };
  const run = evaluate(apiNode.getText(parsed), apiFile, { globals }).followLiveProfile;
  return { run, calls, leave, access, current: () => current };
}
function screen(options = {}) {
  const file = 'rork-2026-main/expo/app/social-list.tsx';
  let current = true, resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  const calls = [];
  const globals = {
    toLiveUserId: value => value, isSameLiveUserId: same,
    postsFocused: true, followAccount: { isCurrent: () => current }, followAttempts: { current: new Map() },
    liveCurrentUserId: 'owner', isCurrentUserLoading: false, isCurrentUserError: false,
    dataSourceMode: 'live', isProfileFollowing: () => false,
    setFollowPending: (...args) => calls.push(['pending', ...args]),
    setFollowingState: (...args) => calls.push(['following', ...args]),
    setActionNotice: (...args) => calls.push(['notice', ...args]),
    followLiveProfile: (...args) => { calls.push(['write', ...args]); return promise; },
    saveLocalFollowState: (...args) => { calls.push(['local', ...args]); return promise; },
    queryKeys: { profiles: { localFollows: id => ['local', id], social: (...args) => args }, feed: { account: id => ['feed', id], details: id => ['detail', id] } },
    queryClient: { setQueryData: (...args) => calls.push(['cache', ...args]), invalidateQueries: (...args) => calls.push(['invalidate', ...args]) },
    ...options,
  };
  const { node, source } = variableInitializer(file, 'handleFollowPress');
  const run = evaluate('module.exports = ' + node.getText(source), file, { globals });
  return { run, calls, globals, resolve, reject, leave() { current = false; } };
}
async function main() {
  await test('Unfollow hides restricted cards immediately through the pending write and releases on failure', async () => {
    let release; const gate = new Promise(done => { release = done; });
    const f = transport({ supabase: true, writeGate: gate, writeError: Error('Offline') });
    await f.access.tick(); assert.equal(f.access.allowed('owner', 'post'), true);
    const pending = f.run('peer', 'owner', false, f.current);
    const rejected = assert.rejects(pending, /Offline/);
    assert.equal(f.access.allowed('owner', 'post'), false);
    await f.access.tick(); assert.equal(f.access.allowed('owner', 'post'), false);
    release(); await rejected; await f.access.tick(); assert.equal(f.access.allowed('owner', 'post'), true);
  });
  for (const supabase of [false, true]) for (const following of [false, true]) {
    await test(`${supabase ? 'Supabase' : 'API'} pinned ${following ? 'follow' : 'unfollow'}`, async () => {
      const f = transport({ supabase }); assert.equal(await f.run('peer', 'owner', following, f.current), following);
      if (supabase) assert.equal(f.calls.at(-1)[0], 'dispose');
      else assert.equal(f.calls.filter(row => row[0] === 'request').length, 2);
    });
  }
  for (const supabase of [false, true]) for (const option of ['leaveAfterCapture', 'leaveAfterRead', 'leaveAfterWrite', 'writeError']) {
    await test(`${supabase ? 'Supabase' : 'API'} rejects ${option}`, async () => {
      const f = transport({ supabase, [option]: option === 'writeError' ? Error('Offline') : true });
      await assert.rejects(f.run('peer', 'owner', true, f.current));
      if (supabase) assert.equal(f.calls.at(-1)[0], 'dispose');
      if (option === 'leaveAfterCapture' || option === 'leaveAfterRead') {
        assert.equal(f.calls.some(row => ['upsert', 'update', 'synthetic'].includes(row[0]) || (row[0] === 'request' && row[1].endsWith('/follow'))), false);
      }
    });
  }
  for (const args of [['', 'owner'], ['peer', ''], ['owner', 'owner']]) await test(`Invalid target/actor ${JSON.stringify(args)}`, async () => {
    const f = transport(); await assert.rejects(f.run(...args)); assert.equal(f.calls.length, 0);
  });
  for (const option of ['foreignOwner', 'noToken']) await test(`API rejects ${option} before write`, async () => {
    const f = transport({ [option]: true }); await assert.rejects(f.run('peer', 'owner'));
    assert.equal(f.calls.some(row => row[0] === 'request' && row[1].endsWith('/follow')), false);
  });
  for (const data of [null, {}, { profileId: 'other', actorId: 'owner', following: true },
    { profileId: 'peer', actorId: 'other', following: true }, { profileId: 'peer', actorId: 'owner', following: 'true' },
    { profileId: 'peer', actorId: 'owner', following: false }]) await test(`API malformed acknowledgement ${JSON.stringify(data)}`, async () => {
    const f = transport({ response: { data } }); await assert.rejects(f.run('peer', 'owner'), /Invalid follow/);
  });
  await test('Synthetic profile follow stays account scoped', async () => {
    const f = transport({ supabase: true, synthetic: true }); assert.equal(await f.run('peer', 'owner'), true);
    assert.deepEqual(f.calls.find(row => row[0] === 'synthetic'), ['synthetic', 'peer', 'follow', true, 'owner']);
  });
  await test('Synthetic profile stale lookup cannot start write', async () => {
    const f = transport({ supabase: true, synthetic: true, leaveAfterRead: true });
    await assert.rejects(f.run('peer', 'owner')); assert.equal(f.calls.some(row => row[0] === 'synthetic'), false);
  });
  await test('Social list duplicate press is synchronously locked', async () => {
    const f = screen(); const first = f.run({ id: 'peer', name: 'Peer' }); await f.run({ id: 'peer', name: 'Peer' });
    assert.equal(f.calls.filter(row => row[0] === 'write').length, 1);
    assert.equal(f.calls.find(row => row[0] === 'write')[4](), true);
    f.resolve(true); await first; assert.equal(f.globals.followAttempts.current.size, 0);
  });
  for (const dataSourceMode of ['live', 'local']) for (const result of ['resolve', 'reject']) await test(`Social list ${dataSourceMode} ignores stale ${result}`, async () => {
    const f = screen({ dataSourceMode }); const task = f.run({ id: 'peer', name: 'Peer' }); f.leave(); const before = f.calls.length;
    f[result](result === 'resolve' ? true : Error('Offline')); await task; assert.equal(f.calls.length, before);
  });
  await test('Social list failed follow rolls back and unlocks', async () => {
    const f = screen(); const task = f.run({ id: 'peer', name: 'Peer' }); f.reject(Error('Offline')); await task;
    assert.deepEqual(f.calls.filter(row => row[0] === 'following').at(-1), ['following', 'peer', false]);
    assert.equal(f.globals.followAttempts.current.size, 0);
  });
  for (const option of [{ postsFocused: false }, { liveCurrentUserId: '' }, { isCurrentUserLoading: true }, { isCurrentUserError: true }]) await test(`Social list gate ${JSON.stringify(option)}`, async () => {
    const f = screen(option); await f.run({ id: 'peer', name: 'Peer' }); assert.equal(f.calls.some(row => row[0] === 'write'), false);
  });
  for (const result of results) console.log(`${result.status} ${result.name}${result.detail ? '\n' + result.detail : ''}`);
  console.log(JSON.stringify({ passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
