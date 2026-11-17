const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const root = 'rork-2026-main/expo/';
const apiFile = root + 'lib/api/services.ts';
const profileFile = root + 'app/service-profile.tsx';
const contactFiles = [profileFile, root + 'app/service-map.tsx', root + 'app/(tabs)/(feed)/discover.tsx'];
const A = '55555555-5555-4555-8555-000000000001';
const B = '55555555-5555-4555-8555-000000000002';
const PROVIDER = '55555555-5555-4555-8555-000000000003';
const SERVICE = '55555555-5555-4555-8555-000000000004';
const REVIEW = '55555555-5555-4555-8555-000000000005';
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

function apiFixture(synthetic, options = {}) {
  const listeners = new Set();
  const state = { user: A, calls: [], hook: async () => {} };
  state.switchUser = (user, event = user ? 'SIGNED_IN' : 'SIGNED_OUT') => {
    state.user = user;
    for (const listener of listeners) listener(event, user ? { user: { id: user } } : null);
  };
  function makeClient(pinned) {
    const owner = () => pinned || state.user;
    return {
      from(table) {
        const query = { table, operation: 'select', filters: [] };
        const chain = {
          select() { return chain; }, limit() { return chain; }, order() { return chain; },
          eq(key, value) { query.filters.push([key, value]); return chain; },
          is() { return chain; }, not() { return chain; }, gte() { return chain; },
          maybeSingle() { query.single = true; return chain; },
          insert(value) { query.operation = 'insert'; query.value = value; return chain; },
          update(value) { query.operation = 'update'; query.value = value; return chain; },
          then(resolve, reject) { return run().then(resolve, reject); },
        };
        async function run() {
          query.owner = owner(); state.calls.push(query);
          await state.hook('before', query);
          let data = table === 'service_providers' ? { id: PROVIDER, owner_id: B, status: 'approved' }
            : table === 'profiles' ? { user_id: B }
              : table === 'services' ? [{ id: SERVICE, title: 'Consultation' }]
                : table === 'service_offerings' ? [{ service_id: SERVICE, name: 'Special' }]
                  : table === 'service_reviews' ? { id: REVIEW } : null;
          if (options.unavailable && table === 'service_providers') data = null;
          if (options.own && table === 'service_providers') data.owner_id = A;
          await state.hook('after', query);
          return { data, error: options.reject && query.operation !== 'select' ? new Error('offline') : null };
        }
        return chain;
      },
      async rpc(name, args) {
        const query = { operation: 'rpc', name, args, owner: owner() };
        state.calls.push(query); await state.hook('before', query);
        const author = options.wrongAuthor ? B : query.owner;
        const service = options.wrongService ? 'other-service' : SERVICE;
        const data = name.includes('delete') ? true : name.includes('contact') ? { id: 'contact' }
          : synthetic ? { id: REVIEW, serviceId: options.wrongService ? 'other-provider' : 'ai:' + PROVIDER, authorId: author, body: 'Review', rating: 4, createdAt: '2026-11-04T00:00:00Z' }
            : { id: REVIEW, service_id: service, reviewer_id: author, body: 'Review', rating: 4, created_at: '2026-11-04T00:00:00Z', status: 'pending' };
        await state.hook('after', query);
        return { data, error: options.reject ? new Error('offline') : null };
      },
    };
  }
  const supabase = { ...makeClient(null), auth: {
    onAuthStateChange(listener) { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
    async getSession() { await state.hook('session'); return { data: { session: state.user ? { user: { id: state.user }, access_token: state.user } : null }, error: null }; },
    async getUser() { const user = state.user; await state.hook('user'); return { data: { user: user ? { id: user } : null }, error: null }; },
  } };
  const clientModule = { supabase, createAccountSupabaseClient: token => makeClient(token) };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': clientModule } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': clientModule, '@/lib/supabase/accountScope': scope,
  } });
  const ast = ts.createSourceFile(apiFile, fs.readFileSync(apiFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['syntheticMemberServiceReviewRows', 'requireContactableServiceProvider', 'createLiveServiceReview', 'createLiveServiceContact', 'deleteLiveServiceReview'];
  const code = ast.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text)).map(node => node.getText(ast)).join('\n');
  const legacyCalls = [];
  const api = evaluate(code, apiFile, { globals: {
    supabase, ...publication, isSupabaseAuthEnabled: () => !options.legacy,
    isSyntheticActivityId: value => value.startsWith('ai:'), rawSyntheticActivityId: value => value.slice(3),
    isSameLiveUserId: (left, right) => left === right, syntheticActivityReadOnlyError: () => new Error('read only'),
    apiClient: Object.fromEntries(['post', 'delete'].map(method => [method, async (...args) => { legacyCalls.push({ method, args }); return { review: { id: REVIEW } }; }])),
  } });
  const provider = synthetic ? 'ai:' + PROVIDER : PROVIDER;
  const run = (kind, userId = A, serviceName) => kind === 'review'
    ? api.createLiveServiceReview(provider, 'Review', 4, userId)
    : kind === 'contact' ? api.createLiveServiceContact({ providerId: provider, userId, serviceName, message: 'Question' })
      : api.deleteLiveServiceReview(provider, REVIEW, userId);
  return { state, listeners, run, legacyCalls };
}

function uiFixture(file, name = 'openProviderMessage', options = {}) {
  const events = [], wait = deferred(), tokenWait = deferred();
  const state = { current: true, rows: [], text: 'Review', wait, tokenWait };
  const account = { userId: A, isCurrent: () => state.current };
  const pending = { current: null };
  const provider = { id: 'ai:' + PROVIDER, businessName: 'Fixture service' };
  const write = async (...args) => { events.push(['write', copy(args)]); return wait.promise; };
  const globals = {
    provider, item: provider, providerMessageUserId: B, providerUserId: B, liveCurrentUserId: A, canContactProvider: true,
    isServiceActionBusy: false, isFeedbackBusy: false, isOwnProvider: false,
    providerUsesLiveApi: !options.local, isLiveMode: !options.local, usingLiveProviders: !options.local,
    isSyntheticProvider: true, serviceActionAccount: account, serviceActionPending: pending,
    serviceActionReady: true, contactAccount: account, contactPending: pending, contactReady: true,
    setContactErrorLocation: value => events.push(['location', value]), setServiceNotice: value => events.push(['notice', value]),
    setIsCreatingContact: value => events.push(['busy', value]), showAppAlert: (...args) => events.push(['alert', ...args]),
    createLiveServiceContact: write, openChat: args => events.push(['chat', copy(args)]),
    feedbackText: 'Review', feedbackRating: 4, localFeedback: [], localReviewsQuery: { data: [] },
    setIsSavingFeedback: value => events.push(['busy', value]),
    setFeedbackText: value => { events.push(['text', value]); state.text = value; },
    setFeedbackNotice: value => events.push(['notice', value]),
    setLocalFeedback: value => { state.rows = typeof value === 'function' ? value(state.rows) : value; events.push(['rows', copy(state.rows)]); },
    getApiAuthToken: () => options.slowToken ? tokenWait.promise : Promise.resolve('token'),
    isSupabaseAuthEnabled: () => !options.legacy,
    createReviewMutation: { mutateAsync: write }, createLiveServiceReview: write,
    deleteLiveServiceReview: write, prependLocalServiceReview: write, removeLocalServiceReview: write,
    mapLiveReview: review => ({ ...review, author: 'You', isOwn: true }), uniqueReviewRows: rows => rows,
    queryClient: { setQueryData: (...args) => events.push(['cache', ...args]), invalidateQueries: (...args) => { events.push(['invalidate', ...args]); return Promise.resolve(); } },
    queryKeys: { services: { reviews: value => ['reviews', value], provider: value => ['provider', value], providers: ['providers'] } },
  };
  const source = variableInitializer(file, name);
  const run = evaluate('exports.run = ' + source.node.getText(source.source), file, { globals }).run;
  return { run, events, state, account, pending, globals };
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const savedReview = { id: REVIEW, serviceId: 'ai:' + PROVIDER, authorId: A, body: 'Review', rating: 4 };

async function main() {
  for (const synthetic of [true, false]) for (const kind of ['contact', 'review', 'delete']) {
    const label = `${synthetic ? 'AI' : 'ordinary'} ${kind}`;
    await test(`${label}: normal request retains caller and releases account subscription`, async () => {
      const f = apiFixture(synthetic); await f.run(kind);
      assert.ok(f.state.calls.length); assert.ok(f.state.calls.every(call => call.owner === A)); assert.equal(f.listeners.size, 0);
    });
    for (const userId of ['', B]) await test(`${label}: missing or mismatched caller is rejected before any request (${userId ? 'mismatch' : 'missing'})`, async () => {
      const f = apiFixture(synthetic); await assert.rejects(f.run(kind, userId)); assert.equal(f.state.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    for (const destination of [B, null, A]) await test(`${label}: ${destination === B ? 'account switch' : destination ? 'logout/login' : 'logout'} after dispatch cannot report success or continue`, async () => {
      const f = apiFixture(synthetic);
      f.state.hook = async phase => { if (phase === 'after') { f.state.switchUser(null); if (destination) f.state.switchUser(destination); } };
      await assert.rejects(f.run(kind)); assert.equal(f.state.calls.length, 1); assert.equal(f.state.calls[0].owner, A); assert.equal(f.listeners.size, 0);
    });
    await test(`${label}: refreshing the same account is allowed`, async () => {
      const f = apiFixture(synthetic); f.state.hook = async phase => { if (phase === 'after') f.state.switchUser(A, 'TOKEN_REFRESHED'); };
      await f.run(kind); assert.ok(f.state.calls.every(call => call.owner === A)); assert.equal(f.listeners.size, 0);
    });
    await test(`${label}: rejected write stays rejected and releases listener`, async () => {
      const f = apiFixture(synthetic, { reject: true }); await assert.rejects(f.run(kind)); assert.equal(f.listeners.size, 0);
    });
    await test(`${label}: legacy request does not send the internal account identifier`, async () => {
      const f = apiFixture(synthetic, { legacy: true }); await f.run(kind);
      assert.equal(f.legacyCalls.length, 1); assert.ok(!JSON.stringify(f.legacyCalls).includes(A));
    });
  }
  for (const synthetic of [true, false]) for (const option of ['wrongAuthor', 'wrongService']) await test(`Review response identity (${synthetic ? 'AI' : 'ordinary'}, ${option}) is validated`, async () => {
    await assert.rejects(apiFixture(synthetic, { [option]: true }).run('review'));
  });
  for (const option of ['own', 'unavailable']) for (const kind of ['contact', 'review']) await test(`Ordinary ${kind}: ${option} provider stays blocked`, async () => {
    const f = apiFixture(false, { [option]: true }); await assert.rejects(f.run(kind));
    assert.ok(f.state.calls.every(call => call.operation === 'select'));
  });
  for (const table of ['profiles', 'services', 'service_offerings']) await test(`Contact: account transition after ${table} read prevents the write`, async () => {
    const f = apiFixture(false); f.state.hook = async (phase, query) => { if (phase === 'after' && query?.table === table) f.state.switchUser(B); };
    await assert.rejects(f.run('contact', A, 'Special')); assert.ok(f.state.calls.every(call => call.operation === 'select')); assert.equal(f.listeners.size, 0);
  });
  for (const file of contactFiles) {
    const label = path.basename(file);
    await test(`${label}: same-render double tap sends only one contact`, async () => {
      const f = uiFixture(file); const one = f.run(), two = f.run();
      await settle(); assert.equal(f.events.filter(event => event[0] === 'write').length, 1);
      f.state.wait.resolve(); await Promise.all([one, two]); assert.equal(f.events.filter(event => event[0] === 'chat').length, 1);
      assert.equal(f.events.find(event => event[0] === 'write')[1][0].userId, A);
    });
    for (const failure of [false, true]) await test(`${label}: late ${failure ? 'failure' : 'success'} after account/route exit has no UI effects`, async () => {
      const f = uiFixture(file); const run = f.run(); await settle(); const before = f.events.length;
      f.state.current = false; f.pending.current = { next: true };
      if (failure) f.state.wait.reject(new Error('offline')); else f.state.wait.resolve();
      await run; assert.equal(f.events.length, before); assert.deepEqual(f.pending.current, { next: true });
    });
    await test(`${label}: old callback is inert after account/route exit`, async () => {
      const f = uiFixture(file); f.state.current = false; const run = f.run(); await settle(); assert.equal(f.events.length, 0); await run;
    });
  }
  for (const name of ['submitFeedback', 'deleteFeedbackAfterConfirmation']) {
    const args = name === 'submitFeedback' ? [] : [{ id: REVIEW, authorId: A, author: 'You', isOwn: true }];
    for (const local of [false, true]) for (const failure of [false, true]) await test(`${name}: late ${failure ? 'failure' : 'success'} is ignored (${local ? 'local' : 'live'})`, async () => {
      const f = uiFixture(profileFile, name, { local }); const run = f.run(...args); await settle();
      const before = f.events.length; f.state.current = false; f.pending.current = { next: true };
      if (failure) f.state.wait.reject(new Error('offline')); else f.state.wait.resolve(local ? [] : savedReview);
      await run; assert.equal(f.events.length, before); assert.deepEqual(f.pending.current, { next: true });
    });
    await test(`${name}: synchronous duplicate is blocked until completion`, async () => {
      const f = uiFixture(profileFile, name); const one = f.run(...args), two = f.run(...args); await settle();
      assert.equal(f.events.filter(event => event[0] === 'write').length, 1); f.state.wait.resolve(savedReview); await Promise.all([one, two]);
      assert.equal(f.pending.current, null);
    });
    await test(`${name}: stale callback does not modify state or send`, async () => {
      const f = uiFixture(profileFile, name); f.state.current = false; const run = f.run(...args); await settle(); assert.equal(f.events.length, 0); await run;
    });
  }
  await test('Review: no success notice or public-looking row before acknowledgement', async () => {
    const f = uiFixture(profileFile, 'submitFeedback'); const run = f.run(); await settle();
    assert.ok(!f.events.some(event => event[0] === 'notice' && event[1])); assert.equal(f.state.rows.length, 0);
    f.state.wait.resolve(savedReview); await run;
    assert.ok(f.events.some(event => event[0] === 'notice' && event[1] === 'Review posted on AI test service')); assert.equal(f.state.rows.length, 1);
  });
  await test('Review: account transition during REST token read prevents dispatch', async () => {
    const f = uiFixture(profileFile, 'submitFeedback', { slowToken: true, legacy: true }); const run = f.run(); await settle();
    f.state.current = false; const before = f.events.length; f.state.tokenWait.resolve('token'); await settle();
    assert.equal(f.events.length, before); assert.equal(f.events.filter(event => event[0] === 'write').length, 0); await run;
  });
  await test('Review: rejected write restores the same-account draft without a false success', async () => {
    const f = uiFixture(profileFile, 'submitFeedback'); const run = f.run(); await settle();
    f.state.wait.reject(new Error('offline')); await run;
    assert.equal(f.state.text, 'Review'); assert.equal(f.state.rows.length, 0);
    assert.ok(!f.events.some(event => event[0] === 'notice' && /posted|submitted/i.test(event[1] || '')));
    assert.equal(f.pending.current, null);
  });
  const report = {
    status: results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL',
    passed: results.filter(result => result.status === 'PASS').length, total: results.length,
    scope: 'Actual service APIs, account helpers and UI handlers in isolated deterministic tests; no native or remote acceptance claimed',
    sources: Object.fromEntries([apiFile, ...contactFiles].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),
    results,
  };
  const output = process.argv.indexOf('--out');
  if (output >= 0) { const file = path.resolve(process.argv[output + 1]); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n'); }
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
