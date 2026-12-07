const assert = require('node:assert/strict');
const { fixture, OWNER, OTHER, key, removalKey, installation, registered, deferred } = require('./push-registration-account-check.cjs');
const legacyKey = 'kurdlove_push_installation_id';
const currentKey = 'kurdlove.push.installation.v2';
const record = id => JSON.stringify({ version: 2, id });
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  for (const platform of ['ios', 'android']) {
    await test(`${platform}: malformed stored installation cannot be sent or silently replaced`, async () => {
      const f = fixture({ platform }); f.state.secure.set(legacyKey, 'PRIVATE MALFORMED ID');
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.ids, 0);
      assert.equal(f.state.secure.get(legacyKey), 'PRIVATE MALFORMED ID');
    });
    await test(`${platform}: a silent secure write failure cannot register a non-durable installation`, async () => {
      const f = fixture({ platform }); f.state.afterSecure = async (type, k) => { if (type === 'write') f.state.secure.delete(k); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.calls.length, 0);
    });
    await test(`${platform}: unavailable secure storage stops before allocating an installation`, async () => {
      const f = fixture({ platform }); f.state.available = false;
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.ids, 0);
    });
    await test(`${platform}: interrupted removal journal cannot be reported as a successful disable`, async () => {
      const f = fixture({ platform }); f.state.afterStorage = async (type, k) => { if (type === 'write' && k === removalKey(OWNER)) f.state.storage.delete(k); };
      await assert.rejects(f.native.unregisterForPushNotifications(OWNER)); assert.equal(f.state.calls.length, 0);
    });
    await test(`${platform}: first registration stores a versioned, verified device-only ID`, async () => {
      const f = fixture({ platform }); assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'registered');
      assert.equal(f.state.secure.get(currentKey), record(installation(1))); assert.equal(f.state.secure.has(legacyKey), false);
      assert.equal(f.state.secureOps.filter(op => op.type === 'write').length, 1);
      for (const op of f.state.secureOps.filter(op => op.key === currentKey)) {
        assert.equal(JSON.stringify(op.options), JSON.stringify({ keychainService: currentKey, keychainAccessible: 7 }));
      }
      assert.equal(f.state.calls[0].payload.push_installation_id, installation(1));
      assert.equal([...f.state.storage.values()].some(value => value.includes(installation(1))), false);
    });
    await test(`${platform}: validated legacy identity migrates without rotating the remote installation`, async () => {
      const f = fixture({ platform }); const oldId = installation(90); f.state.secure.set(legacyKey, oldId);
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'registered');
      assert.equal(f.state.ids, 0); assert.equal(f.state.secure.get(currentKey), record(oldId)); assert.equal(f.state.secure.has(legacyKey), false);
      assert.equal(f.state.calls[0].payload.push_installation_id, oldId);
      const removal = f.state.secureOps.findIndex(op => op.type === 'remove' && op.key === legacyKey);
      const write = f.state.secureOps.findIndex(op => op.type === 'write' && op.key === currentKey);
      assert.ok(removal > write); assert.ok(f.state.secureOps.slice(write + 1, removal).some(op => op.type === 'read' && op.key === currentKey));
      assert.equal(f.state.secureOps.some(op => op.type === 'write' && op.key === legacyKey), false);
    });
    const invalidRecords = ['', '{broken', 'null', '[]', '1', record('not-a-uuid'), record('00000000-0000-0000-0000-000000000000'),
      JSON.stringify({ version: 3, id: installation(1) }), JSON.stringify({ version: 2, id: installation(1), extra: true }),
      `{"version":1,"version":2,"id":"${installation(1)}"}`, 'x'.repeat(129)];
    for (const [index, raw] of invalidRecords.entries()) {
      await test(`${platform}: unsupported current installation ${index + 1} remains unchanged and blocks registration`, async () => {
        const f = fixture({ platform }); f.state.secure.set(currentKey, raw); f.state.secure.set(legacyKey, installation(91));
        const result = await f.native.registerForPushNotifications(OWNER); assert.equal(result.status, 'error');
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.ids, 0); assert.equal(f.state.secure.get(currentKey), raw);
        assert.equal(f.state.secure.get(legacyKey), installation(91)); assert.equal(f.state.secureOps.some(op => op.type === 'remove' || op.type === 'write'), false);
      });
    }
    await test(`${platform}: conflicting valid copies are preserved without choosing an identity`, async () => {
      const f = fixture({ platform }); f.state.secure.set(currentKey, record(installation(1))); f.state.secure.set(legacyKey, installation(2));
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 0);
      assert.equal(f.state.secure.get(currentKey), record(installation(1))); assert.equal(f.state.secure.get(legacyKey), installation(2));
    });
    for (const stage of ['available', 'current-read', 'legacy-read', 'new-write', 'new-readback', 'legacy-remove', 'legacy-remove-ack']) {
      await test(`${platform}: interrupted ${stage} migration is retryable with the original ID`, async () => {
        const f = fixture({ platform }); const id = installation(90); f.state.secure.set(legacyKey, id); let currentReads = 0;
        f.state.beforeSecure = async (type, k) => {
          if (type === 'read' && k === currentKey) currentReads += 1;
          if ((stage === 'available' && type === 'available') || (stage === 'current-read' && type === 'read' && k === currentKey)
            || (stage === 'legacy-read' && type === 'read' && k === legacyKey) || (stage === 'new-write' && type === 'write')
            || (stage === 'new-readback' && currentReads === 2 && type === 'read' && k === currentKey)
            || (stage === 'legacy-remove' && type === 'remove')) throw Error('PRIVATE STORE FAILURE');
        };
        f.state.afterSecure = async type => { if (stage === 'legacy-remove-ack' && type === 'remove') throw Error('PRIVATE STORE FAILURE'); };
        const failed = await f.native.registerForPushNotifications(OWNER); assert.equal(failed.status, 'error'); assert.equal(failed.message.includes('PRIVATE'), false);
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.ids, 0);
        const restarted = fixture({ platform, secure: f.state.secure, storage: f.state.storage });
        assert.equal((await restarted.native.registerForPushNotifications(OWNER)).status, 'registered');
        assert.equal(restarted.state.calls[0].payload.push_installation_id, id); assert.equal(restarted.state.ids, 0);
        assert.equal(f.state.secure.has(legacyKey), false); assert.equal(f.state.secure.get(currentKey), record(id));
      });
    }
    await test(`${platform}: lost new-write acknowledgement never rotates a persisted fresh identity`, async () => {
      const f = fixture({ platform }); f.state.afterSecure = async type => { if (type === 'write') throw Error('write acknowledged late'); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 0);
      const restarted = fixture({ platform, secure: f.state.secure, storage: f.state.storage });
      assert.equal((await restarted.native.registerForPushNotifications(OWNER)).status, 'registered');
      assert.equal(restarted.state.ids, 0); assert.equal(restarted.state.calls[0].payload.push_installation_id, installation(1));
    });
    await test(`${platform}: wrong secure readback preserves the legacy source without remote activity`, async () => {
      const f = fixture({ platform }); f.state.secure.set(legacyKey, installation(90));
      f.state.afterSecure = async (type, k) => { if (type === 'write') f.state.secure.set(k, record(installation(91))); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 0);
      assert.equal(f.state.secure.get(legacyKey), installation(90));
    });
    await test(`${platform}: changing the legacy snapshot during migration prevents its deletion`, async () => {
      const f = fixture({ platform }); f.state.secure.set(legacyKey, installation(90));
      f.state.afterSecure = async type => { if (type === 'write') f.state.secure.set(legacyKey, installation(91)); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 0);
      assert.equal(f.state.secure.get(legacyKey), installation(91)); assert.equal(f.state.secureOps.some(op => op.type === 'remove'), false);
    });
    await test(`${platform}: silent legacy deletion failure keeps migration incomplete`, async () => {
      const f = fixture({ platform }); f.state.secure.set(legacyKey, installation(90));
      f.state.afterSecure = async (type, k) => { if (type === 'remove') f.state.secure.set(k, installation(90)); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 0);
      assert.equal(f.state.secure.get(currentKey), record(installation(90))); assert.equal(f.state.secure.get(legacyKey), installation(90));
    });
    await test(`${platform}: completed identity is revalidated when the keystore later becomes unavailable`, async () => {
      const f = fixture({ platform }); await f.native.registerForPushNotifications(OWNER); f.state.available = false;
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 1);
      f.state.available = true; assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'registered'); assert.equal(f.state.ids, 1);
    });
    await test(`${platform}: account changes preserve the device identity but cannot finish the previous registration`, async () => {
      const f = fixture({ platform }), entered = deferred(), gate = deferred();
      f.state.afterSecure = async type => { if (type === 'write') { entered.resolve(); await gate.promise; } };
      const pending = f.native.registerForPushNotifications(OWNER); await entered.promise; f.state.user = OTHER; gate.resolve();
      assert.equal((await pending).status, 'error'); assert.equal(f.state.calls.length, 0);
      assert.equal((await f.native.registerForPushNotifications(OTHER)).status, 'registered');
      assert.equal(f.state.calls[0].payload.push_installation_id, installation(1)); assert.equal(f.state.ids, 1);
    });
    await test(`${platform}: migration keeps pending disable linked to the same remote installation`, async () => {
      const f = fixture({ platform }); const id = installation(90); f.state.secure.set(legacyKey, id); f.state.failRpc = true;
      await assert.rejects(f.native.unregisterForPushNotifications(OWNER)); assert.equal(f.state.storage.get(removalKey(OWNER)), id);
      const restarted = fixture({ platform, secure: f.state.secure, storage: f.state.storage });
      assert.equal(await restarted.native.retryPendingPushRemoval(OWNER), true);
      assert.equal(restarted.state.calls[0].payload.push_installation_id, id); assert.equal(f.state.secure.get(currentKey), record(id));
    });
    for (const [index, invalid] of ['', 'PRIVATE MALFORMED JOURNAL', installation(90)].entries()) {
      await test(`${platform}: conflicting or malformed removal journal ${index + 1} cannot be overwritten by disable or enable`, async () => {
        const f = fixture({ platform }); f.state.storage.set(removalKey(OWNER), invalid);
        await assert.rejects(f.native.unregisterForPushNotifications(OWNER));
        assert.equal((await f.native.registerForPushNotifications(OWNER)).status, index < 2 ? 'unresolved' : 'error');
        assert.equal(f.state.calls.length, 0); assert.equal(f.state.storage.get(removalKey(OWNER)), invalid);
      });
    }
    await test(`${platform}: a changed removal journal during network activity is retained`, async () => {
      const f = fixture({ platform }); f.state.afterRpc = async () => { f.state.storage.set(removalKey(OWNER), installation(90)); };
      await assert.rejects(f.native.unregisterForPushNotifications(OWNER));
      assert.equal(f.state.storage.get(removalKey(OWNER)), installation(90)); assert.equal(f.state.storage.has(key(OWNER)), false);
    });
    for (const stage of ['state-write', 'journal-remove']) {
      await test(`${platform}: silent ${stage} failure cannot finish disable and remains retryable`, async () => {
        const f = fixture({ platform }); f.state.storage.set(key(OWNER), JSON.stringify(registered));
        f.state.afterStorage = async (type, k) => {
          if (stage === 'state-write' && type === 'write' && k === key(OWNER)) f.state.storage.set(k, JSON.stringify(registered));
          if (stage === 'journal-remove' && type === 'remove' && k === removalKey(OWNER)) f.state.storage.set(k, installation(1));
        };
        await assert.rejects(f.native.unregisterForPushNotifications(OWNER)); assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
        f.state.afterStorage = async () => {}; assert.equal(await f.native.retryPendingPushRemoval(OWNER), true);
        assert.equal(f.state.storage.has(removalKey(OWNER)), false);
      });
    }
    await test(`${platform}: local-only disable preserves a pending real-device removal`, async () => {
      const f = fixture({ platform }); f.state.storage.set(removalKey(OWNER), installation(90));
      await f.native.unregisterForPushNotifications(OWNER, { registerDevice: false });
      assert.equal(f.state.calls.length, 0); assert.equal(f.state.storage.get(removalKey(OWNER)), installation(90));
    });
    await test(`${platform}: lost enabled-state persistence is reported as an error rather than registered`, async () => {
      const f = fixture({ platform }); f.state.afterStorage = async (type, k) => { if (type === 'write' && k === key(OWNER)) f.state.storage.delete(k); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error'); assert.equal(f.state.calls.length, 1);
      assert.equal(f.state.secure.get(currentKey), record(installation(1)));
    });
    await test(`${platform}: a new journal arriving during re-enable is not erased`, async () => {
      const f = fixture({ platform }); f.state.afterRpc = async () => { f.state.storage.set(removalKey(OWNER), installation(90)); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.storage.get(removalKey(OWNER)), installation(90));
    });
    await test(`${platform}: failed journal removal after re-enable retains retry evidence`, async () => {
      const f = fixture({ platform }); f.state.storage.set(removalKey(OWNER), installation(1));
      f.state.afterStorage = async (type, k) => { if (type === 'remove' && k === removalKey(OWNER)) f.state.storage.set(k, installation(1)); };
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.storage.get(removalKey(OWNER)), installation(1));
    });
    await test(`${platform}: silent registration cleanup failure does not report successful clearing`, async () => {
      const f = fixture({ platform }); f.state.storage.set(key(OWNER), JSON.stringify(registered));
      f.state.afterStorage = async (type, k) => { if (type === 'remove' && k === key(OWNER)) f.state.storage.set(k, JSON.stringify(registered)); };
      await assert.rejects(f.native.clearStoredPushRegistration(OWNER));
    });
    await test(`${platform}: corruption after successful registration cannot reuse a cached identity`, async () => {
      const f = fixture({ platform }); await f.native.registerForPushNotifications(OWNER); f.state.secure.set(currentKey, 'damaged');
      assert.equal((await f.native.registerForPushNotifications(OWNER)).status, 'error');
      assert.equal(f.state.calls.length, 1); assert.equal(f.state.ids, 1); assert.equal(f.state.secure.get(currentKey), 'damaged');
    });
    await test(`${platform}: malformed legacy evidence is not discarded just because a valid current copy exists`, async () => {
      const f = fixture({ platform }); f.state.secure.set(currentKey, record(installation(1))); f.state.secure.set(legacyKey, 'damaged');
      await assert.rejects(f.native.unregisterForPushNotifications(OWNER)); assert.equal(f.state.calls.length, 0);
      assert.equal(f.state.secure.get(legacyKey), 'damaged'); assert.equal(f.state.secure.get(currentKey), record(installation(1)));
    });
    await test(`${platform}: a delayed final disable acknowledgement cannot succeed for a replaced account`, async () => {
      const f = fixture({ platform });
      f.state.afterStorage = async (type, k) => { if (type === 'remove' && k === removalKey(OWNER)) f.state.user = OTHER; };
      await assert.rejects(f.native.unregisterForPushNotifications(OWNER));
      assert.equal(f.state.storage.has(key(OTHER)), false); assert.equal(f.state.calls.length, 1);
    });
  }
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
