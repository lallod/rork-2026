const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, event } = require('./local-event-recovery-check.cjs');
const { lockFixture, sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const results = [];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
async function check(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }

async function heldWrite(f, operation, run) {
  const entered = deferred(), resume = deferred();
  f.state.beforeWrite = async () => { entered.resolve(); await resume.promise; };
  const pending = operation();
  await entered.promise;
  try { await run(); } finally { resume.resolve(); await pending; f.state.beforeWrite = undefined; }
}

async function main() {
  for (const platform of ['web', 'ios', 'android']) {
    await check(`${platform}: concurrent event writers cannot erase another cover reference`, async () => {
      const a = fixture(platform), b = a.fork();
      const first = { ...event(), cover: 'file:///cover-first.jpg' }, second = { ...event(), id: 'local-event-two', cover: 'file:///cover-second.jpg' };
      await heldWrite(a, () => a.events.prependLocalEvent(first), async () => {
        await assert.rejects(() => b.events.prependLocalEvent(second)); assert.equal(b.writes.length, 0);
      });
      await b.events.prependLocalEvent(second);
      assert.deepEqual([...await a.events.fetchLocalEventCoverReferences()].sort(), [first.cover, second.cover].sort());
    });
    await check(`${platform}: cleanup cannot read an empty reference list during publication`, async () => {
      const a = fixture(platform), b = a.fork();
      await heldWrite(a, () => a.events.prependLocalEvent(event()), async () => {
        await assert.rejects(() => b.events.fetchLocalEventCoverReferences());
      });
      assert.equal((await b.events.fetchLocalEventCoverReferences()).length, 1);
    });
    await check(`${platform}: a concurrent recovery writer cannot replace the retained draft`, async () => {
      const a = fixture(platform), b = a.fork(), second = { ...event(), id: 'local-event-two', cover: 'file:///second.jpg' };
      await heldWrite(a, () => a.save(), async () => {
        await assert.rejects(() => b.save(second)); assert.equal(b.writes.length, 0);
      });
      assert.equal((await b.api.readLocalEventRecovery('owner')).event.id, event().id);
      await assert.rejects(() => b.save(second));
    });
    await check(`${platform}: delayed discard cannot erase a newly retained cover`, async () => {
      const a = fixture(platform), b = a.fork(), next = { ...event(), id: 'local-event-two', cover: 'file:///next.jpg' };
      await a.save();
      await heldWrite(a, () => a.api.clearLocalEventRecovery('owner', event()), async () => {
        await assert.rejects(() => b.api.clearLocalEventRecovery('owner', event()));
        await assert.rejects(() => b.save(next));
      });
      await b.save(next); assert.equal((await a.api.readLocalEventRecovery('owner')).event.cover, next.cover);
    });
    await check(`${platform}: deleting an event cannot overwrite a concurrent addition`, async () => {
      const a = fixture(platform), b = a.fork(), next = { ...event(), id: 'local-event-two', cover: 'file:///next.jpg' };
      await a.events.prependLocalEvent(event());
      await heldWrite(a, () => a.events.removeLocalEvent(event().id, 'owner'), async () => {
        await assert.rejects(() => b.events.prependLocalEvent(next)); assert.equal(b.writes.length, 0);
      });
      await b.events.prependLocalEvent(next);
      assert.equal(await a.events.fetchLocalEvent(event().id), undefined);
      assert.equal((await a.events.fetchLocalEvent(next.id)).cover, next.cover);
    });
    await check(`${platform}: recovery reads do not misreport absence while a draft is being stored`, async () => {
      const a = fixture(platform), b = a.fork();
      await heldWrite(a, () => a.save(), async () => {
        await assert.rejects(() => b.api.readLocalEventRecovery('owner'), error => error instanceof b.api.LocalEventRecoveryAccessError);
      });
      assert.equal((await b.api.readLocalEventRecovery('owner')).event.id, event().id);
    });
    await check(`${platform}: another owner's journal is independent while the first is busy`, async () => {
      const a = fixture(platform), b = a.fork();
      await heldWrite(a, () => a.save(), async () => {
        await b.api.retainLocalEventRecovery('other', { ...event(), organizerId: 'other' }, '2099-12-12', '12:30');
      });
      assert.equal((await b.api.readLocalEventRecovery('other')).event.organizerId, 'other');
      assert.equal((await b.api.readLocalEventRecovery('owner')).event.organizerId, 'owner');
    });
    await check(`${platform}: legacy global event list uses one lock even across project contexts`, async () => {
      const a = fixture(platform), b = a.fork(); b.state.project = 'https://another.test';
      await heldWrite(a, () => a.events.prependLocalEvent(event()), async () => {
        await assert.rejects(() => b.events.prependLocalEvent({ ...event(), id: 'local-event-other' }));
      });
    });
    await check(`${platform}: account deletion waits for its journal writer to finish`, async () => {
      const a = fixture(platform), b = a.fork(), remove = b.api.captureLocalEventRecoveryDeletion('owner');
      await heldWrite(a, () => a.save(), async () => { await assert.rejects(remove); assert.equal(b.writes.length, 0); });
      assert.equal(await b.api.retryLocalEventRecoveryDeletions(), true);
      assert.equal(await a.api.readLocalEventRecovery('owner'), null);
      await assert.rejects(() => a.save());
    });
    await check(`${platform}: storage failures release ownership without clearing the saved reference`, async () => {
      const a = fixture(platform), b = a.fork(); await a.save(); a.state.fail = 'before-write';
      await assert.rejects(() => a.api.clearLocalEventRecovery('owner', event()));
      assert.equal((await b.api.readLocalEventRecovery('owner')).event.id, event().id);
      a.state.fail = null; await a.api.clearLocalEventRecovery('owner', event());
      assert.equal(await b.api.readLocalEventRecovery('owner'), null);
    });
    await check(`${platform}: lost write acknowledgement remains idempotent across runtimes`, async () => {
      const a = fixture(platform), b = a.fork(); a.state.fail = 'after-write';
      await a.events.prependLocalEvent(event()); await b.events.prependLocalEvent(event());
      assert.equal(a.writes.length, 1); assert.equal(b.writes.length, 0);
      await a.save(); await b.save(); assert.equal(a.writes.length, 2); assert.equal(b.writes.length, 0);
    });
    await check(`${platform}: same-runtime queued operations still complete in order`, async () => {
      const a = fixture(platform), one = event(), two = { ...event(), id: 'local-event-next' };
      await Promise.all([a.events.prependLocalEvent(one), a.events.prependLocalEvent(two)]);
      assert.equal((await a.events.fetchLocalEventCoverReferences()).length, 2);
      await Promise.all([a.save(), a.api.clearLocalEventRecovery('owner', one), a.save(two)]);
      assert.equal((await a.api.readLocalEventRecovery('owner')).event.id, two.id);
    });
  }
  const key = 'kurdlove_local_events', otherKey = 'kurdlove.event-recovery.v1.' + 'a'.repeat(64);
  for (const platform of ['web', 'ios', 'android']) {
    await check(`${platform}: exclusive guard never invokes a competing callback`, async () => {
      const shared = sharedLocks(), a = lockFixture(platform, shared), b = lockFixture(platform, shared), gate = deferred(); let calls = 0;
      const p = a.api.withLocalEventStorageLock(key, () => gate.promise); await tick();
      try { await assert.rejects(() => b.api.withLocalEventStorageLock(key, async () => calls++)); assert.equal(calls, 0); }
      finally { gate.resolve('original result'); assert.equal(await p, 'original result'); }
      assert.equal(await b.api.withLocalEventStorageLock(key, async () => 42), 42);
    });
    await check(`${platform}: rejected callback preserves its error and releases only its key`, async () => {
      const a = lockFixture(platform), error = Error('original operation error');
      await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => { throw error; }), value => value === error);
      await a.api.withLocalEventStorageLock(key, async () => a.api.withLocalEventStorageLock(otherKey, async () => 'ok'));
    });
    await check(`${platform}: no reentrant same-key access bypasses the guard`, async () => {
      const a = lockFixture(platform);
      await a.api.withLocalEventStorageLock(key, async () => {
        await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('nested callback')));
      });
      await a.api.withLocalEventStorageLock(key, async () => undefined);
    });
    for (const invalid of ['', '../escape', 'kurdlove.event-recovery.v1.owner', 'kurdlove_local_events/other']) {
      await check(`${platform}: rejects unknown lock target ${invalid}`, async () => {
        const a = lockFixture(platform); await assert.rejects(() => a.api.withLocalEventStorageLock(invalid, async () => assert.fail('callback')));
        assert.equal(a.shared.log.length, 0);
      });
    }
  }
  for (const hooks of [{ noLocks: true }, { noNavigator: true }]) await check(`Web without reliable locks fails closed: ${Object.keys(hooks)[0]}`, async () => {
    const a = lockFixture('web', sharedLocks(), hooks);
    await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
  });
  for (const platform of ['ios', 'android']) {
    await check(`${platform}: directory info without its final slash releases only the settled owned lock`, async () => {
      const a = lockFixture(platform, sharedLocks(), { directoryInfo: uri => ({ uri: uri.replace(/\/$/, ''), exists: true }) });
      await a.api.withLocalEventStorageLock(key, async () => 1);
      assert.equal(a.shared.files.size, 0);
      assert.equal(await a.api.withLocalEventStorageLock(key, async () => 2), 2);
      await lockFixture(platform, a.shared).api.withLocalEventStorageLock(key, async () => undefined);
    });
    for (const suffix of ['//', '/./', '/../', '.other/', '%2F']) {
      await check(`${platform}: directory identity is not widened to ${suffix}`, async () => {
        const a = lockFixture(platform, sharedLocks(), { directoryInfo: uri => ({ uri: uri.replace(/\/$/, '') + suffix, exists: true }) });
        await a.api.withLocalEventStorageLock(key, async () => undefined);
        assert.equal(a.shared.log.filter(row => row[0] === 'delete').length, 0);
        await assert.rejects(() => lockFixture(platform, a.shared).api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      });
    }
    await check(`${platform}: abandoning the caller never unlocks its unfinished native operation`, async () => {
      const shared = sharedLocks(), a = lockFixture(platform, shared), gate = deferred();
      const p = a.api.withLocalEventStorageLock(key, () => gate.promise); await tick();
      const b = lockFixture(platform, shared);
      try {
        await Promise.race([p, Promise.resolve('caller stopped waiting')]);
        await assert.rejects(() => b.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
        assert.equal(shared.log.filter(row => row[0] === 'delete').length, 0);
      } finally { gate.resolve(); await p; }
      await b.api.withLocalEventStorageLock(key, async () => undefined);
    });
    await check(`${platform}: unknown old lock after runtime reload is never stolen`, async () => {
      const shared = sharedLocks(), a = lockFixture(platform, shared, { markerError: true });
      await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      const before = [...shared.dirs], b = lockFixture(platform, shared);
      await assert.rejects(() => b.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      assert.deepEqual([...shared.dirs], before); assert.equal(shared.log.filter(row => row[0] === 'delete').length, 0);
    });
    await check(`${platform}: ambiguous lock acquisition does not run or delete unproven ownership`, async () => {
      const a = lockFixture(platform, sharedLocks(), { afterCreate(uri) { if (uri.endsWith('.lock/')) throw Error('lost mkdir acknowledgement'); } });
      await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      assert.equal(a.shared.log.filter(row => row[0] === 'delete').length, 0);
    });
    await check(`${platform}: known settled release failure is retried without replaying the write`, async () => {
      const a = lockFixture(platform), b = lockFixture(platform, a.shared); a.hooks.deleteError = true; let writes = 0;
      assert.equal(await a.api.withLocalEventStorageLock(key, async () => ++writes), 1);
      await assert.rejects(() => b.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      a.hooks.deleteError = false;
      assert.equal(await a.api.withLocalEventStorageLock(key, async () => ++writes), 2);
      await b.api.withLocalEventStorageLock(key, async () => undefined); assert.equal(writes, 2);
    });
    await check(`${platform}: lost release acknowledgement cannot erase a newer runtime's lock`, async () => {
      const a = lockFixture(platform, sharedLocks(), { afterDelete() { throw Error('lost delete acknowledgement'); } });
      await a.api.withLocalEventStorageLock(key, async () => undefined);
      const b = lockFixture(platform, a.shared), gate = deferred();
      const p = b.api.withLocalEventStorageLock(key, () => gate.promise); await tick();
      const before = [...a.shared.files];
      try { await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('callback'))); assert.deepEqual([...a.shared.files], before); }
      finally { gate.resolve(); await p; }
    });
    for (const kind of ['extra-file', 'extra-directory', 'marker-content', 'wrong-marker', 'list-error', 'directory-uri', 'directory-unknown', 'marker-uri', 'marker-unknown']) {
      await check(`${platform}: uncertain release preserves lock and unknown data (${kind})`, async () => {
        const a = lockFixture(platform);
        await a.api.withLocalEventStorageLock(key, async () => {
          const marker = [...a.shared.files.keys()][0], directory = marker.replace(/[^/]+$/, '');
          if (kind === 'extra-file') a.shared.files.set(directory + 'unrelated.jpg', 'private bytes');
          if (kind === 'extra-directory') a.shared.dirs.add(directory + 'unknown/');
          if (kind === 'marker-content') a.shared.files.set(marker, 'unknown bytes');
          if (kind === 'wrong-marker') { a.shared.files.delete(marker); a.shared.files.set(directory + 'other.owner', ''); }
          if (kind === 'list-error') a.hooks.listError = true;
          if (kind === 'directory-uri') a.hooks.directoryInfo = () => ({ uri: 'file:///elsewhere/', exists: true });
          if (kind === 'directory-unknown') a.hooks.directoryInfo = uri => ({ uri });
          if (kind === 'marker-uri') a.hooks.markerInfo = () => ({ uri: 'file:///elsewhere', exists: true });
          if (kind === 'marker-unknown') a.hooks.markerInfo = uri => ({ uri });
        });
        assert.equal(a.shared.log.filter(row => row[0] === 'delete').length, 0);
        await assert.rejects(() => lockFixture(platform, a.shared).api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
      });
    }
    await check(`${platform}: lock contains only an opaque marker, never account/event data`, async () => {
      const a = lockFixture(platform);
      await a.api.withLocalEventStorageLock(otherKey, async () => {
        const [uri, bytes] = [...a.shared.files][0];
        assert.match(uri, /\/kurdlove-event-store-locks-v1\/[a-f0-9]{64}\.lock\/[a-f0-9-]{36}\.owner$/);
        assert.equal(bytes, ''); assert.ok(!uri.includes(otherKey));
      });
      assert.equal(a.shared.files.size, 0);
    });
    await check(`${platform}: wrong hash or denied mkdir never starts a storage operation`, async () => {
      for (const hooks of [{ hash: '../escape' }, { beforeCreate() { throw Error('denied'); } }]) {
        const a = lockFixture(platform, sharedLocks(), hooks);
        await assert.rejects(() => a.api.withLocalEventStorageLock(key, async () => assert.fail('callback')));
        assert.equal(a.shared.log.filter(row => row[0] === 'delete').length, 0);
      }
    });
  }
  await check('Recovery gate routes access barriers to existing help without a discard action', () => {
    const source = fs.readFileSync('rork-2026-main/expo/components/LocalEventRecoveryGate.tsx', 'utf8');
    assert.match(source, /needsHelp: error => error instanceof InvalidLocalEventRecoveryError \|\| error instanceof LocalEventRecoveryAccessError/);
    assert.match(source, /store.needsHelp\(error\) \? "help" : "error"/);
    assert.match(source, /phase === "help" \? <TouchableOpacity testID="event-recovery-help"/);
    assert.match(source, /phase === "choice" \? <TouchableOpacity testID="event-recovery-discard"/);
  });
  console.log(JSON.stringify({ check: 'event-reference-coordination', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
