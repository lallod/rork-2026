const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSafetyStore } = require('./lib/local-safety-storage-fixture.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');

const folder = 'docs/verification/b05-local-safety-2026-10-04';
const address = 'kurdlove:local-moderation:v2:' + JSON.stringify(['https://fixture.invalid', 'owner-a']);
const notices = 'kurdlove_local_notifications';
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const request = () => ({ id: 'request-a', category: 'profile', title: 'Request', reason: 'Reason', reportedBy: 'Member',
  reportedAt: 'Just now', severity: 'medium', status: 'open', target: 'target-a' });
const notice = (id = 'notice-a', extra = {}) => ({ id, type: 'comment', userId: 'actor', userName: 'Member',
  userAvatar: '', message: 'Message', timeAgo: 'Just now', read: false, ...extra });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}

async function fixture(platform) {
  const base = await coverFixture(platform), calls = [], state = { mode: 'normal' };
  const storage = {
    getAllKeys: base.storage.getAllKeys,
    getItem: base.storage.getItem,
    setItem: async (key, value) => { calls.push(['set', key]); await base.storage.setItem(key, value); },
    removeItem: async key => {
      calls.push(['remove', key]);
      if (state.mode === 'reject-remove') throw Error('fixture delete unavailable');
      if (state.mode === 'ignore-remove') return;
      await base.storage.removeItem(key);
      if (state.mode === 'lost-remove-ack') throw Error('fixture acknowledgement lost');
    },
  };
  const protection = draftEncryptionFixture(storage, platform, new Map(), { coverStorage: base.files.storage });
  const options = { protection, platform, coverStorage: base.files.storage };
  return { ...base, storage, protection, calls, state,
    moderation: loadSafetyStore('moderation', storage, options),
    notifications: loadSafetyStore('notifications', storage, options),
    seedModeration: () => base.memory.set(address, JSON.stringify({ version: 1, project: 'https://fixture.invalid',
      ownerId: 'owner-a', items: [request()], future: { image: base.uri } })),
  };
}

async function main() {
  const prior = JSON.parse(fs.readFileSync(path.join(folder, 'sources.json'), 'utf8'));
  const sourceIdentity = prior.sources.map(row => ({ file: row.file, matches: hash(row.file) === row.sha256 }));
  assert.ok(sourceIdentity.every(row => row.matches), 'Delivered source changed before review');
  const exports = JSON.parse(fs.readFileSync(path.join(folder, 'exports.json'), 'utf8'));
  const artifactIdentity = [...exports.platforms.map(row => row.bundle), ...exports.web]
    .map(row => ({ file: row.file, matches: hash(path.join(exports.artifactRoot, row.file)) === row.sha256 }));
  assert.ok(artifactIdentity.every(row => row.matches), 'Delivered export changed before review');

  for (const platform of ['ios', 'android']) {
    for (const mode of ['reject-remove', 'ignore-remove']) await test(`${platform}: ${mode} preserves ciphertext and managed image`, async () => {
      const f = await fixture(platform); f.seedModeration(); await f.moderation.fetchLocalModerationItems('owner-a');
      const raw = f.memory.get(address), review = await f.moderation.reviewLocalModerationCleanup('owner-a', () => true);
      await f.lease.release(); f.state.mode = mode; await assert.rejects(review.clear());
      assert.equal(f.memory.get(address), raw); assert.equal((await f.collect()).removed, 0);
      f.state.mode = 'normal'; await (await f.moderation.reviewLocalModerationCleanup('owner-a', () => true)).clear();
      assert.equal(f.memory.has(address), false); assert.equal((await f.collect()).removed, 1);
    });
    await test(`${platform}: lost deletion acknowledgement requires review without recreating requests or retiring keys`, async () => {
      const f = await fixture(platform); f.seedModeration(); await f.moderation.fetchLocalModerationItems('owner-a');
      const beforeKeys = [...f.protection.secrets], review = await f.moderation.reviewLocalModerationCleanup('owner-a', () => true);
      await f.lease.release(); f.state.mode = 'lost-remove-ack'; await assert.rejects(review.clear());
      assert.equal(f.memory.has(address), false); const removals = f.calls.filter(row => row[0] === 'remove').length;
      f.state.mode = 'normal'; const empty = await f.moderation.reviewLocalModerationCleanup('owner-a', () => true);
      assert.equal(empty.count, 0); await empty.clear(); assert.equal(f.calls.filter(row => row[0] === 'remove').length, removals);
      assert.deepEqual([...f.protection.secrets], beforeKeys); assert.equal((await f.collect()).removed, 1);
    });
    await test(`${platform}: moderation removal cannot release another encrypted store's shared image`, async () => {
      const f = await fixture(platform); f.seedModeration(); await f.moderation.fetchLocalModerationItems('owner-a');
      await f.notifications.saveLocalNotifications('owner-b', [notice('shared', { userAvatar: f.uri })]);
      await f.lease.release(); await (await f.moderation.reviewLocalModerationCleanup('owner-a', () => true)).clear();
      assert.equal((await f.collect()).removed, 0); assert.equal((await f.notifications.fetchLocalNotifications('owner-b')).length, 1);
      await f.notifications.saveLocalNotifications('owner-b', []); assert.equal((await f.collect()).removed, 1);
    });
    await test(`${platform}: plaintext review stays read-only when the key provider is unavailable`, async () => {
      const f = await fixture(platform); f.seedModeration(); const raw = f.memory.get(address);
      f.protection.state.available = false; const review = await f.moderation.reviewLocalModerationCleanup('owner-a', () => true);
      assert.equal(review.count, 1); assert.equal(f.memory.get(address), raw); assert.equal(f.calls.length, 0);
      assert.equal(f.protection.state.calls.length, 0); assert.equal(f.protection.secrets.size, 0);
    });
    await test(`${platform}: equal notification IDs stay isolated and an acknowledged retry leaves ciphertext untouched`, async () => {
      const f = await fixture(platform);
      await f.notifications.saveLocalNotifications('owner-a', [notice('same', { future: { revision: 4 } })]);
      await f.notifications.saveLocalNotifications('owner-b', [notice('same')]);
      await f.notifications.markLocalNotificationsRead('owner-a', [notice('same')], 'same');
      const raw = f.memory.get(notices), sets = f.calls.filter(row => row[0] === 'set').length;
      await f.notifications.markLocalNotificationsRead('owner-a', [notice('same')], 'same');
      assert.equal(f.memory.get(notices), raw); assert.equal(f.calls.filter(row => row[0] === 'set').length, sets);
      const owned = await f.notifications.fetchLocalNotifications('owner-a'); assert.equal(owned[0].read, true);
      assert.equal(owned[0].future.revision, 4); assert.equal((await f.notifications.fetchLocalNotifications('owner-b'))[0].read, false);
    });
    await test(`${platform}: key restoration allows retry without replacing unreadable original bytes`, async () => {
      const f = await fixture(platform); await f.notifications.saveLocalNotifications('owner-a', [notice()]);
      const raw = f.memory.get(notices), savedKeys = [...f.protection.secrets]; f.protection.secrets.clear();
      await assert.rejects(f.notifications.markLocalNotificationsRead('owner-a', [notice()]));
      assert.equal(f.memory.get(notices), raw); for (const [key, value] of savedKeys) f.protection.secrets.set(key, value);
      const rows = await f.notifications.markLocalNotificationsRead('owner-a', [notice()]); assert.equal(rows.length, 1); assert.equal(rows[0].read, true);
    });
    await test(`${platform}: malformed other-recipient data cannot be discarded by marking current-recipient data`, async () => {
      const f = await fixture(platform), value = JSON.stringify([notice('a', { recipientId: 'owner-a' }), notice('b', { recipientId: 'owner-b', read: 'false' })]);
      await f.protection.api.writeDraftRecord(notices, null, value, 2000000, () => {}); const raw = f.memory.get(notices);
      await assert.rejects(f.notifications.markLocalNotificationsRead('owner-a', [notice('a')])); assert.equal(f.memory.get(notices), raw);
    });
  }
  const output = { checkedAt: new Date().toISOString(), ok: results.every(row => row.status === 'PASS'),
    passed: results.filter(row => row.status === 'PASS').length, total: results.length, sourceIdentity, artifactIdentity,
    reviewTest: { file: 'scripts/local-safety-review-check.cjs', sha256: hash('scripts/local-safety-review-check.cjs') },
    limitations: ['Real source/native lock/AES-GCM with simulated OS storage and files', 'No physical T19, live moderation or push delivery', 'Prior exports verified by hashes, not rebuilt'], results };
  if (process.argv.includes('--save-evidence')) fs.writeFileSync(path.join(folder, 'review-results.json'), JSON.stringify(output, null, 2) + '\n');
  console.log(JSON.stringify({ ...output, sourceIdentity: undefined, artifactIdentity: undefined, results: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (!output.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
