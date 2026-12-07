const assert = require('node:assert/strict');
const { fixture } = require('./message-outbox-project-check.cjs');
const { exporter } = require('./chat-draft-data-export-check.cjs');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const project = 'https://project-one.invalid', other = 'https://project-two.invalid';
const key = 'kurdlove:message-outbox:v3:' + JSON.stringify(['api:' + project, 'owner', 'peer']);
const oldKey = 'kurdlove:message-outbox:v2:owner:peer';
async function setup(payload = {}) {
  const f = fixture(), api = f.runtime(project, true);
  await api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Private saved text', ...payload });
  const envelope = JSON.parse(f.memory.get(key)); delete envelope.items[0].apiSendVersion;
  f.memory.set(key, JSON.stringify(envelope)); f.calls.length = 0;
  return { ...f, api, inspect: guard => api.inspectUncertainApiMessages('owner', 'peer', guard || (() => true)),
    read: (review, guard) => api.readUncertainApiMessageExport('owner', 'peer', review, guard || (() => true)) };
}
function change(f, edit) { const data = JSON.parse(f.memory.get(key)); edit(data); f.memory.set(key, JSON.stringify(data)); }
function callback(name, globals) {
  let { node } = variableInitializer('rork-2026-main/expo/components/UncertainMessageReview.tsx', name);
  if (node.expression?.getText() === 'useCallback') node = node.arguments[0];
  return evaluate('module.exports = ' + node.getText(), 'uncertain-review-callback.ts', { globals });
}
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
async function main() {
  await test('Review and export preserve exact original queue and draft without writes or retry promotion', async () => {
    const f = await setup(), raw = f.memory.get(key), before = [...f.memory];
    const review = await f.inspect(), data = JSON.parse(await f.read(review));
    assert.equal(review.items[0].text, 'Private saved text'); assert.equal(data.originalQueue, raw);
    assert.equal(data.deliveryStatus, 'unknown'); assert.equal(data.kind, 'uncertain-message-review');
    assert.deepEqual([...f.memory], before); assert.ok(f.calls.every(([method]) => method === 'read'));
    await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /need review/);
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Newer draft' }), /need review/);
  });
  await test('Only unconfirmed pre-contract entries appear; current and confirmed records stay hidden', async () => {
    const f = await setup(); change(f, data => { const old = data.items[0]; data.items.push({ ...old, clientMessageId: 'new', apiSendVersion: 1 }, { ...old, clientMessageId: 'confirmed', confirmed: true }); });
    assert.equal((await f.inspect()).items.length, 1);
  });
  for (const kind of ['empty', 'modern', 'confirmed', 'supabase']) await test(`No warning for ${kind} queue`, async () => {
    const f = await setup();
    if (kind === 'empty') f.memory.delete(key);
    if (kind === 'modern') change(f, data => { data.items[0].apiSendVersion = 1; });
    if (kind === 'confirmed') change(f, data => { data.items[0].confirmed = true; });
    const result = kind === 'supabase' ? await f.runtime(project).inspectUncertainApiMessages('owner', 'peer', () => true) : await f.inspect();
    assert.equal(result, null); if (kind === 'supabase') assert.equal(f.calls.length, 0);
  });
  await test('Attachment review contains no fetched or clickable media URLs', async () => {
    const f = await setup({ mediaUri: 'https://private.invalid/image', sharedPostId: 'post', sharedPostImage: 'https://private.invalid/post' });
    const review = await f.inspect(); assert.equal(review.items[0].attachment, true); assert.equal(review.items[0].sharedContent, true);
    assert.ok(!JSON.stringify(review).includes('https:'));
  });
  for (const corruption of ['json', 'project', 'owner', 'peer', 'duplicate', 'fingerprint', 'version', 'size', 'count']) await test(`Invalid ${corruption} queue is preserved, not partially exported`, async () => {
    const f = await setup();
    if (corruption === 'json') f.memory.set(key, '{broken');
    else if (corruption === 'size') f.memory.set(key, 'x'.repeat(2500001));
    else change(f, data => {
      if (corruption === 'project') data.project = 'api:' + other;
      if (corruption === 'owner') data.items[0].userId = 'foreign';
      if (corruption === 'peer') data.items[0].recipientId = 'foreign';
      if (corruption === 'duplicate') data.items.push(data.items[0]);
      if (corruption === 'fingerprint') data.items[0].payload.text = 'changed';
      if (corruption === 'version') data.items[0].apiSendVersion = 2;
      if (corruption === 'count') data.items = Array.from({ length: 51 }, (_, i) => ({ ...data.items[0], clientMessageId: String(i) }));
    });
    const before = [...f.memory]; await assert.rejects(f.inspect()); assert.deepEqual([...f.memory], before);
  });
  for (const kind of ['v1', 'v2', 'unreadable-v2']) await test(`Unbound ${kind} data never exposed, relabelled or exported`, async () => {
    const f = await setup(); f.memory.set(kind === 'v1' ? 'kurdlove:message-outbox:v1:owner:peer' : oldKey, kind === 'v2' ? JSON.stringify({ version: 2, items: [{ private: true }] }) : 'unbound');
    const before = [...f.memory]; await assert.rejects(f.inspect()); assert.deepEqual([...f.memory], before);
  });
  await test('Empty v2 retirement marker allows review but never resurrects stale v1', async () => {
    const f = await setup(); f.memory.set(oldKey, JSON.stringify({ version: 2, items: [] })); f.memory.set('kurdlove:message-outbox:v1:owner:peer', 'stale secret');
    assert.ok(!(await f.read(await f.inspect())).includes('stale secret'));
  });
  for (const kind of ['changed', 'removed', 'added-legacy']) await test(`Stale review cannot export after ${kind} storage`, async () => {
    const f = await setup(), review = await f.inspect();
    if (kind === 'changed') f.memory.set(key, f.memory.get(key) + ' ');
    if (kind === 'removed') f.memory.delete(key);
    if (kind === 'added-legacy') f.memory.set(oldKey, JSON.stringify({ version: 2, items: [{}] }));
    const before = [...f.memory]; await assert.rejects(f.read(review)); assert.deepEqual([...f.memory], before);
  });
  for (const kind of ['forged', 'clone', 'owner', 'recipient', 'project', 'restart']) await test(`Review cannot be reused in another context: ${kind}`, async () => {
    const f = await setup(), review = await f.inspect(); f.calls.length = 0;
    const api = ['restart', 'project'].includes(kind) ? f.runtime(kind === 'project' ? other : project, true) : f.api;
    await assert.rejects(api.readUncertainApiMessageExport(kind === 'owner' ? 'foreign' : 'owner', kind === 'recipient' ? 'other' : 'peer', kind === 'forged' ? { items: [] } : kind === 'clone' ? JSON.parse(JSON.stringify(review)) : review, () => true));
    assert.equal(f.calls.length, 0);
  });
  for (const operation of ['inspect', 'export']) for (const phase of ['before', 'legacy-read', 'queue-read']) await test(`Account change cancels ${operation} ${phase}`, async () => {
    const f = await setup(), review = await f.inspect(); f.calls.length = 0;
    let active = phase !== 'before'; const get = f.memory.get.bind(f.memory);
    f.memory.get = name => { if ((phase === 'legacy-read' && name === oldKey) || (phase === 'queue-read' && name === key)) active = false; return get(name); };
    await assert.rejects(operation === 'inspect' ? f.inspect(() => active) : f.read(review, () => active));
    if (phase === 'before') assert.equal(f.calls.length, 0);
  });
  await test('Preview objects are immutable and cannot mutate the exported snapshot', async () => {
    const f = await setup(), review = await f.inspect();
    assert.ok(Object.isFrozen(review) && Object.isFrozen(review.items) && Object.isFrozen(review.items[0]));
    assert.throws(() => review.items.push({ text: 'fake' })); assert.ok((await f.read(review)).includes('Private saved text'));
  });
  for (const os of ['web', 'ios', 'android']) await test(`${os}: message recovery export uses a distinct name and native cache expires`, async () => {
    const f = exporter(os); await f.run('message');
    if (os === 'web') { assert.match(f.state.downloads[0], /^kurdlove-message-recovery-/); assert.equal(f.state.revoked, 1); }
    else { const file = f.cache.state.files[0]; assert.ok(file.name.includes('message-recovery')); assert.equal(file.exists, true);
      f.cache.state.now += f.cache.api.PERSONAL_DATA_EXPORT_RETENTION_MS + 1; f.cache.reload().cleanupPersonalDataExportCache(); assert.equal(file.exists, false); }
  });
  for (const reason of ['normal', 'stale', 'no-consent', 'busy', 'missing', 'changed', 'late-account']) await test(`Actual UI export callback: ${reason}`, async () => {
    let active = reason !== 'stale'; const events = [];
    const globals = { current: () => active, review: reason === 'missing' ? null : { items: [] }, consent: reason !== 'no-consent', pending: { current: reason === 'busy' }, ownerId: 'owner', recipientId: 'peer', t: value => value,
      setBusy: value => events.push(['busy', value]), setFailed: value => events.push(['failed', value]), setConsent: value => events.push(['consent', value]), setReview: value => events.push(['review', value]),
      readUncertainApiMessageExport: async () => { if (reason === 'changed') throw Error('changed'); if (reason === 'late-account') active = false; return 'private'; },
      saveChatDraftDataExport: async (read, guard, title, kind) => { guard(); await read(); guard(); assert.equal(kind, 'message'); events.push(['exported']); },
    };
    await callback('exportFile', globals)();
    assert.equal(events.some(([event]) => event === 'exported'), reason === 'normal');
    if (reason === 'changed') assert.ok(events.some(([event, value]) => event === 'review' && value === null));
    if (reason === 'late-account') assert.equal(events.filter(([event]) => event === 'review' || event === 'consent').length, 0);
  });
  const stop = (f, review, guard = () => true) => f.api.stopUncertainApiMessageAttempts('owner', 'peer', review, guard);
  await test('Explicit stop preserves original entries, unknown fields, drafts and unrelated keys', async () => {
    const f = await setup({ mediaUri: 'https://private.invalid/photo' });
    change(f, data => { data.extension = { future: true }; data.items[0].extension = ['original']; });
    f.memory.set('private-draft', 'newer typing'); f.memory.set('other-owner', 'untouched');
    const original = JSON.parse(f.memory.get(key)), review = await f.inspect();
    await stop(f, review);
    const stored = JSON.parse(f.memory.get(key));
    assert.deepEqual(stored.items, original.items); assert.deepEqual(stored.extension, original.extension);
    assert.deepEqual(stored.stoppedAttemptIds, original.items.map(item => item.clientMessageId));
    assert.equal(f.memory.get('private-draft'), 'newer typing'); assert.equal(f.memory.get('other-owner'), 'untouched');
    assert.ok(!f.calls.some(([op]) => op === 'remove'));
    assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer')).length, 0);
    const restarted = f.runtime(project, true);
    assert.equal((await restarted.loadPendingLiveMessages('owner', 'peer')).length, 0);
    assert.equal((await f.inspect()).items[0].stopped, true);
    assert.equal(JSON.parse(await f.read(await f.inspect())).deliveryStatus, 'unknown');
  });
  await test('New prepare, confirmation and clearing retain stopped originals and envelope extensions', async () => {
    const f = await setup(); change(f, data => { data.extension = 42; });
    const original = JSON.parse(f.memory.get(key)).items[0]; await stop(f, await f.inspect());
    const next = await f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'A different message' });
    assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer')).length, 1);
    await f.api.confirmPendingLiveMessage('owner', 'peer', next.clientMessageId);
    await f.api.clearPendingLiveMessage('owner', 'peer', next.clientMessageId);
    const stored = JSON.parse(f.memory.get(key)); assert.deepEqual(stored.items, [original]); assert.equal(stored.extension, 42);
    await assert.rejects(f.api.confirmPendingLiveMessage('owner', 'peer', original.clientMessageId));
    assert.equal(await f.api.clearPendingLiveMessage('owner', 'peer', original.clientMessageId), false);
    assert.deepEqual(JSON.parse(f.memory.get(key)), stored);
  });
  for (const bound of [false, true]) await test(`Stopped content cannot get a replacement ID, including bound=${bound}`, async () => {
    const f = await setup(); await stop(f, await f.inspect()); const before = [...f.memory];
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Private saved text' }, bound ? { scope: JSON.stringify(['live', 'owner', 'peer', '', 'api:' + project]), generation: 'new-generation' } : undefined), /was stopped/);
    assert.deepEqual([...f.memory], before);
  });
  for (const delta of [{ type: 'text' }, { text: '  Private saved text  ' }, { sharedPostId: '' }, { recipientIsSynthetic: false }, { mediaAssetId: 'unused-api-metadata', mediaStoragePath: 'unused-api-path' }]) await test(`Equivalent API content is not a new send: ${JSON.stringify(delta)}`, async () => {
    const f = await setup(); await stop(f, await f.inspect()); const before = [...f.memory];
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Private saved text', ...delta }), /was stopped/);
    assert.deepEqual([...f.memory], before);
  });
  for (const [fields, text] of [[{ type: 'image', mediaUri: 'https://private.invalid/photo' }, 'Shared an image'], [{ type: 'voice', mediaUri: 'https://private.invalid/voice' }, 'Voice message'], [{ sharedPostId: 'post' }, 'Shared a post'], [{ sharedProfileId: 'profile' }, 'Shared a profile'], [{ sharedEventId: 'event' }, 'Shared an event'], [{ sharedServiceId: 'service' }, 'Shared a service']]) await test(`API-generated text remains the same stopped content: ${text}`, async () => {
    const f = await setup({ ...fields, text: '' }); await stop(f, await f.inspect()); const before = [...f.memory];
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', ...fields, text }), /was stopped/);
    assert.deepEqual([...f.memory], before);
  });
  await test('Original bound generation stays blocked, editing to a new generation permits different text', async () => {
    const f = await setup(); const binding = { scope: JSON.stringify(['live', 'owner', 'peer', '', 'api:' + project]), generation: 'original' };
    change(f, data => { const item = data.items[0]; item.draft = binding; item.fingerprint = JSON.stringify([item.payload, binding.scope, binding.generation]); });
    await stop(f, await f.inspect());
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Changed text' }, binding), /was stopped/);
    assert.ok(await f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'Changed text' }, { ...binding, generation: 'edited' }));
  });
  await test('Fifty stopped entries do not consume the fifty active-message slots', async () => {
    const f = await setup(); change(f, data => { data.items = Array.from({ length: 50 }, (_, i) => ({ ...data.items[0], clientMessageId: 'old-' + i })); });
    await stop(f, await f.inspect());
    for (let i = 0; i < 50; i++) await f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'new-' + i });
    assert.equal((await f.api.loadPendingLiveMessages('owner', 'peer')).length, 50);
    assert.equal((await f.inspect()).items.length, 50);
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'overflow' }), /Too many/);
  });
  await test('An imported active duplicate of a stopped attempt cannot be replayed', async () => {
    const f = await setup(); await stop(f, await f.inspect());
    change(f, data => { data.items.push({ ...data.items[0], clientMessageId: 'another-attempt', apiSendVersion: 1 }); });
    const before = [...f.memory]; await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /was stopped/);
    assert.deepEqual([...f.memory], before);
  });
  await test('Oversized next queue is rejected before changing saved data', async () => {
    const f = await setup(); await stop(f, await f.inspect()); const before = [...f.memory];
    await assert.rejects(f.api.preparePendingLiveMessage('owner', { recipientId: 'peer', text: 'x'.repeat(2500000) }), /too much space/);
    assert.deepEqual([...f.memory], before);
  });
  for (const kind of ['null', 'string', 'duplicate', 'foreign', 'modern', 'confirmed', 'supabase']) await test(`Invalid stop metadata cannot unlock or overwrite ${kind} queue`, async () => {
    const f = await setup(); change(f, data => {
      data.stoppedAttemptIds = [data.items[0].clientMessageId];
      if (kind === 'null') data.stoppedAttemptIds = null;
      if (kind === 'string') data.stoppedAttemptIds = 'invalid';
      if (kind === 'duplicate') data.stoppedAttemptIds.push(data.items[0].clientMessageId);
      if (kind === 'foreign') data.stoppedAttemptIds = ['foreign'];
      if (kind === 'modern') data.items[0].apiSendVersion = 1;
      if (kind === 'confirmed') data.items[0].confirmed = true;
    });
    if (kind === 'supabase') { const data = JSON.parse(f.memory.get(key)); data.project = project; f.memory.set(key.replace('api:', ''), JSON.stringify(data)); }
    const before = [...f.memory], api = kind === 'supabase' ? f.runtime(project) : f.api;
    await assert.rejects(api.loadPendingLiveMessages('owner', 'peer')); assert.deepEqual([...f.memory], before);
  });
  for (const kind of ['changed', 'removed', 'added-legacy']) await test(`Stop refuses a ${kind} snapshot without writes`, async () => {
    const f = await setup(), review = await f.inspect();
    if (kind === 'changed') f.memory.set(key, f.memory.get(key) + ' ');
    if (kind === 'removed') f.memory.delete(key);
    if (kind === 'added-legacy') f.memory.set(oldKey, JSON.stringify({ version: 2, items: [{}] }));
    const before = [...f.memory]; f.calls.length = 0; await assert.rejects(stop(f, review));
    assert.deepEqual([...f.memory], before); assert.ok(f.calls.every(([op]) => op === 'read'));
  });
  for (const kind of ['forged', 'clone', 'owner', 'recipient', 'project', 'restart']) await test(`Stop rejects a review from ${kind} context before touching storage`, async () => {
    const f = await setup(), review = await f.inspect(); f.calls.length = 0;
    const api = ['restart', 'project'].includes(kind) ? f.runtime(kind === 'project' ? other : project, true) : f.api;
    await assert.rejects(api.stopUncertainApiMessageAttempts(kind === 'owner' ? 'foreign' : 'owner', kind === 'recipient' ? 'other' : 'peer', kind === 'forged' ? { items: [] } : kind === 'clone' ? JSON.parse(JSON.stringify(review)) : review, () => true));
    assert.equal(f.calls.length, 0);
  });
  for (const phase of ['before', 'legacy-read', 'queue-read']) await test(`Stop ignores stale account at ${phase}`, async () => {
    const f = await setup(), review = await f.inspect(), before = [...f.memory]; let active = phase !== 'before';
    const get = f.memory.get.bind(f.memory); f.memory.get = name => { if (name === (phase === 'legacy-read' ? oldKey : phase === 'queue-read' ? key : 'none')) active = false; return get(name); };
    await assert.rejects(stop(f, review, () => active)); assert.deepEqual([...f.memory], before);
  });
  for (const phase of ['before-write', 'after-write', 'readback-fails', 'account-after-write']) await test(`Interrupted stop preserves evidence: ${phase}`, async () => {
    const f = await setup(), review = await f.inspect(), original = f.memory.get(key); let active = true, wrote = false;
    const set = f.memory.set.bind(f.memory), get = f.memory.get.bind(f.memory);
    f.memory.set = (name, value) => {
      if (phase === 'before-write') throw Error('disk full');
      set(name, value); wrote = true;
      if (phase === 'account-after-write') { active = false; return f.memory; }
      throw Error('write reply lost');
    };
    f.memory.get = name => { if (phase === 'readback-fails' && wrote) throw Error('read unavailable'); return get(name); };
    if (phase === 'after-write') await stop(f, review, () => active);
    else await assert.rejects(stop(f, review, () => active));
    f.memory.set = set; f.memory.get = get;
    if (phase === 'before-write') { assert.equal(get(key), original); await assert.rejects(f.api.loadPendingLiveMessages('owner', 'peer'), /need review/); }
    else { assert.equal((await f.runtime(project, true).loadPendingLiveMessages('owner', 'peer')).length, 0); assert.deepEqual(JSON.parse(get(key)).items, JSON.parse(original).items); }
  });
  await test('Double stop serializes and stale second confirmation cannot replace newer state', async () => {
    const f = await setup(), review = await f.inspect();
    const outcomes = await Promise.allSettled([stop(f, review), stop(f, review)]);
    assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(f.calls.filter(([op]) => op === 'write').length, 1);
    const refreshed = await f.inspect(); f.calls.length = 0; await stop(f, refreshed);
    assert.equal(f.calls.filter(([op]) => op === 'write').length, 0);
  });
  for (const reason of ['normal', 'stale', 'no-consent', 'busy', 'missing', 'all-stopped', 'changed', 'read-fails', 'late-account']) await test(`Actual UI stop callback: ${reason}`, async () => {
    let active = reason !== 'stale'; const events = [];
    const globals = { current: () => active, review: reason === 'missing' ? null : { items: [{ stopped: reason === 'all-stopped' }] }, stopConsent: reason !== 'no-consent', pending: { current: reason === 'busy' }, ownerId: 'owner', recipientId: 'peer',
      setBusy: value => events.push(['busy', value]), setStopFailed: value => events.push(['failed', value]), setStopConsent: value => events.push(['consent', value]), setConsent: value => events.push(['exportConsent', value]), setReview: value => events.push(['review', value]),
      stopUncertainApiMessageAttempts: async () => { if (reason === 'changed') throw Error('changed'); events.push(['stopped']); if (reason === 'late-account') active = false; },
      inspectUncertainApiMessages: async () => { if (reason === 'read-fails') throw Error('read failed'); return { items: [{ stopped: true }] }; },
    };
    await callback('stopAttempts', globals)();
    assert.equal(events.some(([event]) => event === 'stopped'), ['normal', 'read-fails', 'late-account'].includes(reason));
    if (reason === 'normal') assert.ok(events.some(([event, value]) => event === 'review' && value?.items[0].stopped));
    if (['changed', 'read-fails'].includes(reason)) assert.ok(events.some(([event, value]) => event === 'failed' && value === true));
    if (reason === 'late-account') assert.equal(events.filter(([event]) => event === 'review' || event === 'consent').length, 0);
  });
  const failures = results.filter(r => r.status !== 'PASS');
  console.log(JSON.stringify({ scope: 'Isolated actual source and file-share fixtures; no network or real accounts.', checks: results.length, passed: results.length - failures.length, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
