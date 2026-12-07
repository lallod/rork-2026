const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { fixture, OWNER, OTHER, key, removalKey, registered, installation } = require('./push-registration-account-check.cjs');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function unchanged(f, surface, entries) {
  const api = f[surface];
  const read = await api.fetchStoredPushRegistration(OWNER);
  assert.equal(read.status, 'unresolved'); assert.equal(read.token, undefined);
  assert.equal((await api.registerForPushNotifications(OWNER)).status, 'unresolved');
  await assert.rejects(api.savePushRegistration(OWNER, registered));
  await assert.rejects(api.clearStoredPushRegistration(OWNER));
  await assert.rejects(api.unregisterForPushNotifications(OWNER));
  assert.equal((await api.sendLocalPushTest(OWNER)).status, 'unresolved');
  assert.deepEqual([...f.state.storage], entries);
  assert.equal(f.state.storageOps.some(op => op.type !== 'read'), false);
  assert.equal(f.state.calls.length, 0); assert.equal(f.state.apiCalls.length, 0);
  assert.equal(f.state.prompts, 0); assert.equal(f.state.schedules.length, 0);
  assert.equal(f.state.secureOps.length, 0);
}
async function main() {
  const corrupt = ['', '{', 'null', '[]', 'false', '0', JSON.stringify({ ...registered, token: '' }),
    JSON.stringify({ ...registered, token: 1 }), JSON.stringify({ ...registered, updatedAt: 'invalid' }),
    JSON.stringify({ ...registered, status: 'unknown' }), JSON.stringify({ ...registered, futureVersion: 4 }),
    JSON.stringify({ ...registered, message: 'x'.repeat(1025) }), 'x'.repeat(8193)];
  for (const surface of ['native', 'web']) {
    for (const [index, raw] of corrupt.entries()) await test(`${surface}: corrupt registration ${index + 1} is unresolved and preserved`, async () => {
      const f = fixture(); f.state.storage.set(key(OWNER, { surface }), raw);
      await unchanged(f, surface, [...f.state.storage]);
    });
    for (const prefix of ['kurdlove_push_registration:', 'kurdlove_push_removal:']) {
      for (const raw of ['', JSON.stringify(registered), 'PRIVATE UNKNOWN BYTES']) await test(`${surface}: unbound ${prefix} presence, ${raw.length} bytes`, async () => {
        const f = fixture(); f.state.storage.set(prefix + OWNER, raw);
        await unchanged(f, surface, [...f.state.storage]);
        assert.equal(await f[surface].retryPendingPushRemoval(OWNER), false);
        assert.equal(f.state.calls.length, 0);
      });
    }
    for (const raw of ['', 'wrong-id', JSON.stringify({ installation: installation(1) })]) await test(`${surface}: malformed removal is unresolved without deleting registration`, async () => {
      const f = fixture(); f.state.storage.set(key(OWNER, { surface }), JSON.stringify(registered));
      f.state.storage.set(removalKey(OWNER, { surface }), raw);
      await unchanged(f, surface, [...f.state.storage]);
    });
    await test(`${surface}: missing metadata permits a fresh explicit registration`, async () => {
      const f = fixture(); assert.equal(await f[surface].fetchStoredPushRegistration(OWNER), null);
      assert.equal((await f[surface].registerForPushNotifications(OWNER)).status, surface === 'native' ? 'registered' : 'unavailable');
    });
    await test(`${surface}: another account's unbound data cannot be adopted or block this account`, async () => {
      const f = fixture(); const old = `kurdlove_push_registration:${OTHER}`; f.state.storage.set(old, 'other-owner');
      assert.equal(await f[surface].fetchStoredPushRegistration(OWNER), null);
      await f[surface].registerForPushNotifications(OWNER);
      assert.equal(f.state.storage.get(old), 'other-owner');
      assert.equal(f.state.storageOps.some(op => op.key === old), false);
    });
    await test(`${surface}: valid current-scoped metadata is independent of unbound legacy bytes`, async () => {
      const f = fixture(); await f[surface].savePushRegistration(OWNER, registered);
      const old = `kurdlove_push_registration:${OWNER}`; f.state.storage.set(old, 'unproven-old-backend');
      assert.equal((await f[surface].fetchStoredPushRegistration(OWNER)).status, 'registered');
      await f[surface].clearStoredPushRegistration(OWNER);
      assert.equal((await f[surface].fetchStoredPushRegistration(OWNER)).status, 'unresolved');
      assert.equal(f.state.storage.get(old), 'unproven-old-backend');
    });
    await test(`${surface}: I/O failure cannot become successful registration or overwrite data`, async () => {
      const f = fixture(); f.state.failRead = true;
      await assert.rejects(f[surface].fetchStoredPushRegistration(OWNER));
      assert.equal((await f[surface].registerForPushNotifications(OWNER)).status, 'unresolved');
      assert.equal(f.state.storage.size, 0); assert.equal(f.state.calls.length, 0); assert.equal(f.state.prompts, 0);
    });
    await test(`${surface}: corruption inserted during permission flow is not overwritten`, async () => {
      const f = fixture(); const k = key(OWNER, { surface }); let injected = false;
      f.state.afterStorage = type => {
        if (type === 'read' && !injected) { injected = true; f.state.storage.set(k, 'NEW CORRUPT BYTES'); }
      };
      await f[surface].registerForPushNotifications(OWNER).catch(() => {});
      assert.equal(f.state.storage.get(k), 'NEW CORRUPT BYTES');
      assert.equal(f.state.calls.length, 0);
    });
  }
  await test('Known scoped removal remains retryable without adopting legacy identity', async () => {
    const f = fixture(); const old = `kurdlove_push_removal:${OWNER}`;
    f.state.storage.set(old, 'unknown-remote-target'); f.state.storage.set(removalKey(OWNER), installation(7));
    const status = await f.native.fetchStoredPushRegistration(OWNER);
    assert.equal(status.status, 'error'); assert.match(status.message, /pending/);
    assert.equal(await f.native.retryPendingPushRemoval(OWNER), true);
    assert.equal(f.state.calls[0].payload.push_installation_id, installation(7));
    assert.equal(f.state.storage.get(old), 'unknown-remote-target');
  });
  const root = path.resolve(__dirname, '..');
  const files = ['lib/notifications/pushRegistrationStorage.ts', 'lib/notifications/pushNotifications.ts', 'lib/notifications/pushNotifications.web.ts', 'app/settings-detail.tsx', 'app/(tabs)/profile/settings.tsx'];
  const report = { task: 'B04', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, results,
    hashes: Object.fromEntries(files.map(file => [file, createHash('sha256').update(fs.readFileSync(path.join(root, 'rork-2026-main/expo', file))).digest('hex')])),
    limits: ['Isolated real source, in-memory storage and mocked network; no native/device/provider or remote recovery acceptance.', 'Unbound data stays quarantined; no owner/backend is inferred, no old registration is remotely revoked.'] };
  if (process.argv.includes('--record')) {
    const dir = path.join(root, 'docs/verification/b04-metadata-2026-09-30'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
