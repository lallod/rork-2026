const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { fixture, id, profile, OWNER, OTHER } = require('./lib/community-client-fixture.cjs');
const root = path.resolve(__dirname, '..');
const migration = 'supabase/migrations/202611040013_post_hashtag_search.sql';
const results = [];
const plain = value => JSON.parse(JSON.stringify(value));
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function screenMemo(name, globals) {
  const file = 'rork-2026-main/expo/app/search.tsx';
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const names = new Set(['normalize', 'extractHashtags', 'getPostHashtags', 'hasExactHashtag', 'hasPartialHashtag', 'stripHashtags', 'postPreview', 'livePostToResult', 'postToResult', 'hasSearchTagMatch']);
  const helpers = source.statements.filter(ts.isFunctionDeclaration).filter(node => names.has(node.name?.text));
  const matches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) matches.push(node);
    ts.forEachChild(node, visit);
  }
  visit(source); assert.equal(matches.length, 1, name);
  return evaluate(helpers.map(node => node.getText(source)).join('\n') + '\nexports.run = ' + matches[0].initializer.arguments[0].getText(source) + ';', file, { globals }).run();
}
function renderPosts(posts, query, canShow = () => true) {
  return screenMemo('results', {
    usingLiveData: true, searchQuery: query, effectiveActiveFilter: 'hashtags', isCurrentUserLoading: false,
    currentUser: { id: OWNER }, liveCurrentUserId: OWNER, liveFeedQuery: { data: posts }, accessibleFeed: posts,
    liveProfilesQuery: { data: [] }, liveServicesQuery: { data: [] }, liveEventsQuery: { data: [] }, liveQuestionsQuery: { data: [] },
    localAnswerCountsQuery: { data: {} }, canShowLiveProfileId: canShow, canShowQuestion: () => true,
    uniqueProfiles: values => values, isSameLiveUserId: (a, b) => a === b, isPublicProfile: () => true,
    t: value => value, router: { push() {} }, serviceCategories: [],
  });
}
async function runHashtagChecks(check) {
  const screenFile = 'rork-2026-main/expo/app/search.tsx';
  const screen = ts.createSourceFile(screenFile, fs.readFileSync(path.join(root, screenFile), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const routeHelpers = [];
  function collect(node) {
    if (ts.isFunctionDeclaration(node) && ['replaceSearchRoute', 'handleSearchQueryChange'].includes(node.name?.text)) routeHelpers.push(node.getText(screen));
    ts.forEachChild(node, collect);
  }
  collect(screen); assert.equal(routeHelpers.length, 2);
  await check('Opening a place drills into its matching results instead of repeating the aggregate location card', () => {
    let locations;
    function findLocations(node) {
      if (ts.isVariableDeclaration(node) && node.name.getText(screen) === 'locations') locations = node;
      ts.forEachChild(node, findLocations);
    }
    findLocations(screen); assert(locations);
    const cardFactory = locations.initializer.arguments[0].getText(screen);
    const state = { query: 'Erbil', filter: 'locations', route: null };
    const forcedHashtagFilterRef = { current: false };
    const makeCard = evaluate('exports.make = ' + cardFactory, screenFile, { globals: {
      t: value => value, compactLocationLabel: value => value, forcedHashtagFilterRef,
      setSearchQuery: value => { state.query = value; },
      setActiveFilter: value => { state.filter = value; },
      replaceSearchRoute: (query, filter) => { state.route = { query, filter }; },
    } }).make;
    const card = makeCard({ label: 'Erbil', count: 22, examples: ['Viyan', 'Lavin', 'Rojda'] });
    card.route();
    assert.equal(state.query, 'Erbil'); assert.equal(state.filter, 'top');
    assert.deepEqual(plain(state.route), { query: 'Erbil', filter: 'top' });
  });
  const searchState = () => {
    const state = { query: '', filter: 'hashtags', params: { query: '#previous', filter: 'hashtags' }, calls: 0 };
    const forcedHashtagFilterRef = { current: false };
    const run = () => evaluate(routeHelpers.join('\n') + '\nexports.update = replaceSearchRoute; exports.change = handleSearchQueryChange;', screenFile, { globals: {
      activeFilter: state.filter, forcedHashtagFilterRef,
      setSearchQuery: value => { state.query = value; }, setActiveFilter: value => { state.filter = value; },
      router: {
        replace() { throw Error('Search input must not replace its mounted route'); },
        setParams(params) { state.params = { ...state.params, ...params }; state.calls++; },
      },
    } });
    return { state, run };
  };
  await check('Actual input handler preserves every typed character and selected tag filter without replacing the screen', () => {
    const { state, run } = searchState(); const value = 'qa_b01_hashtag_113';
    for (let n = 1; n <= value.length; n++) run().change(value.slice(0, n));
    assert.equal(state.query, value); assert.equal(state.params.query, value); assert.equal(state.params.filter, 'hashtags'); assert.equal(state.calls, value.length);
  });
  await check('Search URL synchronization preserves spaces and Unicode in the editable input', () => {
    const { state, run } = searchState(); const value = ' \u06a9\u0648\u0631\u062f\u0633\u062a\u0627\u0646 ';
    run().change(value); assert.equal(state.query, value); assert.equal(state.params.query, value);
  });
  await check('Clearing search removes both previous query and forced filter parameters', () => {
    const { state, run } = searchState(); run().update('', 'top');
    assert.equal(state.params.query, undefined); assert.equal(state.params.filter, undefined);
  });
  await check('Hashtag typing forces the tag filter and removing the hash releases that forced filter', () => {
    const { state, run } = searchState(); state.filter = 'top'; run().change('#Kurdistan');
    assert.equal(state.filter, 'hashtags'); assert.equal(state.params.filter, 'hashtags');
    run().change('Kurdistan'); assert.equal(state.filter, 'top'); assert.equal(state.params.filter, undefined);
  });
  await check('Existing non-tag filters synchronize without remounting or losing the query', () => {
    const { state, run } = searchState();
    for (const filter of ['top', 'people', 'locations', 'events', 'services']) {
      run().update('Oslo', filter); assert.equal(state.params.query, 'Oslo'); assert.equal(state.params.filter, filter === 'top' ? undefined : filter);
    }
  });
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create table public.profiles(user_id uuid primary key,display_name text,status text,profile_completed_at timestamptz,completion_score int,is_synthetic_user boolean,deleted_at timestamptz);
      create table public.blocks(a uuid,b uuid);
      create function public.is_admin() returns boolean language sql stable as $$select false$$;
      create function public.is_active_profile(target uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.profiles where user_id=target and status='active' and deleted_at is null)$$;
      create function public.has_block_between(x uuid,y uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.blocks where (a=x and b=y)or(a=y and b=x))$$;
      create table public.posts(id uuid primary key,author_id uuid,body text,hashtags text[],mood text,location_label text,created_at timestamptz,visibility text,status text,deleted_at timestamptz);
      create table public.events(id uuid primary key,organizer_id uuid,visibility text);
      alter table posts enable row level security; alter table profiles enable row level security; alter table events enable row level security;
      create policy profiles_read on profiles for select using(not has_block_between(auth.uid(),user_id));
      grant usage on schema auth to anon,authenticated; grant select on posts,profiles,events to anon,authenticated;`);
    const initial = fs.readFileSync(path.join(root, 'supabase/migrations/202606260001_initial_platform.sql'), 'utf8');
    await db.exec(initial.slice(initial.indexOf('drop policy if exists "posts_select_visible"'), initial.indexOf('drop policy if exists "comments_select_visible"')));
    await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations/202609290008_content_audience_read_guards.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(root, migration), 'utf8'));
    for (const actor of [OWNER, OTHER]) await db.query('insert into profiles values($1,$2,\'active\',now(),100,false,null)', [actor, 'Fixture member']);
    const sorani = '\u06a9\u0648\u0631\u062f\u0633\u062a\u0627\u0646';
    const seeds = [
      [id(10), OTHER, 'Selected only', ['Kurdistan']],
      [id(11), OTHER, 'Inline #kUrDiStAn!', []],
      [id(12), OTHER, 'Not exact #Kurdistani', ['KurdistanLife']],
      [id(13), OTHER, 'Both #Kurdistan #KURDISTAN', ['Kurdistan', 'kurdistan']],
      [id(14), OTHER, 'Inline #' + sorani + '!', []],
      [id(15), OTHER, 'Selected sorani', [sorani]],
      [id(16), OTHER, 'No tags Kurdistan', []],
      [id(17), OTHER, 'Selected literal percent', ['100%real']],
      [id(18), OTHER, 'Inline #kurd_123', []],
      [id(19), OWNER, 'Own private', ['Kurdistan']],
    ];
    for (const [postId, author, body, tags] of seeds) await db.query('insert into posts values($1,$2,$3,$4,null,null,\'2026-01-01\',\'public\',\'approved\',null)', [postId, author, body, tags]);
    await db.query('update posts set visibility=\'private\' where id=$1', [id(19)]);
    for (let n = 100; n < 200; n++) await db.query('insert into posts values($1,$2,\'Unrelated recent\',array[\'Other\'],null,null,\'2026-11-04\',\'public\',\'approved\',null)', [id(n), OTHER]);
    const asMember = async (run, actor = OWNER, role = 'authenticated') => {
      await db.query("select set_config('test.uid',$1,false)", [actor ?? '']);
      await db.exec('set role ' + role);
      try { return await run(); } finally { await db.exec('reset role'); }
    };
    const find = (tag, exact = true, actor = OWNER, role = 'authenticated') => asMember(async () => (await db.query('select id from public.search_post_hashtags($1,$2) order by id', [tag, exact])).rows.map(row => row.id), actor, role);
    const expected = [10, 11, 13, 19].map(id);
    for (const tag of ['Kurdistan', 'kurdistan', '#KURDISTAN', '##kUrDiStAn', 'kurdistan  ']) await check('Exact spelling variant: ' + tag, async () => assert.deepEqual(await find(tag), expected));
    await check('Selected and inline duplicate tags produce one row; prefix-only matches are excluded', async () => assert.deepEqual(await find('#Kurdistan'), expected));
    await check('Partial tag search includes selected and inline matches without relying on caption words', async () => assert.deepEqual(await find('kurd', false), [10, 11, 12, 13, 18, 19].map(id)));
    await check('Sorani selected and inline tags have matching Unicode behavior', async () => assert.deepEqual(await find(sorani), [14, 15].map(id)));
    await check('Percent, underscore and SQL-like punctuation are literal, not injected filters', async () => {
      assert.deepEqual(await find('%', false), [id(17)]); assert.deepEqual(await find('_', false), [id(18)]);
      assert.deepEqual(await find("') or true --", false), []); assert.deepEqual(await find('kurd_123'), [id(18)]);
    });
    await check('Empty exact search returns no rows and no account cannot search', async () => {
      assert.deepEqual(await find(''), []); assert.deepEqual(await find(null), []); assert.deepEqual(await find('Kurdistan', true, null), []);
      await assert.rejects(find('Kurdistan', true, null, 'anon'), /permission denied/);
    });
    await check('Search remains invoker-only and does not grant anonymous execution', async () => {
      const row = (await db.query("select prosecdef,provolatile,proconfig,has_function_privilege('anon',oid,'execute') as anon from pg_proc where oid='public.search_post_hashtags(text,boolean)'::regprocedure")).rows[0];
      assert.equal(row.prosecdef, false); assert.equal(row.provolatile, 's'); assert.equal(row.anon, false); assert.deepEqual(row.proconfig, ['search_path=""']);
    });
    for (const change of ["status='pending'", "deleted_at=now()", "visibility='private'"]) await check('RLS/moderation keeps other-member post hidden: ' + change, async () => {
      await db.exec('begin'); try { await db.query('update posts set ' + change + ' where id=$1', [id(10)]); assert(!(await find('Kurdistan')).includes(id(10))); } finally { await db.exec('rollback'); }
    });
    for (const change of ["status='hidden'", "profile_completed_at=null", 'completion_score=69', 'is_synthetic_user=true', 'deleted_at=now()']) await check('Ineligible author excluded before pagination: ' + change, async () => {
      await db.exec('begin'); try { await db.query('update profiles set ' + change + ' where user_id=$1', [OTHER]); assert.deepEqual(await find('Kurdistan'), [id(19)]); } finally { await db.exec('rollback'); }
    });
    for (const pair of [[OWNER, OTHER], [OTHER, OWNER]]) await check('Block direction hides search results: ' + pair[0], async () => {
      await db.exec('begin'); try { await db.query('insert into blocks values($1,$2)', pair); assert.deepEqual(await find('Kurdistan'), [id(19)]); } finally { await db.exec('rollback'); }
    });
    await check('Private own post stays owner-only', async () => assert(!(await find('Kurdistan', true, OTHER)).includes(id(19))));
    const all = (await db.query('select * from posts')).rows;
    const f = fixture({ posts: all, post_media: [], post_reactions: [], saved_items: [], rpc_posts: [], profiles: [profile(OWNER), profile(OTHER)] });
    const originalRpc = f.supabase.rpc;
    f.supabase.rpc = (name, args) => {
      if (name !== 'search_post_hashtags') return originalRpc(name, args);
      f.state.calls.push({ rpc: name, args });
      const builder = f.supabase.from('rpc_posts'), then = builder.then.bind(builder);
      builder.then = (resolve, reject) => asMember(async () => (await db.query('select * from public.search_post_hashtags($1,$2)', [args.p_tag, args.p_exact])).rows)
        .then(rows => { f.state.rows.rpc_posts = rows; return then(resolve, reject); }, reject);
      return builder;
    };
    const api = f.api('social');
    for (const [query, exact] of [['#kUrDiStAn', true], ['kurd', false], ['#' + sorani, true]]) await check('Actual search params -> API -> PostgreSQL -> visible result: ' + query, async () => {
      const trimmed = query.trim();
      const params = screenMemo('liveFeedParams', { effectiveActiveFilter: 'hashtags', trimmedSearchQuery: trimmed, liveSearchText: exact ? '' : trimmed, liveSearchTag: exact ? trimmed.slice(1).toLowerCase() : '' });
      assert.equal(params.tagMatch, exact ? 'exact' : 'partial');
      const posts = await api.fetchLiveFeedPosts(params);
      const shown = renderPosts(posts, query);
      assert.deepEqual(plain(shown.map(row => row.id)).sort(), (await find(query, exact)).map(value => 'post-' + value).sort());
      assert(shown.length > 0);
    });
    await check('Search filters before range and has stable, non-overlapping pages beyond 100 unrelated posts', async () => {
      const a = await api.fetchLiveFeedPosts({ tag: 'kurdistan', limit: 2, offset: 0 });
      const b = await api.fetchLiveFeedPosts({ tag: 'kurdistan', limit: 2, offset: 2 });
      assert.equal(a.length, 2); assert.equal(b.length, 2);
      assert.deepEqual([...plain(a.map(row => row.id)), ...plain(b.map(row => row.id))].sort(), expected);
      assert(f.state.calls.some(call => call.table === 'rpc_posts' && call.orders.some(order => order.key === 'id')));
    });
    await check('API still honors author restriction and screen visibility, while failures never fall back to unfiltered feed', async () => {
      const posts = await api.fetchLiveFeedPosts({ tag: 'Kurdistan', authorId: OTHER });
      assert(posts.every(post => post.authorId === OTHER)); assert.equal(renderPosts(posts, '#kurdistan', () => false).length, 0);
      f.state.fail = request => request.table === 'rpc_posts' ? new Error('Search unavailable') : null;
      await assert.rejects(api.fetchLiveFeedPosts({ tag: 'Kurdistan' }), /Search unavailable/); f.state.fail = () => null;
    });
    await check('Ordinary feed without a tag retains its existing table path', async () => {
      f.state.calls.length = 0; await api.fetchLiveFeedPosts({ authorId: OTHER, limit: 2 });
      assert(f.state.calls.some(call => call.table === 'posts')); assert(!f.state.calls.some(call => call.rpc === 'search_post_hashtags'));
    });
    await check('Read-only search leaves all fixtures unchanged', async () => assert.deepEqual((await db.query('select * from posts')).rows, all));
  } finally { await db.close(); }
}
async function main() {
  await runHashtagChecks(check);
  const report = { status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results };
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'PASS') process.exitCode = 1;
}
module.exports = { runHashtagChecks };
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
