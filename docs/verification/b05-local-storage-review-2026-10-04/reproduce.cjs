const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fixture, profile, CURRENT } = require('../../../scripts/local-profile-encryption-check.cjs');
const { variableInitializer, evaluate } = require('../../../scripts/lib/isolated-source-test.cjs');
const { fixture: coverFixture } = require('../../../scripts/draft-cover-encryption-check.cjs');
const { draftEncryptionFixture } = require('../../../scripts/lib/draft-encryption-fixture.cjs');
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

async function overlappingUpdates(platform, previousCaller) {
  const f = fixture(platform), original = profile({ bio: 'Original bio', location: 'Original city' });
  await f.api.saveLocalCurrentUser(original);
  const entered = deferred(), release = deferred();
  let encryptionCalls = 0;
  f.protection.state.hook = async phase => {
    if (phase !== 'encrypt') return;
    if (++encryptionCalls === 1) { entered.resolve(); await release.promise; }
    else throw Error('Simulated second save failure');
  };
  const operations = [];
  let cache = original, override;
  const { node, source } = variableInitializer('rork-2026-main/expo/contexts/AppDataContext.tsx', 'updateCurrentUser');
  let callback = node.arguments[0].getText(source);
  if (previousCaller) callback = callback.replace('saveLocalCurrentUser(nextUser, current)', 'saveLocalCurrentUser(nextUser)');
  const update = evaluate(`module.exports = ${callback}`, 'local-profile-update-review.ts', { globals: {
    account: { isCurrent: () => true }, usingLiveData: false, dataSourceMode: 'local',
    localCurrentUserQueryKey: ['local-current'], currentUserOverrideForMode: null,
    localCurrentUser: original, liveCurrentUser: undefined, authUserId: null,
    mutationRevision: { current: 0 }, isSameLiveUserId: (a, b) => a === b,
    queryClient: { getQueryData: () => cache, setQueryData: (_key, value) => { cache = value; } },
    setCurrentUserOverride: value => { override = value; },
    saveLocalCurrentUser: (...args) => {
      const operation = f.api.saveLocalCurrentUser(...args);
      operations.push(operation);
      return operation;
    },
  } });
  update({ bio: 'First unsaved edit' });
  await entered.promise;
  update({ location: 'Second edit' });
  release.resolve();
  const statuses = (await Promise.allSettled(operations)).map(item => item.status);
  await new Promise(resolve => setImmediate(resolve));
  f.protection.state.hook = async () => {};
  const stored = await f.protection.readRecord(CURRENT);
  assert.equal(cache.bio, override.user.bio);
  return { platform, scenario: 'overlapping optimistic local updates; second save fails', previousCaller, statuses, storedBio: stored.bio, displayedBio: cache.bio,
    consistent: stored.bio === cache.bio };
}

async function canceledNativeWrite(platform) {
  const covers = await coverFixture(platform), entered = deferred(), release = deferred(), dispatched = deferred();
  let observe = false, current = true;
  const coverStorage = { createLocalEventCoverStorage(storage) {
    const native = covers.files.storage.createLocalEventCoverStorage(storage);
    const write = native.setItemWithCoverSource;
    native.setItemWithCoverSource = (...args) => {
      const operation = write(...args);
      if (observe) dispatched.resolve();
      return operation;
    };
    return native;
  } };
  const protection = draftEncryptionFixture(covers.storage, platform, new Map(), { coverStorage });
  const f = fixture(platform, { ...covers, protection });
  await f.api.saveLocalCurrentUser(profile({ bio: 'Original bio', avatar: '', photos: [] }));
  const locked = covers.files.ownership.withLocalEventCoverAccess(async () => {
    entered.resolve(); await release.promise;
  });
  await entered.promise;
  observe = true;
  const pending = f.api.saveLocalCurrentUser(profile({ bio: 'Canceled edit', avatar: '', photos: [] }), () => current);
  const result = pending.then(() => 'fulfilled', () => 'rejected');
  await dispatched.promise;
  const before = await protection.readRecord(CURRENT);
  current = false;
  release.resolve();
  await locked;
  const status = await result, after = await protection.readRecord(CURRENT);
  return { platform, scenario: 'guard revoked while waiting for native cover lock', status,
    bioBeforeCancellation: before.bio, bioAfterCancellation: after.bio, unchanged: before.bio === after.bio };
}

(async () => {
  const results = [];
  for (const platform of ['ios', 'android']) {
    results.push({ finding: 'optimistic-rollback', ...await overlappingUpdates(platform, false) });
    results.push({ control: 'same source without newly added local save guard argument', ...await overlappingUpdates(platform, true) });
    results.push({ finding: 'canceled-native-write', ...await canceledNativeWrite(platform) });
  }
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const root = path.resolve(__dirname, '../../..');
  const identity = file => ({ file, sha256: hash(path.join(root, file)) });
  const prior = ['b05-local-profiles-2026-10-04', 'b05-local-preferences-2026-10-04'].map(delivery => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification', delivery, 'sources.json'), 'utf8'));
    return { delivery, sources: manifest.sources.map(source => ({ ...identity(source.file),
      expectedSha256: source.sha256, matches: hash(path.join(root, source.file)) === source.sha256 })) };
  });
  const output = { checkedAt: new Date().toISOString(), scope: 'Review only: actual callback/storage source; simulated OS/crypto/platform. No physical or live test.',
    findings: results.filter(row => row.finding && !(row.consistent ?? row.unchanged)).length,
    uniqueFindings: [...new Set(results.filter(row => row.finding && !(row.consistent ?? row.unchanged)).map(row => row.finding))],
    results, prior, sources: [
      'rork-2026-main/expo/contexts/AppDataContext.tsx',
      'rork-2026-main/expo/lib/profiles/localCurrentUser.ts',
      'rork-2026-main/expo/lib/profiles/localProfileStorage.ts',
      'rork-2026-main/expo/lib/settings/localPreferences.ts',
      'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
      'rork-2026-main/expo/lib/events/localEventCoverStorage.native.ts',
      'rork-2026-main/expo/lib/events/localEventCoverOwnership.native.ts',
      'docs/verification/b05-local-storage-review-2026-10-04/reproduce.cjs',
    ].map(identity) };
  if (process.argv.includes('--save-evidence')) fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(output, null, 2) + '\n');
  console.log(JSON.stringify(output, null, 2));
  if (output.findings) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
