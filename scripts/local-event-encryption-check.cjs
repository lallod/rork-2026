const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { draftEncryptionFixture, loadLocalEventStore } = require('./lib/draft-encryption-fixture.cjs');
const { lockFixture } = require('./lib/event-storage-lock-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const MAX = 2_000_000;
const root = 'rork-2026-main/expo/lib/events/';
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const event = (id = 'event-a', extra = {}) => ({ id, organizerId: 'owner-a', title: 'Private gathering',
  description: 'Private description', cover: '', date: 'Oct 20, 2026', time: '18:00', location: 'Private location', city: 'Oslo',
  attendees: 1, maxAttendees: 20, organizer: 'Host', organizerAvatar: '', category: 'Culture', isRsvp: true, price: 'Free', ...extra });
const rsvp = (extra = {}) => ({ userId: 'owner-a', eventId: 'event-a', isGoing: true, updatedAt: '2026-10-04T12:00:00.000Z', ...extra });
const definitions = [
  { name: 'events', file: 'localEvents', key: 'kurdlove_local_events', original: () => [event()], empty: [],
    read: f => f.api.fetchLocalEvents(), write: f => f.api.prependLocalEvent(event('event-b')), change: f => f.api.removeLocalEvent('event-a', 'owner-a'),
    noOp: f => f.api.prependLocalEvent(event()), reconcile: true },
  { name: 'rsvps', file: 'localRsvps', key: 'kurdlove_local_event_rsvps', original: () => [rsvp()], empty: {},
    read: f => f.api.fetchLocalEventRsvps('owner-a'), write: f => f.api.saveLocalEventRsvp('owner-a', 'event-b', true),
    change: f => f.api.saveLocalEventRsvp('owner-a', 'event-a', false), noOp: f => f.api.saveLocalEventRsvp('owner-a', 'event-a', true), reconcile: false },
  { name: 'visibility', file: 'localEventVisibilityState', key: 'kurdlove_local_event_visibility_state',
    original: () => ({ 'event-a': { status: 'hidden' } }), empty: {}, read: f => f.api.fetchLocalEventVisibilityState(),
    write: f => f.api.updateLocalEventVisibilityState('event-b', 'pending'), change: f => f.api.updateLocalEventVisibilityState('event-a', 'published'),
    noOp: f => f.api.updateLocalEventVisibilityState('event-a', 'hidden'), reconcile: true },
];
function fixture(d, platform, options = {}) {
  const memory = options.memory ?? new Map(), calls = [], state = { hook: async () => {} };
  const storage = options.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async getAllKeys() { return [...memory.keys()]; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key); memory.set(key, value); await state.hook('ack', key); },
    async removeItem(key) { calls.push(['remove', key]); memory.delete(key); },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage, platform);
  const locks = lockFixture(platform);
  const runtime = () => loadLocalEventStore(root + d.file + '.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: storage },
    './localEventStorageLock': locks.api,
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.some(value => typeof value === 'string' && value.includes('[hidden-qa]')) },
  } }, protection);
  return { memory, storage, protection, calls, state, runtime, api: runtime(), locks,
    seed: value => memory.set(d.key, value), raw: () => memory.get(d.key),
    decoded: () => protection.api.readDraftRecord(d.key, memory.get(d.key), MAX),
    value: () => protection.readRecord(d.key, MAX), writes: () => calls.filter(row => row[0] === 'set').length };
}
const results = [];
async function test(name, run) {
  let timer;
  try {
    await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 15_000); })]);
    results.push({ name, status: 'PASS' });
  } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
async function main() {
  for (const d of definitions) for (const platform of ['ios', 'android', 'web']) {
    const check = (name, run) => test(`${platform}/${d.name}: ${name}`, run);
    await check('absent data stays absent without secure key access', async () => {
      const f = fixture(d, platform); f.protection.state.available = false;
      assert.deepEqual(copy(await d.read(f)), d.empty); assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new write at the same address survives runtime restart', async () => {
      const f = fixture(d, platform); await d.write(f); assert.deepEqual([...f.memory.keys()], [d.key]);
      if (platform !== 'web') { assert.equal(JSON.parse(f.raw()).format, 'kurdlove.private-draft'); assert.ok(!f.raw().includes('event-b')); }
      const before = copy(await d.read(f)); f.api = f.runtime(); assert.deepEqual(copy(await d.read(f)), before);
    });
    await check('migration retains exact bytes, Unicode and unknown fields', async () => {
      const f = fixture(d, platform), value = d.original(), target = Array.isArray(value) ? value[0] : value['event-a'];
      target.future = { text: '\u0626\u06ce\u0645\u06d5', revision: 7 }; const raw = JSON.stringify(value, null, 2); f.seed(raw);
      await d.read(f); assert.equal(await f.decoded(), raw); const writes = f.writes();
      f.api = f.runtime(); await d.read(f); assert.equal(f.writes(), writes);
    });
    await check('same-state retry migrates legacy without changing payload', async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original(), null, 2); f.seed(raw); await d.noOp(f);
      assert.equal(await f.decoded(), raw); const stored = f.raw(), writes = f.writes(); await d.noOp(f);
      assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    const invalid = ['', ' ', 'null', 'false', '1', '{broken', '[null]', d.name === 'visibility' ? '[]' : '{}'];
    for (const raw of invalid) await check(`corrupt original remains intact: ${raw}`, async () => {
      const f = fixture(d, platform); f.seed(raw);
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes() + f.protection.secrets.size, 0);
    });
    for (const committed of [false, true]) await check(`${committed ? 'lost acknowledgement' : 'failed write'} preserves desired-state retry`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async phase => { if (phase === (committed ? 'ack' : 'set')) throw Error('disk failed'); };
      if (committed && d.reconcile) await d.write(f); else await assert.rejects(d.write(f));
      if (!committed) assert.equal(f.raw(), raw);
      f.state.hook = async () => {}; await d.write(f); const value = await f.value();
      assert.equal(Array.isArray(value) ? value.length : Object.keys(value).length, 2);
    });
    await check('read error blocks writes and does not poison queue', async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async phase => { if (phase === 'get') throw Error('unavailable'); };
      await assert.rejects(d.write(f)); assert.equal(f.raw(), raw); f.state.hook = async () => {}; await d.write(f);
    });
    await check('queued concurrent operations retain different entries', async () => {
      const f = fixture(d, platform), gate = deferred(), entered = deferred(); f.seed(JSON.stringify(d.original())); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = d.write(f); await entered.promise; const second = d.change(f); gate.resolve(); await Promise.all([first, second]);
      const value = await f.value();
      if (d.name === 'events') assert.deepEqual(value.map(row => row.id), ['event-b']);
      if (d.name === 'rsvps') { assert.equal(value.find(row => row.eventId === 'event-a').isGoing, false); assert.equal(value.length, 2); }
      if (d.name === 'visibility') { assert.equal(value['event-a'].status, 'published'); assert.equal(value['event-b'].status, 'pending'); }
    });
    if (platform === 'web') {
      await check('web does not touch native key store', async () => {
        const f = fixture(d, platform); await d.write(f); await d.read(f); assert.equal(f.protection.state.calls.length, 0);
      });
      continue;
    }
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) await check(`migration failure at ${phase} preserves original`, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.protection.state.hook = async current => { if (current === phase) throw Error('secret provider detail'); };
      await assert.rejects(d.read(f), error => !error.message.includes('secret provider detail'));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), 0); f.protection.state.hook = async () => {}; await d.read(f); assert.equal(await f.decoded(), raw);
    });
    for (const fault of ['missing-key', 'bad-key', 'wrong-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) await check(`${fault} never authorizes reset`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f);
      const key = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(d.key).digest('hex');
      if (fault === 'missing-key') f.protection.secrets.clear();
      if (fault === 'bad-key') f.protection.secrets.set(key, 'bad');
      if (fault === 'wrong-key') f.protection.secrets.set(key, 'ab'.repeat(32));
      if (fault === 'unavailable') f.protection.state.available = false;
      if (fault === 'tampered') { const value = JSON.parse(f.raw()), bytes = Buffer.from(value.combined, 'base64'); bytes[18] ^= 1; value.combined = bytes.toString('base64'); f.seed(JSON.stringify(value)); }
      if (fault === 'truncated') f.seed(f.raw().slice(0, -8));
      if (fault === 'future-envelope') f.seed(JSON.stringify({ ...JSON.parse(f.raw()), version: 99 }));
      const raw = f.raw(), writes = f.writes(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), writes); assert.ok(!f.calls.some(row => row[0] === 'remove'));
    });
    for (const phase of ['encrypt', 'decrypt']) await check(`replacement during ${phase} is not overwritten`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f);
      const changed = JSON.stringify(d.original(), null, 2);
      f.protection.state.hook = async current => { if (current === phase) f.seed(changed); };
      await assert.rejects(phase === 'encrypt' ? d.write(f) : d.read(f)); assert.equal(f.raw(), changed);
    });
    await check('cross-address ciphertext is rejected even with copied key', async () => {
      const f = fixture(d, platform), other = d.key + '.other', key = address => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex');
      await f.protection.api.writeDraftRecord(other, null, JSON.stringify(d.original()), MAX, () => {});
      f.seed(f.memory.get(other)); f.protection.secrets.set(key(d.key), f.protection.secrets.get(key(other)));
      const raw = f.raw(); await assert.rejects(d.read(f)); assert.equal(f.raw(), raw);
    });
    await check('authenticated but invalid schema stays intact', async () => {
      const f = fixture(d, platform); await f.protection.api.writeDraftRecord(d.key, null, '{"broken":true}', MAX, () => {});
      const raw = f.raw(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
    });
    for (const over of [false, true]) await check(`Unicode payload ${over ? 'over' : 'at'} limit`, async () => {
      const f = fixture(d, platform), value = d.original(), target = Array.isArray(value) ? value[0] : value['event-a']; target.future = '';
      target.future = '\u0626'.repeat(MAX - JSON.stringify(value).length + Number(over)); const raw = JSON.stringify(value); f.seed(raw);
      if (over) { await assert.rejects(d.read(f)); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0); }
      else { await d.read(f); assert.equal(await f.decoded(), raw); }
    });
  }
  const [events, rsvps, visibility] = definitions;
  for (const platform of ['ios', 'android', 'web']) {
    await test(`${platform}: hidden, duplicate-display and ownerless events retained without ownership adoption`, async () => {
      const f = fixture(events, platform), rows = [event(), event('duplicate'), event('[hidden-qa]'), event('legacy', { organizerId: undefined, future: { keep: true } })];
      f.seed(JSON.stringify(rows)); const shown = await events.read(f); assert.equal(shown.length, 2);
      await assert.rejects(f.api.removeLocalEvent('legacy', 'owner-a')); await assert.rejects(f.api.removeLocalEvent('event-a', 'other'));
      await events.write(f); assert.deepEqual((await f.value()).slice(1), copy(rows));
    });
    await test(`${platform}: queued event input is snapshotted before awaiting storage`, async () => {
      const f = fixture(events, platform), gate = deferred(), entered = deferred(); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = events.write(f); await entered.promise; const row = event('original', { future: { keep: true } });
      const second = f.api.prependLocalEvent(row); row.id = 'changed'; row.future.keep = false; gate.resolve(); await Promise.all([first, second]);
      assert.equal((await f.value())[0].id, 'original'); assert.equal((await f.value())[0].future.keep, true);
    });
    await test(`${platform}: RSVP recipient and delimiter identities remain distinct`, async () => {
      const f = fixture(rsvps, platform), rows = [rsvp({ userId: 'a|b', eventId: 'c' }), rsvp({ userId: 'a', eventId: 'b|c', isGoing: false, future: true })];
      f.seed(JSON.stringify(rows)); assert.equal((await f.api.fetchLocalEventRsvps('a'))['b|c'], false);
      await f.api.saveLocalEventRsvp('a|b', 'c', false); const value = await f.value(); assert.deepEqual(value[1], rows[1]); assert.equal(value[0].isGoing, false);
    });
    await test(`${platform}: prototype-like visibility keys remain own properties`, async () => {
      const f = fixture(visibility, platform); await f.api.updateLocalEventVisibilityState('__proto__', 'hidden');
      await f.api.updateLocalEventVisibilityState('constructor', 'pending'); const value = await f.api.fetchLocalEventVisibilityState();
      assert.equal(Object.hasOwn(value, '__proto__'), true); assert.equal(value.__proto__.status, 'hidden'); assert.equal(value.constructor.status, 'pending');
    });
    for (const d of [events, rsvps]) await test(`${platform}/${d.name}: duplicate persisted identity cannot discard metadata`, async () => {
      const f = fixture(d, platform), value = d.original(); value.push({ ...value[0], future: true }); const raw = JSON.stringify(value); f.seed(raw);
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
    });
    for (const after of [false, true]) await test(`${platform}: RSVP abort ${after ? 'during read' : 'before read'} preserves original`, async () => {
      const f = fixture(rsvps, platform), controller = new AbortController(), raw = JSON.stringify(rsvps.original()); f.seed(raw);
      if (after) f.state.hook = async phase => { if (phase === 'get') controller.abort(); }; else controller.abort();
      await assert.rejects(f.api.fetchLocalEventRsvps('owner-a', controller.signal)); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
    });
    if (platform === 'web') continue;
    await test(`${platform}: RSVP abort during encryption prevents migration commit`, async () => {
      const f = fixture(rsvps, platform), controller = new AbortController(), raw = JSON.stringify(rsvps.original()); f.seed(raw);
      f.protection.state.hook = async phase => { if (phase === 'encrypt') controller.abort(); };
      await assert.rejects(f.api.fetchLocalEventRsvps('owner-a', controller.signal)); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
    });
    await test(`${platform}: event lock prevents another runtime from reading a migrating record`, async () => {
      const f = fixture(events, platform), gate = deferred(), entered = deferred(); f.seed(JSON.stringify(events.original())); let once = true;
      f.protection.state.hook = async phase => { if (phase === 'encrypt' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = events.read(f); await entered.promise; const other = f.runtime();
      try { await assert.rejects(other.fetchLocalEvents()); } finally { gate.resolve(); }
      await first; assert.equal((await other.fetchLocalEvents()).length, 1);
    });
    await test(`${platform}: actual native cover reference survives encryption until last event is removed`, async () => {
      const c = await coverFixture(platform), f = fixture(events, platform, c);
      await f.api.prependLocalEvent(event('one', { cover: c.uri })); await f.api.prependLocalEvent(event('two', { cover: c.uri }));
      assert.ok(!f.raw().includes(c.uri)); await c.lease.release(); assert.equal((await c.collect()).removed, 0);
      assert.deepEqual(copy(await f.api.fetchLocalEventCoverReferences()), [c.uri, c.uri]);
      await f.api.removeLocalEvent('one', 'owner-a'); assert.equal((await c.collect()).removed, 0);
      await f.api.removeLocalEvent('two', 'owner-a'); assert.equal((await c.collect()).removed, 1);
    });
  }
  const sources = [...definitions.map(d => root + d.file + '.ts'), root + 'localEventStorageLock.native.ts', root + 'localEventCoverStorage.native.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/lib/draft-encryption-fixture.cjs', 'scripts/local-event-encryption-check.cjs'];
  const output = { date: new Date().toISOString(), total: results.length, passed: results.filter(row => row.status === 'PASS').length,
    limitations: 'Actual store/encryption/lock/cover code with simulated OS services. Not physical iOS/Android backup or process-death acceptance.',
    sources: sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })), results };
  if (process.argv.includes('--save-evidence')) {
    const folder = 'docs/verification/b05-local-events-2026-10-04'; fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'results.json'), JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({ total: output.total, passed: output.passed, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (output.passed !== output.total) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, definitions };
