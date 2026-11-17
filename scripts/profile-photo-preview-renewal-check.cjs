const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const old = 'https://fixture.supabase.co/storage/v1/object/sign/profile-photos/a/neutral.jpg?token=old';
const fresh = old.replace('token=old', 'token=fresh');
const api = loadSource(root + 'lib/profile/editProfileDraft.ts', {
  globals: { URL }, imports: { '@/lib/validation/urls': { isImageReference: value => typeof value === 'string' && /^(https:|file:)/.test(value) } },
});
const profile = photos => ({ id: 'a', photos, avatar: '' });
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function component(options = {}) {
  const filename = root + 'app/edit-profile.tsx';
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const node = source.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === 'EditableProfilePhoto');
  assert(node, 'The actual photo preview component must be present');
  const writes = [], effects = [], requests = [];
  let current = true;
  const compiled = ts.transpileModule(`module.exports = ${node.getText(source)}`, {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const view = evaluate(compiled, 'photo-preview.js', { globals: {
    React: { createElement: (type, props) => ({ type, props }) }, Image: 'Image', styles: { photoImg: {} },
    useState: value => [value, next => writes.push(next)], useRef: current => ({ current }),
    useEffect: effect => effects.push(effect), useCallback: fn => fn,
    AbortController, renewEditableProfilePhoto: api.renewEditableProfilePhoto,
    fetchLiveCurrentUser: 'scoped-profile-loader',
    loadCurrentProfile: async (loader, signal) => {
      assert.equal(loader, 'scoped-profile-loader'); requests.push(signal);
      return options.load ? options.load(signal) : profile([fresh]);
    },
  } })({ uri: options.uri ?? old, account: { userId: 'a', mode: options.mode ?? 'live', isCurrent: () => current }, backgroundColor: '#fff' });
  const dispose = effects.map(effect => effect());
  return { view, requests, writes, stale: () => { current = false; }, unmount: () => dispose.forEach(fn => fn?.()) };
}
(async () => {
  await test('Refreshes only the same signed photo identity and never mutates a draft', async () => {
    const stored = profile([fresh]); const before = JSON.stringify(stored);
    assert.equal(await api.renewEditableProfilePhoto(old, 'a', () => true, async () => stored), fresh);
    assert.equal(JSON.stringify(stored), before);
  });
  for (const uri of ['file:///new-draft.jpg', 'content://picked/one', 'data:image/png;base64,test', 'https://cdn.test/public.jpg', 'http://fixture.supabase.co/storage/v1/object/sign/profile-photos/a/neutral.jpg', 'not a url']) {
    await test(`Does not request private renewal for ${uri.split(':')[0]} non-signed source`, async () => {
      let reads = 0;
      assert.equal(await api.renewEditableProfilePhoto(uri, 'a', () => true, async () => { reads++; return profile([fresh]); }), null);
      assert.equal(reads, 0);
    });
  }
  await test('Stale account does not start a request', async () => {
    let reads = 0;
    assert.equal(await api.renewEditableProfilePhoto(old, 'a', () => false, async () => { reads++; return profile([fresh]); }), null);
    assert.equal(reads, 0);
  });
  for (const kind of ['account-change', 'different-member', 'removed-photo', 'different-path', 'different-origin', 'same-url']) {
    await test(`Fails closed on ${kind}`, async () => {
      let current = true;
      const next = profile([fresh]);
      if (kind === 'different-member') next.id = 'b';
      if (kind === 'removed-photo') next.photos = [];
      if (kind === 'different-path') next.photos = [fresh.replace('neutral.jpg', 'other.jpg')];
      if (kind === 'different-origin') next.photos = [fresh.replace('fixture.supabase.co', 'other.supabase.co')];
      if (kind === 'same-url') next.photos = [old];
      assert.equal(await api.renewEditableProfilePhoto(old, 'a', () => current, async () => {
        if (kind === 'account-change') current = false;
        return next;
      }), null);
    });
  }
  await test('Native image error uses one bounded read and changes only preview state', async () => {
    const f = component();
    assert.equal(f.view.props.source.uri, old);
    f.view.props.onError(); f.view.props.onError(); await tick();
    assert.deepEqual(f.writes, [fresh]); assert.equal(f.requests.length, 1);
    f.view.props.onError(); await tick(); assert.equal(f.requests.length, 1);
    f.unmount(); assert.equal(f.requests[0].aborted, true);
  });
  for (const kind of ['unmount', 'account-change']) await test(`Pending result is ignored after ${kind}`, async () => {
    let resolve;
    const pending = new Promise(done => { resolve = done; });
    const f = component({ load: () => pending });
    f.view.props.onError(); await tick();
    if (kind === 'unmount') f.unmount(); else f.stale();
    resolve(profile([fresh])); await tick(); assert.deepEqual(f.writes, []);
  });
  await test('A failed profile read is contained and does not loop', async () => {
    const f = component({ load: async () => { throw Error('Offline'); } });
    f.view.props.onError(); await tick(); f.view.props.onError(); await tick();
    assert.equal(f.requests.length, 1); assert.deepEqual(f.writes, []); f.unmount();
  });
  for (const kind of ['local', 'stale']) await test(`No live read in ${kind} editor`, async () => {
    const f = component({ mode: kind === 'local' ? 'local' : 'live' });
    if (kind === 'stale') f.stale();
    f.view.props.onError(); await tick(); assert.equal(f.requests.length, 0); f.unmount();
  });
  const failed = results.filter(item => item.status === 'FAIL').length;
  console.log(JSON.stringify({ test: 'profile-photo-preview-renewal', passed: results.length - failed, failed, results }, null, 2));
  process.exitCode = failed ? 1 : 0;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
