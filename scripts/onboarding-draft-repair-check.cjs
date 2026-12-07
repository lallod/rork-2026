const assert = require('node:assert/strict');
const { fixture, key, marker, envelope, P, Q } = require('./onboarding-draft-cleanup-check.cjs');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const value = () => ({ activeStep: 1, updatedAt: '2026-09-27T12:00:00Z', fields: { bio: 'New editable introduction.' } });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
async function main() {
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: damaged draft needs explicit confirmation; fresh session can save after repair`, async () => {
    const f = fixture(platform); f.records.set(key(), '{private damaged data'); f.records.set(key(Q), 'foreign'); f.records.set(key(P, 'local'), 'demo');
    const blocked = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(blocked.load());
    const review = await f.api.reviewOnboardingDraft(f.account()); assert.equal(review.hasDraft, true); assert.equal(review.damaged, true); assert.equal(review.updatedAt, null);
    assert.doesNotMatch(JSON.stringify(review), /private damaged/); assert.equal(f.records.get(key()), '{private damaged data');
    await review.clear(); const tombstone = await f.readRecord(key()); assert.equal(tombstone.draft, null); assert.equal(tombstone.revision, 1);
    assert.match(tombstone.resetId, /^[0-9a-f-]{36}$/i); assert.equal(f.records.get(key(Q)), 'foreign'); assert.equal(f.records.get(key(P, 'local')), 'demo');
    await assert.rejects(blocked.save(value()));
    const fresh = f.api.createOnboardingDraftSession(f.account()); assert.equal((await fresh.load()).draft, null); await fresh.save(value());
    assert.equal((await f.readRecord(key())).resetId, tombstone.resetId); assert.equal((await f.readRecord(key())).draft.fields.bio, value().fields.bio);
    const nextReview = await f.api.reviewOnboardingDraft(f.account()); assert.equal(nextReview.damaged, false); assert.equal(nextReview.updatedAt, value().updatedAt);
    await fresh.retire(); assert.equal((await f.readRecord(key())).resetId, tombstone.resetId); assert.equal((await f.readRecord(key())).draft, null);
  });
  const own = JSON.parse(envelope());
  for (const [name, raw] of Object.entries({
    empty: '', truncated: '{', null: 'null', array: '[]', primitive: '42', unrecognized: '{}',
    invalidRevision: JSON.stringify({ ...own, revision: 'not-a-revision' }),
    exhaustedRevision: JSON.stringify({ ...own, revision: Number.MAX_SAFE_INTEGER }),
    unknownFields: JSON.stringify({ ...own, draft: { ...own.draft, fields: { photos: 'PRIVATE TEMPORARY LINK', password: 'PRIVATE FIXTURE' } } }),
    invalidReset: JSON.stringify({ ...own, resetId: 'not-a-uuid' }),
  })) await test(`Canonical damaged ${name}: read-only review, then verified empty replacement`, async () => {
    const f = fixture(); f.records.set(key(), raw); await assert.rejects(f.api.createOnboardingDraftSession(f.account()).load());
    const review = await f.api.reviewOnboardingDraft(f.account()); assert.equal(review.damaged, true); assert.equal(f.records.get(key()), raw);
    await review.clear(); assert.equal(JSON.parse(f.records.get(key())).draft, null); assert.doesNotMatch(f.records.get(key()), /PRIVATE/);
  });
  for (const [name, raw] of Object.entries({
    owner: JSON.stringify({ ...own, owner: 'someone-else' }), project: JSON.stringify({ ...own, project: Q }),
    mode: JSON.stringify({ ...own, mode: 'local' }), future: JSON.stringify({ ...own, version: 3 }), oversized: 'x'.repeat(65537),
  })) await test(`Contradictory/unsupported ${name} is preserved, not offered for deletion`, async () => {
    const f = fixture(); f.records.set(key(), raw); await assert.rejects(f.api.reviewOnboardingDraft(f.account())); assert.equal(f.records.get(key()), raw);
    assert.equal(f.calls.some(c => c[0] === 'write' || c[0] === 'remove'), false);
  });
  await test('Fresh reset identity prevents an old empty snapshot from regaining authority', async () => {
    const f = fixture(), empty = JSON.stringify({ ...own, draft: null }); f.records.set(key(), empty);
    const stale = f.api.createOnboardingDraftSession(f.account()); await stale.load();
    f.records.set(key(), '{corrupt'); await (await f.api.reviewOnboardingDraft(f.account())).clear();
    assert.notEqual(f.records.get(key()), empty); await assert.rejects(stale.save(value()), /another window/);
    const first = JSON.parse(f.records.get(key())).resetId, newerStale = f.api.createOnboardingDraftSession(f.account()); await newerStale.load();
    f.records.set(key(), '{corrupt again'); await (await f.api.reviewOnboardingDraft(f.account())).clear();
    assert.notEqual(JSON.parse(f.records.get(key())).resetId, first); await assert.rejects(newerStale.save(value()), /another window/);
  });
  await test('Bytes changed since damaged review require another review', async () => {
    const f = fixture(); f.records.set(key(), '{first'); const review = await f.api.reviewOnboardingDraft(f.account());
    f.records.set(key(), '{second'); await assert.rejects(review.clear(), /another window/); assert.equal(f.records.get(key()), '{second'); await assert.rejects(review.clear());
  });
  await test('Account departure during confirmation prevents repair write', async () => {
    const f = fixture(), gate = deferred(), entered = deferred(); let current = true;
    f.records.set(key(), '{private'); const review = await f.api.reviewOnboardingDraft(f.account({ isCurrent: () => current }));
    f.state.hook = async (type, k) => { if (type === 'read' && k === key()) { entered.resolve(); await gate.promise; } };
    const rejected = assert.rejects(review.clear()); await entered.promise; current = false; gate.resolve(); await rejected; assert.equal(f.records.get(key()), '{private');
  });
  for (const failure of ['throw', 'invalid']) await test(`Reset identifier failure ${failure} keeps the original bytes`, async () => {
    const f = fixture(); f.records.set(key(), '{original');
    const api = f.runtime(P, { randomUUID: () => { if (failure === 'throw') throw Error('random unavailable'); return 'bad'; } });
    const review = await api.reviewOnboardingDraft(f.account()); await assert.rejects(review.clear()); assert.equal(f.records.get(key()), '{original');
  });
  await test('Failed write cannot report success or enable unreviewed retry', async () => {
    const f = fixture(); f.records.set(key(), '{private'); const review = await f.api.reviewOnboardingDraft(f.account());
    f.state.hook = async type => { if (type === 'write') throw Error('quota'); }; await assert.rejects(review.clear(), /quota/); await assert.rejects(review.clear()); assert.equal(f.records.get(key()), '{private');
  });
  await test('Lost acknowledgement succeeds only when the exact repaired record is stored', async () => {
    const f = fixture(); f.records.set(key(), '{private'); const review = await f.api.reviewOnboardingDraft(f.account());
    f.state.hook = async type => { if (type === 'written') throw Error('ack'); }; await review.clear(); assert.equal(JSON.parse(f.records.get(key())).draft, null);
  });
  await test('Account deletion overtakes damaged review and forbids reuse', async () => {
    const f = fixture(); f.records.set(key(), '{private'); const review = await f.api.reviewOnboardingDraft(f.account());
    await f.api.captureOnboardingDraftDeletion(f.account().userId)(); await assert.rejects(review.clear()); assert.equal(f.records.has(key()), false);
    assert.equal(f.records.get(marker()), JSON.stringify({ version: 1, accountDeleted: true }));
  });
  await test('Storage read failure is not misclassified as a damaged draft', async () => {
    const f = fixture(); f.records.set(key(), '{private'); f.state.hook = async type => { if (type === 'read') throw Error('offline device store'); };
    await assert.rejects(f.api.reviewOnboardingDraft(f.account()), /offline device store/); assert.equal(f.records.get(key()), '{private');
  });
  await test('Legacy-only and noncanonical records remain unopened and unmodified', async () => {
    const f = fixture(), legacy = 'kurdlove.onboardingDraft.' + f.account().userId, noncanonical = key().replaceAll('%3A', '%3a');
    f.records.set(legacy, 'private legacy'); f.records.set(noncanonical, 'private ambiguous'); const before = [...f.records];
    const review = await f.api.reviewOnboardingDraft(f.account()); assert.equal(review.hasDraft, false); assert.equal(review.hasLegacyDraft, true); await assert.rejects(review.clear());
    assert.deepEqual([...f.records], before); assert.equal(f.calls.some(c => c[0] === 'read' && [legacy, noncanonical].includes(c[1])), false);
  });
  await test('Two runtime reviews cannot both replace the same damaged snapshot', async () => {
    const f = fixture(), gate = deferred(), entered = deferred(); f.records.set(key(), '{private');
    const a = await f.api.reviewOnboardingDraft(f.account()), b = await f.runtime().reviewOnboardingDraft(f.account());
    f.state.hook = async type => { if (type === 'write') { entered.resolve(); await gate.promise; } };
    const clear = a.clear(); await entered.promise; await assert.rejects(b.clear()); gate.resolve(); await clear; await tick();
    assert.equal(JSON.parse(f.records.get(key())).draft, null);
  });
  for (const platform of ['web', 'ios', 'android']) await test(`${platform}: completing setup acknowledges an already removed damaged draft without writing`, async () => {
    const f = fixture(platform); f.records.set(key(), '{damaged');
    const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear();
    const before = [...f.records], writes = f.calls.filter(c => ['write', 'remove'].includes(c[0])).length;
    await old.retire(); await old.save(value());
    assert.deepEqual([...f.records], before);
    assert.equal(f.calls.filter(c => ['write', 'remove'].includes(c[0])).length, writes);
  });
  for (const [name, replacement] of Object.entries({
    newer: envelope(4), missing: null, damaged: '{new corruption',
    nonReset: JSON.stringify({ ...own, draft: null }),
    foreignOwner: JSON.stringify({ ...own, owner: 'someone-else', draft: null, resetId: require('node:crypto').randomUUID() }),
    foreignProject: JSON.stringify({ ...own, project: Q, draft: null, resetId: require('node:crypto').randomUUID() }),
    localMode: JSON.stringify({ ...own, mode: 'local', draft: null, resetId: require('node:crypto').randomUUID() }),
    future: JSON.stringify({ ...own, version: 3, draft: null, resetId: require('node:crypto').randomUUID() }),
    invalidReset: JSON.stringify({ ...own, draft: null, resetId: 'not-a-uuid' }),
  })) await test(`Completion cannot acknowledge ${name} as a confirmed repaired draft`, async () => {
    const f = fixture(); f.records.set(key(), '{damaged'); const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear();
    if (replacement === null) f.records.delete(key()); else f.records.set(key(), replacement);
    const before = [...f.records]; await assert.rejects(old.retire()); assert.deepEqual([...f.records], before);
  });
  for (const at of ['before', 'during']) await test(`Expired account ${at} empty-record check cannot acknowledge cleanup`, async () => {
    const f = fixture(); let current = true; const account = f.account({ isCurrent: () => current });
    f.records.set(key(), '{damaged'); const old = f.api.createOnboardingDraftSession(account); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(account)).clear(); const before = [...f.records];
    if (at === 'before') current = false;
    else f.state.hook = async (type, k) => { if (type === 'read' && k === key()) current = false; };
    await assert.rejects(old.retire()); assert.deepEqual([...f.records], before);
  });
  for (const damage of [false, true]) await test(`Account-deletion marker (${damage ? 'damaged' : 'valid'}) prevents empty-record acknowledgement`, async () => {
    const f = fixture(); f.records.set(key(), '{damaged'); const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear();
    f.records.set(marker(), damage ? '{broken' : JSON.stringify({ version: 1, accountDeleted: true }));
    const before = [...f.records]; await assert.rejects(old.retire()); assert.deepEqual([...f.records], before);
  });
  await test('Manual confirmation stays snapshot-bound even when another review has already emptied the record', async () => {
    const f = fixture(); f.records.set(key(), '{damaged');
    const first = await f.api.reviewOnboardingDraft(f.account()), second = await f.api.reviewOnboardingDraft(f.account());
    await first.clear(); const before = [...f.records]; await assert.rejects(second.clear()); assert.deepEqual([...f.records], before);
  });
  await test('An unreadable repaired record still reports cleanup failure', async () => {
    const f = fixture(); f.records.set(key(), '{damaged'); const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear(); const before = [...f.records];
    f.state.hook = async (type, k) => { if (type === 'read' && k === key()) throw Error('device storage unavailable'); };
    await assert.rejects(old.retire()); assert.deepEqual([...f.records], before);
  });
  await test('Account deletion arriving during the final read prevents acknowledgement', async () => {
    const f = fixture(); f.records.set(key(), '{damaged'); const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear();
    f.state.hook = async (type, k) => { if (type === 'read' && k === key()) f.records.set(marker(), JSON.stringify({ version: 1, accountDeleted: true })); };
    await assert.rejects(old.retire()); assert.equal(JSON.parse(f.records.get(key())).draft, null);
  });
  await test('A stalled completion check is bounded and cannot write after its timeout', async () => {
    const f = fixture(), gate = deferred(), entered = deferred(); f.records.set(key(), '{damaged');
    const old = f.api.createOnboardingDraftSession(f.account()); await assert.rejects(old.load());
    await (await f.api.reviewOnboardingDraft(f.account())).clear(); const before = [...f.records];
    f.state.hook = async (type, k) => { if (type === 'read' && k === key()) { entered.resolve(); await gate.promise; } };
    const done = assert.rejects(old.retire(), /timed out/); await entered.promise; await done;
    gate.resolve(); await tick(); await tick(); assert.deepEqual([...f.records], before);
  });
  await test('Actual save handler preserves successful profile save and warns only when cleanup remains unresolved', async () => {
    const file = 'rork-2026-main/expo/app/onboarding-profile.tsx', { node, source } = variableInitializer(file, 'saveProfile');
    for (const newerDraft of [false, true]) {
      const f = fixture(), account = f.account(); f.records.set(key(), '{damaged');
      const draftSession = f.api.createOnboardingDraftSession(account); await assert.rejects(draftSession.load());
      await (await f.api.reviewOnboardingDraft(account)).clear();
      if (newerDraft) f.records.set(key(), envelope(9));
      const before = [...f.records], alerts = [], routes = [], updates = [], profileSaved = { current: false }, draftStorageAvailable = { current: false };
      const profile = { id: account.userId, avatar: 'fixture-avatar' };
      const save = evaluate('module.exports = ' + node.getText(source), file, { globals: {
        ...require('./lib/picked-image-owner-fixture.cjs').imageOwner(),
        canSave: true, isSaving: false, savePending: { current: false }, pickerPending: { current: false }, profileSaved, account,
        authUserId: account.userId, profile, draftSession, draftStorageAvailable,
        setIsSaving: () => {}, setStatus: v => { assert.equal(v, null); }, setActiveStep: () => { throw Error('Unexpected photo error'); },
        makePayload: () => ({ bio: 'Fixture saved bio' }), photoList: [], isSupabaseAuthEnabled: () => true,
        replaceSupabaseProfilePhotos: async () => ['fixture-photo'],
        updateLiveCurrentUserProfile: async payload => { updates.push(payload); return profile; },
        queryClient: { setQueryData: (_, p) => assert.equal(p, profile), invalidateQueries: async () => {} },
        queryKeys: { profiles: { currentUser: ['current'], live: ['live'] } },
        router: { replace: path => routes.push(path) }, showAppAlert: (...args) => alerts.push(args),
      } });
      await save(); assert.equal(updates.length, 1); assert.equal(profileSaved.current, true); assert.deepEqual(routes, ['/swipe']);
      assert.equal(alerts.length, newerDraft ? 1 : 0); assert.deepEqual([...f.records], before);
      if (newerDraft) assert.match(alerts[0][1], /local draft could not be cleared/);
    }
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
