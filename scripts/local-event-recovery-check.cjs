const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture, expression } = require('./creation-draft-safety-check.cjs');
const { lockFixture, sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const root = 'rork-2026-main/expo/', results = [];
const clone = value => JSON.parse(JSON.stringify(value));
const event = () => ({ id: 'local-event-fixture-1', title: 'Unfinished gathering', description: 'Private submitted draft', cover: '', startsAt: '2099-12-12T12:30:00.000Z', date: 'Dec 12, 2099', time: '12:30', location: 'Erbil', city: 'Erbil', attendees: 1, maxAttendees: 50, organizerId: 'owner', organizer: 'Host', organizerAvatar: '', category: 'Cultural', isRsvp: true, price: 'Free', status: 'published' });
function fixture(platform = 'web', shared = { disk: new Map(), secrets: new Map(), locks: sharedLocks() }) {
  const { disk, secrets } = shared, writes = [], calls = [];
  const state = { platform, available: true, fail: null, project: 'https://project.test' };
  const keyObject = bytes => ({ bytes, encoded: async () => bytes.toString('hex') });
  const imports = {
    'base64-js': require('../rork-2026-main/expo/node_modules/base64-js'),
    './localEventStorageLock': lockFixture(platform, shared.locks).api,
    './localEventCoverOwnership': shared.coverOwnership ?? loadSource(root + 'lib/events/localEventCoverOwnership.ts'),
    '@react-native-async-storage/async-storage': { default: {
      async getAllKeys() { if (state.fail === 'list') throw Error('list failed'); return [...disk.keys()]; },
      async getItem(key) { calls.push(['read', key]); if (state.fail === 'read') throw Error('sensitive native error'); return disk.get(key) ?? null; },
      async setItem(key, value) { calls.push(['write', key]); await state.beforeWrite?.(key, value); if (state.fail === 'before-write') throw Error('disk failed'); disk.set(key, value); writes.push([key, value]); if (state.fail === 'after-write') throw Error('lost ack'); },
    } },
    'react-native': { Platform: state },
    'expo-secure-store': { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only', isAvailableAsync: async () => state.available,
      getItemAsync: async key => secrets.get(key) ?? null,
      setItemAsync: async (key, value) => { if (state.fail === 'secret') throw Error('key error'); secrets.set(key, value); },
      deleteItemAsync: async key => { if (state.fail === 'delete-key') throw Error('key error'); secrets.delete(key); },
    },
    'expo-crypto': {
      CryptoDigestAlgorithm: { SHA256: 'sha256' }, digestStringAsync: async (_, value) => { await state.beforeHash?.(); return crypto.createHash('sha256').update(value).digest('hex'); },
      AESEncryptionKey: { generate: async () => keyObject(crypto.randomBytes(32)), import: async value => keyObject(Buffer.from(value, 'hex')) },
      AESSealedData: { fromCombined: value => {
        if (platform === 'android') assert.ok(ArrayBuffer.isView(value), 'Android fromCombined requires bytes');
        return Buffer.from(value, typeof value === 'string' ? 'base64' : undefined);
      } },
      aesEncryptAsync: async (bytes, key, { additionalData }) => {
        if (state.fail === 'encrypt') throw Error('cipher error');
        const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key.bytes, iv); cipher.setAAD(Buffer.from(additionalData));
        const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
        return { combined: async () => Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64') };
      },
      aesDecryptAsync: async (sealed, key, { additionalData }) => {
        const cipher = crypto.createDecipheriv('aes-256-gcm', key.bytes, sealed.subarray(0, 12)); cipher.setAuthTag(sealed.subarray(12, 28)); cipher.setAAD(Buffer.from(additionalData));
        return Buffer.concat([cipher.update(sealed.subarray(28)), cipher.final()]);
      },
    },
  };
  if (shared.coverStorage) imports['@/lib/events/localEventCoverStorage'] = shared.coverStorage;
  Object.defineProperty(state, 'OS', { get: () => state.platform });
  const protection = { api: loadSource(root + 'lib/onboarding/draftEncryption.ts', { imports, globals: { TextEncoder, TextDecoder } }) };
  const events = require('./lib/draft-encryption-fixture.cjs').loadLocalEventStore(root + 'lib/events/localEvents.ts', { imports: { ...imports, '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false } } }, protection);
  imports['./localEvents'] = events;
  const env = {}; Object.defineProperty(env, 'EXPO_PUBLIC_SUPABASE_URL', { get: () => state.project });
  const reload = () => loadSource(root + 'lib/events/localEventRecovery.ts', { imports, globals: { process: { env }, URL, TextEncoder, TextDecoder } });
  let api = reload();
  return { state, disk, secrets, writes, calls, events, shared, get api() { return api; }, reload() { api = reload(); return api; },
    fork: () => fixture(platform, shared),
    save: (value = event(), date = '2099-12-12', time = '12:30') => api.retainLocalEventRecovery('owner', value, date, time),
  };
}
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: reload restores exact immutable submitted record`, async () => {
      const f = fixture(platform), source = event(), saving = f.save(source); source.title = 'Changed after dispatch'; const saved = await saving;
      f.reload(); assert.deepEqual(clone(await f.api.readLocalEventRecovery('owner')), clone(saved)); assert.equal(saved.event.title, 'Unfinished gathering');
      assert.equal(f.writes.length, 1); if (platform !== 'web') assert.ok(!f.writes[0][1].includes('Private submitted draft'));
    });
    await test(`${platform}: same snapshot is a no-op; conflicting drafts never replace it`, async () => {
      const f = fixture(platform); await f.save(); await f.save();
      for (const patch of [{ id: 'local-event-other' }, { title: 'Other' }, { organizerId: 'other' }]) await assert.rejects(() => f.save({ ...event(), ...patch }));
      assert.equal(f.writes.length, 1);
    });
    await test(`${platform}: owners and projects are isolated`, async () => {
      const f = fixture(platform); await f.save(); assert.equal(await f.api.readLocalEventRecovery('other'), null);
      f.state.project = 'https://other.test'; assert.equal(await f.api.readLocalEventRecovery('owner'), null);
      await f.save(); assert.equal(f.writes.length, 2); f.state.project = 'https://project.test'; assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, event().id);
    });
    await test(`${platform}: lost acknowledgement is reconciled without another write`, async () => {
      const f = fixture(platform); f.state.fail = 'after-write'; await f.save(); assert.equal(f.writes.length, 1);
      await f.api.clearLocalEventRecovery('owner', event()); assert.equal(await f.api.readLocalEventRecovery('owner'), null); assert.equal(f.writes.length, 2);
    });
    await test(`${platform}: exact discard removes recovery but never the event`, async () => {
      const f = fixture(platform); await f.save(); await f.events.prependLocalEvent(event());
      await assert.rejects(() => f.api.clearLocalEventRecovery('other', event()));
      await assert.rejects(() => f.api.clearLocalEventRecovery('owner', { ...event(), title: 'Different' }));
      await f.api.clearLocalEventRecovery('owner', event()); f.reload(); assert.equal(await f.api.readLocalEventRecovery('owner'), null);
      assert.equal((await f.events.fetchLocalEvent(event().id)).title, event().title);
    });
    for (const raw of ['', '{broken', 'null', '{}', '[]']) await test(`${platform}: malformed stored bytes are preserved: ${raw}`, async () => {
      const f = fixture(platform); await f.save(); const key = f.writes[0][0]; f.disk.set(key, raw);
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => error instanceof f.api.InvalidLocalEventRecoveryError); await assert.rejects(() => f.save()); await assert.rejects(() => f.api.clearLocalEventRecovery('owner', event()));
      assert.equal(f.disk.get(key), raw); assert.equal(f.writes.length, 1);
    });
  }
  for (const failure of ['secret', 'encrypt']) await test(`Native ${failure} failure never falls back to plaintext`, async () => {
    const f = fixture('ios'); f.state.fail = failure; await assert.rejects(() => f.save(), /Could not restore event draft/); assert.equal(f.disk.size, 0);
  });
  await test('Unavailable secure storage prevents native retention', async () => { const f = fixture('ios'); f.state.available = false; await assert.rejects(() => f.save()); assert.equal(f.disk.size, 0); });
  for (const owner of [null, undefined, 123, '', 'a/b']) await test(`Invalid owner is rejected: ${String(owner)}`, async () => {
    const f = fixture(); await assert.rejects(() => f.api.readLocalEventRecovery(owner)); assert.equal(f.calls.length, 0);
  });
  await test('Device key cleanup failure leaves no recoverable draft and permits a fresh one', async () => {
    const f = fixture('ios'); await f.save(); f.state.fail = 'delete-key'; await f.api.clearLocalEventRecovery('owner', event());
    f.reload(); assert.equal(await f.api.readLocalEventRecovery('owner'), null); assert.equal(f.secrets.size, 1);
    await f.save({ ...event(), id: 'local-event-next' }); f.reload(); assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, 'local-event-next');
  });
  await test('Missing device key preserves ciphertext and rejects recovery', async () => {
    const f = fixture('ios'); await f.save(); const before = [...f.disk]; f.secrets.clear(); f.reload(); await assert.rejects(() => f.api.readLocalEventRecovery('owner')); await assert.rejects(() => f.save()); assert.deepEqual([...f.disk], before);
  });
  await test('Ciphertext tampering never resets storage', async () => {
    const f = fixture('ios'); await f.save(); const [key, value] = [...f.disk][0], envelope = JSON.parse(value), bytes = Buffer.from(envelope.combined, 'base64'); bytes[bytes.length - 1] ^= 1;
    envelope.combined = bytes.toString('base64'); const damaged = JSON.stringify(envelope); f.disk.set(key, damaged);
    await assert.rejects(() => f.api.readLocalEventRecovery('owner')); assert.equal(f.disk.get(key), damaged);
  });
  await test('Copied ciphertext is bound to its owner context', async () => {
    const f = fixture('ios'); await f.save(); const [key, value] = [...f.disk][0]; await f.api.retainLocalEventRecovery('other', { ...event(), organizerId: 'other' }, '2099-12-12', '12:30');
    const otherKey = [...f.disk.keys()].find(item => item !== key); f.disk.set(otherKey, value); f.secrets.set(otherKey + '.key', f.secrets.get(key + '.key'));
    await assert.rejects(() => f.api.readLocalEventRecovery('other'));
  });
  for (const patch of [{ title: '' }, { description: 'x'.repeat(4001) }, { maxAttendees: 0 }, { status: 'hidden' }, { token: 'not allowed' }, { organizer: 'ئ'.repeat(20000) }]) await test(`Invalid/oversized submitted payload: ${Object.keys(patch)[0]}`, async () => {
    const f = fixture(); await assert.rejects(() => f.save({ ...event(), ...patch })); assert.equal(f.disk.size, 0);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: inline picker image survives retention and module reload`, async () => {
    const f = fixture(platform), source = { ...event(), cover: 'data:image/jpeg;base64,' + Buffer.alloc(1024 * 1024, 13).toString('base64') };
    await f.save(source); f.reload(); assert.equal((await f.api.readLocalEventRecovery('owner')).event.cover, source.cover);
    if (platform !== 'web') assert.ok(![...f.disk.values()][0].includes('data:image/jpeg'));
  });
  for (const cover of ['data:image/jpeg;base64,???', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,' + Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64')]) await test(`Invalid or oversized inline image (${cover.length} characters)`, async () => {
    const f = fixture(); await assert.rejects(() => f.save({ ...event(), cover })); assert.equal(f.writes.length, 0);
  });
  for (const date of ['2099-02-31', '2099-13-01', 'wrong']) await test(`Invalid calendar input ${date}`, async () => { const f = fixture(); await assert.rejects(() => f.save(event(), date)); assert.equal(f.disk.size, 0); });
  await test('Same-runtime concurrent retain and clear do not lose a newer draft', async () => {
    const f = fixture(); await f.save(); const other = { ...event(), id: 'local-event-other' };
    await Promise.all([f.api.clearLocalEventRecovery('owner', event()), f.save(other)]);
    await assert.rejects(() => f.api.clearLocalEventRecovery('owner', event())); assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, other.id);
  });
  await test('Read failures release queue without erasing the saved draft', async () => {
    const f = fixture(); await f.save(); f.state.fail = 'read'; await assert.rejects(() => f.api.readLocalEventRecovery('owner'), /Could not restore event draft/); f.state.fail = null; assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, event().id);
  });
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: malformed deletion intent offers help without changing any bytes`, async () => {
      const f = fixture(platform); await f.save(); const key = f.writes[0][0]; f.disk.set(key + '.deleted', '{private invalid marker');
      const before = [...f.disk];
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => error instanceof f.api.InvalidLocalEventRecoveryError);
      assert.equal(await f.api.retryLocalEventRecoveryDeletions(), false); assert.deepEqual([...f.disk], before);
    });
    await test(`${platform}: temporary read failure is not labelled malformed and retry recovers`, async () => {
      const f = fixture(platform); await f.save(); f.state.fail = 'read';
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => !(error instanceof f.api.InvalidLocalEventRecoveryError) && error.message === 'Could not restore event draft');
      f.state.fail = null; assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, event().id);
    });
    await test(`${platform}: help state does not poison the queue after a valid record is restored`, async () => {
      const f = fixture(platform); await f.save(); const [key, original] = f.writes[0]; f.disk.set(key, '{invalid');
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => error instanceof f.api.InvalidLocalEventRecoveryError);
      f.disk.set(key, original); assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, event().id); assert.equal(f.writes.length, 1);
    });
  }
  for (const patch of [{ ownerId: 'other' }, { project: 'https://other.test' }, { version: 2 }, { event: { ...event(), title: '' } }]) {
    await test(`Invalid saved identity/schema is help-only: ${Object.keys(patch)[0]}`, async () => {
      const f = fixture(); await f.save(); const key = f.writes[0][0]; const raw = JSON.stringify({ ...JSON.parse(f.disk.get(key)), ...patch }); f.disk.set(key, raw);
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => error instanceof f.api.InvalidLocalEventRecoveryError);
      assert.equal(f.disk.get(key), raw); assert.equal(f.writes.length, 1);
    });
  }
  for (const platform of ['ios', 'android']) {
    await test(`${platform}: valid ciphertext containing an invalid record remains preserved`, async () => {
      const f = fixture(platform); await f.save(); const key = f.writes[0][0];
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(f.secrets.get(key + '.key'), 'hex'), iv);
      cipher.setAAD(Buffer.from(JSON.stringify(['kurdlove.event-recovery.v1', f.state.project, 'owner'])));
      const encrypted = Buffer.concat([cipher.update('{invalid'), cipher.final()]);
      const raw = JSON.stringify({ version: 1, combined: Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64') }); f.disk.set(key, raw);
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => error instanceof f.api.InvalidLocalEventRecoveryError);
      assert.equal(f.disk.get(key), raw); assert.equal(f.writes.length, 1);
    });
    await test(`${platform}: unavailable secure storage remains retryable, not a corruption diagnosis`, async () => {
      const f = fixture(platform); await f.save(); f.state.available = false;
      await assert.rejects(() => f.api.readLocalEventRecovery('owner'), error => !(error instanceof f.api.InvalidLocalEventRecoveryError));
      f.state.available = true; assert.equal((await f.api.readLocalEventRecovery('owner')).event.id, event().id);
    });
  }
  await test('Form never writes event before recovery retention succeeds', async () => {
    const form = formFixture('event', { local: true }); form.globals.retainLocalEventRecovery = async () => { throw Error('full'); };
    await form.save(); assert.ok(!form.calls.includes('create')); assert.equal(form.globals.isLocalEventPending, true);
  });
  await test('Account departure during retention prevents event write', async () => {
    const form = formFixture('event', { local: true }); form.globals.retainLocalEventRecovery = async () => form.stale(); await form.save(); assert.ok(!form.calls.includes('create')); assert.ok(!form.effects.some(effect => effect[0] === 'navigate'));
  });
  await test('Failed recovery cleanup never unlocks or navigates a pending form', async () => {
    const form = formFixture('event', { local: true }); form.globals.localEventAttempt.current = event(); form.globals.isLocalEventPending = true; form.globals.liveCurrentUserId = 'owner';
    form.globals.fetchLocalEvent = async () => undefined; form.globals.clearLocalEventRecovery = async () => { throw Error('full'); };
    await form.save(); assert.equal(form.globals.isLocalEventPending, true); assert.ok(form.globals.localEventAttempt.current); assert.ok(!form.effects.some(effect => effect[0] === 'navigate'));
  });
  await test('Recovered form initializes original publication identity', () => {
    const recovery = { event: event(), dateInput: '2099-12-12', timeInput: '12:30' }, globals = { recovery, useRef: value => value, useState: value => [value] };
    assert.equal(expression('event', 'localEventAttempt', globals).id, event().id);
    assert.equal(expression('event', 'publicationAttempts', globals).get('local-event'), 'fixture-1');
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, event };
