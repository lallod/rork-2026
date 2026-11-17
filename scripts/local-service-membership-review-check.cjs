const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { fixture, definitions, provider, review } = require('./local-service-membership-encryption-check.cjs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture, loadPrivateLocalStore } = require('./lib/draft-encryption-fixture.cjs');
const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs');
const root = 'rork-2026-main/expo/';
const folder = 'docs/verification/b05-local-services-membership-review-2026-10-04';
const previous = 'docs/verification/b05-local-services-membership-2026-10-04';
const results = [];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timed out')), 10000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
function actualIdentityApi(d, f) {
  return loadPrivateLocalStore(root + d.file, { imports: {
    '@react-native-async-storage/async-storage': { default: f.storage },
    '@/lib/api/userIds': loadSource(root + 'lib/api/userIds.ts'),
    '@/constants/serviceCategories': { serviceCategories: [{ id: 'wellness' }] },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: () => false },
  } }, f.protection);
}
async function main() {
  await test('All 16 previous source fingerprints still match', async () => {
    const sources = JSON.parse(fs.readFileSync(previous + '/sources.json', 'utf8')).sources;
    assert.equal(sources.length, 16); for (const row of sources) assert.equal(hash(row.file), row.sha256, row.file);
  });
  await test('Previously exported iOS, Android and web files still match', async () => {
    const exported = JSON.parse(fs.readFileSync(previous + '/exports.json', 'utf8'));
    assert.equal(exported.platforms.length, 3);
    for (const platform of exported.platforms) for (const row of platform.bundles) {
      const file = exported.artifactRoot + '/' + row.file; assert.equal(fs.statSync(file).size, row.bytes); assert.equal(hash(file), row.sha256);
    }
  });
  for (const platform of ['ios', 'android', 'web']) {
    for (const d of definitions) for (const phase of ['get', 'set', 'ack']) await test(`${platform}/${d.name}: interrupted mutation at ${phase} retains unrelated data and retries`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.write(f);
      const original = f.raw(), before = await f.value(); f.state.hook = async current => { if (current === phase) throw Error('disk failed'); };
      await assert.rejects(d.change(f)); if (phase !== 'ack') assert.equal(f.raw(), original);
      f.state.hook = async () => {}; f.api = f.runtime(); await d.change(f); const value = await f.value();
      if (d.name === 'providers' || d.name === 'reviews') assert.deepEqual(value, before.filter(row => row.id.endsWith('-b')));
      if (d.name === 'membership') { assert.deepEqual(value.find(row => row.userId === 'owner-b'), before.find(row => row.userId === 'owner-b')); assert.equal(value.find(row => row.userId === 'owner-a').status, 'cancelled'); }
      if (d.name === 'review-state') { assert.deepEqual(value['service-b'], before['service-b']); assert.equal(value['service-a'].reviewed, true); }
      const stored = f.raw(), writes = f.writes(); await d.change(f); assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    for (const d of definitions.slice(0, 2)) await test(`${platform}/${d.name}: real user-ID aliases retain explicit owner checks`, async () => {
      const f = fixture(d, platform); f.api = actualIdentityApi(d, f);
      for (const [storedOwner, caller] of [['1', 'u2'], ['u2', '1'], ['me', 'u1']]) {
        const row = d.name === 'providers' ? provider(undefined, { ownerId: storedOwner }) : review(undefined, { authorId: storedOwner });
        const raw = JSON.stringify([row]); f.seed(raw);
        const remove = owner => d.name === 'providers' ? f.api.removeLocalServiceProvider('service-a', owner) : f.api.removeLocalServiceReview('service-a', 'review-a', owner);
        await assert.rejects(remove('other-owner')); assert.equal(f.raw(), raw); await remove(caller); assert.deepEqual(await f.value(), []);
      }
      const raw = JSON.stringify([d.name === 'providers' ? provider(undefined, { ownerId: undefined }) : review(undefined, { authorId: undefined })]); f.seed(raw);
      await assert.rejects(d.name === 'providers' ? f.api.removeLocalServiceProvider('service-a', 'me') : f.api.removeLocalServiceReview('service-a', 'review-a', 'me'));
      assert.equal(f.raw(), raw);
    });
    await test(platform + ': provider bulk-save snapshots nested input while queued', async () => {
      const d = definitions[0], f = fixture(d, platform), entered = deferred(), release = deferred(); let once = true;
      f.state.hook = async phase => { if (once && phase === 'get') { once = false; entered.resolve(); await release.promise; } };
      const first = d.read(f); await entered.promise; const input = [provider(undefined, { gallery: ['retained'], future: { retained: true } })];
      const save = f.api.saveLocalServiceProviders(input); input[0].gallery[0] = 'changed'; input[0].future.retained = false; input.push(provider('extra'));
      release.resolve(); await Promise.all([first, save]); const rows = await f.value(); assert.equal(rows.length, 1); assert.deepEqual(rows[0].gallery, ['retained']); assert.equal(rows[0].future.retained, true);
    });
    await test(platform + ': service UI never claims success after a lost deletion acknowledgement', async () => {
      const d = definitions[0], f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f);
      const notices = [], cache = []; f.state.hook = async phase => { if (phase === 'ack') throw Error('lost acknowledgement'); };
      const { node, source } = variableInitializer(root + 'app/my-services.tsx', 'removeProviderAfterConfirmation');
      const handler = evaluate('module.exports = ' + node.getText(source), 'service-delete-review.ts', { globals: {
        isLiveMode: false, liveCurrentUserId: 'owner-a', removeLocalServiceProvider: f.api.removeLocalServiceProvider,
        queryClient: { setQueryData: (...args) => cache.push(args) }, queryKeys: { services: { localDrafts: ['services'] } }, showAppAlert: title => notices.push(title),
      } });
      await handler(provider()); assert.deepEqual(notices, ['Could not remove service']); assert.equal(cache.length, 0);
      f.state.hook = async () => {}; assert.deepEqual(await f.value(), []); await handler(provider());
      assert.deepEqual(notices, ['Could not remove service', 'Service removed']); assert.equal(cache.length, 1);
    });
  }
  for (const platform of ['ios', 'android']) {
    for (const d of definitions) await test(`${platform}/${d.name}: post-write key loss stays recoverable without a second mutation`, async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f); const keys = new Map(f.protection.secrets);
      f.state.hook = async phase => { if (phase === 'ack') f.protection.secrets.clear(); }; await assert.rejects(d.change(f)); const committed = f.raw();
      f.state.hook = async () => {}; await assert.rejects(d.read(f)); assert.equal(f.raw(), committed);
      for (const [key, value] of keys) f.protection.secrets.set(key, value); f.api = f.runtime();
      const writes = f.writes(); await d.change(f); assert.equal(f.raw(), committed); assert.equal(f.writes(), writes);
    });
    for (const d of definitions) await test(`${platform}/${d.name}: changed original while awaiting native image lock prevents commit`, async () => {
      const c = await coverFixture(platform), entered = deferred(), release = deferred(), dispatched = deferred(); let observe = false, lock;
      const coverStorage = { createLocalEventCoverStorage(storage) {
        const native = c.files.storage.createLocalEventCoverStorage(storage), write = native.setItemWithCoverSource;
        native.setItemWithCoverSource = async (...args) => {
          if (observe) { lock = c.files.ownership.withLocalEventCoverAccess(async () => { entered.resolve(); await release.promise; }); await entered.promise; }
          const pending = write(...args); if (observe) dispatched.resolve(); return pending;
        }; return native;
      } };
      const protection = draftEncryptionFixture(c.storage, platform, new Map(), { coverStorage }), f = fixture(d, platform, { ...c, protection });
      f.seed(JSON.stringify(d.original())); await d.read(f); observe = true;
      const rejected = assert.rejects(d.change(f)); await dispatched.promise;
      const changed = JSON.stringify(d.original(), null, 2); f.seed(changed); release.resolve(); await lock; await rejected; assert.equal(f.raw(), changed);
    });
    for (const phase of ['set', 'ack']) await test(`${platform}: shared native image survives interrupted provider deletion at ${phase}`, async () => {
      const c = await coverFixture(platform), state = { fail: false };
      const storage = { ...c.storage, async setItem(key, value) {
        if (state.fail && key === definitions[0].key && phase === 'set') throw Error('disk failed');
        await c.storage.setItem(key, value); if (state.fail && key === definitions[0].key && phase === 'ack') throw Error('lost ack');
      } };
      const protection = draftEncryptionFixture(storage, platform, new Map(), { coverStorage: c.files.storage });
      const a = fixture(definitions[0], platform, { ...c, storage, protection }), b = fixture(definitions[1], platform, { ...c, storage, protection });
      await a.api.prependLocalServiceProvider(provider(undefined, { gallery: [c.uri] }));
      await b.api.prependLocalServiceReview('service-a', review(undefined, { image: c.uri })); await c.lease.release();
      state.fail = true; await assert.rejects(a.api.removeLocalServiceProvider('service-a', 'owner-a')); assert.equal((await c.collect()).removed, 0);
      state.fail = false; await a.api.removeLocalServiceProvider('service-a', 'owner-a'); assert.equal((await c.collect()).removed, 0);
      await b.api.removeLocalServiceReview('service-a', 'review-a', 'owner-a'); assert.equal((await c.collect()).removed, 1);
    });
  }
  const sources = JSON.parse(fs.readFileSync(previous + '/sources.json', 'utf8')).sources;
  const extra = ['scripts/local-service-membership-review-check.cjs', root + 'lib/api/userIds.ts', root + 'lib/events/localEventCoverOwnership.native.ts'];
  const output = { checkedAt: new Date().toISOString(), total: results.length, passed: results.filter(row => row.status === 'PASS').length,
    limitations: 'Additional bounded source review; real store/encryption/image code with simulated OS services, not physical T19 or live acceptance. No product code or builds changed.',
    sources: sources.concat(extra.map(file => ({ file, sha256: hash(file) }))), results };
  if (process.argv.includes('--save-evidence')) { fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(folder + '/results.json', JSON.stringify(output, null, 2) + '\n'); }
  console.log(JSON.stringify({ total: output.total, passed: output.passed, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (output.total !== output.passed) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
