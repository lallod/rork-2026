const assert = require('node:assert/strict');
const { fixture, event } = require('./local-event-recovery-check.cjs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const fs = require('node:fs');
const { ts, evaluate, loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function save(f, owner = 'owner') { return f.api.retainLocalEventRecovery(owner, { ...event(), organizerId: owner }, '2099-12-12', '12:30'); }
const deleted = JSON.stringify({ version: 1, accountDeleted: true });
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: real root effect retries at startup/foreground and removes listeners`, async () => {
    const source = ts.createSourceFile('layout.tsx', fs.readFileSync('rork-2026-main/expo/app/_layout.tsx', 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const root = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'RootLayout');
    const effect = root.body.statements[0].expression.arguments[0];
    let attempts = 0, storyAttempts = 0, verificationAttempts = 0, draftAttempts = 0, outboxAttempts = 0, changes, listener, removed = false, stopped = false;
    const cleanup = loadSource('rork-2026-main/expo/lib/privacy/deviceRecoveryCleanup.ts', { imports: {
      './localCleanupStatus': loadSource('rork-2026-main/expo/lib/privacy/localCleanupStatus.ts'),
      '@/lib/events/localEventRecovery': { retryLocalEventRecoveryDeletions: async () => { attempts++; throw Error('storage unavailable'); } },
      '@/lib/events/liveEventRecovery': { retryLiveEventRecoveryDeletions: async () => true },
      '@/lib/services/liveServiceRecovery': { retryLiveServiceRecoveryDeletions: async () => true },
      '@/lib/services/serviceMediaEditRecovery': { retryServiceMediaEditRecoveryDeletions: async () => true },
      '@/lib/moderation/reportRecovery': { retryReportRecoveryDeletions: async () => true },
      '@/lib/stories/storyPublicationJournal': { retryStoryRecoveryDeletions: async () => { storyAttempts++; throw Error('storage unavailable'); } },
      '@/lib/supabase/verificationAttempt': { retryVerificationRecoveryDeletions: async () => { verificationAttempts++; throw Error('storage unavailable'); } },
      '@/lib/messages/chatDraft': { retryChatDraftDeletions: async () => { draftAttempts++; throw Error('storage unavailable'); } },
      '@/lib/messages/messageOutbox': { retryMessageOutboxDeletions: async () => { outboxAttempts++; throw Error('storage unavailable'); } },
      '@/lib/onboarding/onboardingDraft': { retryOnboardingDraftDeletions: async () => true },
    } });
    const run = evaluate(`module.exports = ${effect.getText(source)}`, 'effect.ts', { globals: {
      Platform: { OS: platform }, document: {}, window: { addEventListener: (_name, fn) => { listener = fn; }, removeEventListener: (_name, fn) => { assert.equal(fn, listener); listener = null; } },
      SplashScreen: { hideAsync: async () => {} }, startPersonalDataExportCleanup: () => () => { stopped = true; },
      recoverPendingMediaUploads: async () => {}, retryDeviceRecoveryCleanup: cleanup.retryDeviceRecoveryCleanup,
      AppState: { addEventListener: (_name, fn) => { changes = fn; return { remove: () => { removed = true; } }; } },
    } });
    const stop = run(); await tick(); assert.equal(attempts, 1);
    changes('background'); assert.equal(attempts, 1); changes('active'); await tick(); assert.equal(attempts, 2);
    if (platform === 'web') { listener(); await tick(); assert.equal(attempts, 3); }
    assert.equal(storyAttempts, attempts);
    assert.equal(verificationAttempts, attempts);
    assert.equal(draftAttempts, attempts);
    assert.equal(outboxAttempts, attempts);
    stop(); assert.equal(removed, true); assert.equal(stopped, true); assert.ok(!listener);
  });
  for (const platform of ['web', 'ios', 'android']) {
    await test(`${platform}: capture is inert; accepted deletion removes payload and blocks future writes after reload`, async () => {
      const f = fixture(platform); await save(f); const before = [...f.disk];
      const remove = f.api.captureLocalEventRecoveryDeletion('owner'); assert.deepEqual([...f.disk], before);
      await remove(); f.reload(); assert.equal(await f.api.readLocalEventRecovery('owner'), null);
      await assert.rejects(() => save(f)); assert.equal(f.secrets.size, 0);
      assert.ok([...f.disk.values()].every(value => value === deleted));
    });
    await test(`${platform}: another owner and project survive captured cleanup`, async () => {
      const f = fixture(platform); await save(f); await save(f, 'other');
      const remove = f.api.captureLocalEventRecoveryDeletion('owner');
      f.state.project = 'https://another.test'; await save(f); await remove();
      assert.ok(await f.api.readLocalEventRecovery('owner'));
      f.state.project = 'https://project.test'; assert.equal(await f.api.readLocalEventRecovery('owner'), null);
      assert.ok(await f.api.readLocalEventRecovery('other'));
    });
    await test(`${platform}: failed marker persistence blocks writes in memory and foreground retry completes`, async () => {
      const f = fixture(platform); await save(f); f.state.fail = 'before-write';
      await assert.rejects(f.api.captureLocalEventRecoveryDeletion('owner')());
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); await assert.rejects(() => save(f));
      f.state.fail = null; await f.api.retryLocalEventRecoveryDeletions(); f.reload();
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); await assert.rejects(() => save(f));
    });
    await test(`${platform}: lost storage acknowledgement is reconciled`, async () => {
      const f = fixture(platform); await save(f); f.state.fail = 'after-write';
      await f.api.captureLocalEventRecoveryDeletion('owner')(); f.state.fail = null; f.reload();
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); assert.equal(f.secrets.size, 0);
    });
    await test(`${platform}: marker survives payload cleanup failure and resumes after cold reload`, async () => {
      const f = fixture(platform); await save(f);
      f.state.beforeWrite = async key => { if (!key.endsWith('.deleted')) throw Error('payload write failed'); };
      await assert.rejects(f.api.captureLocalEventRecoveryDeletion('owner')()); f.reload();
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); await assert.rejects(() => save(f));
      f.state.beforeWrite = undefined; await f.api.retryLocalEventRecoveryDeletions();
      assert.ok([...f.disk.values()].every(value => value === deleted)); assert.equal(f.secrets.size, 0);
    });
    await test(`${platform}: malformed journal can be erased only by accepted account cleanup`, async () => {
      const f = fixture(platform); await save(f); const key = [...f.disk.keys()][0]; f.disk.set(key, '{broken');
      await assert.rejects(() => f.api.clearLocalEventRecovery('owner', event()));
      await f.api.captureLocalEventRecoveryDeletion('owner')(); assert.equal(f.disk.get(key), deleted);
    });
    await test(`${platform}: late writer cannot remove durable deletion decision`, async () => {
      const f = fixture(platform); await save(f); const [key, payload] = [...f.disk][0];
      await f.api.captureLocalEventRecoveryDeletion('owner')(); f.disk.set(key, payload); f.reload();
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); await assert.rejects(() => save(f));
      await f.api.retryLocalEventRecoveryDeletions(); assert.equal(f.disk.get(key), deleted);
    });
    await test(`${platform}: cleanup waits for pending local writer then removes it`, async () => {
      const f = fixture(platform), gate = deferred();
      f.state.beforeWrite = () => gate.promise;
      const writing = save(f); await tick(); const removing = f.api.captureLocalEventRecoveryDeletion('owner')();
      gate.resolve(); await writing; await removing;
      assert.equal(await f.api.readLocalEventRecovery('owner'), null); assert.equal(f.secrets.size, 0);
    });
    await test(`${platform}: late ordinary discard cannot unlock a deleted account`, async () => {
      const f = fixture(platform); await save(f); await f.api.captureLocalEventRecoveryDeletion('owner')();
      await f.api.clearLocalEventRecovery('owner', event()); await assert.rejects(() => save(f));
    });
    await test(`${platform}: ordinary discard still permits a new draft`, async () => {
      const f = fixture(platform); await save(f); await f.api.clearLocalEventRecovery('owner', event());
      await save(f); assert.ok(await f.api.readLocalEventRecovery('owner'));
      await f.api.retryLocalEventRecoveryDeletions(); assert.ok(await f.api.readLocalEventRecovery('owner'));
    });
  }
  for (const platform of ['ios', 'android']) await test(`${platform}: device key failure retries across module restart`, async () => {
    const f = fixture(platform); await save(f); f.state.fail = 'delete-key';
    await assert.rejects(f.api.captureLocalEventRecoveryDeletion('owner')()); assert.equal(f.secrets.size, 1);
    f.reload(); f.state.fail = null; await f.api.retryLocalEventRecoveryDeletions();
    assert.equal(f.secrets.size, 0); assert.equal(await f.api.readLocalEventRecovery('owner'), null);
  });
  await test('Maintenance preserves unrelated keys, malformed markers and active journals', async () => {
    const f = fixture('ios'); await save(f); const key = [...f.disk.keys()][0];
    f.disk.set(key + '.deleted', '{broken'); f.disk.set('other.deleted', deleted);
    f.disk.set(key + '.deleted.extra', deleted); const before = [...f.disk];
    await f.api.retryLocalEventRecoveryDeletions(); assert.deepEqual([...f.disk], before); assert.equal(f.secrets.size, 1);
    await assert.rejects(() => f.api.readLocalEventRecovery('owner'));
  });
  await test('Storage enumeration failure preserves data and can be retried', async () => {
    const f = fixture(); await save(f); f.state.fail = 'list';
    await assert.rejects(() => f.api.retryLocalEventRecoveryDeletions()); f.state.fail = null;
    await f.api.retryLocalEventRecoveryDeletions(); assert.ok(await f.api.readLocalEventRecovery('owner'));
  });
  await test('Repeated and concurrent cleanup remains idempotent and preserves saved events', async () => {
    const f = fixture('ios'); await save(f); await f.events.prependLocalEvent(event());
    const eventKey = 'kurdlove.private-draft.v1.' + require('node:crypto').createHash('sha256').update('kurdlove_local_events').digest('hex');
    const eventSecret = f.secrets.get(eventKey), storedEvent = f.disk.get('kurdlove_local_events');
    assert.match(eventSecret, /^[a-f0-9]{64}$/);
    const remove = f.api.captureLocalEventRecoveryDeletion('owner');
    await Promise.all([remove(), remove(), f.api.retryLocalEventRecoveryDeletions()]);
    assert.equal(await f.api.readLocalEventRecovery('owner'), null);
    assert.deepEqual([...f.secrets], [[eventKey, eventSecret]]);
    assert.equal(f.disk.get('kurdlove_local_events'), storedEvent);
    assert.ok(await f.fork().events.fetchLocalEvent(event().id));
  });
  await test('Delayed key derivation preserves retain-then-discard ordering', async () => {
    const f = fixture(), gate = deferred(); let hashes = 0;
    f.state.beforeHash = () => { hashes += 1; return gate.promise; };
    const saving = save(f), clearing = f.api.clearLocalEventRecovery('owner', event());
    await tick(); assert.equal(hashes, 1); gate.resolve(); await saving; await clearing;
    assert.equal(await f.api.readLocalEventRecovery('owner'), null);
  });
  await test('Failed key derivation can retry without permanently blocking the owner', async () => {
    const f = fixture(); f.state.beforeHash = () => { throw Error('hash failed'); };
    await assert.rejects(() => save(f)); f.state.beforeHash = undefined;
    await save(f); assert.ok(await f.api.readLocalEventRecovery('owner'));
  });
  for (const live of [true, false]) await test(`${live ? 'Supabase' : 'API'} ordinary logout preserves actual recovery`, async () => {
    const journal = fixture('ios'); await save(journal, 'fixture-a');
    const before = [...journal.disk], secrets = [...journal.secrets];
    const f = authFixture({ live, eventRecovery: journal.api });
    assert.equal(await f.api.logoutLiveUser('fixture-a', () => true), true);
    assert.deepEqual([...journal.disk], before); assert.deepEqual([...journal.secrets], secrets);
  });
  await test('Failed deletion transport does not create a cleanup decision', async () => {
    const journal = fixture('ios'); await save(journal, 'fixture-a'); const before = [...journal.disk];
    const f = authFixture({ eventRecovery: journal.api });
    const pending = f.api.deleteLiveAccount('fixture-a', () => true), rejected = assert.rejects(pending, /offline/);
    await tick(); f.response.resolve({ error: Error('offline') }); await rejected;
    assert.deepEqual([...journal.disk], before); assert.equal(f.listeners.size, 0);
  });
  for (const live of [true, false]) for (const outcome of ['accepted', 'invalid', 'switched', 'cleanup-failed']) {
    await test(`${live ? 'Supabase' : 'API'} actual auth and journal integration: ${outcome}`, async () => {
      const journal = fixture('ios'); await save(journal, 'fixture-a'); await save(journal, 'fixture-b');
      const f = authFixture({ live, eventRecovery: journal.api });
      const pending = f.api.deleteLiveAccount('fixture-a', () => true);
      const result = outcome === 'invalid' ? assert.rejects(pending) : pending;
      await tick();
      if (outcome === 'switched') f.switchUser('fixture-b');
      if (outcome === 'cleanup-failed') journal.state.fail = 'before-write';
      const data = outcome === 'invalid' ? { deleted: 'true' } : live ? deletionReceipt() : { deleted: true, userId: 'fixture-a' };
      f.response.resolve(live ? { data: { data } } : { data }); await result;
      journal.state.fail = null;
      assert.equal(Boolean(await journal.api.readLocalEventRecovery('fixture-a')), outcome === 'invalid');
      assert.ok(await journal.api.readLocalEventRecovery('fixture-b'));
      if (outcome === 'cleanup-failed') { assert.ok(f.calls.some(call => call[0] === 'clear')); await journal.api.retryLocalEventRecoveryDeletions(); }
      if (outcome === 'switched') assert.ok(!f.calls.some(call => ['clear', 'logout'].includes(call[0])));
      assert.equal(f.listeners.size, 0);
    });
  }
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
