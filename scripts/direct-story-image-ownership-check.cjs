const assert = require('node:assert/strict');
const { fixture: publicationFixture, hookFixture } = require('./direct-story-recovery-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function choose(f, source = 'library') {
  f.open();
  const menu = f.menus.at(-1);
  if (menu) menu[1](source === 'camera' ? 0 : 1);
}
async function main() {
  for (const source of ['library', 'camera']) {
    await test(`${source}: abandoned picker releases its fresh private result`, async () => {
      const f = hookFixture({ platform: 'ios' }), gate = deferred();
      f.state.hook = name => name === (source === 'camera' ? 'camera' : 'picker') ? gate.promise : Promise.resolve();
      choose(f, source); await tick(); f.unmount(); const before = f.effects.length;
      gate.resolve(); await tick(); assert.equal(f.effects.length, before);
      assert.deepEqual(f.releasedImages, [source === 'camera' ? 'file:///camera.jpg' : 'file:///photo.jpg']);
      assert.equal(f.created.size, 0);
    });
    for (const outcome of ['cancel', 'throw']) await test(`${source}: ${outcome} releases adopted scratch and allows another selection`, async () => {
      const options = { platform: 'ios', cancel: outcome === 'cancel' }, f = hookFixture(options);
      f.state.hook = async name => { if (outcome === 'throw' && name === (source === 'camera' ? 'camera' : 'picker')) throw Error('private picker failure'); };
      choose(f, source); await tick(); assert.equal(f.render().isCreatingStory, false);
      assert.equal(f.created.size, 0); assert.equal(f.releasedImages.length, 1);
      assert.equal(JSON.stringify(f.alerts).includes('private picker failure'), false);
      options.cancel = false; options.uris = ['blob:second']; f.state.hook = async () => {};
      choose(f, source); await tick(); f.render(); assert.equal(f.created.size, 1);
      assert.ok(f.releasedImages.includes('blob:second'));
    });
    await test(`${source}: successful remote publication releases the selected scratch`, async () => {
      const f = hookFixture({ platform: 'ios' }); choose(f, source); await tick();
      assert.equal(f.created.size, 1); assert.deepEqual(f.releasedImages, []);
      f.render(); assert.equal(f.releasedImages.length, 1); f.unmount(); await tick();
      assert.equal(f.releasedImages.length, 1);
    });
    await test(`${source}: unfinished upload keeps the same source for retry`, async () => {
      const uploads = [], f = hookFixture({ platform: 'ios', onUpload: (record, uri) => uploads.push([record.mediaAssetId, uri]) });
      f.state.hook = async name => { if (name === 'upload') throw Error('offline'); };
      choose(f, source); await tick(); f.render(); assert.deepEqual(f.releasedImages, []);
      assert.equal(f.prompts.length, 1); f.state.hook = async () => {}; f.prompts[0][3]();
      await tick(); f.render(); assert.deepEqual(uploads[0], uploads[1]);
      assert.equal(f.created.size, 1); assert.equal(f.releasedImages.length, 1);
      assert.equal(f.calls.filter(x => x === (source === 'camera' ? 'camera' : 'picker')).length, 1);
    });
  }
  for (const phase of ['picker', 'upload', 'create', 'read', 'invalidate']) {
    await test(`Account switch during ${phase} retains pending readers and clears scratch after settling`, async () => {
      const gate = deferred(), f = hookFixture(); f.state.hook = name => name === phase ? gate.promise : Promise.resolve();
      choose(f); await tick(); f.render(); f.switchUser('b'); await tick(); const before = f.effects.length;
      assert.deepEqual(f.releasedImages, []); gate.resolve(); await tick();
      assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); assert.equal(f.effects.length, before);
      assert.deepEqual(f.prompts, []); assert.deepEqual(f.alerts, []);
    });
  }
  await test('Unmount while uploading retains only the reader until the operation settles', async () => {
    const gate = deferred(), f = hookFixture(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    choose(f); await tick(); f.render(); f.unmount(); await tick(); assert.deepEqual(f.releasedImages, []);
    gate.resolve(); await tick(); assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); assert.equal(f.created.size, 0);
  });
  await test('StrictMode effect replay preserves a populated attempt and its reader', async () => {
    const gate = deferred(), f = hookFixture(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    choose(f); await tick(); f.render(); f.replayEffects(); await tick(); assert.deepEqual(f.releasedImages, []);
    gate.resolve(); await tick(); f.render(); assert.equal(f.created.size, 1);
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Picker handoff before a committed selection cannot release an active upload', async () => {
    const gate = deferred(), f = hookFixture(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    choose(f); await tick(); assert.deepEqual(f.releasedImages, []);
    f.render(); assert.deepEqual(f.releasedImages, []); gate.resolve(); await tick(); f.render();
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Extra picker results are released without dropping the selected image', async () => {
    const gate = deferred(), f = hookFixture({ uris: ['blob:first', 'blob:extra'] });
    f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    choose(f); await tick(); f.render(); assert.deepEqual(f.releasedImages, ['blob:extra']);
    gate.resolve(); await tick(); f.render(); assert.deepEqual(f.releasedImages, ['blob:extra', 'blob:first']);
  });
  for (const uri of ['file:///original.jpg', 'https://example.test/existing.jpg']) {
    await test(`Existing/original reference is never deleted: ${uri}`, async () => {
      const f = hookFixture({ uris: [uri], original: uri }); choose(f); await tick(); f.render(); f.unmount(); await tick();
      assert.equal(f.created.size, 1); assert.deepEqual(f.releasedImages, []);
    });
  }
  await test('Web cleanup refuses remote references even when a lease offers one', () => {
    const revoked = [], release = loadSource('rork-2026-main/expo/lib/media/releaseSanitizedImage.ts', {
      globals: { URL: { revokeObjectURL: uri => revoked.push(uri) } },
    });
    release.releaseSanitizedImage('https://example.test/existing.jpg', 'file:///original.jpg');
    assert.deepEqual(revoked, []);
  });
  for (const local of [true, false]) for (const outcome of ['success', 'lost-response', 'departed']) {
    await test(`${local ? 'Local' : 'Legacy raw reference'} ${outcome} preserves a potentially saved image`, async () => {
      const f = hookFixture({ local, legacy: !local, legacyReference: 'file:///photo.jpg' });
      f.state.hook = async name => {
        if (name !== (local ? 'local-create' : 'create')) return;
        if (outcome === 'lost-response') throw Error('acknowledgement lost');
        if (outcome === 'departed') { f.unmount(); await tick(); assert.deepEqual(f.releasedImages, []); }
      };
      choose(f); await tick(); if (outcome !== 'departed') { f.render(); f.unmount(); }
      await tick(); assert.equal(f.created.size, 1); assert.deepEqual(f.releasedImages, []);
    });
  }
  await test('Legacy remote reference releases unused local scratch after success', async () => {
    const f = hookFixture({ legacy: true }); choose(f); await tick(); f.render();
    assert.equal(f.created.size, 1); assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Legacy pre-upload failure drops the attempt and releases its scratch', async () => {
    const f = hookFixture({ legacy: true }); f.state.hook = async name => { if (name === 'legacy-upload') throw Error('offline'); };
    choose(f); await tick(); f.render(); assert.equal(f.created.size, 0);
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); assert.equal(f.prompts.length, 0);
  });
  await test('Uncertain legacy remote write retains scratch for review until departure', async () => {
    const f = hookFixture({ legacy: true }); f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    choose(f); await tick(); f.render(); assert.deepEqual(f.releasedImages, []); assert.equal(f.prompts.length, 0);
    f.unmount(); await tick(); assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Lost Supabase acknowledgement retains scratch until an idempotent retry succeeds', async () => {
    const f = hookFixture(); f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    choose(f); await tick(); f.render(); assert.deepEqual(f.releasedImages, []);
    f.state.hook = async () => {}; f.prompts[0][3](); await tick(); f.render();
    assert.equal(f.created.size, 1); assert.equal(f.calls.filter(x => x === 'upload').length, 1);
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  for (const phase of ['upload', 'create']) {
    await test(`Removing recovery after failed ${phase} releases only the selected scratch`, async () => {
      const options = { entries: [], onRetain: record => { options.entries = [{ record }]; } }, f = hookFixture(options);
      f.state.hook = async name => { if (name === phase) throw Error('offline'); };
      choose(f); await tick(); f.render(); const gate = deferred();
      f.state.hook = name => name === 'recovery-remove' ? gate.promise : Promise.resolve();
      f.recovery().onRemove(); f.prompts.at(-1)[3](); await tick(); f.render();
      assert.deepEqual(f.releasedImages, []); gate.resolve(); await tick(); f.render();
      assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
      assert.equal(f.calls.filter(x => x === 'recovery-remove').length, 1);
    });
  }
  await test('Failed journal removal leaves the chosen image available for retry', async () => {
    const options = { entries: [], onRetain: record => { options.entries = [{ record }]; } }, f = hookFixture(options);
    f.state.hook = async name => { if (name === 'upload' || name === 'recovery-remove') throw Error('offline'); };
    choose(f); await tick(); f.render(); f.recovery().onRemove(); f.prompts.at(-1)[3](); await tick(); f.render();
    assert.deepEqual(f.releasedImages, []); f.unmount(); await tick(); assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  for (const message of ['Story recovery has expired', 'Story is no longer available', 'Story photo needs to be chosen again']) {
    await test(`${message}: keeps scratch until explicit removal`, async () => {
      const options = { entries: [], onRetain: record => { options.entries = [{ record }]; } }, f = hookFixture(options);
      f.state.hook = async name => { if (name === 'upload') throw Error(message); };
      choose(f); await tick(); f.render(); assert.deepEqual(f.releasedImages, []); assert.equal(f.prompts.length, 0);
      f.state.hook = async () => {}; f.recovery().onRemove(); f.prompts.at(-1)[3](); await tick(); f.render();
      assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
    });
  }
  await test('Recovery controls are inert while the photo upload is active', async () => {
    const options = { entries: [], onRetain: record => { options.entries = [{ record }]; } }, f = hookFixture(options), gate = deferred();
    f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve(); choose(f); await tick(); f.render();
    f.recovery().onRemove(); f.recovery().onResume(); choose(f); assert.equal(f.prompts.length, 0);
    assert.deepEqual(f.releasedImages, []); gate.resolve(); await tick(); f.render();
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Recovered ID-only journal never becomes ownership of an unknown image', async () => {
    const record = { version: 1, requestId: 'old', userId: 'a', mediaAssetId: 'remote', createdAt: Date.now() };
    const f = hookFixture({ entries: [{ record }] }); f.recovery().onResume(); f.prompts.at(-1)[3]();
    await tick(); f.render(); f.unmount(); await tick(); assert.equal(f.created.size, 1);
    assert.equal(f.calls.includes('picker'), false); assert.deepEqual(f.releasedImages, []);
  });
  await test('Recovery of the same in-memory attempt retains the original photo', async () => {
    const uploads = [], options = { entries: [], onRetain: record => { options.entries = [{ record }]; }, onUpload: (record, uri) => uploads.push(uri) };
    const f = hookFixture(options); f.state.hook = async name => { if (name === 'upload') throw Error('offline'); };
    choose(f); await tick(); f.render(); f.state.hook = async () => {};
    f.recovery().onResume(); f.prompts.at(-1)[3](); await tick(); f.render();
    assert.deepEqual(uploads, ['file:///photo.jpg', 'file:///photo.jpg']);
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']);
  });
  await test('Resuming a different journal retires only the abandoned owned photo', async () => {
    const options = { entries: [] }, f = hookFixture(options);
    f.state.hook = async name => { if (name === 'upload') throw Error('offline'); };
    choose(f); await tick(); f.render(); assert.deepEqual(f.releasedImages, []);
    options.entries = [{ record: { version: 1, requestId: 'other', userId: 'a', mediaAssetId: 'remote', createdAt: Date.now() } }];
    f.render(); f.state.hook = async () => {}; f.recovery().onResume(); f.prompts.at(-1)[3]();
    await tick(); f.render(); assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); assert.equal(f.created.size, 1);
  });
  await test('A to B to A does not revive an old retry or delete a new selection', async () => {
    const options = {}, f = hookFixture(options); f.state.hook = async name => { if (name === 'create') throw Error('lost'); };
    choose(f); await tick(); f.render(); const retry = f.prompts[0][3]; f.switchUser('b'); f.switchUser('a'); await tick();
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); options.uris = ['blob:new'];
    const gate = deferred(); f.state.hook = name => name === 'upload' ? gate.promise : Promise.resolve();
    choose(f); await tick(); f.render(); const before = f.calls.length; retry(); await tick(); assert.equal(f.calls.length, before);
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg']); gate.resolve(); await tick(); f.render();
    assert.deepEqual(f.releasedImages, ['file:///photo.jpg', 'blob:new']);
  });
  for (const local of [true, false]) await test(`${local ? 'Local' : 'Legacy'} preservation runs before the write, even with a lost response`, async () => {
    const f = publicationFixture({ local, legacy: !local, legacyReference: 'file:///photo.jpg' });
    const released = [], api = loadSource('rork-2026-main/expo/lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
      './releaseSanitizedImage': { releaseSanitizedImage: uri => released.push(uri) },
    } });
    const lease = api.createPickedImageLease(); lease.adopt([f.input.uri], ['file:///original.jpg']);
    const preserved = []; f.input.preserveImageReferences = references => { preserved.push(...references); references.forEach(uri => lease.preserve(uri)); };
    f.state.hook = async name => {
      if (name !== (local ? 'local-create' : 'create')) return;
      assert.deepEqual(preserved, [f.input.uri]); lease.release(); assert.deepEqual(released, []); throw Error('lost response');
    };
    await assert.rejects(f.run(), /lost response/); assert.equal(f.created.size, 1); assert.deepEqual(released, []);
  });
  await test('Asset-backed publication never pins local scratch as a durable reference', async () => {
    const f = publicationFixture(), preserved = []; f.input.preserveImageReferences = refs => preserved.push(...refs);
    await f.run(); assert.equal(f.created.size, 1); assert.deepEqual(preserved, []);
  });
  console.log(JSON.stringify({ check: 'direct-story-image-ownership', results,
    passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
