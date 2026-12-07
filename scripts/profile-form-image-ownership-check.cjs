const assert = require('node:assert/strict');
const fs = require('node:fs');
const { editor, screenCallback } = require('./edit-profile-safety-check.cjs');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const onboardingFile = 'rork-2026-main/expo/app/onboarding-profile.tsx';
function onboardingCallback(name, globals) {
  const { node, source } = variableInitializer(onboardingFile, name);
  const value = ts.isCallExpression(node) ? node.arguments[0] : node;
  return evaluate(`module.exports = ${value.getText(source)}`, 'onboarding-callback.ts', { globals });
}
function fixture(onboarding = false, options = {}) {
  const f = editor(), g = f.globals, calls = [];
  const remote = 'https://example.test/saved.jpg';
  g.photos = options.initial ?? [];
  g.photoList = g.photos;
  const callback = name => onboarding ? onboardingCallback(name, g) : screenCallback(name, g);
  g.setPhotos = value => {
    const next = typeof value === 'function' ? value(g.photos) : value;
    g.photos = typeof next === 'string' ? next.split(', ').filter(Boolean) : Array.from(next);
    g.photoList = g.photos; f.writes.push(['photos', g.photos]);
  };
  Object.assign(g, { isPhotoEditingDisabled: false, pickerPending: { current: false }, savePending: { current: false },
    isPickingPhotos: false, profileSaved: { current: false }, draftStorageAvailable: { current: true },
    authUserId: 'a', profile: { id: 'a', avatar: remote }, MAX_ONBOARDING_PHOTOS: 6,
    joinList: items => items.join(', '), makePayload: () => ({ photos: g.photoList }),
    setStatus: value => f.writes.push(['status', value]), setActiveStep: value => f.writes.push(['step', value]),
    setIsPickingPhotos: value => f.writes.push(['picking', value]),
    profilePhotoUploadMessage: () => 'Photo upload interrupted',
    draftSession: { retire: async () => { calls.push('retire'); await options.retire?.(); } },
    pickImageUris: async config => {
      calls.push('pick'); const uris = options.uris ?? ['blob:new-photo'];
      config.lease?.adopt(uris, ['blob:original']); await options.pick?.(); return options.cancel ? [] : uris;
    },
    replaceSupabaseProfilePhotos: async (...args) => { calls.push('upload'); await options.upload?.(...args); return options.echo ? g.photoList : [remote]; },
    updateLiveCurrentUserProfile: async payload => { calls.push('save'); await options.save?.(payload); return { ...payload, id: 'a' }; },
    saveLocalCurrentUser: async payload => { calls.push('save'); await options.save?.(payload); },
  });
  g.queryClient.invalidateQueries = async () => {};
  return { ...f, calls, get released() { return g.releasedImages; },
    pick: () => callback('pickProfilePhotos')(), save: () => callback(onboarding ? 'saveProfile' : 'handleSave')(),
    remove: uri => callback(onboarding ? 'removeProfilePhoto' : 'removePhoto')(uri),
    commit: () => g.profileImages.reconcile(g.photos, g.profileImages.version),
  };
}
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  for (const onboarding of [false, true]) await test(`${onboarding ? 'Onboarding' : 'Editor'}: abandoned new photo releases its private result`, async () => {
    const f = fixture(onboarding); await f.pick(); f.commit(); assert.deepEqual(f.released, []);
    f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
  });
  for (const onboarding of [false, true]) {
    const label = onboarding ? 'Onboarding' : 'Editor';
    await test(`${label}: late picker result after account departure is released`, async () => {
      const gate = deferred(), f = fixture(onboarding, { pick: () => gate.promise });
      const pending = f.pick(); await tick(); f.stale(); gate.resolve(); await pending;
      assert.deepEqual(f.globals.photos, []); assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: inactive preview owner rejects a late result while the account remains active`, async () => {
      const gate = deferred(), f = fixture(onboarding, { pick: () => gate.promise });
      const pending = f.pick(); await tick(); f.globals.profileImages.release(); gate.resolve(); await pending;
      assert.deepEqual(f.globals.photos, []); assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: cancelled picker retains existing photos and releases unused new results`, async () => {
      const f = fixture(onboarding, { initial: ['https://example.test/existing.jpg'], cancel: true });
      await f.pick(); f.commit(); assert.deepEqual(f.globals.photos, ['https://example.test/existing.jpg']);
      assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: rejected picker releases adopted scratch and clears its lock`, async () => {
      const f = fixture(onboarding, { pick: () => { throw Error('injected picker error'); } });
      await assert.rejects(f.pick(), /injected/); assert.deepEqual(f.released, ['blob:new-photo']);
      assert.equal((onboarding ? f.globals.pickerPending : f.globals.pendingAction).current, false);
    });
    await test(`${label}: removal frees only newly owned scratch after a committed render`, async () => {
      const f = fixture(onboarding, { initial: ['https://example.test/existing.jpg'] }); await f.pick(); f.commit();
      f.remove('blob:new-photo'); assert.deepEqual(f.released, []); f.commit(); f.stale();
      assert.deepEqual(f.released, ['blob:new-photo']); assert.deepEqual(f.globals.photos, ['https://example.test/existing.jpg']);
    });
    await test(`${label}: extra picker output is released and visible selection stays at six`, async () => {
      const uris = Array.from({ length: 8 }, (_, i) => `blob:photo-${i}`), f = fixture(onboarding, { uris });
      await f.pick(); f.commit(); assert.deepEqual(f.globals.photos, uris.slice(0, 6)); assert.deepEqual(f.released, uris.slice(6));
      f.stale(); assert.equal(new Set(f.released).size, 8);
    });
    await test(`${label}: picker lock prevents same-render double selection and submission`, async () => {
      const gate = deferred(), f = fixture(onboarding, { pick: () => gate.promise }); const pending = f.pick();
      await f.pick(); await f.save(); assert.deepEqual(f.calls, ['pick']); gate.resolve(); await pending; f.stale();
    });
    await test(`${label}: failed upload keeps source for a successful retry`, async () => {
      let failed = true;
      const f = fixture(onboarding, { upload: () => { if (failed) throw Error('upload disconnected'); } }); await f.pick();
      await f.save(); f.commit(); assert.deepEqual(f.released, []); assert.deepEqual(f.globals.photos, ['blob:new-photo']);
      assert.equal(f.calls.includes('save'), false); failed = false; await f.save(); f.commit();
      assert.ok(f.writes.some(([name]) => name === 'navigate')); f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: explicit retry passes the same owner-bound pending-upload state`, async () => {
      const seen = [];
      const f = fixture(onboarding, { upload: (_id, _refs, _progress, _onRetryPhotos, state) => {
        assert.equal(state.ownerId, 'a'); seen.push(state);
        if (seen.length === 1) { state.uploads.set('blob:new-photo', { id: 'pending-fixture' }); throw Error('Earlier acknowledgement unavailable'); }
        assert.equal(state.uploads.get('blob:new-photo').id, 'pending-fixture');
      } });
      await f.pick(); await f.save(); await f.save();
      assert.equal(seen.length, 2); assert.strictEqual(seen[0], seen[1]);
    });
    await test(`${label}: uncertain completed upload retains remote references and releases local scratch after render`, async () => {
      let fail = true;
      const f = fixture(onboarding, { upload: (_id, _refs, _progress, onRetryPhotos) => {
        if (fail) { onRetryPhotos(['https://example.test/already-uploaded.jpg']); throw Error('Commit response unavailable'); }
      } });
      await f.pick(); f.commit(); await f.save(); f.commit();
      assert.deepEqual(f.globals.photos, ['https://example.test/already-uploaded.jpg']);
      assert.deepEqual(f.released, ['blob:new-photo']);
      assert.equal(f.calls.includes('save'), false);
      assert.equal(f.writes.some(([name]) => name === 'navigate'), false);
      fail = false; await f.save(); assert.ok(f.writes.some(([name]) => name === 'navigate'));
    });
    await test(`${label}: stale account cannot receive completed-upload retry references`, async () => {
      let f;
      f = fixture(onboarding, { upload: (_id, _refs, _progress, onRetryPhotos) => {
        f.stale(); const writes = f.writes.length;
        onRetryPhotos(['https://example.test/old-account.jpg']);
        assert.equal(f.writes.length, writes); throw Error('Account changed');
      } });
      await f.pick(); await f.save();
      assert.equal(f.globals.photos.includes('https://example.test/old-account.jpg'), false);
      assert.equal(f.calls.includes('save'), false);
    });
    for (const phase of ['upload', 'save']) await test(`${label}: leaving during ${phase} holds image until operation settles`, async () => {
      const gate = deferred(), f = fixture(onboarding, { [phase]: () => gate.promise }); await f.pick();
      const pending = f.save(); await tick(); assert.ok(f.calls.includes(phase)); f.commit(); f.stale();
      assert.deepEqual(f.released, []); const count = f.writes.length; gate.resolve(); await pending;
      assert.deepEqual(f.released, ['blob:new-photo']); assert.equal(f.writes.length, count);
    });
    await test(`${label}: uncertain profile update preserves the usable preview, and later departure releases scratch`, async () => {
      const f = fixture(onboarding, { save: () => { throw Error('profile response lost'); } }); await f.pick(); await f.save(); f.commit();
      assert.equal(f.writes.some(([name]) => name === 'navigate'), false);
      assert.deepEqual(f.globals.photos, [onboarding ? 'blob:new-photo' : 'https://example.test/saved.jpg']);
      assert.deepEqual(f.released, onboarding ? [] : ['blob:new-photo']); f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: returning a source reference conservatively protects it before profile writing`, async () => {
      const gate = deferred(), f = fixture(onboarding, { echo: true, save: () => gate.promise }); await f.pick();
      const pending = f.save(); await tick(); assert.ok(f.calls.includes('save')); f.stale(); gate.resolve(); await pending;
      assert.deepEqual(f.released, []);
    });
    await test(`${label}: legacy API upload keeps reader through deferred reading`, async () => {
      const gate = deferred(), f = fixture(onboarding); f.globals.isSupabaseAuthEnabled = () => false;
      f.globals.uploadImageReferences = async () => { await gate.promise; return ['https://example.test/uploaded.jpg']; };
      await f.pick(); const pending = f.save(); await tick(); f.stale(); assert.deepEqual(f.released, []);
      gate.resolve(); await pending; assert.deepEqual(f.released, ['blob:new-photo']); assert.equal(f.calls.includes('save'), false);
    });
    await test(`${label}: failed validation neither uploads nor leaks a retained reader`, async () => {
      const f = fixture(onboarding); await f.pick(); f.globals.canSave = false; await f.save();
      assert.deepEqual(f.calls, ['pick']); f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
    });
    await test(`${label}: source photo and restored unknown references are never deleted`, async () => {
      const f = fixture(onboarding, { initial: ['file:///older-profile.jpg'], uris: ['blob:original'] });
      await f.pick(); await f.save(); f.commit(); f.stale(); assert.deepEqual(f.released, []);
    });
    await test(`${label}: actual hook wiring uses the matching visible photos and account`, () => {
      const file = `rork-2026-main/expo/app/${onboarding ? 'onboarding-profile' : 'edit-profile'}.tsx`;
      const { node, source } = variableInitializer(file, 'profileImages');
      assert.equal(node.expression.getText(source), 'usePickedImageDraft');
      assert.deepEqual(Array.from(node.arguments, value => value.getText(source)), [onboarding ? 'photoList' : 'photos', 'account']);
    });
  }
  await test('Editor restart releases only discarded new photos, not the existing profile image', async () => {
    const f = fixture(false, { initial: ['https://example.test/existing.jpg'] }); await f.pick(); f.commit();
    screenCallback('startProfileOver', f.globals)(); assert.deepEqual(f.released, []);
    f.confirmations[0](); f.commit(); assert.deepEqual(f.released, ['blob:new-photo']);
  });
  for (const lostResponse of [false, true]) await test(`Local profile ${lostResponse ? 'lost acknowledgement' : 'success'} retains persisted photos and avatar`, async () => {
    const f = fixture(), records = new Map(); f.globals.dataSourceMode = 'local';
    f.globals.currentUser = { ...f.globals.currentUser, name: 'Local fixture' };
    const local = require('./lib/local-profile-fixture.cjs').loadProfileStores({ getItem: async key => records.get(key) ?? null,
      setItem: async (key, value) => { records.set(key, value); if (lostResponse) throw Error('acknowledgement lost'); } },
      undefined, { qa: { isLocalQaArtifactText: () => false } });
    f.globals.saveLocalCurrentUser = local.saveLocalCurrentUser;
    await f.pick(); await f.save(); f.stale(); assert.deepEqual(f.released, []);
    const restored = await local.fetchLocalCurrentUser(); assert.deepEqual(Array.from(restored.photos), ['blob:new-photo']);
    assert.equal(restored.avatar, 'blob:new-photo');
    assert.equal(f.writes.some(([name]) => name === 'navigate'), !lostResponse);
  });
  await test('Onboarding autosave fields never contain picked image references', () => {
    const { node, source } = variableInitializer(onboardingFile, 'draftFields');
    const arrow = node.arguments[0], body = ts.isParenthesizedExpression(arrow.body) ? arrow.body.expression : arrow.body;
    assert.ok(ts.isObjectLiteralExpression(body));
    assert.equal(body.properties.some(prop => ['photos', 'photoList', 'avatar'].includes(prop.name?.getText(source))), false);
  });
  await test('Onboarding retirement failure preserves confirmed success and releases images on departure', async () => {
    const f = fixture(true, { retire: () => { throw Error('draft cleanup failed'); } }); await f.pick(); await f.save();
    assert.ok(f.writes.some(([name]) => name === 'navigate')); assert.ok(f.writes.some(([name]) => name === 'alert'));
    f.stale(); assert.deepEqual(f.released, ['blob:new-photo']);
  });
  const result = { check: 'profile-form-image-ownership', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  if (process.argv.includes('--baseline')) fs.writeFileSync('docs/verification/profile-form-image-baseline-2026-09-28.json', JSON.stringify(result, null, 2) + '\n');
  if (process.argv.includes('--evidence')) fs.writeFileSync('docs/verification/profile-form-image-ownership-2026-09-28.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (result.total !== result.passed) process.exitCode = 1;
}
module.exports = { fixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
