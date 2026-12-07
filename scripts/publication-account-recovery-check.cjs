const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, ts, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const kinds = {
  event: ['events', 'createLiveEvent', 'events', 'organizer_id'],
  question: ['questions', 'createLiveQuestion', 'questions', 'author_id'],
  story: ['social', 'createLiveStory', 'stories', 'author_id'],
  post: ['social', 'createLivePost', 'posts', 'author_id'],
  service: ['services', 'createLiveServiceProfile', 'service_providers', 'owner_id'],
};
const atomic = ['event', 'question', 'story'];
const uuid = n => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), REQUEST = uuid(3);
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(kind, options = {}) {
  const listeners = new Set();
  const state = { user: A, token: 'token-a', calls: [], rows: [], hook: async () => {}, serial: 20, options };
  state.switchUser = (user, event = user ? 'SIGNED_IN' : 'SIGNED_OUT') => {
    state.user = user; state.token = user === A ? 'token-a-new' : 'token-b';
    for (const listener of listeners) listener(event, user ? { user: { id: user } } : null);
  };
  const supabase = {
    auth: {
      onAuthStateChange(listener) {
        listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } };
      },
      async getSession() {
        await state.hook('session');
        return { data: { session: state.user ? { user: { id: state.user }, access_token: state.token } : null }, error: null };
      },
    },
    from() { throw new Error('Creation used mutable shared client'); },
    rpc() { throw new Error('Creation used mutable shared client'); },
  };
  const clientModule = {
    supabase,
    createAccountSupabaseClient(token) {
      if (options.failClient) throw new Error('client unavailable');
      return {
        from(table) {
          const query = { table, token, operation: 'select', filters: [] };
          const chain = {
            insert(values) { query.operation = 'insert'; query.values = values; return chain; },
            select() { return chain; },
            single() { query.single = true; return chain; }, maybeSingle() { query.single = true; return chain; },
            eq(key, value) { query.filters.push([key, value]); return chain; },
            is(key, value) { query.filters.push([key, value]); return chain; },
            then(resolve, reject) { return execute().then(resolve, reject); },
          };
          async function execute() {
            state.calls.push(query);
            await state.hook('before-query', query);
            if (query.operation === 'select') {
              if (options.readThrows) throw new Error('read failed');
              if (options.readError) return { data: null, error: new Error('read failed') };
              const rows = state.rows.filter(row => row.table === table && query.filters.every(([key, value]) => row[key] === value));
              await state.hook('after-query', query);
              return { data: query.single ? rows[0] ?? null : rows, error: null };
            }
            if (options.beforeCommit) throw new Error('write interrupted');
            if (options.rejected) return { data: null, error: new Error('write rejected') };
            if (options.emptyWrite) return { data: null, error: null };
            const values = Array.isArray(query.values) ? query.values : [query.values];
            if (values.some(value => state.rows.some(row => row.table === table && row.id === value.id))) {
              return { data: null, error: { code: '23505', message: 'duplicate key' } };
            }
            const rows = values.map(value => ({ table, id: uuid(++state.serial), deleted_at: null, ...value }));
            state.rows.push(...rows);
            await state.hook('after-query', query);
            if (options.afterCommitThrows) throw new Error('response lost');
            if (options.afterCommitError) return { data: null, error: new Error('response lost') };
            return { data: query.single ? rows[0] : rows, error: null };
          }
          return chain;
        },
        async rpc(name, args) {
          const query = { operation: 'rpc', name, args, token };
          state.calls.push(query); await state.hook('before-query', query);
          state.rows.push({ table: 'service_providers', id: REQUEST, owner_id: A });
          await state.hook('after-query', query);
          return { data: [{ provider_id: REQUEST }], error: null };
        },
      };
    },
  };
  const accountScope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': clientModule } });
  const account = loadSource(root + 'lib/api/publicationAccount.ts', { imports: {
    '@/lib/supabase/client': clientModule, '@/lib/supabase/accountScope': accountScope,
  }, globals: { AbortController, setTimeout, clearTimeout } });
  const postPublication = loadSource(root + 'lib/api/postPublication.ts', { imports: {
    uuid: require('../rork-2026-main/expo/node_modules/uuid'),
  } });
  const filename = root + 'lib/api/' + kinds[kind][0] + '.ts';
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === kinds[kind][1]);
  assert.ok(declaration);
  const validationSource = kind === 'event'
    ? `const EVENT_UUID = ${variableInitializer(filename, 'EVENT_UUID').node.getText(source)};\n${source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'validateEventRows').getText(source)}\n`
    : '';
  const legacyCalls = [];
  const api = evaluate(validationSource + declaration.getText(source), filename, { globals: {
    ...account, ...postPublication,
    ...loadSource(root + 'lib/feed/postAudience.ts'),
    requirePostAudienceCapability: async userId => {
      if (!options.audienceCapability || userId !== state.user) throw new Error('Post visibility is not available');
    }, supabase, isSupabaseAuthEnabled: () => !options.legacy,
    Crypto: { randomUUID: () => uuid(++state.serial) },
    PublishedContentReadError: loadSource(root + 'lib/api/publicationResult.ts').PublishedContentReadError,
    mapEventRows: async (rows, options) => { assert.equal(options.account.userId, A); await state.hook('hydrate'); return rows; }, mapCreatedQuestion: row => row,
    apiClient: { post: async (url, payload) => { legacyCalls.push({ url, payload }); return { postId: REQUEST, storyId: REQUEST, event: { id: REQUEST }, data: { id: REQUEST }, provider: { id: REQUEST } }; } },
  } })[kinds[kind][1]];
  const payload = {
    userId: A, clientActionId: REQUEST, title: 'Fixture title', body: 'Fixture body', description: 'Fixture description',
    content: 'Fixture post', tags: [], visibility: 'public', category: 'Culture', city: 'Erbil', country: 'Iraq',
    startsAt: '2030-01-01T12:00:00Z', mediaAssetId: uuid(4), mediaAssetIds: [uuid(4)], media: ['https://example.test/photo'],
    businessName: 'Fixture business', bio: 'Fixture bio', location: 'Erbil', subcategories: [], servicesOffered: [], listingPeriod: 'week',
  };
  return { state, listeners, payload, account, legacyCalls, create: value => api(value ?? payload) };
}

async function main() {
  for (const kind of Object.keys(kinds)) {
    await test(`${kind}: creation uses original owner and pinned token, then releases subscription`, async () => {
      const f = fixture(kind); await f.create();
      assert.ok(f.state.calls.length); assert.ok(f.state.calls.every(call => call.token === 'token-a'));
      assert.equal(f.state.rows[0][kinds[kind][3]], A); assert.equal(f.listeners.size, 0);
    });
    for (const userId of [undefined, '', B]) await test(`${kind}: missing/mismatched caller identity cannot create`, async () => {
      const f = fixture(kind); await assert.rejects(f.create({ ...f.payload, userId }));
      assert.equal(f.state.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: account changes before dispatch, no write`, async () => {
      const f = fixture(kind); let reads = 0;
      f.state.hook = async phase => { if (phase === 'session' && ++reads === 2) f.state.switchUser(B); };
      await assert.rejects(f.create()); assert.equal(f.state.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    for (const destination of [null, B, A]) await test(`${kind}: ${destination === A ? 'sign-out/sign-in to same account' : destination === B ? 'account switch' : 'sign-out'} after dispatch cannot continue or succeed`, async () => {
      const f = fixture(kind);
      f.state.hook = async phase => {
        if (phase !== 'after-query') return;
        f.state.switchUser(null);
        if (destination) f.state.switchUser(destination);
      };
      await assert.rejects(f.create());
      assert.equal(f.state.calls.length, 1); assert.equal(f.state.calls[0].token, 'token-a'); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: same-account refresh never substitutes a new request token`, async () => {
      const f = fixture(kind);
      f.state.hook = async phase => { if (phase === 'before-query') f.state.switchUser(A, 'TOKEN_REFRESHED'); };
      await f.create(); assert.ok(f.state.calls.every(call => call.token === 'token-a')); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: client construction failure releases subscription`, async () => {
      const f = fixture(kind, { failClient: true }); await assert.rejects(f.create()); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: legacy API still strips caller account metadata`, async () => {
      const f = fixture(kind, { legacy: true });
      if (kind === 'post' || kind === 'service') delete f.payload.clientActionId;
      await f.create(); assert.equal(f.legacyCalls.length, 1);
      assert.equal('userId' in f.legacyCalls[0].payload, false); assert.equal('clientActionId' in f.legacyCalls[0].payload, false);
    });
  }
  for (const kind of atomic) {
    for (const failure of ['afterCommitThrows', 'afterCommitError']) await test(`${kind}: ${failure} recovered by exact owner and ID`, async () => {
      const f = fixture(kind, { [failure]: true }); const result = await f.create();
      assert.equal(typeof result === 'string' ? result : result.id, REQUEST);
      assert.equal(f.state.rows.length, 1); assert.equal(f.state.calls.length, 2);
      const read = f.state.calls[1];
      assert.ok(read.filters.some(([key, value]) => key === 'id' && value === REQUEST));
      assert.ok(read.filters.some(([key, value]) => key === kinds[kind][3] && value === A));
      assert.ok(read.filters.some(([key, value]) => key === 'deleted_at' && value === null));
      assert.equal(f.listeners.size, 0);
    });
    for (const failure of ['beforeCommit', 'rejected', 'emptyWrite']) await test(`${kind}: ${failure} is never reported saved and never retried automatically`, async () => {
      const f = fixture(kind, { [failure]: true }); await assert.rejects(f.create());
      assert.equal(f.state.rows.length, 0); assert.equal(f.state.calls.filter(call => call.operation === 'insert').length, 1);
      assert.equal(f.listeners.size, 0);
    });
    for (const readFailure of ['readThrows', 'readError']) await test(`${kind}: unreadable committed row stays uncertain; manual retry reuses ID`, async () => {
      const options = { afterCommitThrows: true, [readFailure]: true }; const f = fixture(kind, options);
      await assert.rejects(f.create()); assert.equal(f.state.rows.length, 1);
      options[readFailure] = false; const result = await f.create();
      assert.equal(typeof result === 'string' ? result : result.id, REQUEST);
      assert.equal(f.state.rows.length, 1); assert.equal(f.listeners.size, 0);
    });
    for (const rowState of ['other-owner', 'deleted']) await test(`${kind}: ID conflict with ${rowState} never confirms success`, async () => {
      const f = fixture(kind);
      f.state.rows.push({ table: kinds[kind][2], id: REQUEST, [kinds[kind][3]]: rowState === 'other-owner' ? B : A, deleted_at: rowState === 'deleted' ? '2030-01-01' : null });
      await assert.rejects(f.create()); assert.equal(f.state.rows.length, 1); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: two requests with the same ID yield one stored row`, async () => {
      const f = fixture(kind); const first = f.create(); const second = f.create();
      await first; await second; assert.equal(f.state.rows.length, 1); assert.equal(f.listeners.size, 0);
    });
    await test(`${kind}: switch during reconciliation discards late result`, async () => {
      const f = fixture(kind, { afterCommitThrows: true });
      f.state.hook = async (phase, query) => { if (phase === 'after-query' && query.operation === 'select') f.state.switchUser(B); };
      await assert.rejects(f.create()); assert.equal(f.state.calls.length, 2); assert.equal(f.listeners.size, 0);
    });
    await test(kind === 'story' ? 'story: retries retain the original ID and block a replacement photo while uncertain' : `${kind}: form retries retain original ID even after editing and reverting draft`, async () => {
      const f = formFixture(kind); const payloads = [];
      f.globals[kinds[kind][1]] = async payload => { payloads.push(payload); throw new Error('response lost'); };
      if (kind === 'event') f.globals.retryLiveEventPublication = f.globals[kinds[kind][1]];
      await f.save(); await f.save();
      assert.equal(payloads.length, 2); assert.equal(payloads[0].clientActionId, payloads[1].clientActionId);
      assert.equal(payloads[0].userId, 'a');
      const uploadsBeforeEdit = f.calls.filter(call => call === 'upload').length;
      if (kind === 'story') f.globals.mediaAttachments = ['file:///different.jpg']; else f.globals.title += ' changed';
      if (kind === 'story') f.globals.uploadSupabaseStoryImage = async () => ({ id: 'asset-b', url: 'https://example.test/b.jpg' });
      await f.save();
      if (kind === 'story') {
        // An uncertain story keeps its photo and identity until the attempt is resolved.
        assert.equal(typeof payloads[0].clientActionId, 'string');
        assert.equal(typeof payloads[0].mediaAssetId, 'string');
        assert.ok(payloads[0].clientActionId && payloads[0].mediaAssetId);
        assert.equal(payloads.length, 2);
        assert.equal(f.calls.filter(call => call === 'upload').length, uploadsBeforeEdit);
        assert.equal(f.effects.some(item => ['navigate', 'allowExit'].includes(item[0])), false);
      } else if (kind === 'event') {
        // Delivered event recovery freezes the submitted draft, not just its identity.
        assert.equal(payloads[2].clientActionId, payloads[0].clientActionId);
        assert.equal(payloads[2].title, payloads[0].title);
      } else assert.notEqual(payloads[2].clientActionId, payloads[0].clientActionId);
      if (kind === 'story') f.globals.mediaAttachments = ['file:///photo.jpg']; else f.globals.title = 'My unsent title';
      await f.save();
      assert.equal(payloads.length, kind === 'story' ? 3 : 4);
      assert.equal(payloads.at(-1).clientActionId, payloads[0].clientActionId);
      if (kind === 'story') assert.equal(payloads.at(-1).mediaAssetId, payloads[0].mediaAssetId);
      const otherForm = formFixture(kind); assert.notEqual(f.globals.publicationAttempts.current, otherForm.globals.publicationAttempts.current);
    });
  }
  await test('Event hydration failure retains confirmed ID but not after account change', async () => {
    const f = fixture('event'); f.state.hook = async phase => { if (phase === 'hydrate') throw new Error('hydrate failed'); };
    await assert.rejects(f.create(), error => error.contentId === REQUEST);
    const other = fixture('event'); other.state.hook = async phase => { if (phase === 'hydrate') other.state.switchUser(B); };
    await assert.rejects(other.create(), error => error.contentId === undefined);
    assert.equal(f.listeners.size, 0); assert.equal(other.listeners.size, 0);
  });
  for (const kind of ['post', 'service']) await test(`${kind}: form supplies expected caller account`, async () => {
    const f = formFixture(kind); let payload;
    f.globals[kinds[kind][1]] = async value => { payload = value; throw new Error('stopped before real write'); };
    await f.save(); assert.equal(payload.userId, 'a');
  });
  console.log(JSON.stringify({ check: 'publication-account-recovery', results, passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture };
