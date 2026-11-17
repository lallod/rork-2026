const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const MAX = 2_000_000;
const dir = 'docs/verification/b05-local-services-membership-2026-10-04';
const root = 'rork-2026-main/expo/';
const stamp = '2026-10-04T12:00:00.000Z';
const copy = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const provider = (id = 'service-a', extra = {}) => ({ id, ownerId: 'owner-a', businessName: 'Private business ' + id, category: 'wellness',
  subcategories: ['Wellness'], location: 'Oslo', bio: 'Private service bio', profileImage: '', coverImage: '', gallery: [],
  servicesOffered: [{ name: 'Consultation', price: 'Ask', duration: '30 min' }], priceIndication: 'Ask', rating: 0, reviews: 0,
  verified: false, tags: [], audience: 'all', ...extra });
const review = (id = 'review-a', extra = {}) => ({ id, providerId: 'service-a', authorId: 'owner-a', author: 'You', rating: 4,
  body: 'Private review ' + id, date: 'Today', createdAt: stamp, ...extra });
const membership = (userId = 'owner-a', extra = {}) => ({ id: 'membership-' + userId, userId, plan: 'free', status: 'inactive', createdAt: stamp, updatedAt: stamp, ...extra });
const definitions = [
  { name: 'providers', file: 'lib/services/localServices.ts', key: 'kurdlove_local_service_providers', original: () => [provider()], empty: [],
    read: f => f.api.fetchLocalServiceProviders(), write: f => f.api.prependLocalServiceProvider(provider('service-b')),
    change: f => f.api.removeLocalServiceProvider('service-a', 'owner-a'), retry: f => f.api.prependLocalServiceProvider(provider()) },
  { name: 'reviews', file: 'lib/services/localServiceReviews.ts', key: 'kurdlove_local_service_reviews', original: () => [review()], empty: [],
    read: f => f.api.fetchLocalServiceReviews('service-a'), write: f => f.api.prependLocalServiceReview('service-a', review('review-b')),
    change: f => f.api.removeLocalServiceReview('service-a', 'review-a', 'owner-a'), retry: f => f.api.prependLocalServiceReview('service-a', review()) },
  { name: 'review-state', file: 'lib/services/localServiceReviewState.ts', key: 'kurdlove_local_service_review_state', original: () => ({ 'service-a': { featured: true, reviewed: false } }), empty: {},
    read: f => f.api.fetchLocalServiceReviewState(), write: f => f.api.updateLocalServiceReviewState('service-b', 'reviewed'),
    change: f => f.api.updateLocalServiceReviewState('service-a', 'reviewed'), retry: f => f.api.updateLocalServiceReviewState('service-a', 'featured') },
  { name: 'membership', file: 'lib/membership/localMembership.ts', key: 'kurdlove_local_memberships', original: () => [membership()],
    read: f => f.api.fetchLocalMembership('owner-a'), write: f => f.api.activateLocalMembership('premium', 'owner-b'),
    change: f => f.api.cancelLocalMembership('owner-a'), retry: f => f.api.resetLocalMembership('owner-a') },
];
function fixture(d, platform, options = {}) {
  const memory = options.memory ?? new Map(), calls = [], state = { hook: async () => {} };
  const storage = options.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key, value); memory.set(key, value); await state.hook('ack', key, value); },
    async removeItem(key) { memory.delete(key); }, async getAllKeys() { return [...memory.keys()]; },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage, platform);
  const imports = {
    '@react-native-async-storage/async-storage': { default: storage }, '@/lib/onboarding/draftEncryption': protection.api,
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b }, '@/constants/serviceCategories': { serviceCategories: [{ id: 'wellness' }] },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.some(v => typeof v === 'string' && v.includes('[hidden-qa]')) },
  };
  const runtime = () => loadSource(root + d.file, { imports: { ...imports, ...(options.legacy ? {} : {
    '@/lib/storage/privateLocalRecord': loadSource(root + 'lib/storage/privateLocalRecord.ts', { imports }),
  }) } });
  return { memory, storage, calls, state, protection, runtime, api: runtime(), seed: raw => memory.set(d.key, raw), raw: () => memory.get(d.key),
    decoded: () => protection.api.readDraftRecord(d.key, memory.get(d.key), MAX), value: () => protection.readRecord(d.key, MAX), writes: () => calls.filter(x => x[0] === 'set').length };
}
async function baseline() {
  const findings = [];
  for (const d of definitions) {
    const f = fixture(d, 'web', { legacy: true }); f.seed('{broken'); await d.write(f); assert.notEqual(f.raw(), '{broken');
    findings.push({ name: d.name + ': malformed original overwritten', reproduced: true });
  }
  const reviews = fixture(definitions[1], 'web', { legacy: true }); reviews.seed(JSON.stringify([review(undefined, { authorId: undefined })]));
  await reviews.api.removeLocalServiceReview('service-a', 'review-a', 'other-owner'); assert.equal((await reviews.value()).length, 0);
  findings.push({ name: 'ownerless You review is deleted by another account', reproduced: true });
  const member = fixture(definitions[3], 'web', { legacy: true }); member.seed(JSON.stringify([membership(undefined, { future: true })]));
  await definitions[3].write(member); assert.equal((await member.value()).find(x => x.userId === 'owner-a').future, undefined);
  findings.push({ name: 'membership update strips other account metadata', reproduced: true });
  const state = fixture(definitions[2], 'web', { legacy: true }); await state.api.updateLocalServiceReviewState('__proto__', 'reviewed');
  assert.equal(Object.hasOwn(await state.value(), '__proto__'), false);
  findings.push({ name: 'prototype-like service ID silently loses review state', reproduced: true });
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/baseline.json', JSON.stringify({ date: new Date().toISOString(), findings,
    sources: definitions.map(d => ({ file: root + d.file, sha256: crypto.createHash('sha256').update(fs.readFileSync(root + d.file)).digest('hex') })) }, null, 2) + '\n');
  console.log(JSON.stringify(findings, null, 2));
}
const results = [];
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timed out')), 15000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
const withMetadata = d => {
  const original = d.original(); (Array.isArray(original) ? original[0] : original['service-a']).future = { text: '\u0626\u06ce\u0645\u06d5' };
  return original;
};
async function main() {
  for (const platform of ['ios', 'android', 'web']) for (const d of definitions) {
    const check = (name, run) => test(`${platform}/${d.name}: ${name}`, run);
    await check('missing record creates no storage or encryption key', async () => {
      const f = fixture(d, platform); f.protection.state.available = false; const value = await d.read(f);
      if (d.empty) assert.deepEqual(copy(value), d.empty); else { assert.equal(value.plan, 'free'); assert.equal(value.status, 'inactive'); }
      assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new content survives restart; native encrypted and web unchanged', async () => {
      const f = fixture(d, platform); await d.write(f); const value = await f.value();
      if (platform === 'web') assert.equal(f.protection.state.calls.length, 0);
      else { assert.equal(JSON.parse(f.raw()).format, 'kurdlove.private-draft'); assert.ok(!f.raw().includes('Private')); }
      f.api = f.runtime(); await d.read(f); assert.deepEqual(await f.value(), value);
    });
    await check('legacy bytes and unknown Sorani metadata migrate exactly once', async () => {
      const f = fixture(d, platform), raw = JSON.stringify(withMetadata(d), null, 2); f.seed(raw); await d.read(f);
      assert.equal(await f.decoded(), raw); const stored = f.raw(), writes = f.writes(); f.api = f.runtime(); await d.read(f);
      assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    await check('idempotent retries retain metadata and ciphertext', async () => {
      const f = fixture(d, platform), raw = JSON.stringify(withMetadata(d), null, 2); f.seed(raw); await d.retry(f);
      assert.equal(await f.decoded(), raw); const stored = f.raw(), writes = f.writes(); await d.retry(f);
      assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    const malformed = ['', ' ', 'null', 'false', '{broken', '[null]', '[{}]', ...(d.name === 'review-state' ? ['[]', '{"x":{"reviewed":"true"}}'] : ['{}'])];
    for (const raw of malformed) await check('malformed original is retained: ' + raw, async () => {
      const f = fixture(d, platform); f.seed(raw); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes() + f.protection.secrets.size, 0);
    });
    await check('mutation preserves every unrelated stored field', async () => {
      const f = fixture(d, platform), original = withMetadata(d); f.seed(JSON.stringify(original)); await d.write(f);
      const stored = await f.value(); if (Array.isArray(original)) assert.deepEqual(stored.slice(1), original);
      else assert.deepEqual(stored['service-a'], original['service-a']);
    });
    for (const phase of ['get', 'set', 'ack']) await check('recoverable storage failure: ' + phase, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.state.hook = async current => { if (current === phase) throw Error('disk failed'); };
      await assert.rejects(d.write(f)); if (phase !== 'ack') assert.equal(f.raw(), raw);
      f.state.hook = async () => {}; await d.write(f); const stored = f.raw(), writes = f.writes(); await d.write(f);
      assert.equal(f.raw(), stored); assert.equal(f.writes(), writes);
    });
    for (const over of [false, true]) await check('Unicode payload ' + (over ? 'over' : 'at') + ' limit', async () => {
      const f = fixture(d, platform), original = d.original(), row = Array.isArray(original) ? original[0] : original['service-a']; row.future = '';
      row.future = '\u0626'.repeat(MAX - JSON.stringify(original).length + Number(over)); const raw = JSON.stringify(original); f.seed(raw);
      if (over) { await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0); }
      else { await d.read(f); assert.equal(await f.decoded(), raw); }
    });
    if (platform === 'web') continue;
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) await check('encryption failure retains original: ' + phase, async () => {
      const f = fixture(d, platform), raw = JSON.stringify(d.original()); f.seed(raw);
      f.protection.state.hook = async current => { if (current === phase) throw Error('private provider error'); };
      await assert.rejects(d.read(f), error => !error.message.includes('private provider error')); assert.equal(f.raw(), raw); assert.equal(f.writes(), 0);
      f.protection.state.hook = async () => {}; await d.read(f); assert.equal(await f.decoded(), raw);
    });
    for (const fault of ['missing-key', 'bad-key', 'wrong-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) await check(fault + ' cannot reset record', async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f);
      const key = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(d.key).digest('hex');
      if (fault === 'missing-key') f.protection.secrets.clear();
      if (fault === 'bad-key') f.protection.secrets.set(key, 'bad');
      if (fault === 'wrong-key') f.protection.secrets.set(key, 'ab'.repeat(32));
      if (fault === 'unavailable') f.protection.state.available = false;
      if (fault === 'tampered') { const v = JSON.parse(f.raw()), bytes = Buffer.from(v.combined, 'base64'); bytes[18] ^= 1; v.combined = bytes.toString('base64'); f.seed(JSON.stringify(v)); }
      if (fault === 'truncated') f.seed(f.raw().slice(0, -8));
      if (fault === 'future-envelope') f.seed(JSON.stringify({ ...JSON.parse(f.raw()), version: 99 }));
      const raw = f.raw(), writes = f.writes(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.change(f));
      assert.equal(f.raw(), raw); assert.equal(f.writes(), writes);
    });
    for (const phase of ['encrypt', 'decrypt']) await check('replacement during ' + phase + ' is not overwritten', async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await d.read(f); const replacement = JSON.stringify(withMetadata(d), null, 2);
      f.protection.state.hook = async current => { if (current === phase) f.seed(replacement); };
      await assert.rejects(phase === 'encrypt' ? d.write(f) : d.read(f)); assert.equal(f.raw(), replacement);
    });
    await check('authenticated invalid schema and copied ciphertext fail closed', async () => {
      const f = fixture(d, platform); await f.protection.api.writeDraftRecord(d.key, null, 'false', MAX, () => {}); const raw = f.raw();
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
      f.memory.clear(); const other = d.key + '.other'; await f.protection.api.writeDraftRecord(other, null, JSON.stringify(d.original()), MAX, () => {});
      const keyFor = address => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex');
      f.seed(f.memory.get(other)); f.protection.secrets.set(keyFor(d.key), f.protection.secrets.get(keyFor(other))); await assert.rejects(d.read(f));
    });
  }
  for (const platform of ['ios', 'android', 'web']) {
    for (const d of [definitions[0], definitions[1], definitions[3]]) await test(platform + '/' + d.name + ': invalid partial collections and duplicate identity are retained', async () => {
      const row = d.original()[0];
      for (const value of [[row, {}], [row, { ...row, future: true }], ...(d.name === 'membership' ? [[row, { ...row, id: 'different' }], [{ ...row, plan: 'enterprise' }], [{ ...row, status: 'unknown' }]] : [])]) {
        const f = fixture(d, platform), raw = JSON.stringify(value); f.seed(raw); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(), raw);
      }
    });
    for (const d of definitions.slice(0, 2)) await test(platform + '/' + d.name + ': hidden and display duplicates retained on disk', async () => {
      const f = fixture(d, platform), row = d.original()[0], original = [row, { ...row, id: '[hidden-qa]' }, { ...row, id: 'duplicate' }];
      f.seed(JSON.stringify(original)); assert.equal((await d.read(f)).length, 1); await d.write(f); assert.deepEqual((await f.value()).slice(1), original);
    });
    for (const d of definitions) await test(platform + '/' + d.name + ': simultaneous changes do not lose unrelated rows', async () => {
      const f = fixture(d, platform); f.seed(JSON.stringify(d.original())); await Promise.all([d.write(f), d.change(f)]);
      const value = await f.value();
      if (d.name === 'providers') assert.deepEqual(value.map(x => x.id), ['service-b']);
      if (d.name === 'reviews') assert.deepEqual(value.map(x => x.id), ['review-b']);
      if (d.name === 'review-state') { assert.equal(value['service-a'].reviewed, true); assert.equal(value['service-b'].reviewed, true); }
      if (d.name === 'membership') { assert.equal(value.find(x => x.userId === 'owner-a').status, 'cancelled'); assert.equal(value.find(x => x.userId === 'owner-b').plan, 'premium'); }
    });
    for (const kind of ['providers', 'reviews', 'review-state']) await test(platform + '/' + kind + ': queued inputs are snapshotted', async () => {
      const d = definitions.find(x => x.name === kind), f = fixture(d, platform), entered = deferred(), gate = deferred(); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = d.read(f); await entered.promise; const row = kind === 'providers' ? provider() : kind === 'reviews' ? review() : { 'service-a': { reviewed: false } };
      row.future = { retained: true };
      if (kind === 'review-state') { delete row.future; row['service-a'].future = { retained: true }; }
      const second = kind === 'providers' ? f.api.prependLocalServiceProvider(row) : kind === 'reviews' ? f.api.prependLocalServiceReview('service-a', row) : f.api.saveLocalServiceReviewState(row);
      if (kind === 'review-state') row['service-a'].future.retained = false; else { row.future.retained = false; row.ownerId = 'changed'; row.authorId = 'changed'; }
      gate.resolve(); await Promise.all([first, second]); const stored = await f.value(); assert.equal((Array.isArray(stored) ? stored[0] : stored['service-a']).future.retained, true);
    });
    await test(platform + ': provider/review deletes require explicit matching owner, never label You', async () => {
      for (const d of definitions.slice(0, 2)) {
        const isProvider = d.name === 'providers', f = fixture(d, platform);
        for (const ownerless of [false, true]) {
          const row = isProvider ? provider(undefined, { ownerId: ownerless ? undefined : 'owner-a' }) : review(undefined, { authorId: ownerless ? undefined : 'owner-a' });
          const raw = JSON.stringify([row]); f.seed(raw);
          const remove = owner => isProvider ? f.api.removeLocalServiceProvider(row.id, owner) : f.api.removeLocalServiceReview('service-a', row.id, owner);
          await assert.rejects(remove()); await assert.rejects(remove('other')); if (ownerless) await assert.rejects(remove('owner-a'));
          assert.equal(f.raw(), raw);
        }
      }
    });
    await test(platform + ': new provider conflicts and ownerless inserts cannot replace data', async () => {
      const f = fixture(definitions[0], platform), raw = JSON.stringify([provider()]); f.seed(raw);
      for (const extra of [{ ownerId: undefined }, { ownerId: 'other' }, { businessName: 'Changed' }, { gallery: ['different'] }]) await assert.rejects(f.api.prependLocalServiceProvider(provider(undefined, extra)));
      assert.equal(f.raw(), raw);
    });
    await test(platform + ': owned review updates retain metadata; retries retain original date', async () => {
      const f = fixture(definitions[1], platform); f.seed(JSON.stringify([review(undefined, { future: true })]));
      for (const extra of [{ authorId: undefined }, { authorId: 'other' }]) await assert.rejects(f.api.prependLocalServiceReview('service-a', review(undefined, extra)));
      await assert.rejects(f.api.prependLocalServiceReview('wrong-service', review()));
      await assert.rejects(f.api.removeLocalServiceReview('wrong-service', 'review-a', 'owner-a'));
      await f.api.prependLocalServiceReview('service-a', review(undefined, { body: 'Edited', rating: 5 })); assert.equal((await f.value())[0].future, true);
      const raw = f.raw(); await f.api.prependLocalServiceReview('service-a', review(undefined, { body: 'Edited', rating: 5, createdAt: 'Later', date: 'Later' })); assert.equal(f.raw(), raw);
    });
    await test(platform + ': prototype-like service IDs and false flags round-trip safely', async () => {
      const f = fixture(definitions[2], platform); f.seed('{"service-a":{"featured":false,"reviewed":false,"future":{"x":1}}}');
      for (const id of ['__proto__', 'constructor', 'toString']) await f.api.updateLocalServiceReviewState(id, 'reviewed');
      const stored = await f.value(); for (const id of ['__proto__', 'constructor', 'toString']) assert.equal(Object.hasOwn(stored, id) && stored[id].reviewed, true);
      assert.deepEqual(stored['service-a'], { featured: false, reviewed: false, future: { x: 1 } }); assert.equal({}.reviewed, undefined);
      const raw = f.raw(); await assert.rejects(f.api.updateLocalServiceReviewState('', 'reviewed')); await assert.rejects(f.api.updateLocalServiceReviewState('service-a', 'unknown')); assert.equal(f.raw(), raw);
    });
    await test(platform + ': singleton legacy membership retains raw optional fields until mutation', async () => {
      const f = fixture(definitions[3], platform), item = { id: 'old', userId: 'owner-a', future: { x: 1 } }, raw = JSON.stringify(item, null, 2); f.seed(raw);
      assert.equal((await f.api.fetchLocalMembership('owner-a')).plan, 'free'); assert.equal(await f.decoded(), raw);
      assert.equal((await f.api.fetchLocalMembership('other')).status, 'inactive'); assert.equal(await f.decoded(), raw);
      await f.api.activateLocalMembership('gold', 'owner-b'); assert.deepEqual((await f.value())[1], item);
    });
    await test(platform + ': membership activation/cancel/reset are idempotent and preserve owner metadata', async () => {
      const f = fixture(definitions[3], platform); f.seed(JSON.stringify([membership(undefined, { future: true }), membership('other', { unknown: true })]));
      for (const operation of [() => f.api.activateLocalMembership('premium', 'owner-a'), () => f.api.cancelLocalMembership('owner-a'), () => f.api.resetLocalMembership('owner-a')]) {
        const row = await operation(), raw = f.raw(); assert.equal(row.future, true); assert.equal(row.id, 'membership-owner-a'); assert.equal(row.createdAt, stamp);
        assert.equal((await f.value())[1].unknown, true); await operation(); assert.equal(f.raw(), raw);
      }
      const raw = f.raw(); await assert.rejects(f.api.activateLocalMembership('free', 'owner-a')); await assert.rejects(f.api.activateLocalMembership('gold', 'owner-a', 'invalid'));
      await assert.rejects(f.api.cancelLocalMembership('')); assert.equal(f.raw(), raw);
    });
    for (const failure of [false, true]) await test(platform + ': service removal UI waits for ' + (failure ? 'failure' : 'success'), async () => {
      const f = fixture(definitions[0], platform); f.seed(JSON.stringify([provider()])); const gate = deferred(), entered = deferred(), notices = [], cache = []; let once = true;
      f.state.hook = async phase => { if (phase === 'set' && once) { once = false; entered.resolve(); await gate.promise; if (failure) throw Error('disk failed'); } };
      const { node, source } = variableInitializer(root + 'app/my-services.tsx', 'removeProviderAfterConfirmation');
      const handler = evaluate('module.exports = ' + node.getText(source), 'service-delete.ts', { globals: {
        isLiveMode: false, liveCurrentUserId: 'owner-a', removeLocalServiceProvider: f.api.removeLocalServiceProvider,
        queryClient: { setQueryData: (...args) => cache.push(args) }, queryKeys: { services: { localDrafts: ['services'] } }, showAppAlert: title => notices.push(title),
      } });
      const pending = handler(provider()); await entered.promise; assert.equal(notices.length + cache.length, 0); gate.resolve(); await pending;
      assert.equal(notices[0], failure ? 'Could not remove service' : 'Service removed'); assert.equal(cache.length, failure ? 0 : 1);
    });
    if (platform !== 'web') await test(platform + ': encrypted provider/review image claims survive until final removal', async () => {
      const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs'); const c = await coverFixture(platform);
      const a = fixture(definitions[0], platform, c), b = fixture(definitions[1], platform, c);
      await a.api.prependLocalServiceProvider(provider(undefined, { profileImage: c.uri, coverImage: c.uri, gallery: [c.uri] }));
      await b.api.prependLocalServiceReview('service-a', review(undefined, { futureImage: c.uri })); await c.lease.release(); assert.equal((await c.collect()).removed, 0);
      a.api = a.runtime(); await a.api.removeLocalServiceProvider('service-a', 'owner-a'); assert.equal((await c.collect()).removed, 0);
      b.api = b.runtime(); await b.api.removeLocalServiceReview('service-a', 'review-a', 'owner-a'); assert.equal((await c.collect()).removed, 1);
    });
  }
  const screens = ['app/(tabs)/swipe/index.tsx', 'app/user-profile.tsx', 'app/(tabs)/profile/index.tsx', 'app/settings-detail.tsx'];
  for (const screen of screens) for (const live of [false, true]) for (const failure of [false, true]) await test(screen + ': ' + (live ? 'live' : 'local') + ' authority ' + (failure ? 'failure' : 'success'), async () => {
    const { node, source } = variableInitializer(root + screen, 'membershipQuery');
    const query = node.arguments[0].properties.find(p => p.name?.getText(source) === 'queryFn').initializer; const calls = [];
    const fetcher = mode => async id => { calls.push([mode, id]); if (failure) throw Error('Unavailable'); return mode; };
    const fn = evaluate('module.exports = ' + query.getText(source), 'membership-query.ts', { globals: {
      isLiveMode: live, dataSourceMode: live ? 'live' : 'local', liveCurrentUserId: 'owner-a', fetchLiveMembership: fetcher('live'), fetchLocalMembership: fetcher('local'),
    } });
    if (failure) await assert.rejects(fn()); else assert.equal(await fn(), live ? 'live' : 'local');
    assert.deepEqual(calls, [[live ? 'live' : 'local', 'owner-a']]);
  });
  const sources = definitions.map(d => root + d.file).concat([root + 'lib/storage/privateLocalRecord.ts', root + 'lib/onboarding/draftEncryption.ts', root + 'app/my-services.tsx',
    'scripts/lib/draft-encryption-fixture.cjs', 'scripts/event-service-image-ownership-check.cjs', 'scripts/local-service-membership-encryption-check.cjs', ...screens.map(x => root + x)]);
  const output = { date: new Date().toISOString(), total: results.length, passed: results.filter(x => x.status === 'PASS').length,
    limitations: 'Actual stores, encryption adapter and screen handlers with simulated OS services. Same-runtime serialization, not cross-process transactions or physical T19.',
    sources: sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })), results };
  if (process.argv.includes('--save-evidence')) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/results.json', JSON.stringify(output, null, 2) + '\n'); }
  console.log(JSON.stringify({ total: output.total, passed: output.passed, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (output.total !== output.passed) process.exitCode = 1;
}
if (require.main === module) (process.argv.includes('--baseline') ? baseline() : main()).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, definitions, provider, review, membership };
