const assert = require('node:assert/strict');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { loadLocalSocial } = require('./lib/local-social-fixture.cjs');
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const target = (patch = {}) => ({ userId: 'owner', entityType: 'post', entityId: 'post-1', entityTitle: 'Member', ...patch });
const row = (patch = {}) => ({ ...target(), id: 'saved-one', createdAt: '2026-09-15T00:00:00.000Z', ...patch });
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(initial = null, hooks = {}) {
  let raw = initial, reads = 0; const writes = [];
  const storage = {
      async getItem(key) { assert.equal(key, 'kurdlove_local_saved_items'); const value = raw; await hooks.read?.(++reads); return value; },
      async setItem(key, value) { assert.equal(key, 'kurdlove_local_saved_items'); writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
  };
  const api = loadLocalSocial('localSaved', storage, undefined, {
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.includes('hidden fixture') },
  });
  return { api, writes, reads: () => reads, raw: () => raw, rows: () => JSON.parse(raw), replace: value => { raw = value; },
    fetch: (user = 'owner', signal) => api.fetchLocalSavedItems(user, signal), set: (saved, value = target()) => api.setLocalSavedItem(value, saved) };
}
function hookFixture(storage, options = {}) {
  const slots = []; let cursor = 0, active, result, queryOptions;
  let previousKey, previousIdentity;
  const queries = new Map(), writes = [], effects = [];
  const getQuery = user => {
    if (!queries.has(user)) queries.set(user, { data: [], isSuccess: true, isError: false, isFetching: false });
    return queries.get(user);
  };
  const client = {
    async cancelQueries() { await options.cancel?.(); },
    setQueryData(key, data) { options.cache?.(); effects.push(['cache', key]); getQuery(key[1]).data = data; },
    invalidateQueries() { effects.push(['invalidate']); return options.invalidate?.(); },
  };
  const hook = loadSource('rork-2026-main/expo/lib/social/useLocalSavedItem.ts', { imports: {
    react: {
      useRef(value) { const i = cursor++; return slots[i] ?? (slots[i] = { current: value }); },
      useState(value) { const i = cursor++; if (!(i in slots)) slots[i] = value; return [slots[i], next => { slots[i] = next; effects.push(['state']); }]; },
    },
    '@tanstack/react-query': { useQueryClient: () => client, useQuery: opts => { queryOptions = opts; return getQuery(opts.queryKey[1]); } },
    '@/lib/api/queryKeys': { queryKeys: { saved: { local: user => ['saved', user] } } },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount(userId, mode) {
      const key = JSON.stringify([userId, mode]);
      if (previousKey !== key) { const identity = { userId, mode, isCurrent: () => active === identity }; previousKey = key; previousIdentity = identity; }
      active = previousIdentity; return active;
    } },
    './localSaved': { ...storage.api, async setLocalSavedItem(payload, saved) { writes.push([copy(payload), saved]); return options.result ? options.result(payload, saved) : storage.api.setLocalSavedItem(payload, saved); } },
  } });
  return { render(user = 'owner', id = 'post-1', enabled = true) { cursor = 0; result = hook.useLocalSavedItem(user, 'post', id, enabled); return result; },
    get value() { return result; }, get queryOptions() { return queryOptions; }, getQuery, writes, effects, leave() { active = null; } };
}
async function main() {
  const invalid = [null, [], {}, ...['id', 'userId', 'entityId'].flatMap(key => ['', ' ', ' padded ', 1, null].map(value => row({ [key]: value }))),
    row({ entityType: 'unknown' }), ...['bad', '', null, 1].map(createdAt => row({ createdAt })),
    ...['entityTitle', 'entityMeta', 'route'].map(key => row({ [key]: 42 })), row({ entityType: 'profile', entityId: 'api-person-' })];
  for (const [i, raw] of ['', '{broken', '{}', 'null', '1', 'false', '"text"', ...invalid.map(item => JSON.stringify([item])),
    JSON.stringify([row(), row()]), JSON.stringify([row(), row({ id: 'other' })]),
    JSON.stringify([row({ entityType: 'profile', entityId: '1' }), row({ id: 'other', entityType: 'profile', entityId: 'api-person-u2' })]),
    JSON.stringify([row(), row({ userId: 'other', id: 'other', createdAt: 'bad' })])].entries()) {
    await check(`Corrupt store ${i} read/save/remove preserves every byte`, async () => {
      const f = fixture(raw); await assert.rejects(f.fetch()); await assert.rejects(f.set(true)); await assert.rejects(f.set(false));
      assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
    });
  }
  for (const initial of [null, '[]']) await check(`Missing/empty ${initial} supports idempotent set/unset`, async () => {
    const f = fixture(initial); assert.deepEqual(copy(await f.fetch()), []);
    await f.set(false); assert.equal(f.writes.length, 0);
    await f.set(true); const saved = f.raw(); await f.set(true); assert.equal(f.raw(), saved); assert.equal(f.writes.length, 1);
    await f.set(false); await f.set(false); assert.equal(f.writes.length, 2); assert.equal(f.rows().length, 0);
  });
  for (const key of ['userId', 'entityId']) for (const value of ['', ' ', ' x ', null, undefined, 1, [], {}]) await check(`Invalid payload ${key}/${JSON.stringify(value)} before I/O`, async () => {
    const f = fixture(); await assert.rejects(f.set(true, target({ [key]: value }))); assert.equal(f.reads(), 0);
    if (key === 'userId') await assert.rejects(f.api.fetchLocalSavedItems(value));
  });
  for (const saved of [undefined, null, 0, 1, 'true']) await check(`Invalid desired state ${saved}`, async () => { const f = fixture(); await assert.rejects(f.set(saved)); assert.equal(f.reads(), 0); });
  for (const entityType of ['post', 'event', 'service', 'question', 'profile', 'person']) await check(`Supported ${entityType} target and aliases`, async () => {
    const f = fixture(); await f.set(true, target({ entityType, entityId: '1' }));
    const alias = ['profile', 'person'].includes(entityType) ? 'api-person-u2' : '1';
    await f.set(true, target({ entityType, entityId: alias })); assert.equal(f.writes.length, 1);
    await f.set(false, target({ entityType, entityId: alias })); assert.equal(f.rows().length, 0);
  });
  await check('Profile saves retain the original route identity and use the shared numeric offset', async () => {
    const f = fixture(); await f.set(true, target({ entityType: 'profile', entityId: '1' }));
    assert.equal(f.rows()[0].entityId, '1');
    assert.equal(f.api.isLocalSavedTarget(f.rows()[0], 'profile', 'u1'), false);
    assert.equal(f.api.isLocalSavedTarget(f.rows()[0], 'profile', 'u2'), true);
  });
  await check('Legacy unowned, hidden and foreign rows with unknown metadata are preserved, never adopted', async () => {
    const rows = [row({ userId: undefined, extra: { keep: true } }), row({ userId: 'other', id: 'foreign', extra: [1, 2] }), row({ id: 'hidden', entityId: 'hidden fixture' })];
    const f = fixture(JSON.stringify(rows)); assert.equal((await f.fetch()).length, 0);
    await f.set(true); assert.equal((await f.fetch()).length, 1); await f.set(false); assert.deepEqual(f.rows(), copy(rows));
  });
  await check('Hidden new target and colliding new identity reject without destructive writes', async () => {
    const f = fixture(); await assert.rejects(f.set(true, target({ entityTitle: 'hidden fixture' }))); assert.equal(f.reads(), 0);
    const id = `local-saved-${encodeURIComponent(JSON.stringify(['owner', 'post', 'post-1']))}`;
    f.replace(JSON.stringify([row({ id, userId: 'other' })])); await assert.rejects(f.set(true)); assert.equal(f.writes.length, 0);
  });
  for (const phase of ['read', 'beforeWrite', 'afterWrite']) for (const saved of [true, false]) await check(`${saved}: ${phase} failure and same desired-state retry`, async () => {
    const original = JSON.stringify(saved ? [] : [row()]); const f = fixture(original, { [phase]: n => { if (n === 1) throw Error('isolated'); } });
    await assert.rejects(f.set(saved)); if (phase !== 'afterWrite') assert.equal(f.raw(), original);
    await f.set(saved); assert.equal(f.rows().length, saved ? 1 : 0); if (phase === 'afterWrite') assert.equal(f.writes.length, 1);
  });
  await check('Queued writes/read across owners and types preserve all intents and snapshot input', async () => {
    const gate = deferred(), started = deferred(); const f = fixture(null, { read: async n => { if (n === 1) { started.resolve(); await gate.promise; } } });
    const a = f.set(true); await started.promise; const payload = target({ userId: 'other', entityType: 'event' });
    const b = f.set(true, payload); payload.userId = 'mutated'; const read = f.fetch(); const c = f.set(false);
    await tick(); assert.equal(f.reads(), 1); gate.resolve(); await a; await b; assert.equal((await read).length, 1); await c;
    assert.equal(f.rows().length, 1); assert.equal(f.rows()[0].userId, 'other');
  });
  await check('Two same-target saves followed by removal serialize without duplicate rows', async () => {
    const f = fixture(); await Promise.all([f.set(true), f.set(true), f.set(false)]);
    assert.equal(f.writes.length, 2); assert.equal(f.rows().length, 0);
  });
  await check('Unowned and unknown metadata are byte-identical on a no-op', async () => {
    const original = JSON.stringify([row({ unknown: { language: 'ckb' } }), row({ id: 'legacy', userId: undefined })]);
    const f = fixture(original); await f.set(true); assert.equal(f.raw(), original); assert.equal(f.writes.length, 0);
  });
  for (const phase of ['before', 'after']) await check(`Abort ${phase} read without poisoning queue`, async () => {
    const signal = { aborted: phase === 'before' }; const f = fixture('[]', { read: () => { signal.aborted = true; } });
    await assert.rejects(f.fetch('owner', signal)); await f.fetch(); assert.equal(f.writes.length, 0);
  });
  await check('Hook retries lost save and remove acknowledgements without toggling back', async () => {
    let fail = true; const f = fixture(null, { afterWrite: () => { if (fail) { fail = false; throw Error('lost'); } } }); const h = hookFixture(f);
    h.render(); assert.equal(await h.value.toggle({}), undefined); h.render(); assert.equal(h.value.error, true);
    assert.equal(await h.value.toggle({}), true); h.render(); assert.equal(h.value.saved, true); assert.equal(f.writes.length, 1);
    fail = true; await h.value.toggle({}); h.render(); assert.equal(h.value.saved, true); assert.equal(h.value.error, true);
    assert.equal(await h.value.toggle({}), false); h.render(); assert.equal(h.value.saved, false); assert.equal(f.writes.length, 2);
  });
  await check('Hook immediate lock prevents double-click writes before rerender', async () => {
    const gate = deferred(); const f = fixture(null, { beforeWrite: () => gate.promise }); const h = hookFixture(f); h.render();
    const a = h.value.toggle({}); const b = h.value.toggle({}); await tick(); assert.equal(h.writes.length, 1); gate.resolve(); await a; await b;
  });
  for (const phase of ['before-write', 'after-write']) await check(`Account/target departure ${phase} suppresses callbacks and cache`, async () => {
    const gate = deferred(); const f = fixture(null, phase === 'after-write' ? { afterWrite: () => gate.promise } : {});
    const h = hookFixture(f, phase === 'before-write' ? { cancel: () => gate.promise } : {}); h.render(); const action = h.value.toggle({}); await tick();
    h.render('other', 'post-2'); const count = h.effects.length; gate.resolve(); assert.equal(await action, undefined); assert.equal(h.effects.length, count);
    assert.equal(f.writes.length, phase === 'before-write' ? 0 : 1);
  });
  await check('Returning to the same account cannot revive a departed pending bookmark', async () => {
    const gate = deferred(), f = fixture(null, { afterWrite: () => gate.promise }), h = hookFixture(f);
    h.render(); const action = h.value.toggle({}); await tick(); h.render('other'); h.render('owner');
    const count = h.effects.length; gate.resolve(); assert.equal(await action, undefined); assert.equal(h.effects.length, count);
  });
  for (const response of [{ saved: false, items: [] }, { saved: true, items: [] }, { saved: true, items: [row({ userId: 'other' })] }, { saved: true, items: null }]) await check(`Wrong confirmation ${JSON.stringify(response)} no success`, async () => {
    const h = hookFixture(fixture(), { result: () => response }); h.render(); assert.equal(await h.value.toggle({}), undefined); h.render(); assert.equal(h.value.error, true); assert.equal(h.effects.some(e => e[0] === 'cache'), false);
  });
  await check('Cache plus synchronous invalidation errors after success do not trigger write replay', async () => {
    const f = fixture(); const h = hookFixture(f, { cache: () => { throw Error('cache'); }, invalidate: () => { throw Error('invalidate'); } });
    h.render(); assert.equal(await h.value.toggle({}), true); await tick(); h.render(); assert.equal(h.value.error, false); assert.equal(h.value.saved, true);
    assert.equal(await h.value.toggle({}), false); assert.equal(f.rows().length, 0);
  });
  await check('Disabled/error query prevents action and cancellation reaches source reader', async () => {
    const f = fixture(); const h = hookFixture(f); h.render('owner', 'post-1', false); await h.value.toggle({}); assert.equal(h.writes.length, 0);
    h.getQuery('owner').isSuccess = false; h.render(); await h.value.toggle({}); assert.equal(h.writes.length, 0);
    assert.equal(h.queryOptions.retry, false); await assert.rejects(h.queryOptions.queryFn({ signal: { aborted: true } })); assert.equal(f.reads(), 0);
  });
  for (const file of ['event-detail', 'service-profile', 'question-detail']) await check(`${file} local preview uses auth owner in live Supabase mode`, async () => {
    const { node, source } = variableInitializer(`rork-2026-main/expo/app/${file}.tsx`, 'localBookmark');
    assert.match(node.getText(source), /isSupabaseAuthEnabled\(\) \? authUserId \?\? "" : liveCurrentUserId/);
  });
  for (const file of ['components/PostCard.tsx', 'app/event-detail.tsx', 'app/service-profile.tsx', 'app/question-detail.tsx', 'app/user-profile.tsx']) await check(`${file} uses common local bookmark controller and visible feedback`, async () => {
    const { node, source } = variableInitializer(`rork-2026-main/expo/${file}`, 'localBookmark');
    assert.match(node.getText(source), /useLocalSavedItem/); assert.match(source.text, /<LocalSavedFeedback/); assert.doesNotMatch(source.text, /toggleLocalSavedItem/);
    assert.match(source.text, /disabled=\{saveDisabled\}/);
    assert.doesNotMatch(source.text, /busy: saveDisabled/);
  });
  await check('Question local retry bypasses the legacy web timer', async () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/question-detail.tsx', 'handleSaveButtonPress');
    assert.match(node.getText(source), /if \(!shouldUseLiveSavedItems\) \{\s*void toggleSaved\(\);\s*return;/);
  });
  const failed = results.filter(r => r.status !== 'PASS'); console.log(JSON.stringify({ ok: failed.length === 0, passed: results.length - failed.length, total: results.length, failures: failed }, null, 2));
  if (failed.length) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
