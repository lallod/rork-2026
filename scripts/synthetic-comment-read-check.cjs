const assert = require('node:assert/strict');
const { fixture, id, profile, OWNER, OTHER, POST, COMMENT } = require('./lib/community-client-fixture.cjs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const path = 'rork-2026-main/expo/';
const postId = `ai:${POST}`, seedId = id(9);
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};
const member = () => ({ id: COMMENT, postId, authorId: OTHER, body: 'Member comment', likes: 2, liked: true, createdAt: '2026-09-14T00:00:00Z' });
const seed = () => ({ id: `ai:${seedId}`, parentId: postId, activityType: 'post_comment', body: 'Seeded comment', likes: 3,
  occurredAt: '2026-09-13T23:00:00Z', isSynthetic: true, syntheticDisclosure: 'Disclosed test activity',
  actor: { id: id(10), name: 'Test member', avatar: 'https://media.example.test/avatar.jpg', isSynthetic: true, syntheticDisclosure: 'Disclosed test identity' },
});
const engagement = () => ({ activity_id: seedId, liked: true, reaction: 'like', like_count: '1', reaction_counts: { like: 1 }, saved: false, hidden: false, viewed: false, rsvp: false, rsvp_count: 0 });
const photo = () => ({ user_id: OTHER, storage_path: `${OTHER}/v2/image/full.jpg`, external_url: null, is_primary: true, status: 'approved', deleted_at: null });

function setup(options = {}) {
  const base = fixture({ profiles: [profile(OTHER)], profile_photos: [photo()] });
  let current = OWNER;
  const listeners = new Set(), calls = [];
  const change = next => {
    current = next;
    for (const listener of listeners) listener(next ? 'SIGNED_IN' : 'SIGNED_OUT', next ? { user: { id: next } } : null);
  };
  const responses = {
    beta_synthetic_public_activities: [{ activity: seed() }],
    beta_synthetic_post_comments: [{ comment: member() }],
    beta_synthetic_activity_engagement: [engagement()],
    ...options.responses,
  };
  const request = async (identity, name, args, fallback) => {
    calls.push({ identity, name, args });
    await options.onRequest?.(name, change, args);
    if (options.error === name) return { data: null, error: new Error('private backend detail') };
    if (Object.hasOwn(responses, name)) return { data: responses[name], error: null, count: typeof options.count === 'function' ? options.count(name, args) : options.count };
    const response = await fallback();
    return options.onResult ? options.onResult({ identity, name, args, response, change }) : response;
  };
  const clientFor = identity => ({
    rpc: (name, args) => request(identity, name, args, () => { throw new Error(`Unexpected RPC ${name}`); }),
    from: table => {
      const query = base.supabase.from(table);
      const operations = [];
      let proxy;
      proxy = new Proxy(query, { get(target, key) {
        if (key === 'then') return (resolve, reject) => request(identity, table, operations, () => Promise.resolve(query)).then(resolve, reject);
        return typeof target[key] === 'function' ? (...args) => { operations.push({ method: key, args }); target[key](...args); return proxy; } : target[key];
      } });
      return proxy;
    },
    storage: { from: bucket => ({ createSignedUrl: (storagePath, ttl) => request(identity, 'sign', { bucket, storagePath, ttl }, () => ({ data: { signedUrl: 'https://storage.example.test/photo?token=fixture' }, error: null })) }) },
  });
  const client = { isSupabaseAuthEnabled: () => true, createAccountSupabaseClient: clientFor,
    supabase: { ...clientFor('GLOBAL'), auth: {
      getSession: async () => { await options.session?.(change); return { data: { session: current ? { user: { id: current }, access_token: current } : null }, error: null }; },
      onAuthStateChange: listener => { listeners.add(listener); return { data: { subscription: { unsubscribe: () => listeners.delete(listener) } } }; },
    } },
  };
  const account = loadSource(`${path}lib/supabase/accountScope.ts`, { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(`${path}lib/api/publicationAccount.ts`, { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': account } });
  const interactions = loadSource(`${path}lib/api/syntheticInteractions.ts`, { imports: {
    '@/lib/supabase/client': client, '@/lib/api/publicationAccount': publication,
    '@/lib/api/syntheticActivity': base.imports['@/lib/api/syntheticActivity'],
  } });
  const authors = loadSource(`${path}lib/api/commentAuthors.ts`, { globals: { URL } });
  const comments = loadSource(`${path}lib/api/syntheticComments.ts`, { imports: { './publicationAccount': publication, './syntheticInteractions': interactions, './commentAuthors': authors }, globals: { URL } });
  const regular = loadSource(`${path}lib/api/postComments.ts`, { imports: { './publicationAccount': publication, './commentAuthors': authors } });
  const mutations = loadSource(`${path}lib/api/postCommentMutations.ts`, { imports: { './publicationAccount': publication } });
  const reactions = loadSource(`${path}lib/api/postReactions.ts`, { imports: { './publicationAccount': publication } });
  const api = loadSource(`${path}lib/api/social.ts`, { imports: { ...base.imports, './syntheticComments': comments, './postComments': regular, './postCommentMutations': mutations, './postReactions': reactions } });
  return { calls, listeners, change, responses, base, api, run: (owner = OWNER, signal, target = options.postId ?? postId) => api.fetchLivePostComments(target, owner, signal) };
}

function query(screen, options = {}) {
  const isThread = screen === 'thread';
  const file = isThread ? 'components/CommentsSheet.tsx' : 'app/report.tsx';
  const variable = isThread ? 'commentsQuery' : 'liveCommentsQuery';
  const { source, node } = variableInitializer(`${path}${file}`, variable);
  let current = true;
  const calls = [];
  const controller = new AbortController();
  const globals = {
    useQuery: config => config,
    queryKeys: loadSource(`${path}lib/api/queryKeys.ts`).queryKeys,
    postId, reportPostId: postId, liveCurrentUserId: OWNER, commentReaderId: OWNER,
    visible: true, usingLiveComments: true, isCurrentUserLoading: false,
    shouldLookupLiveTarget: true, targetType: 'comment',
    threadAccount: { isCurrent: () => current }, account: { isCurrent: () => current },
    fetchLivePostComments: async (...args) => { calls.push(args); await options.read?.(); return [member()]; },
    ...options.globals,
  };
  const config = evaluate(`module.exports = ${node.getText(source)}`, file, { globals });
  return { config, calls, controller, stale: () => { current = false; }, run: () => config.queryFn({ signal: controller.signal }) };
}

async function main() {
  await test('Read combines actual SQL envelopes, member identity, seeded disclosure and engagement', async () => {
    const f = setup(), result = await f.run();
    assert.equal(result.length, 2); assert.equal(result[0].id, `ai:${seedId}`);
    assert.equal(result[0].likes, 4); assert.equal(result[0].liked, true); assert.equal(result[0].isSynthetic, true);
    assert.match(result[0].body, /^AI test/); assert.match(result[0].author.name, /AI test$/);
    assert.equal(result[1].author.id, OTHER); assert.match(result[1].author.avatar, /^https:/);
    assert.equal(f.calls.length, 6); assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
    assert.equal(f.calls.find(call => call.name === 'sign').args.ttl, 300);
    assert.equal(f.base.state.writes.length, 0);
  });
  for (const owner of ['', OTHER, null]) await test(`Invalid requested owner ${owner} makes no requests`, async () => {
    const f = setup(); await assert.rejects(() => f.run(owner)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const next of [OTHER, null]) await test(`Wrong current owner ${next} makes no requests`, async () => {
    const f = setup(); f.change(next); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Account change during capture prevents dispatch', async () => {
    const f = setup({ session: change => change(OTHER) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const phase of ['beta_synthetic_public_activities', 'beta_synthetic_post_comments', 'beta_synthetic_activity_engagement', 'profiles', 'profile_photos', 'sign']) {
    for (const changeBack of [false, true]) await test(`${phase}: departed ${changeBack ? 'signout/back' : 'owner'} never returns old data`, async () => {
      const f = setup({ onRequest: (name, change) => { if (name === phase) { change(changeBack ? null : OTHER); if (changeBack) change(OWNER); } } });
      await assert.rejects(() => f.run()); assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
      if (phase === 'profiles') assert.equal(f.calls.some(call => ['profile_photos', 'sign'].includes(call.name)), false);
      if (phase === 'profile_photos') assert.equal(f.calls.some(call => call.name === 'sign'), false);
    });
    await test(`${phase}: errors reject instead of an empty success`, async () => {
      const f = setup({ error: phase }); await assert.rejects(() => f.run()); assert.equal(f.listeners.size, 0);
      assert.equal(f.calls.filter(call => call.name === phase).length, 1);
    });
    await test(`${phase}: query cancellation discards result`, async () => {
      const controller = new AbortController();
      const f = setup({ onRequest: name => { if (name === phase) controller.abort(); } });
      await assert.rejects(() => f.run(OWNER, controller.signal)); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Already canceled read makes no data requests', async () => {
    const f = setup(), c = new AbortController(); c.abort(); await assert.rejects(() => f.run(OWNER, c.signal)); assert.equal(f.calls.length, 0);
  });
  for (const target of ['ai:', 'ai:not-a-uuid']) await test(`Invalid post ID ${target} never dispatches`, async () => {
    const f = setup(); await assert.rejects(() => f.run(OWNER, undefined, target)); assert.equal(f.calls.length, 0);
  });
  for (const [rpc, envelope, good] of [['beta_synthetic_post_comments', 'comment', member], ['beta_synthetic_public_activities', 'activity', seed]]) {
    for (const response of [null, {}, [null], [{}], [{ [envelope]: null }], [{ [envelope]: [] }], [good()], [{ [envelope]: good() }, { [envelope]: good() }], Array(101).fill({ [envelope]: good() })]) {
      await test(`${envelope}: malformed envelope, duplicate or oversized list ${JSON.stringify(response).slice(0, 130)}`, async () => {
        const f = setup({ responses: { [rpc]: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.some(call => call.name === 'profiles'), false);
      });
    }
    const mutations = envelope === 'comment'
      ? [{ id: 1 }, { id: `ai:${COMMENT}` }, { postId: `ai:${OTHER}` }, { authorId: 'bad' }, { body: '' }, { body: '  ' }, { body: 1 }, { body: 'x'.repeat(1001) }, { createdAt: 'bad' }, { createdAt: 1 }, { likes: '2' }, { likes: -1 }, { likes: 1.5 }, { liked: 'false' }, { liked: null }]
      : [{ id: seedId }, { parentId: `ai:${OTHER}` }, { activityType: 'post' }, { occurredAt: 'bad' }, { likes: '2' }, { likes: -1 }, { likes: null }, { isSynthetic: false }, { syntheticDisclosure: '' }, { body: '' }, { actor: null }, ...[{ id: 'bad' }, { name: null }, { isSynthetic: false }, { syntheticDisclosure: '' }, { avatar: 'javascript:alert(1)' }, { avatar: 'https://name:pass@example.test/a' }].map(change => ({ actor: { ...seed().actor, ...change } }))];
    for (const change of mutations) await test(`${envelope}: invalid fields ${JSON.stringify(change).slice(0, 130)}`, async () => {
      const f = setup({ responses: { [rpc]: [{ [envelope]: { ...good(), ...change } }] } }); await assert.rejects(() => f.run());
    });
  }
  for (const response of [null, {}, [{}], [engagement(), engagement()], [{ ...engagement(), activity_id: OTHER }], [{ ...engagement(), liked: 'false' }], [{ ...engagement(), like_count: -1 }]]) await test(`Malformed engagement fails: ${JSON.stringify(response)}`, async () => {
    const f = setup({ responses: { beta_synthetic_activity_engagement: response } }); await assert.rejects(() => f.run()); assert.equal(f.listeners.size, 0);
  });
  for (const response of [[], [{ ...engagement(), hidden: true }]]) await test('Unavailable or hidden seeded comment is not displayed', async () => {
    const f = setup({ responses: { beta_synthetic_activity_engagement: response } }); const value = await f.run(); assert.equal(value.length, 1); assert.equal(value[0].id, COMMENT);
  });
  await test('Empty lists are a valid empty result without enrichment requests', async () => {
    const f = setup({ responses: { beta_synthetic_public_activities: [], beta_synthetic_post_comments: [] } }); assert.equal((await f.run()).length, 0); assert.equal(f.calls.length, 2);
  });
  await test('Visible author filters remain and missing authors are omitted before photo requests', async () => {
    const f = setup(); f.base.state.rows.profiles = []; const value = await f.run(); assert.equal(value.length, 1); assert.equal(value[0].isSynthetic, true);
    assert.equal(f.calls.some(call => call.name === 'profile_photos' || call.name === 'sign'), false);
    const filters = f.base.state.calls.find(call => call.table === 'profiles').filters;
    for (const [key, expected] of [['status', 'active'], ['is_synthetic_user', false], ['deleted_at', null], ['completion_score', 70]]) assert.ok(filters.some(filter => filter.key === key && filter.value === expected));
  });
  for (const response of [null, {}, [{}], [profile(OTHER), profile(OTHER)], [profile(OWNER)], ...[{ status: 'inactive' }, { completion_score: 69 }, { completion_score: '100' }, { is_synthetic_user: true }, { deleted_at: '2026-09-14' }, { profile_completed_at: null }, { display_name: 1 }].map(change => [{ ...profile(OTHER), ...change }])]) {
    await test(`Invalid author projection never signs media: ${JSON.stringify(response)}`, async () => {
      const f = setup({ responses: { profiles: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.some(call => call.name === 'sign'), false);
    });
  }
  for (const response of [null, {}, [{}], [photo(), photo()], ...[{ user_id: OWNER }, { is_primary: false }, { status: 'pending' }, { deleted_at: '2026-09-14' }, { external_url: 'http://example.test/a' }, { external_url: 'data:image/png;base64,a' }, { storage_path: 1 }, { storage_path: `${OWNER}/other.jpg` }, { storage_path: `${OTHER}/../other.jpg` }, { storage_path: `${OTHER}/%2e%2e/other.jpg` }].map(change => [{ ...photo(), ...change }])]) {
    await test(`Invalid photo projection never signs: ${JSON.stringify(response)}`, async () => {
      const f = setup({ responses: { profile_photos: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.some(call => call.name === 'sign'), false);
    });
  }
  await test('Safe external photo avoids signing; absent photo keeps comment', async () => {
    const f = setup({ responses: { profile_photos: [{ ...photo(), external_url: 'https://images.example.test/public.jpg' }] } });
    assert.equal((await f.run())[1].author.avatar, 'https://images.example.test/public.jpg'); assert.equal(f.calls.some(call => call.name === 'sign'), false);
    const noPhoto = setup({ responses: { profile_photos: [] } }); assert.equal((await noPhoto.run())[1].author.avatar, '');
  });
  for (const response of [null, {}, { signedUrl: '' }, { signedUrl: 'javascript:alert(1)' }]) await test(`Invalid signing response rejected: ${JSON.stringify(response)}`, async () => {
    const f = setup({ responses: { sign: response } }); await assert.rejects(() => f.run());
  });
  await test('Unicode 1000-codepoint body is accepted', async () => {
    const body = '\u{1F44B}'.repeat(1000); const f = setup({ responses: { beta_synthetic_post_comments: [{ comment: { ...member(), body } }] } }); assert.equal((await f.run())[1].body, body);
  });
  await test('Overflowed combined count fails closed', async () => {
    const f = setup({ responses: { beta_synthetic_public_activities: [{ activity: { ...seed(), likes: Number.MAX_SAFE_INTEGER } }] } }); await assert.rejects(() => f.run());
  });
  for (const screen of ['thread', 'report']) {
    await test(`${screen}: read forwards initiating owner and cancellation signal`, async () => {
      const f = query(screen); assert.equal(f.config.enabled, true); assert.equal((await f.run()).length, 1); assert.equal(f.calls[0][1], OWNER); assert.equal(f.calls[0][2], f.controller.signal);
    });
    for (const canceled of [false, true]) await test(`${screen}: ${canceled ? 'canceled' : 'departed'} query cannot dispatch`, async () => {
      const f = query(screen); if (canceled) f.controller.abort(); else f.stale(); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0);
    });
    for (const canceled of [false, true]) await test(`${screen}: late result after ${canceled ? 'cancellation' : 'departure'} is rejected`, async () => {
      const f = query(screen, { read: async () => { if (canceled) f.controller.abort(); else f.stale(); } }); await assert.rejects(() => f.run());
    });
  }
  await test('Merged result is capped and ties use stable IDs', async () => {
    const members = Array.from({ length: 100 }, (_, index) => ({ comment: { ...member(), id: id(200 + index) } })).reverse();
    const f = setup({ responses: { beta_synthetic_post_comments: members } });
    const value = await f.run(); assert.equal(value.length, 100); assert.equal(value[1].id, id(200)); assert.equal(new Set(value.map(item => item.id)).size, 100);
  });
  for (const [current, fetching, expected] of [[true, false, 1], [false, false, 0], [true, true, 0]]) await test(`Inline retry respects scope=${current} pending=${fetching}`, async () => {
    let calls = 0;
    const { source, node } = variableInitializer(`${path}components/CommentsSheet.tsx`, 'handleRetryComments');
    const callback = evaluate(`module.exports = ${node.getText(source)}`, 'comment-retry.ts', { globals: {
      useCallback: callback => callback, threadAccount: { isCurrent: () => current },
      activeCommentsQuery: { isFetching: fetching, refetch: async () => { calls++; throw new Error('private detail'); } },
    } });
    callback(); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, expected);
  });
  await test('Report comment identity comes from auth, not a stale loaded profile', async () => {
    const { source, node } = variableInitializer(`${path}app/report.tsx`, 'commentReaderId');
    const value = evaluate(`module.exports = ${node.getText(source)}`, 'report-reader.ts', { globals: { isLiveMode: true, isSupabaseAuthEnabled: () => true, authUserId: OWNER, liveCurrentUserId: OTHER } });
    assert.equal(value, OWNER);
  });
  console.log(JSON.stringify({ scope: 'Actual source/account transport with isolated network and storage; not an RLS test', passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
module.exports = { setup };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
