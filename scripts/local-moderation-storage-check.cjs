const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { projectFixture } = require('./lib/chat-draft-project-fixture.cjs');
const { loadSafetyStore } = require('./lib/local-safety-storage-fixture.cjs');
const { fixture: reportFixture } = require('./report-draft-safety-check.cjs');

const settingsFile = 'rork-2026-main/expo/app/settings-detail.tsx';
const legacyKey = 'kurdlove_local_moderation_queue';
const project = 'https://fixture.invalid';
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };
const item = (id = 'request-a', overrides = {}) => ({ id, category: 'profile', title: 'Account deletion request', reason: 'Account deletion request', reportedBy: 'Member', reportedAt: 'Just now', severity: 'medium', status: 'open', target: 'owner', ...overrides });
const envelope = (items, ownerId = 'owner', identity = project) => JSON.stringify({ version: 1, project: identity, ownerId, items });
const storageKey = (owner = 'owner', identity = project) => 'kurdlove:local-moderation:v2:' + JSON.stringify([identity, owner]);

function fixture(options = {}) {
  const memory = options.memory ?? new Map(), calls = [];
  let current = true;
  const storage = {
    async getAllKeys() { calls.push(['keys']); await options.keys?.(memory, calls); return [...memory.keys()]; },
    async getItem(key) { calls.push(['read', key]); await options.read?.(key, memory, calls); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['write', key]); await options.write?.(key, value, memory); memory.set(key, value); await options.afterWrite?.(key, value, memory); },
    async removeItem(key) {
      if (!options.allowRemove) throw new Error('Deletion is forbidden in this flow');
      calls.push(['remove', key]); await options.remove?.(key, memory); memory.delete(key); await options.afterRemove?.(key, memory);
    },
  };
  // Retain these existing plaintext contract checks; the native encryption suite supplies OS/key fixtures separately.
  const api = loadSafetyStore('moderation', storage, {
    backend: options.backend ?? projectFixture(), platform: options.platform ?? 'ios', globals: options.globals,
    artifacts: { isLocalQaArtifactText: (...values) => values.some(value => value.includes('[hidden-qa]')) },
  });
  return { api, memory, calls, stale: () => { current = false; }, current: () => current,
    append: (value = item(), owner = 'owner') => api.appendLocalModerationItem(owner, value, () => current),
    read: (owner = 'owner') => api.fetchLocalModerationItems(owner) };
}

function settingsFunction(name, globals) {
  const code = fs.readFileSync(settingsFile, 'utf8');
  const source = ts.createSourceFile(settingsFile, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node; ts.forEachChild(node, visit); }
  visit(source); assert.ok(found, name);
  return evaluate(`${found.getText(source)}\nmodule.exports = ${name};`, 'settings-local-request.ts', { globals });
}

function settingsFixture(options = {}) {
  const f = fixture(options), effects = [];
  const globals = {
    settingsAccount: { userId: 'owner', isCurrent: f.current }, isLiveMode: false, currentUser: { id: 'owner', name: 'Member' },
    appendLocalModerationItem: f.api.appendLocalModerationItem, LocalModerationStorageError: f.api.LocalModerationStorageError,
    createLocalRequestId: prefix => `${prefix}-unique`, setSaveNotice: value => effects.push(value),
    queryClient: { setQueryData() { throw new Error('No optimistic cache allowed'); }, clear() { throw new Error('No account removal allowed'); } },
    deleteLiveAccount() { throw new Error('A demo request must not delete accounts'); },
  };
  return { ...f, globals, effects, run: name => settingsFunction(name, globals)() };
}

const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  await test('Empty read does not create a queue', async () => {
    const f = fixture(); assert.equal((await f.read()).length, 0); assert.equal(f.memory.size, 0);
  });
  await test('A new request is scoped to the exact project and account', async () => {
    const f = fixture(); await f.append(); assert.equal(f.memory.size, 1); assert.equal(f.memory.get(storageKey()), envelope([item()]));
  });
  await test('Account aliases are not guessed and foreign payloads are not opened', async () => {
    const f = fixture(); f.memory.set(storageKey('user-owner'), 'private-invalid'); f.memory.set(storageKey('owner', 'https://other.invalid'), 'private-invalid');
    await f.append(); assert.equal((await f.read()).length, 1); assert.ok(f.calls.filter(call => call[0] === 'read').every(call => call[1] === storageKey()));
  });
  await test('API base paths have separate storage identities', async () => {
    const f = fixture({ backend: projectFixture('https://fixture.invalid/v2', 'api') }); await f.append();
    assert.ok(f.memory.has(storageKey('owner', 'api:https://fixture.invalid/v2'))); assert.equal(f.memory.has(storageKey()), false);
  });
  for (const owner of ['', ' owner', 'owner ', 'x'.repeat(257), null, 3]) await test(`Rejects invalid owner ${JSON.stringify(owner)?.slice(0, 24)}`, async () => {
    const f = fixture(); await assert.rejects(f.append(item(), owner)); assert.equal(f.calls.length, 0);
  });
  await test('No backend identity never falls back to a shared key', async () => {
    const f = fixture({ backend: { getChatDraftProject: () => null } }); await assert.rejects(f.append()); assert.equal(f.calls.length, 0);
  });
  for (const raw of ['', '{', 'null', '[]', '{}', envelope([item()], 'someone-else'), envelope([item()], 'owner', 'https://other.invalid'), envelope([item(), item()]), envelope([item('x', { reason: 4 })]), envelope([item('x', { category: 'unknown' })]), envelope([item('x', { severity: 'critical' })]), envelope([item('x', { status: 'unknown' })])]) {
    await test(`Unreadable scoped data preserved byte-for-byte: ${raw.slice(0, 70)}`, async () => {
      const f = fixture(); f.memory.set(storageKey(), raw); await assert.rejects(f.read()); await assert.rejects(f.append());
      assert.equal(f.memory.get(storageKey()), raw); assert.equal(f.calls.filter(call => call[0] === 'write').length, 0);
    });
  }
  for (const raw of ['', '[]', '[{"reportedBy":"Member"}]', 'broken']) await test(`Legacy queue quarantined unopened: ${raw}`, async () => {
    const f = fixture(); f.memory.set(legacyKey, raw); f.memory.set(storageKey(), envelope([item('existing')])); const before = [...f.memory];
    await assert.rejects(f.read(), /Older requests/); await assert.rejects(f.append(), /Older requests/);
    assert.equal(JSON.stringify([...f.memory]), JSON.stringify(before)); assert.equal(f.calls.some(call => call[0] === 'read'), false);
  });
  for (const bad of [{ id: '' }, { target: ' ' }, { reason: [] }, { category: 'other' }, { severity: 'urgent' }, { status: 'resolved' }]) await test(`Invalid request rejected before storage: ${Object.keys(bad)[0]}`, async () => {
    const f = fixture(); await assert.rejects(f.append(item('bad', bad))); assert.equal(f.calls.length, 0);
  });
  await test('Concurrent requests do not overwrite one another in one runtime', async () => {
    const f = fixture(); const pending = [];
    for (let index = 0; index < 12; index++) pending.push(f.append(item(`r${index}`, { reason: `reason ${index}` })));
    for (const operation of pending) await operation;
    assert.equal((await f.read()).length, 12);
  });
  await test('Retry with the same ID or equivalent new ID adds only once', async () => {
    const f = fixture(); await f.append(); await f.append(); await f.append(item('another-id'));
    assert.equal((await f.read()).length, 1); assert.equal(f.calls.filter(call => call[0] === 'write').length, 1);
  });
  await test('Same ID with different content is not mistaken for a retry', async () => {
    const f = fixture(); await f.append(); const before = f.memory.get(storageKey()); await assert.rejects(f.append(item('request-a', { reason: 'different' })));
    assert.equal(f.memory.get(storageKey()), before);
  });
  await test('Delimiter characters do not collide in deduplication keys', async () => {
    const f = fixture(); await f.append(item('one', { title: 'A|B', reason: 'C' })); await f.append(item('two', { title: 'A', reason: 'B|C' })); assert.equal((await f.read()).length, 2);
  });
  await test('Caller mutation during a queued operation cannot change the saved request', async () => {
    const f = fixture(), value = item(); const pending = f.append(value); value.reason = 'mutated'; await pending;
    assert.equal(JSON.parse(f.memory.get(storageKey())).items[0].reason, item().reason);
  });
  await test('Hidden QA rows and resolved records survive later writes', async () => {
    const f = fixture(), hidden = item('[hidden-qa]', { status: 'resolved', reason: 'older' }); f.memory.set(storageKey(), envelope([hidden]));
    await f.append(); assert.equal((await f.read()).length, 1); assert.equal(JSON.parse(f.memory.get(storageKey())).items.length, 2);
  });
  await test('Failed read never substitutes an empty queue', async () => {
    const f = fixture({ read: async () => { throw new Error('disk unavailable'); } }); await assert.rejects(f.append()); assert.equal(f.calls.some(call => call[0] === 'write'), false);
  });
  await test('Failed write leaves previous records intact and does not poison the queue', async () => {
    let fail = true; const f = fixture({ write: async () => { if (fail) throw new Error('disk full'); } });
    f.memory.set(storageKey(), envelope([item('old', { reason: 'old' })])); await assert.rejects(f.append()); fail = false; await f.append(); assert.equal((await f.read()).length, 2);
  });
  await test('Lost write acknowledgment retries without duplication', async () => {
    let fail = true; const f = fixture({ afterWrite: async () => { if (fail) throw new Error('ack lost'); } });
    await assert.rejects(f.append()); fail = false; await f.append(item('retry-id')); assert.equal((await f.read()).length, 1); assert.equal(f.calls.filter(call => call[0] === 'write').length, 1);
  });
  await test('Read-back mismatch cannot report confirmed persistence', async () => {
    const f = fixture({ afterWrite: async (key, _value, memory) => { memory.set(key, envelope([])); } }); await assert.rejects(f.append(), /Could not confirm/);
  });
  await test('An observed intervening write is not overwritten', async () => {
    let count = 0; const other = envelope([item('concurrent', { reason: 'concurrent' })]);
    const f = fixture({ keys: async memory => { if (++count === 2) memory.set(storageKey(), other); } }); await assert.rejects(f.append()); assert.equal(f.memory.get(storageKey()), other);
  });
  await test('A legacy key appearing during the write check blocks the write', async () => {
    let count = 0; const f = fixture({ keys: async memory => { if (++count === 2) memory.set(legacyKey, 'unlinked'); } }); await assert.rejects(f.append(), /Older requests/); assert.equal(f.memory.has(storageKey()), false);
  });
  await test('Stale account callback never opens storage', async () => {
    const f = fixture(); f.stale(); await assert.rejects(f.append()); assert.equal(f.calls.length, 0);
  });
  for (const phase of ['read', 'keys', 'write', 'afterWrite']) await test(`Departure during ${phase} never confirms success`, async () => {
    const gate = deferred(); const f = fixture({ [phase]: async () => gate.promise });
    const pending = f.append(); await tick(); f.stale(); gate.resolve(); await assert.rejects(pending);
    if (['read', 'keys'].includes(phase)) assert.equal(f.calls.some(call => call[0] === 'write'), false);
  });
  for (const action of ['saveLocalAccountDeletionRequest', 'saveLocalVerificationRequest']) {
    await test(`${action}: success is local-only and does not delete messages`, async () => {
      const f = settingsFixture(); f.memory.set('chat-owned-by-user', 'private chat'); await f.run(action);
      assert.equal(f.effects.length, 1); assert.match(f.effects[0], /on this device/); assert.equal(f.memory.get('chat-owned-by-user'), 'private chat');
      assert.equal(JSON.parse(f.memory.get(storageKey())).items.length, 1);
    });
    await test(`${action}: corrupted queue gets no cache fallback or false success`, async () => {
      const f = settingsFixture(); f.memory.set(storageKey(), 'broken'); await f.run(action); assert.deepEqual(f.effects, ['Could not read saved requests. Nothing was changed.']); assert.equal(f.memory.get(storageKey()), 'broken');
    });
    await test(`${action}: late failure after account departure stays silent`, async () => {
      const gate = deferred(), f = settingsFixture({ read: async () => { await gate.promise; throw new Error('private error'); } });
      const pending = f.run(action); await tick(); f.stale(); gate.resolve(); await pending; assert.equal(f.effects.length, 0);
    });
    await test(`${action}: live mode cannot use local storage`, async () => {
      const f = settingsFixture(); f.globals.isLiveMode = true; await f.run(action).catch(() => {}); assert.equal(f.calls.length, 0);
    });
  }
  for (const liveTargetExists of [false, true]) await test(`Demo report with liveTargetExists=${liveTargetExists} never uploads or sends a report`, async () => {
    const f = reportFixture({ local: true }), store = fixture(); f.globals.liveTargetExists = liveTargetExists;
    f.globals.appendLocalModerationItem = store.api.appendLocalModerationItem; f.globals.LocalModerationStorageError = store.api.LocalModerationStorageError;
    await f.run('handleSubmit'); assert.equal(f.calls.some(call => ['auth', 'upload', 'create'].includes(call)), false);
    assert.equal((await store.read('owner-a')).length, 1); assert.ok(f.effects.some(effect => effect[0] === 'SavedLocally' && effect[1]));
  });
  await test('Live report never enters the local queue', async () => {
    const f = reportFixture(); f.globals.appendLocalModerationItem = () => { throw new Error('must not run'); }; await f.run('handleSubmit'); assert.ok(f.calls.includes('create')); assert.equal(f.effects.some(effect => effect[0] === 'SavedLocally'), false);
  });
  const status = results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL';
  console.log(JSON.stringify({ status, checks: results.length, results }, null, 2)); process.exitCode = status === 'PASS' ? 0 : 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, storageKey, envelope, item };
