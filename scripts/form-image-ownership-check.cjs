const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { fixture: reportFixture } = require('./report-draft-safety-check.cjs');
const ROOT = 'rork-2026-main/expo/';
const results = [];

function declaration(name, globals) {
  const file = ROOT + 'app/settings-detail.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let match;
  function visit(node) { if (ts.isFunctionDeclaration(node) && node.name?.text === name) match = node; ts.forEachChild(node, visit); }
  visit(source); assert.ok(match, name);
  return evaluate(match.getText(source) + `\nmodule.exports=${name};`, 'settings-image-callback.ts', { globals });
}

function leases() {
  const released = [];
  const api = loadSource(ROOT + 'lib/media/pickedImageLease.ts', { globals: { URL }, imports: {
    './releaseSanitizedImage': { releaseSanitizedImage: uri => released.push(uri) },
  } });
  return { ...api, released };
}

function draftFixture() {
  const images = leases();
  const draft = loadSource(ROOT + 'lib/media/pickedImageDraft.ts').createPickedImageDraft();
  const select = uris => {
    const lease = images.createPickedImageLease(); lease.adopt(uris, ['blob:original']);
    draft.hold(lease, uris); lease.release();
  };
  return { ...images, draft, select, commit: uris => draft.reconcile(uris, draft.version) };
}

function verificationFixture(options = {}) {
  const images = draftFixture(); let current = true, selfie = null, selected = 0, mutationArgs;
  const effects = [], calls = [];
  const globals = { ...images, verificationImages: images.draft,
    settingsAccount: { userId: 'owner-a', isCurrent: () => current }, verificationPickerPending: { current: false },
    verificationSelfieUri: null, verificationResumeQuery: { data: {} }, isLiveMode: true,
    setIsPickingVerificationSelfie: value => effects.push(['picking', value]),
    setVerificationSelfieUri: value => { selfie = typeof value === 'function' ? value(selfie) : value; globals.verificationSelfieUri = selfie; effects.push(['selfie', selfie]); },
    setSaveNotice: value => effects.push(['notice', value]), setActionPending: (...args) => effects.push(['pending', ...args]),
    pickImageUris: async config => {
      calls.push('pick'); const uri = `blob:selfie-${++selected}`;
      config.lease?.adopt([uri], ['blob:original']); await options.pick?.(); return options.cancel ? [] : [uri];
    },
    submitSupabaseProfileVerification: async (...args) => { calls.push('upload'); await options.upload?.(...args); return { status: 'pending' }; },
    queryClient: { invalidateQueries: () => Promise.resolve() }, queryKeys: { profiles: { currentUser: ['profile'] } },
    useMutation: value => value,
  };
  const { node, source } = variableInitializer(ROOT + 'app/settings-detail.tsx', 'verificationMutation');
  const mutation = evaluate(`module.exports=${node.getText(source)}`, 'verification-mutation.ts', { globals });
  globals.verificationMutation = { mutate: value => { mutationArgs = value; options.dispatch?.(); } };
  return { ...images, globals, effects, calls, mutation, get selfie() { return selfie; }, get mutationArgs() { return mutationArgs; },
    pick: () => declaration('pickVerificationSelfie', globals)(),
    submit: () => declaration('submitVerificationSelfie', globals)(),
    commit: () => images.commit(selfie ? [selfie] : []),
    stale: () => { current = false; images.draft.release(); },
    async settle() {
      let data, error;
      try { data = await mutation.mutationFn(mutationArgs); mutation.onSuccess(data, mutationArgs); }
      catch (failure) { error = failure; mutation.onError(failure, mutationArgs); }
      finally { mutation.onSettled(data, error, mutationArgs); }
    },
  };
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

async function main() {
  await test('Report: image arriving after account departure releases its private result', async () => {
    const f = reportFixture(), images = leases();
    Object.assign(f.globals, images);
    f.globals.pickImageUris = async options => {
      options.lease?.adopt(['blob:report-late'], ['blob:original']); f.stale(); return ['blob:report-late'];
    };
    await f.run('pickEvidenceImages'); assert.deepEqual(images.released, ['blob:report-late']);
  });
  await test('Verification: image arriving after account departure releases its private result', async () => {
    const images = leases(); let current = true;
    const globals = { ...images, settingsAccount: { isCurrent: () => current }, verificationPickerPending: { current: false },
      setIsPickingVerificationSelfie: () => {}, setVerificationSelfieUri: () => {}, setSaveNotice: () => {},
      pickImageUris: async options => { options.lease?.adopt(['blob:selfie-late'], ['blob:original']); current = false; return ['blob:selfie-late']; },
    };
    await declaration('pickVerificationSelfie', globals)(); assert.deepEqual(images.released, ['blob:selfie-late']);
  });
  await test('Preview ownership ends only after removal is committed', () => {
    const f = draftFixture(); f.select(['blob:a', 'blob:b']); assert.deepEqual(f.released, []);
    f.commit(['blob:b']); assert.deepEqual(f.released, ['blob:a']); f.draft.release(); assert.deepEqual(f.released, ['blob:a', 'blob:b']);
  });
  await test('Replacing a preview keeps the old upload readable until its last reader finishes', () => {
    const f = draftFixture(); f.select(['blob:a']); const reader = f.draft.retain(['blob:a']);
    f.select(['blob:b']); f.commit(['blob:b']); assert.deepEqual(f.released, []);
    reader.release(); reader.release(); assert.deepEqual(f.released, ['blob:a']); f.draft.release();
    assert.deepEqual(f.released, ['blob:a', 'blob:b']);
  });
  await test('A stale rendered selection cannot delete a newly handed-over image', () => {
    const f = draftFixture(), oldVersion = f.draft.version;
    f.select(['blob:a']); f.draft.reconcile([], oldVersion); assert.deepEqual(f.released, []);
    f.commit(['blob:a']); assert.deepEqual(f.released, []); f.commit([]); assert.deepEqual(f.released, ['blob:a']);
  });
  await test('Over-limit selected images are released without clearing the retained three', () => {
    const f = draftFixture(); f.select(['blob:a', 'blob:b', 'blob:c', 'blob:d']); f.commit(['blob:a', 'blob:b', 'blob:c']);
    assert.deepEqual(f.released, ['blob:d']); f.draft.release(); assert.equal(f.released.length, 4);
  });
  await test('Unknown, restored or remote URIs do not become owned by reconciliation', () => {
    const f = draftFixture(); f.commit(['blob:unknown', 'https://example.test/photo']);
    const reader = f.draft.retain(['blob:unknown']); f.draft.release(); reader.release(); assert.deepEqual(f.released, []);
  });
  await test('Repeated same-root handoff releases exactly once', () => {
    const f = draftFixture(), root = f.createPickedImageLease(); root.adopt(['blob:a'], ['blob:original']);
    f.draft.hold(root, ['blob:a', 'blob:a']); f.draft.hold(root, ['blob:a']); root.release();
    f.draft.release(); f.draft.release(); assert.deepEqual(f.released, ['blob:a']);
  });
  await test('Independent picker roots claiming one path are conservatively preserved', () => {
    const f = draftFixture(); f.select(['blob:a']); f.select(['blob:a']); assert.deepEqual(f.released, []);
    f.draft.release(); assert.deepEqual(f.released, []);
  });
  await test('Inactive form refuses a handoff without stealing ownership from its caller', () => {
    const f = draftFixture(), root = f.createPickedImageLease(); root.adopt(['blob:a'], ['blob:original']);
    f.draft.deactivate(); assert.equal(f.draft.hold(root, ['blob:a']), false); assert.deepEqual(f.released, []);
    root.release(); assert.deepEqual(f.released, ['blob:a']);
  });
  await test('Another account has independent preview ownership', () => {
    const a = draftFixture(), b = draftFixture(); a.select(['blob:a']); b.select(['blob:b']);
    a.draft.release(); assert.deepEqual(a.released, ['blob:a']); assert.deepEqual(b.released, []); b.draft.release();
  });
  await test('Explicit durable preservation cannot be overridden by a form leaving', () => {
    const f = draftFixture(), root = f.createPickedImageLease(); root.adopt(['blob:a'], ['blob:original']);
    f.draft.hold(root, ['blob:a']); root.preserve('blob:a'); root.release(); f.draft.release(); assert.deepEqual(f.released, []);
  });
  for (const replay of [false, true]) await test(`React cleanup ${replay ? 'replay preserves a populated owner' : 'releases an unmounted populated owner'}`, () => {
    const f = draftFixture(), effects = [], microtasks = [];
    const hook = loadSource(ROOT + 'lib/media/usePickedImageDraft.ts', { globals: { queueMicrotask: task => microtasks.push(task) }, imports: {
      react: { useMemo: factory => factory(), useEffect: callback => effects.push(callback) },
      './pickedImageDraft': { createPickedImageDraft: () => f.draft },
    } });
    hook.usePickedImageDraft([], {}); const cleanup = effects[0](); effects[1]();
    f.select(['blob:a']); cleanup(); if (replay) effects[0]();
    for (const task of microtasks) task(); assert.deepEqual(f.released, replay ? [] : ['blob:a']);
    f.draft.release(); assert.deepEqual(f.released, ['blob:a']);
  });
  for (const phase of ['upload', 'create', 'finalize']) await test(`Report: leaving during ${phase} retains an in-flight reader, then releases`, async () => {
    const gate = deferred(), f = reportFixture({ [phase]: () => gate.promise });
    const root = f.globals.createPickedImageLease(); root.adopt(f.globals.evidenceImageUris, ['file:///original.jpg']);
    f.globals.evidenceImages.hold(root, f.globals.evidenceImageUris); root.release();
    const pending = f.run('handleSubmit'); await tick(); assert.ok(f.calls.includes(phase));
    f.stale(); assert.deepEqual(f.releasedImages, []); gate.resolve(); await pending;
    assert.deepEqual(f.releasedImages, ['file:///evidence.jpg']);
  });
  for (const phase of ['upload', 'create']) await test(`Report: ${phase} failure keeps the preview for retry or uncertain-result review`, async () => {
    const f = reportFixture({ [phase]: () => { throw Error('offline'); } });
    const root = f.globals.createPickedImageLease(); root.adopt(f.globals.evidenceImageUris, ['file:///original.jpg']);
    f.globals.evidenceImages.hold(root, f.globals.evidenceImageUris); root.release();
    await f.run('handleSubmit'); assert.deepEqual(f.releasedImages, []); f.stale();
    assert.deepEqual(f.releasedImages, ['file:///evidence.jpg']);
  });
  for (const local of [false, true]) await test(`Report: ${local ? 'local' : 'live'} success clears only the completed preview selection`, async () => {
    const f = reportFixture({ local }); await f.run('handleSubmit');
    assert.ok(f.effects.some(([name, value]) => name === 'EvidenceImageUris' && Array.isArray(value) && value.length === 0));
  });
  await test('Verification: replacing a selfie releases its prior preview after the commit', async () => {
    const f = verificationFixture(); await f.pick(); f.commit(); assert.deepEqual(f.released, []);
    await f.pick(); assert.deepEqual(f.released, []); f.commit(); assert.deepEqual(f.released, ['blob:selfie-1']);
    f.stale(); assert.deepEqual(f.released, ['blob:selfie-1', 'blob:selfie-2']);
  });
  await test('Verification: cancelling selection keeps the existing preview', async () => {
    const options = {}, f = verificationFixture(options); await f.pick(); f.commit();
    options.cancel = true; await f.pick(); f.commit(); assert.equal(f.selfie, 'blob:selfie-1');
    assert.deepEqual(f.released, ['blob:selfie-2']);
  });
  await test('Verification: repeated same-render selection and submission cannot race the picker', async () => {
    const gate = deferred(), f = verificationFixture({ pick: () => gate.promise });
    const pending = f.pick(); await tick(); await f.pick(); f.submit(); assert.equal(f.calls.length, 1);
    assert.equal(f.mutationArgs, undefined); gate.resolve(); await pending;
    assert.equal(f.globals.verificationPickerPending.current, false);
  });
  await test('Verification: a rejected picker cleans its result and returns a handled error', async () => {
    const f = verificationFixture({ pick: () => { throw Error('private failure'); } }); await f.pick();
    assert.deepEqual(f.released, ['blob:selfie-1']); assert.equal(f.globals.verificationPickerPending.current, false);
    assert.equal(JSON.stringify(f.effects).includes('private failure'), false);
  });
  await test('Verification: departed section refuses a late selection even while the account stays signed in', async () => {
    const gate = deferred(), f = verificationFixture({ pick: () => gate.promise }); const pending = f.pick();
    await tick(); f.draft.release(); gate.resolve(); await pending; assert.equal(f.selfie, null);
    assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: completed upload clears and releases the selected selfie', async () => {
    const f = verificationFixture(); await f.pick(); f.commit(); f.submit(); await f.settle(); f.commit();
    assert.equal(f.selfie, null); assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: failed upload retains the selected selfie for retry', async () => {
    const f = verificationFixture({ upload: () => { throw Error('offline'); } });
    await f.pick(); f.commit(); f.submit(); await f.settle(); f.commit(); assert.equal(f.selfie, 'blob:selfie-1');
    assert.deepEqual(f.released, []); f.stale(); assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: leaving during upload cannot release its active reader', async () => {
    const gate = deferred(), f = verificationFixture({ upload: () => gate.promise });
    await f.pick(); f.commit(); f.submit(); const pending = f.settle(); await tick(); f.stale();
    assert.deepEqual(f.released, []); gate.resolve(); await pending; assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: queued offline mutation holds its image until the stale job settles', async () => {
    const f = verificationFixture(); await f.pick(); f.commit(); f.submit(); f.stale();
    assert.deepEqual(f.released, []); await f.settle(); assert.equal(f.calls.includes('upload'), false);
    assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: success from an older upload cannot erase a newer selected selfie', async () => {
    const f = verificationFixture(); await f.pick(); f.commit(); f.submit(); await f.pick(); f.commit();
    assert.deepEqual(f.released, []); await f.settle(); f.commit(); assert.equal(f.selfie, 'blob:selfie-2');
    assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  await test('Verification: synchronous dispatch failure releases only the reader, retaining the preview', async () => {
    const f = verificationFixture({ dispatch: () => { throw Error('dispatcher'); } });
    await f.pick(); f.commit(); f.submit(); assert.deepEqual(f.released, []); f.stale(); assert.deepEqual(f.released, ['blob:selfie-1']);
  });
  console.log(JSON.stringify({ suite: 'form-image-ownership', total: results.length, passed: results.filter(item => item.status === 'PASS').length, results }, null, 2));
  if (results.some(item => item.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { declaration, leases, draftFixture, verificationFixture };
