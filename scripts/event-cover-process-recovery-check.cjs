const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { fixture } = require('./lib/live-event-recovery-fixture.cjs');
const { setup } = require('./own-event-reads-check.cjs');
const { fixture: uploads } = require('./composer-image-upload-recovery-check.cjs');
const { connect, payload, input } = require('./live-event-recovery-check.cjs');
const { OWNER: A, OTHER: B, id } = require('./lib/community-client-fixture.cjs');
const { expression } = require('./creation-draft-safety-check.cjs');
const { fixture: filesFixture } = require('./native-event-cover-check.cjs');
const { sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const uri = (owner = A, project = 'https://project.test') => `file:///fixture/kurdlove-event-covers-v1/${hash(JSON.stringify(['kurdlove.event-cover.v1', project, owner]))}/${hash('neutral test image')}.jpg`;
const pending = () => ({ ...input(), coverPreview: uri(), pendingCover: { uri: uri(), assetId: id(80) }, submission: { ...payload(), coverMediaAssetId: id(80) } });
const insert = call => call.name === 'events' && call.args.some(arg => arg.method === 'insert');
const count = server => server.calls.filter(insert).length;
const navigations = form => form.effects.filter(effect => effect[0] === 'navigate').length;
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }
function attach(store, server, uploader, saved = null, platform = 'android') {
  const form = connect(store, server, saved), g = form.globals;
  g.Platform.OS = platform;
  g.coverImageUrl = saved?.coverPreview ?? 'file:///gallery/temporary.jpg';
  g.prepareLocalEventCover = async source => { assert.ok(source === 'file:///gallery/temporary.jpg' || source === uri()); return uri(); };
  g.publicationAttemptId = (attempts, key) => { if (!attempts.has(key)) attempts.set(key, key.startsWith('live-event-cover:') ? id(90) : id(80)); return attempts.get(key); };
  g.uploadComposerImage = uploader.form('event').globals.uploadComposerImage;
  return form;
}
async function main() {
  for (const platform of ['ios', 'android']) {
    for (const phase of ['file-before', 'file-ack', 'metadata-ack', 'event-before', 'event-after']) {
      await test(`${platform}: ${phase} restart retains exact image and form; explicit retry creates only once`, async () => {
        let broken = true, interrupted = false, eventInterrupted = false;
        const server = setup({ before: call => { if (broken && phase === 'event-before' && insert(call)) throw Error('process stopped'); },
          after: (call, response) => {
            if (broken && phase === 'event-after' && insert(call)) eventInterrupted = true;
            if (broken && eventInterrupted) throw Error('lost response and offline reconciliation');
            return response;
          } });
        const store = fixture(platform), uploader = uploads('event-media'); uploader.state.owner = A;
        uploader.state.hook = async name => {
          if (broken && name === phase) interrupted = true;
          if (interrupted) throw Error('process stopped');
          if (name === 'capture') assert.equal((await store.api.readLiveEventRecovery(A)).pendingCover.assetId, id(80));
        };
        const first = attach(store, server, uploader, null, platform); await first.save();
        const saved = await store.fork().api.readLiveEventRecovery(A);
        assert.ok(saved); assert.equal(saved.coverPreview, uri()); assert.equal(saved.submission.clientActionId, id(90));
        assert.equal(saved.submission.coverMediaAssetId, id(80)); assert.equal(navigations(first), 0);
        assert.ok(![...store.disk.values()].join('').includes(uri()));
        const before = { writes: count(server), files: uploader.objects.size, assets: uploader.assets.size, calls: uploader.calls.length };
        broken = false; interrupted = false;
        const nextStore = store.fork(), next = attach(nextStore, server, uploader, saved, platform);
        assert.equal(next.globals.title, payload().title); assert.equal(next.globals.city, input().cityInput);
        assert.equal(next.globals.coverImageUrl, uri()); assert.equal(expression('event', 'formLocked', next.globals), true);
        assert.equal(count(server), before.writes); assert.equal(uploader.calls.length, before.calls, 'Restoration does not upload');
        await next.save(); assert.equal(navigations(next), 1);
        assert.equal(server.base.state.rows.events.filter(row => row.id === id(90)).length, 1);
        assert.equal(uploader.assets.size, 1); assert.equal(uploader.objects.size, 1);
        assert.equal(uploader.count('file-before'), phase === 'file-before' ? 2 : 1);
        assert.equal(uploader.count('metadata-before'), 1);
        assert.equal((await nextStore.fork().api.readLiveEventRecovery(A)), null);
        assert.equal(count(server) - before.writes, phase === 'event-after' ? 0 : 1);
        assert.equal(server.listeners.size, 0);
      });
    }
    for (const fail of ['prepare', 'journal']) await test(`${platform}: ${fail} failure sends no image or event`, async () => {
      const store = fixture(platform), server = setup(), uploader = uploads('event-media'); uploader.state.owner = A;
      const form = attach(store, server, uploader, null, platform);
      if (fail === 'prepare') form.globals.prepareLocalEventCover = async () => { throw Error('Disk full'); };
      else store.state.hook = async phase => { if (phase === 'write') throw Error('Disk full'); };
      await form.save(); assert.equal(uploader.calls.length, 0); assert.equal(server.calls.length, 0);
      assert.equal(form.globals.title, payload().title); assert.equal(navigations(form), 0);
    });
    await test(`${platform}: committed event recovers without reading or uploading the local image`, async () => {
      const store = fixture(platform), server = setup(), uploader = uploads('event-media'); uploader.state.owner = A;
      const saved = await store.api.retainLiveEventRecovery(pending(), () => true);
      await server.api.createLiveEvent(saved.submission); const before = count(server);
      const form = attach(store.fork(), server, uploader, saved, platform);
      form.globals.prepareLocalEventCover = async () => assert.fail('Local image must not block committed recovery');
      await form.save(); assert.equal(count(server), before); assert.equal(uploader.calls.length, 0); assert.equal(navigations(form), 1);
    });
    await test(`${platform}: missing local image retains the journal and prevents publication`, async () => {
      const store = fixture(platform), server = setup(), uploader = uploads('event-media'); uploader.state.owner = A;
      const saved = await store.api.retainLiveEventRecovery(pending(), () => true), form = attach(store.fork(), server, uploader, saved, platform);
      form.globals.prepareLocalEventCover = async () => { throw Error('Missing image'); };
      await form.save(); assert.equal(count(server), 0); assert.equal(uploader.calls.length, 0); assert.equal(navigations(form), 0);
      assert.deepEqual(copy(await store.fork().api.readLiveEventRecovery(A)), copy(saved));
    });
    for (const phase of ['prepare', 'upload']) await test(`${platform}: account departure during ${phase} cannot continue publication`, async () => {
      const store = fixture(platform), server = setup(), uploader = uploads('event-media'); uploader.state.owner = A;
      const saved = await store.api.retainLiveEventRecovery(pending(), () => true), form = attach(store, server, uploader, saved, platform);
      if (phase === 'prepare') form.globals.prepareLocalEventCover = async () => { form.stale(); return uri(); };
      else uploader.state.hook = async name => { if (name === 'file-ack') form.stale(); };
      await form.save(); assert.equal(count(server), 0); assert.equal(navigations(form), 0);
      assert.deepEqual(copy(await store.fork().api.readLiveEventRecovery(A)), copy(saved));
    });
  }
  for (const value of [uri(B), uri(A, 'https://different.test'), 'file:///gallery/photo.jpg', uri() + '/../../private.jpg', 'https://example.test/image.jpg']) {
    await test(`Unowned or malformed local cover is rejected: ${value.slice(-70)}`, async () => {
      const store = fixture(), record = pending(); record.coverPreview = value; record.pendingCover.uri = value;
      await assert.rejects(store.api.retainLiveEventRecovery(record, () => true)); assert.equal(store.disk.size, 0);
    });
  }
  for (const edit of [x => { x.pendingCover.assetId = id(81); }, x => { x.coverPreview = ''; }, x => { x.pendingCover.extra = true; }, x => { x.submission.coverImageUrl = 'https://example.test/image.jpg'; }]) {
    await test('Inconsistent pending-cover schema cannot be retained', async () => { const store = fixture(), record = pending(); edit(record); await assert.rejects(store.api.retainLiveEventRecovery(record, () => true)); assert.equal(store.disk.size, 0); });
  }
  await test('Web journal cannot claim durable native image recovery', async () => { const store = fixture('web'); await assert.rejects(store.api.retainLiveEventRecovery(pending(), () => true)); assert.equal(store.disk.size, 0); });
  for (const mode of ['past', 'lookup-failure']) await test(`${mode}: pending image is not uploaded before an eligible absent event is confirmed`, async () => {
    const store = fixture(), server = setup(mode === 'lookup-failure' ? { before: () => { throw Error('Offline'); } } : {}), uploader = uploads('event-media'); uploader.state.owner = A;
    const record = pending(); if (mode === 'past') record.submission.startsAt = '2000-01-01T00:00:00.000Z';
    const saved = await store.api.retainLiveEventRecovery(record, () => true), form = attach(store, server, uploader, saved);
    await form.save(); assert.equal(uploader.calls.length, 0); assert.equal(count(server), 0); assert.equal(navigations(form), 0);
  });
  for (const platform of ['ios', 'android']) for (const remove of ['clear', 'account']) await test(`${platform}: encrypted pending-cover reference protects file until confirmed ${remove}`, async () => {
    const metadata = new Map(), options = { owner: A, platform, env: { EXPO_PUBLIC_SUPABASE_URL: 'https://project.test' }, metadata };
    const files = filesFixture(options); let lease;
    const image = await files.prepareLocalEventCover('file:///cache/neutral.jpg', { ...files.scope, onPrepared: value => { lease = value; } });
    metadata.set(image, { created: Date.now() - 14 * 86400000, modified: Date.now() - 14 * 86400000 });
    const shared = { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: files.storage, coverOwnership: files.ownership };
    const store = fixture(platform, shared), record = pending(); record.coverPreview = image; record.pendingCover.uri = image;
    const saved = await store.api.retainLiveEventRecovery(record, () => true); await lease.release();
    const cleaner = filesFixture({ ...options, files: files.files, locks: files.locks });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    const next = store.fork(); assert.deepEqual(copy(await next.api.readLiveEventRecovery(A)), copy(saved));
    assert.ok(![...shared.disk.values()].join('').includes(image));
    if (remove === 'clear') await next.api.clearLiveEventRecovery(A, saved);
    else await next.api.captureLiveEventRecoveryDeletion(A)();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  console.log(JSON.stringify({ check: 'event-cover-process-recovery', total: results.length, passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
