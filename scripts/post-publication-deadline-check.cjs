const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture() {
  const listeners = new Set();
  const state = { calls: [], sessions: 0, user: 'a', hook: async () => {}, transport: async () => ({ ok: true }) };
  const shared = { auth: {
    onAuthStateChange(listener) { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
    async getSession() { await state.hook(++state.sessions); return { data: { session: { user: { id: state.user }, access_token: 'fixture-token' } }, error: null }; },
  } };
  const client = loadSource(root + 'lib/supabase/client.ts', { globals: {
    AbortController, setTimeout, clearTimeout, URLSearchParams,
    process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://fixture.test', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'fixture-key' } },
    fetch: async (input, init) => { state.calls.push({ input, init }); return state.transport(input, init); },
  }, imports: {
    '@supabase/supabase-js': { createClient: (_url, _key, config) => config.accessToken ? { request: config.global?.fetch } : shared },
    'react-native': { Platform: { OS: 'android' } }, './authStorage': { authStorage: {} },
  } });
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const account = loadSource(root + 'lib/api/publicationAccount.ts', { globals: { AbortController, setTimeout, clearTimeout }, imports: {
    '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope,
  } });
  return { state, listeners, client, ...account };
}
async function runDeadlineChecks(test) {
  await test('Bounded online request confirms once and releases its account subscription', async () => {
    const f = fixture();
    const value = await f.withPublicationAccount('a', async account => { await account.client.request('/posts'); return 'id'; }, 100);
    assert.equal(value, 'id'); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0);
  });
  for (const phase of [1, 2]) await test(`Hung session read ${phase}: deadline releases subscription and a late session cannot dispatch`, async () => {
    const f = fixture(), gate = deferred(); let writes = 0;
    f.state.hook = async n => { if (n === phase) await gate.promise; };
    await assert.rejects(f.withPublicationAccount('a', async () => { writes++; }, 20), /Could not confirm publication/);
    assert.equal(f.listeners.size, 0); gate.resolve(); await tick(); assert.equal(writes, 0); assert.equal(f.state.calls.length, 0);
  });
  await test('Deadline aborts the in-flight transport, sends no automatic retry and releases ownership', async () => {
    const f = fixture(); let aborted = false;
    f.state.transport = (_input, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => {
      aborted = true; const error = new Error('cancelled'); error.name = 'AbortError'; reject(error);
    }, { once: true }));
    await assert.rejects(f.withPublicationAccount('a', account => account.client.request('/posts'), 20));
    assert.equal(aborted, true); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0);
  });
  await test('Late transport success after deadline cannot continue with attachments or another request', async () => {
    const f = fixture(), gate = deferred(); let followUps = 0;
    f.state.transport = () => gate.promise;
    await assert.rejects(f.withPublicationAccount('a', async account => {
      await account.client.request('/posts'); account.assertCurrent(); followUps++;
    }, 20));
    gate.resolve({ ok: true }); await tick(); assert.equal(followUps, 0); assert.equal(f.state.calls.length, 1); assert.equal(f.listeners.size, 0);
  });
  await test('Hung final session check is uncertain, never a reported success', async () => {
    const f = fixture(), gate = deferred(); let writes = 0;
    f.state.hook = async n => { if (n === 3) await gate.promise; };
    await assert.rejects(f.withPublicationAccount('a', async () => { writes++; return 'id'; }, 20));
    gate.resolve(); await tick(); assert.equal(writes, 1); assert.equal(f.listeners.size, 0);
  });
  await test('Already aborted operation never starts transport or exposes its technical error in the composer', async () => {
    const f = fixture(), controller = new AbortController(); controller.abort();
    let transportError;
    await assert.rejects(f.client.createAccountSupabaseClient('fixture-token', controller.signal).request('/posts'), error => {
      transportError = error;
      return error.name === 'AbortError' && error.message === 'Request aborted';
    });
    assert.equal(f.state.calls.length, 0);
    const form = formFixture('post');
    form.globals.createLivePost = async () => { throw transportError; };
    await form.save();
    const alerts = form.effects.filter(item => item[0] === 'alert');
    assert.equal(alerts.length, 1);
    assert.deepEqual(alerts[0][1], [
      'Could not confirm publication',
      'Your post may have been saved. Check your profile before posting again. Your draft is still here.',
    ]);
    assert.equal(form.globals.submitPending.current, false);
    assert.equal(form.globals.content, 'My unsent post');
    assert.equal(form.effects.some(item => ['navigate', 'cache'].includes(item[0])), false);
  });
  await test('The original request abort signal is preserved alongside the operation deadline', async () => {
    const f = fixture(), outer = new AbortController(), request = new AbortController();
    f.state.transport = (_input, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('request cancelled')), { once: true }));
    const pending = f.client.createAccountSupabaseClient('fixture-token', outer.signal).request('/posts', { signal: request.signal });
    request.abort(); await assert.rejects(pending, /request cancelled/); assert.equal(outer.signal.aborted, false);
  });
  await test('Deadline leaves the draft intact, unlocks submit and a manual retry retains its ID', async () => {
    const f = formFixture('post'), attempts = [];
    f.globals.createLivePost = async payload => {
      attempts.push(payload); const account = fixture();
      account.state.hook = () => new Promise(() => {});
      return account.withPublicationAccount('a', async () => 'never', 20);
    };
    await f.save(); await f.save();
    assert.equal(attempts.length, 2); assert.equal(attempts[0].clientActionId, attempts[1].clientActionId);
    assert.equal(f.globals.submitPending.current, false); assert.equal(f.globals.content, 'My unsent post');
    assert.equal(f.effects.filter(item => item[0] === 'alert').length, 2);
    assert.equal(f.effects.some(item => ['navigate', 'cache'].includes(item[0])), false);
  });
}
async function main() {
  await runDeadlineChecks(test);
  const failed = results.filter(result => result.status === 'FAIL');
  console.log(JSON.stringify({ status: failed.length ? 'FAIL' : 'PASS', checks: results.length, results }, null, 2));
  if (failed.length) process.exitCode = 1;
}
module.exports = { runDeadlineChecks };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
