const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { fixture } = require('./message-history-account-check.cjs');
const { messagePagesFixture } = require('./lib/message-pages-fixture.cjs');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(9001), other = uid(9002), peer = uid(9003), hidden = uid(9004);
const oldSql = fs.readFileSync('supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql', 'utf8');
const sql = fs.readFileSync('supabase/migrations/202609250001_synthetic_message_history_pages.sql', 'utf8');
function definition(source, name) {
  const start = source.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, `Missing real SQL function ${name}`);
  return source.slice(start, source.indexOf('$$;', start) + 3);
}
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
(async () => {
  const db = new PGlite();
  try {
    // In-memory only. Auth claims and active-profile evaluation are fixtures, not a Supabase integration test.
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.profiles(user_id uuid primary key, active boolean default true);
      create table public.beta_synthetic_profiles(id uuid primary key, status text, photo_identity_key text);
      create table public.media_assets(id uuid primary key);
      create table public.beta_synthetic_activities(id uuid primary key);
      create table public.beta_synthetic_pool_settings(singleton boolean, enabled boolean);
      create table public.synthetic_photo_pool(identity_key text, image_slot integer, status text, deleted_at timestamptz, external_url text);
      create function public.is_real_active_profile(id uuid) returns boolean language sql stable security definer
        set search_path=public as $$ select exists(select 1 from profiles where user_id=id and active) $$;
      insert into profiles(user_id) values ('${owner}'), ('${other}');
      insert into beta_synthetic_profiles values ('${peer}', 'available', 'fixture'), ('${hidden}', 'hidden', 'fixture');
      insert into beta_synthetic_pool_settings values (true, true);
      insert into synthetic_photo_pool select 'fixture', n, 'available', null, 'https://example.invalid/photo' from generate_series(0,3) n;
    `);
    const tableStart = oldSql.indexOf('create table if not exists public.beta_synthetic_profile_messages (');
    await db.exec(oldSql.slice(tableStart, oldSql.indexOf('create index', tableStart)));
    await db.exec(`alter table public.beta_synthetic_profile_messages enable row level security;
      revoke all on public.beta_synthetic_profile_messages from public, anon, authenticated;`);
    await db.exec(definition(oldSql, 'is_visible_beta_synthetic_profile'));
    await db.exec(definition(fs.readFileSync('supabase/migrations/202607100010_user_activity_write_guards.sql', 'utf8'), 'require_real_active_profile'));
    await db.exec(definition(oldSql, 'beta_synthetic_profile_messages'));
    await db.exec(sql);
    await db.exec(`insert into beta_synthetic_profile_messages(id, profile_id, sender_id, body, created_at)
      select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, '${peer}', '${owner}', 'Message ' || n,
        '2026-09-25T10:00:00.123456Z'::timestamptz from generate_series(1,451) n;
      insert into beta_synthetic_profile_messages(id, profile_id, sender_id, body, created_at) values
        ('${uid(700)}','${peer}','${other}','Private other account',now()),
        ('${uid(701)}','${hidden}','${owner}','Hidden profile',now());
      insert into beta_synthetic_profile_messages(id, profile_id, sender_id, body, deleted_at) values
        ('${uid(702)}','${peer}','${owner}','Deleted message',now());`);
    const call = async (args = {}, user = owner, role = 'authenticated') => {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user || '']);
      await db.exec(`set role ${role}`);
      try {
        const result = await db.query('select public.beta_synthetic_profile_message_page($1::uuid,$2::integer,$3::timestamptz,$4::uuid,$5::uuid) as page',
          [args.peer === undefined ? peer : args.peer, args.limit === undefined ? 200 : args.limit, args.time ?? null, args.before ?? null, args.id ?? null]);
        return result.rows[0].page;
      } finally { await db.exec('reset role'); }
    };
    await test('Migration can be reapplied locally without changing the old RPC', async () => {
      await db.exec(sql);
      const result = await db.query("select pg_get_functiondef('public.beta_synthetic_profile_messages(uuid,integer)'::regprocedure) as definition");
      assert.match(result.rows[0].definition, /order by item.created_at asc,item.id|order by item.created_at asc, item.id/i);
    });
    await test('451 timestamp-tied messages have three complete nonoverlapping pages', async () => {
      let page = await call(); const all = [...page.messages]; const sizes = [page.messages.length];
      assert.equal(page.messages[0].id, uid(252)); assert.equal(page.messages.at(-1).id, uid(451));
      while (page.hasMore) {
        const first = page.messages[0]; page = await call({ time: first.createdAt, before: first.id });
        all.unshift(...page.messages); sizes.push(page.messages.length);
      }
      assert.deepEqual(sizes, [200,200,51]); assert.equal(new Set(all.map(row => row.id)).size, 451);
      assert.equal(all[0].id, uid(1)); assert.equal(all.at(-1).id, uid(451));
      assert.ok(all.every(row => row.senderId === owner && row.recipientId === peer && row.conversationId === `ai-chat:${peer}` && row.read));
    });
    await test('Actual client validates and pages actual PostgreSQL JSON, including microsecond cursors', async () => {
      const f = fixture({ user: owner, rpcResponse: async (name, args) => {
        assert.equal(name, 'beta_synthetic_profile_message_page');
        return { data: await call({ peer: args.profile_id_value, limit: args.result_limit,
          time: args.before_created_at_value, before: args.before_message_id_value, id: args.message_id_value }), error: null };
      } });
      const api = messagePagesFixture(f.fetchLiveMessages, f.fetchLiveSyntheticMessagePage);
      const pages = []; let before;
      do {
        const page = await api.fetchMessageHistoryPage(owner, peer, true, true, before);
        pages.push(page); before = page.nextCursor;
      } while (before);
      assert.deepEqual(pages.map(page => page.messages.length), [200,200,51]);
      assert.equal(api.flattenMessagePages({ pages }).length, 451);
      assert.equal((await f.fetchLiveConversationMessages(`ai-chat:${peer}`, owner, uid(1)))[0].id, uid(1));
    });
    await test('Exact lookup finds a message older than the newest 200', async () => {
      const page = await call({ id: uid(1) }); assert.equal(page.messages[0].text, 'Message 1'); assert.equal(page.hasMore, false);
    });
    for (const id of [uid(700), uid(701), uid(702), uid(999)]) await test(`Exact lookup never exposes foreign, hidden, deleted, missing row ${id}`, async () => {
      assert.deepEqual(await call({ id }), { messages: [], hasMore: false });
    });
    await test('A different account only receives its own message', async () => {
      const page = await call({}, other); assert.deepEqual(page.messages.map(row => row.id), [uid(700)]);
    });
    for (const args of [{ time: '2026-09-25T10:00:00Z' }, { before: uid(20) }, { before: uid(20), time: 'infinity' },
      { before: uid(20), time: '2026-09-25T10:00:00Z', id: uid(1) }]) await test(`Invalid cursor pair rejected: ${JSON.stringify(args)}`, async () => {
      await assert.rejects(call(args), /Invalid message history cursor/);
    });
    for (const target of [hidden, uid(999), null]) await test(`Unavailable profile rejected: ${target}`, async () => {
      await assert.rejects(call({ peer: target }), /Conversation is not available/);
    });
    await test('Missing auth identity is rejected', async () => assert.rejects(call({}, null), /Authentication required/));
    await test('Anonymous role cannot execute the reader even with a fabricated identity', async () => assert.rejects(call({}, owner, 'anon'), /permission denied/));
    await test('Authenticated clients still cannot read the raw table', async () => {
      await db.exec('set role authenticated');
      try { await assert.rejects(db.query('select * from beta_synthetic_profile_messages'), /permission denied/); }
      finally { await db.exec('reset role'); }
    });
    await test('Inactive real profile is rejected', async () => {
      await db.query('update profiles set active=false where user_id=$1', [owner]);
      try { await assert.rejects(call(), /requires an active real profile/); }
      finally { await db.query('update profiles set active=true where user_id=$1', [owner]); }
    });
    await test('Pool disabled or incomplete photo identity is rejected by the real visibility helper', async () => {
      await db.exec('update beta_synthetic_pool_settings set enabled=false');
      try { await assert.rejects(call(), /Conversation is not available/); }
      finally { await db.exec('update beta_synthetic_pool_settings set enabled=true'); }
      await db.exec('update synthetic_photo_pool set deleted_at=now() where image_slot=3');
      try { await assert.rejects(call(), /Conversation is not available/); }
      finally { await db.exec('update synthetic_photo_pool set deleted_at=null'); }
    });
    for (const [limit, expected] of [[null,200], [5000,200], [0,1], [-1,1], [17,17]]) await test(`Server clamps requested page size ${limit}`, async () => {
      const page = await call({ limit }); assert.equal(page.messages.length, expected); assert.equal(page.hasMore, true);
    });
    await test('Exact limit and the last page have truthful hasMore', async () => {
      assert.equal((await call({ time: '2026-09-25T10:00:00.123456Z', before: uid(201) })).hasMore, false);
      assert.deepEqual(await call({ time: '2026-09-25T10:00:00.123456Z', before: uid(1) }), { messages: [], hasMore: false });
    });
    await test('Microseconds order before UUID ties and text metadata roundtrips', async () => {
      await db.query(`insert into beta_synthetic_profile_messages(id, profile_id, sender_id, body, created_at, shared_entity_meta)
        values ($1,$2,$3,'Microseconds','2026-09-25T10:00:00.123457Z','Oslo, Norway')`, [uid(600),peer,owner]);
      const page = await call(); assert.equal(page.messages.at(-1).id, uid(600));
      assert.equal(page.messages.at(-1).sharedEntityMeta, 'Oslo, Norway');
    });
    await test('Reader is stable, security-definer, fixed-search-path and indexed', async () => {
      const meta = (await db.query("select prosecdef, provolatile, proconfig from pg_proc where oid='public.beta_synthetic_profile_message_page(uuid,integer,timestamptz,uuid,uuid)'::regprocedure")).rows[0];
      assert.equal(meta.prosecdef, true); assert.equal(meta.provolatile, 's'); assert.deepEqual(meta.proconfig, ['search_path=public']);
      const index = (await db.query("select indexdef from pg_indexes where indexname='beta_synthetic_profile_messages_history_idx'")).rows[0].indexdef;
      assert.match(index, /created_at DESC, id DESC/); assert.match(index, /deleted_at IS NULL/);
    });
  } finally { await db.close(); }
  console.log(JSON.stringify({ checks: results.length, passed: results.filter(r => r.status === 'PASS').length, failures: results.filter(r => r.status === 'FAIL'), scope: 'In-memory PostgreSQL, fixture auth/active-profile dependency, real migration/table/visibility SQL; no live connection.' }, null, 2));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
