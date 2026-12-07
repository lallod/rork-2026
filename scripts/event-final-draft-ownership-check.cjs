const assert = require('node:assert/strict');
const { fixture, jpeg } = require('./native-event-cover-check.cjs');
const { fixture: recoveryFixture, event } = require('./local-event-recovery-check.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { sharedLocks } = require('./lib/event-storage-lock-fixture.cjs');
const core = loadSource('rork-2026-main/expo/lib/events/localEventCoverDraft.ts');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const age = () => Date.now() - 14 * 86400000;
async function check(name, run) {
  let timer;
  try {
    await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test did not settle within 5 seconds')), 5000); })]);
    results.push({ name, status: 'PASS' });
  } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}

async function prepared(options = {}) {
  const metadata = options.metadata ?? new Map(), f = fixture({ ...options, metadata });
  let lease;
  const uri = await f.prepareLocalEventCover('file:///cache/original.jpg', { ...f.scope, onPrepared(value) { lease = value; } });
  metadata.set(uri, { created: age(), modified: age() });
  const reload = (extra = {}) => fixture({ files: f.files, locks: f.locks, metadata, ...extra });
  return { f, uri, lease, metadata, reload, stem: uri.slice(0, -4) };
}

async function main() {
  await check('New owned final file is enrolled and protected before handoff returns', async () => {
    const { f, uri, lease, stem } = await prepared();
    assert.equal(lease.uri, uri); assert.deepEqual(f.files.get(uri), jpeg);
    assert.equal(f.files.get(stem + '.managed').length, 0);
    assert.equal([...f.files.keys()].filter(key => key.endsWith('.ref')).length, 1);
    assert.ok(!f.calls.some(call => call[0] === 'delete' && call[1] === 'file:///cache/original.jpg'));
  });
  await check('Other runtime retains an owned final and collects only after its last release', async () => {
    const { f, uri, lease, reload, stem } = await prepared(), cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).retained, 1);
    assert.ok(f.files.has(uri)); await lease.release();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.ok(!f.files.has(uri)); assert.ok(!f.files.has(stem + '.managed'));
  });
  await check('Identical final bytes shared by two drafts survive the first release', async () => {
    const { f, uri, lease, reload } = await prepared(); let second;
    assert.equal(await f.prepareLocalEventCover(uri, { ...f.scope, onPrepared: value => { second = value; } }), uri);
    await lease.release(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    await second.release(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Loaded preview holds its file after the draft releases, until the preview unmounts', async () => {
    const { f, uri, lease, reload } = await prepared();
    const reader = core.createLocalEventCoverReader(await f.ownership.acquireLocalEventCover(uri));
    reader.display(); reader.settle(); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    reader.close(); await tick(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Unmounted preview with an unfinished native read remains protected until completion', async () => {
    const { f, uri, lease, reload } = await prepared();
    const reader = core.createLocalEventCoverReader(await f.ownership.acquireLocalEventCover(uri));
    reader.display(); reader.close(); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    reader.settle(); await tick(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('A preview lease cancelled before display can be released immediately', async () => {
    const { f, uri, lease, reload } = await prepared();
    const reader = core.createLocalEventCoverReader(await f.ownership.acquireLocalEventCover(uri));
    reader.close(); await lease.release(); await tick(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Duplicate preview completion/unmount never removes another reader claim', async () => {
    const { f, uri, lease, reload } = await prepared();
    const a = core.createLocalEventCoverReader(await f.ownership.acquireLocalEventCover(uri));
    const b = await f.ownership.acquireLocalEventCover(uri);
    a.display(); a.settle(); a.close(); a.close(); a.settle(); await lease.release(); await tick();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    await b.release(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Stale rendered draft state cannot release a freshly handed-off final cover', async () => {
    const { f, uri, lease, reload } = await prepared(), draft = core.createLocalEventCoverDraft(), version = draft.version;
    draft.hold(lease); draft.reconcile(['file:///cache/original.jpg'], version);
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    draft.reconcile([uri], draft.version); await tick(); assert.ok(f.files.has(uri));
    draft.reconcile([], draft.version); await tick(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Late handoff to a closed draft releases its known claim without erasing originals', async () => {
    const { uri, lease, reload } = await prepared(), draft = core.createLocalEventCoverDraft();
    draft.release(); draft.hold(lease); await tick(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.ok(cleaner.calls.filter(row => row[0] === 'delete').every(row => row[1] !== 'file:///cache/original.jpg'));
    assert.ok(!cleaner.files.has(uri));
  });
  await check('Effect replay reactivates the draft without releasing its cover', async () => {
    const { lease, reload } = await prepared(), draft = core.createLocalEventCoverDraft(); draft.hold(lease);
    draft.deactivate(); queueMicrotask(() => { if (!draft.active) draft.release(); }); draft.activate(); await tick();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    draft.release(); await tick(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  for (const kind of ['event', 'journal']) for (const outcome of ['success', 'before-write', 'after-write']) {
    await check(`${kind} durable handoff protects the cover after ${outcome}`, async () => {
      const { f, uri, lease, reload, stem } = await prepared();
      const store = recoveryFixture('ios', { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: f.storage });
      store.state.fail = outcome === 'success' ? null : outcome;
      const row = { ...event(), organizerId: f.scope.ownerId, cover: uri };
      const operation = kind === 'event' ? () => store.events.prependLocalEvent(row) : () => store.api.retainLocalEventRecovery(f.scope.ownerId, row, '2099-12-12', '12:30');
      if (outcome === 'before-write') await assert.rejects(operation); else await operation();
      assert.ok([...f.files.keys()].some(key => key.startsWith(stem + '.store-'))); await lease.release();
      const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
      assert.ok(f.files.has(uri));
    });
  }
  await check('Event and recovery hold separate references until both records are removed', async () => {
    const { f, uri, lease, reload } = await prepared();
    const store = recoveryFixture('ios', { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: f.storage });
    const row = { ...event(), organizerId: f.scope.ownerId, cover: uri };
    await store.events.prependLocalEvent(row); await store.api.retainLocalEventRecovery(f.scope.ownerId, row, '2099-12-12', '12:30');
    await lease.release(); const cleaner = reload();
    await store.events.removeLocalEvent(row.id, f.scope.ownerId);
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    await store.api.clearLocalEventRecovery(f.scope.ownerId, row);
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  await check('Untracked legacy caller promotes an enrolled file to conservative durable protection', async () => {
    const { f, uri, lease, reload, stem } = await prepared(), other = reload();
    assert.equal(await other.prepareLocalEventCover(uri, other.scope), uri);
    assert.ok(f.files.has(stem + '.durable')); await lease.release(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
  });
  await check('Existing unmarked final files are never enrolled retroactively', async () => {
    const f = fixture(), uri = await f.prepareLocalEventCover('file:///cache/original.jpg', f.scope), metadata = new Map([[uri, { created: age(), modified: age() }]]);
    const other = fixture({ files: f.files, locks: f.locks, metadata }); let lease;
    await other.prepareLocalEventCover(uri, { ...other.scope, onPrepared: value => { lease = value; } }); await lease.release();
    assert.ok(!f.files.has(uri.slice(0, -4) + '.managed'));
    assert.equal((await other.cleanupLocalEventCovers(other.scope)).removed, 0);
  });
  for (const marker of ['.durable', '.unknown', '.another.ref']) await check(`Any durable or unknown image sibling blocks final deletion: ${marker}`, async () => {
    const { f, uri, lease, reload, stem } = await prepared(); f.files.set(stem + marker, new Uint8Array()); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0); assert.ok(f.files.has(uri));
  });
  for (const bad of ['missing-managed', 'nonempty-managed', 'metadata-unknown', 'metadata-mismatch', 'list-error']) await check(`Unproven collection metadata preserves final file: ${bad}`, async () => {
    const { f, uri, lease, reload, stem } = await prepared(); await lease.release();
    if (bad === 'missing-managed') f.files.delete(stem + '.managed');
    if (bad === 'nonempty-managed') f.files.set(stem + '.managed', jpeg);
    const cleaner = reload({ listError: bad === 'list-error', info: bad.startsWith('metadata-') ? name => ({ uri: bad === 'metadata-mismatch' ? 'file:///wrong' : name }) : undefined });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0); assert.ok(f.files.has(uri));
  });
  await check('Failed reference release remains protected and can retry from its owning runtime', async () => {
    const options = { failDelete: uri => uri.endsWith('.ref') }, { f, uri, lease, reload } = await prepared(options);
    await lease.release(); const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    // The fixture hook is replaced through a mutable closure, not by guessing stale claims.
    let denied = true;
    const second = await prepared({ failDelete: path => denied && path.endsWith('.ref') });
    await second.lease.release(); denied = false; await second.lease.release();
    const next = second.reload(); assert.equal((await next.cleanupLocalEventCovers(next.scope)).removed, 1); assert.ok(f.files.has(uri));
  });
  await check('Repeated release is idempotent and deletes the exact reference marker once', async () => {
    const { f, lease, reload } = await prepared(); await lease.release(); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.equal(f.calls.filter(row => row[0] === 'delete' && row[1].endsWith('.ref')).length, 1);
  });
  await check('Lost reference deletion acknowledgement is reconciled without deleting again', async () => {
    let uncertain = true;
    const { f, lease, reload } = await prepared({ afterDelete: uri => {
      if (uncertain && uri.endsWith('.ref')) { uncertain = false; throw Error('lost acknowledgement'); }
    } });
    await lease.release(); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.equal(f.calls.filter(row => row[0] === 'delete' && row[1].endsWith('.ref')).length, 1);
  });
  await check('An unused owned final still respects the seven-day age boundary', async () => {
    const { f, uri, lease, reload, metadata } = await prepared();
    metadata.set(uri, { created: Date.now(), modified: Date.now() }); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
    assert.ok(f.files.has(uri));
  });
  await check('Throwing draft handoff releases its exact claim, leaving the final eligible only after retention', async () => {
    const f = fixture();
    await assert.rejects(() => f.prepareLocalEventCover('file:///cache/original.jpg', {
      ...f.scope, onPrepared() { throw Error('form gone'); },
    }));
    await tick();
    const uri = [...f.files.keys()].find(uri => uri.endsWith('.jpg'));
    assert.ok(uri); assert.ok(![...f.files.keys()].some(uri => uri.endsWith('.ref')));
    const cleaner = fixture({ files: f.files, locks: f.locks, metadata: new Map([[uri, { created: age(), modified: age() }]]) });
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
  });
  for (const kind of ['event', 'journal']) await check(`Failed durable protection prevents ${kind} storage and can be retried`, async () => {
    let denied = true;
    const { f, uri, lease, reload } = await prepared({ onCreate: uri => {
      if (denied && uri.includes('.store-')) throw Error('disk unavailable');
    } });
    const disk = new Map(), secrets = new Map();
    const store = recoveryFixture('ios', { disk, secrets, locks: sharedLocks(), coverStorage: f.storage });
    const row = { ...event(), organizerId: f.scope.ownerId, cover: uri };
    const write = () => kind === 'event' ? store.events.prependLocalEvent(row)
      : store.api.retainLocalEventRecovery(f.scope.ownerId, row, '2099-12-12', '12:30');
    await assert.rejects(write); assert.equal(disk.size, 0);
    denied = false; await write(); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
  });
  await check('A reader cannot claim a final file after collection has finished', async () => {
    const { f, uri, lease, reload } = await prepared(); await lease.release(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    await assert.rejects(() => f.ownership.acquireLocalEventCover(uri));
    assert.ok(![...f.files.keys()].some(uri => uri.endsWith('.ref')));
  });
  await check('An unknown reader claim from a different runtime is never expired by age', async () => {
    const { f, uri, lease, reload } = await prepared(), other = reload();
    await other.ownership.acquireLocalEventCover(uri); await lease.release();
    const cleaner = reload(); assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0); assert.ok(f.files.has(uri));
  });
  await check('Collecting a final file never deletes another owner/project or the source image', async () => {
    const { f, uri, lease, reload } = await prepared();
    const original = 'file:///cache/original.jpg', foreign = uri.replace(/\/([a-f0-9]{64})\//, '/' + 'f'.repeat(64) + '/');
    f.files.set(original, jpeg); f.files.set(foreign, jpeg); await lease.release(); const cleaner = reload();
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 1);
    assert.ok(f.files.has(original)); assert.ok(f.files.has(foreign));
  });
  await check('Pending publication and cleanup do not deadlock each other through store queues', async () => {
    const { f, uri, lease, metadata } = await prepared();
    const store = recoveryFixture('ios', { disk: new Map(), secrets: new Map(), locks: sharedLocks(), coverStorage: f.storage });
    const cleaner = fixture({ files: f.files, locks: f.locks, metadata, references: () => store.events.fetchLocalEventCoverReferences(), journal: () => store.api.readLocalEventRecovery(f.scope.ownerId) });
    const row = { ...event(), organizerId: f.scope.ownerId, cover: uri };
    await Promise.all([store.events.prependLocalEvent(row), cleaner.cleanupLocalEventCovers(cleaner.scope)]);
    await lease.release(); assert.equal((await store.events.fetchLocalEvent(row.id)).cover, uri);
    assert.equal((await cleaner.cleanupLocalEventCovers(cleaner.scope)).removed, 0);
  });
  await check('Actual form callback adopts the native final before its publication attempt', async () => {
    const f = fixture(), form = formFixture('event', { local: true });
    form.globals.coverImageUrl = 'file:///cache/original.jpg'; form.globals.prepareLocalEventCover = f.prepareLocalEventCover;
    let cover;
    form.globals.retainLocalEventRecovery = async (_owner, row) => {
      cover = row.cover;
      assert.equal([...f.files.keys()].filter(key => key.endsWith('.ref')).length, 1);
      await f.ownership.preserveLocalEventCovers([cover]);
    };
    await form.save(); assert.ok(cover); assert.equal(form.globals.localCoverDraft.version, 1);
    form.stale(); await tick(); assert.ok(f.files.has(cover)); assert.ok(f.files.has(cover.slice(0, -4) + '.durable'));
  });
  await check('Web ownership adapter does not add file work or change inline images', async () => {
    const web = loadSource('rork-2026-main/expo/lib/events/localEventCoverOwnership.ts');
    assert.equal(web.isManagedLocalEventCover('data:image/jpeg;base64,/9j/'), false);
    assert.equal(await web.acquireLocalEventCover('data:image/jpeg;base64,/9j/'), null);
    await web.preserveLocalEventCovers(['https://example.test/image.jpg']);
  });
  console.log(JSON.stringify({ check: 'event-final-draft-ownership', total: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
