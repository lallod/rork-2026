const assert = require('node:assert/strict');
const { fixture, jpeg } = require('./native-event-cover-check.cjs');
const { fixture: recoveryFixture } = require('./local-event-recovery-check.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const results = [], week = 7 * 86400000, old = Date.now() - 2 * week;
const tick = () => new Promise(resolve => setImmediate(resolve));
const scratch = '12345678-1234-1234-1234-123456789abc.part';
async function seeded(options = {}) {
  const files = new Map(), metadata = new Map();
  const initial = fixture({ files });
  const saved = await initial.prepareLocalEventCover('file:///cache/cover.jpg', initial.scope);
  const prefix = saved.slice(0, saved.lastIndexOf('/') + 1);
  metadata.set(saved, { created: old, modified: old });
  const part = prefix + scratch; files.set(part, jpeg); metadata.set(part, { created: old, modified: old });
  const receipt = part.replace(/\.part$/, '.released'); files.set(receipt, new Uint8Array());
  const f = fixture({ files, metadata, ...options });
  return { ...f, saved, prefix, part, receipt, metadata };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  await test('Old settled scratch is deleted; final image is inventoried but never deleted', async () => {
    const f = await seeded(), result = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(result.status, 'complete'); assert.equal(result.removed, 1); assert.equal(result.retained, 1);
    assert.equal(f.files.has(f.part), false); assert.equal(f.files.has(f.saved), true);
    assert.deepEqual(f.calls.filter(row => row[0] === 'delete'), [['delete', f.part], ['delete', f.receipt]]);
    assert.ok(f.calls.findIndex(row => row[0] === 'journal') < f.calls.findIndex(row => row[0] === 'references'));
  });
  for (const kind of ['event', 'journal']) await test(`${kind} reference protects even a scratch filename`, async () => {
    let f; const options = kind === 'event' ? { references: async () => [f.part, f.saved] } : { journal: async () => ({ event: { cover: f.part } }) };
    f = await seeded(options); const result = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(result.removed, 0); assert.ok(f.files.has(f.part));
  });
  await test('References remain pinned for mounted drafts after a later journal discard', async () => {
    let f, journal = true; f = await seeded({ journal: async () => journal ? { event: { cover: f.part } } : null });
    await f.cleanupLocalEventCovers(f.scope); journal = false;
    const result = await f.cleanupLocalEventCovers(f.scope); assert.equal(result.removed, 0); assert.ok(f.files.has(f.part));
  });
  for (const kind of ['journal', 'references', 'list']) await test(`${kind} failure preserves all files`, async () => {
    const options = kind === 'list' ? { listError: true } : { [kind]: async () => { throw Error('private storage error'); } };
    const f = await seeded(options), result = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(result.status, 'skipped'); assert.equal(result.removed, 0); assert.equal(f.files.size, 3);
  });
  await test('Deletion failure preserves files and a later cleanup can retry', async () => {
    const options = { deleteError: true }, f = await seeded(options);
    const failed = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(failed.removed, 0); assert.equal(failed.status, 'skipped'); assert.ok(f.files.has(f.part));
    const later = fixture({ files: f.files, metadata: f.metadata });
    assert.equal((await later.cleanupLocalEventCovers(later.scope)).removed, 1);
  });
  await test('Partial scratch cleanup reports incomplete and retries only the remaining file', async () => {
    let blocked; const f = await seeded({ failDelete: uri => uri === blocked }); blocked = f.part;
    const other = f.prefix + '87654321-1234-1234-1234-123456789abc.part';
    f.files.set(other, jpeg); f.metadata.set(other, { created: old, modified: old });
    f.files.set(other.replace(/\.part$/, '.released'), new Uint8Array());
    const first = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(first.status, 'skipped'); assert.equal(first.removed, 1);
    assert.ok(f.files.has(f.part)); assert.ok(f.files.has(f.saved)); assert.equal(f.files.has(other), false);
    blocked = null; const second = await f.cleanupLocalEventCovers(f.scope);
    assert.equal(second.status, 'complete'); assert.equal(second.removed, 1); assert.ok(f.files.has(f.saved));
    assert.equal(f.calls.filter(row => row[0] === 'delete' && row[1] === other).length, 1);
  });
  for (const times of [
    { modified: null }, { modified: 0 }, { modified: -1 }, { modified: NaN }, { modified: Infinity },
    { modified: Date.now() }, { modified: Date.now() + week },
    { modified: old, created: Date.now() }, { modified: old, created: Date.now() + week },
    { modified: old, created: NaN }, { modified: old, created: -1 },
  ]) await test(`Unknown/fresh/future timestamps never authorize deletion: ${JSON.stringify(times)}`, async () => {
    const f = await seeded(); f.metadata.set(f.part, times);
    assert.equal((await f.cleanupLocalEventCovers(f.scope)).removed, 0); assert.ok(f.files.has(f.part));
  });
  await test('Only exact immediate-child owned names are considered; no recursive deletion', async () => {
    const f = await seeded(); f.files.delete(f.part);
    for (const name of ['photo.jpg', 'notes.part', 'sub/' + scratch, '../' + scratch, '12345678-1234-1234-1234-123456789abc.part.bak']) {
      const path = f.prefix + name; f.files.set(path, jpeg); f.metadata.set(path, { created: old, modified: old });
    }
    const before = f.files.size; assert.equal((await f.cleanupLocalEventCovers(f.scope)).removed, 0); assert.equal(f.files.size, before);
  });
  await test('Directories and mismatched returned paths are not deleted', async () => {
    const f = await seeded({ list: (prefix, { File, Directory }) => [new Directory(prefix, scratch), new File('file:///elsewhere/' + scratch)] });
    assert.equal((await f.cleanupLocalEventCovers(f.scope)).removed, 0); assert.equal(f.files.size, 3);
  });
  for (const owner of [undefined, null, 12, '', '../a']) await test(`Invalid cleanup owner cannot inspect files: ${owner}`, async () => {
    const f = await seeded(); const result = await f.cleanupLocalEventCovers({ ...f.scope, ownerId: owner });
    assert.equal(result.status, 'skipped'); assert.equal(f.calls.length, 0); assert.equal(f.files.size, 3);
    await assert.rejects(() => f.prepareLocalEventCover('file:///cache/cover.jpg', { ...f.scope, ownerId: owner }));
  });
  for (const change of ['owner', 'project']) await test(`Other ${change} directory is untouched`, async () => {
    const f = await seeded(); if (change === 'project') f.env.EXPO_PUBLIC_SUPABASE_URL = 'https://other.example.test';
    const result = await f.cleanupLocalEventCovers(change === 'owner' ? { ...f.scope, ownerId: 'other' } : f.scope);
    assert.equal(result.removed, 0); assert.equal(f.files.size, 3);
  });
  await test('Stale account performs no storage reads', async () => {
    const f = await seeded(); f.stale(); assert.equal((await f.cleanupLocalEventCovers(f.scope)).status, 'skipped'); assert.equal(f.calls.length, 0);
  });
  await test('Account departure during reference read prevents deletion', async () => {
    let release; const f = await seeded({ references: () => new Promise(done => { release = done; }) });
    const pending = f.cleanupLocalEventCovers(f.scope); await tick(); f.stale(); release([]);
    assert.equal((await pending).status, 'skipped'); assert.equal(f.files.size, 3);
  });
  await test('Concurrent cleanup calls do not race or double-delete', async () => {
    let release; const f = await seeded({ references: () => new Promise(done => { release = done; }) });
    const first = f.cleanupLocalEventCovers(f.scope); await tick(); assert.equal((await f.cleanupLocalEventCovers(f.scope)).status, 'skipped');
    release([]); assert.equal((await first).removed, 1); assert.equal(f.calls.filter(row => row[0] === 'delete' && row[1].endsWith('.part')).length, 1);
  });
  await test('Preparation in progress prevents cleanup, including after its caller times out', async () => {
    let release; const f = await seeded({ decode: () => new Promise(done => { release = done; }) });
    const preparing = f.prepareLocalEventCover('file:///cache/new.jpg', f.scope); await tick();
    assert.equal((await f.cleanupLocalEventCovers(f.scope)).status, 'skipped');
    f.expire(); await assert.rejects(preparing);
    assert.equal((await f.cleanupLocalEventCovers(f.scope)).status, 'skipped');
    release({ type: 'image/jpeg', size: jpeg.length, arrayBuffer: async () => jpeg.buffer }); await tick();
    assert.equal((await f.cleanupLocalEventCovers(f.scope)).removed, 1);
  });
  await test('A preparation starting during the scan invalidates that scan even if it finishes', async () => {
    let release; const f = await seeded({ references: () => new Promise(done => { release = done; }) });
    const cleanup = f.cleanupLocalEventCovers(f.scope); await tick(); await f.prepareLocalEventCover('file:///cache/new.jpg', f.scope);
    release([]); assert.equal((await cleanup).status, 'skipped'); assert.ok(f.files.has(f.part));
  });
  await test('Prepared cover stays pinned after handoff even without persisted references yet', async () => {
    const f = await seeded(); await f.prepareLocalEventCover(f.saved, f.scope);
    const result = await f.cleanupLocalEventCovers(f.scope); assert.equal(result.retained, 0); assert.ok(f.files.has(f.saved));
  });
  await test('Web cleanup never reads files or storage', async () => {
    const api = loadSource('rork-2026-main/expo/lib/events/localEventCover.ts', { imports: {
      'react-native': { Platform: { OS: 'web' } }, '@/lib/media/uploadMedia': { imageReferenceToBlob() { throw Error('unexpected'); } },
    } });
    const result = await api.cleanupLocalEventCovers({ ownerId: 'a', isCurrent: () => true });
    assert.equal(result.status, 'skipped'); assert.equal(result.removed, 0);
  });
  await test('Unfiltered references include duplicate, hidden and QA rows', async () => {
    const store = recoveryFixture(), raw = { id: 'local-event-1', title: 'Same', description: 'Details', cover: 'file:///one.jpg', startsAt: '2099-12-12T12:30:00.000Z', date: 'Dec 12', time: '12:30', location: 'Erbil', city: 'Erbil', attendees: 1, maxAttendees: 10, organizerId: 'a', organizer: 'Host', organizerAvatar: '', category: 'Cultural', isRsvp: true, price: 'Free', status: 'published' };
    await store.events.prependLocalEvent(raw);
    await store.events.prependLocalEvent({ ...raw, id: 'local-event-2', cover: 'file:///two.jpg', status: 'hidden' });
    await store.events.prependLocalEvent({ ...raw, id: 'local-event-qa-fixture', cover: 'file:///three.jpg' });
    assert.equal((await store.events.fetchLocalEvents()).length, 1);
    assert.deepEqual(Array.from(await store.events.fetchLocalEventCoverReferences()).sort(), ['file:///one.jpg', 'file:///three.jpg', 'file:///two.jpg']);
    const filtered = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore('rork-2026-main/expo/lib/events/localEvents.ts', { imports: {
      './localEventStorageLock': require('./lib/event-storage-lock-fixture.cjs').lockFixture('ios').api,
      './localEventCoverOwnership': loadSource('rork-2026-main/expo/lib/events/localEventCoverOwnership.ts'),
      '@react-native-async-storage/async-storage': { default: { getItem: async key => store.disk.get(key) ?? null } },
      '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => true },
    } });
    assert.equal((await filtered.fetchLocalEvents()).length, 0);
    assert.equal((await filtered.fetchLocalEventCoverReferences()).length, 3);
  });
  for (const mode of ['hung', 'rejected']) await test(`Actual gate load does not wait for ${mode} optional cleanup`, async () => {
    const file = 'rork-2026-main/expo/components/LocalEventRecoveryGate.tsx';
    const { node, source } = variableInitializer(file, 'load');
    const phases = [], pending = { current: false }, isCurrent = () => true;
    const { load } = evaluate('exports.load = ' + node.arguments[0].getText(source), file, { globals: {
      pending, choice: { current: true }, ownerId: 'a', account: { isCurrent },
      setPhase: value => phases.push(value), setRecord: value => assert.equal(value, null),
      store: {
        prepare: (owner, check) => { assert.equal(owner, 'a'); assert.equal(check, isCurrent); return mode === 'hung' ? new Promise(() => {}) : Promise.reject(Error('optional failure')); },
        read: async owner => { assert.equal(owner, 'a'); return null; }, needsHelp: () => false,
      },
    } });
    await load(); await tick(); assert.deepEqual(phases, ['loading', 'form']); assert.equal(pending.current, false);
  });
  for (const malformed of ['{bad', 'null', '{}', '[{}]']) await test(`Malformed full event store is not treated as no references: ${malformed}`, async () => {
    const store = recoveryFixture(); store.disk.set('kurdlove_local_events', malformed);
    await assert.rejects(() => store.events.fetchLocalEventCoverReferences()); assert.equal(store.disk.get('kurdlove_local_events'), malformed);
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
