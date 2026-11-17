const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { loadDetector, resources, examples } = require('./member-translation-source-check.cjs');

const root = path.resolve(__dirname, '..');
const base = 'supabase/candidates/b01-member-translation/';
const contract = loadSource(`${base}pilotContract.ts`);
const fields = loadSource(`${base}contentFields.ts`);
const transport = loadSource(`${base}pilotTransport.ts`, {
  imports: { './pilotContract.ts': contract }, globals: { AbortController, TextDecoder, setTimeout, clearTimeout },
});
const boundary = loadSource(`${base}memberBoundary.ts`, {
  imports: { './pilotContract.ts': contract, './pilotTransport.ts': transport, './contentFields.ts': fields },
});
const adapter = loadSource(`${base}supabaseAccess.ts`, {
  imports: { './pilotContract.ts': contract, './memberBoundary.ts': boundary, './contentFields.ts': fields },
  globals: { URL, URLSearchParams, AbortController, TextEncoder, TextDecoder, crypto: crypto.webcrypto, setTimeout, clearTimeout },
});
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [a, b, outsider, post, comment, message, event, service, provider, conversation, match, offering] =
  [1, 2, 3, 11, 12, 13, 14, 15, 16, 17, 18, 19].map(uid);
const anonKey = 'synthetic-public-key-not-a-credential';
const serviceKey = 'synthetic-service-key-not-a-credential';
const tokenA = 'synthetic-member-a.fake.signature', tokenB = 'synthetic-member-b.fake.signature';
const origin = 'https://abcdefghijklmnopqrst.supabase.co';
const output = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
const plain = (value) => JSON.parse(JSON.stringify(value));
const results = [], fragments = [];

function definition(file, type, name) {
  const text = read(`supabase/migrations/${file}.sql`);
  const expression = type === 'function'
    ? new RegExp(`create or replace function public\\.${name}\\(`, 'i')
    : new RegExp(`create policy "?${name}"? on public\\.`, 'i');
  const start = text.search(expression);
  assert.ok(start >= 0, `Missing ${name}`);
  const terminator = type === 'function' ? (text.slice(start).match(/\bas\s+(\$\w*\$)/i)?.[1] ?? '$$') + ';' : ';';
  const end = text.indexOf(terminator, start);
  assert.ok(end >= start);
  const value = text.slice(start, end + terminator.length);
  fragments.push({ source: `supabase/migrations/${file}.sql`, name, sha256: hash(value) });
  return value;
}

async function main() {
  const db = new PGlite();
  let server, closed = false, localPort, calls = [], sent = 0, localRequests = 0, localSource;
  let fault, afterDebit, afterProvider, authOverride;
  const asRole = async (role, actor, run) => {
    assert.ok(['authenticated', 'service_role'].includes(role));
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [actor || '', JSON.stringify({ role, sub: actor || null })]);
    await db.exec(`set role ${role}`);
    try { return await run(); } finally { await db.exec('reset role'); }
  };
  const grant = () => asRole('authenticated', a, () => db.query("select public.set_member_translation_consent('synthetic-v1',true)"));
  const revoke = () => asRole('authenticated', a, () => db.query("select public.set_member_translation_consent('synthetic-v1',false)"));
  const spending = async () => (await db.query('select coalesce(sum(attempts),0)::int n from translation_private.app_daily_usage')).rows[0].n;
  try {
    localSource = await loadDetector().createLocalTranslationSource(resources());
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; grant usage on schema auth to authenticated,service_role;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create table public.profiles(user_id uuid primary key,status text not null,birthday date,bio text,about text,
        deleted_at timestamptz,suspended_at timestamptz,is_synthetic_user boolean default false,
        is_internal_test_account boolean default false,profile_completed_at timestamptz default now(),completion_score int default 100,
        public_ready boolean default true,email text default 'private@example.invalid',display_name text default 'Synthetic member');
      create table public.legal_policy_versions(id uuid primary key,status text,required boolean,locale text);
      create table public.user_legal_consents(user_id uuid,policy_id uuid,revoked_at timestamptz);
      create table public.blocks(blocker_id uuid,blocked_id uuid,deleted_at timestamptz);
      create table public.posts(id uuid primary key,author_id uuid,body text,status text,visibility text,deleted_at timestamptz);
      create table public.post_comments(id uuid primary key,post_id uuid,author_id uuid,body text,status text,deleted_at timestamptz);
      create table public.matches(id uuid primary key,user_a_id uuid,user_b_id uuid,unmatched_at timestamptz);
      create table public.conversations(id uuid primary key,match_id uuid,deleted_at timestamptz);
      create table public.conversation_members(conversation_id uuid,user_id uuid);
      create table public.messages(id uuid primary key,conversation_id uuid,sender_id uuid,body text,deleted_at timestamptz);
      create table public.events(id uuid primary key,organizer_id uuid,title text,description text,status text,visibility text,deleted_at timestamptz);
      create table public.service_providers(id uuid primary key,owner_id uuid,status text,deleted_at timestamptz,bio text,
        display_name text default 'Public provider',business_name text default 'Original business');
      create table public.service_listings(provider_id uuid,status text);
      create table public.services(id uuid primary key,provider_id uuid,title text,description text,status text,deleted_at timestamptz,duration_label text default 'One hour including preparation');
      create table public.service_offerings(id uuid primary key,provider_id uuid,service_id uuid,name text,status text,deleted_at timestamptz,duration_label text default 'Two hours including preparation');
      create table public.service_reviews(id uuid primary key,service_id uuid,reviewer_id uuid,body text,status text,deleted_at timestamptz);
      create table public.stories(id uuid primary key,author_id uuid,caption text,status text,deleted_at timestamptz,expires_at timestamptz);
      create table public.beta_synthetic_activity_settings(singleton boolean,enabled boolean,disclosure text,max_items_per_surface int);
      create table public.beta_synthetic_pool_settings(singleton boolean,enabled boolean);
      create table public.beta_synthetic_profile_interactions(profile_id uuid,user_id uuid,interaction_type text,updated_at timestamptz default now());
      create table public.beta_synthetic_profiles(id uuid primary key,display_name text,photo_identity_key text,gender text,city text,country text,status text);
      create table public.synthetic_photo_pool(identity_key text,presentation_gender text,image_slot int,status text,deleted_at timestamptz,external_url text);
      create table public.beta_synthetic_activities(id uuid primary key,actor_profile_id uuid,activity_type text,parent_activity_id uuid,payload jsonb,
        status text,visible_to_users boolean,occurred_at timestamptz);
      create table public.beta_synthetic_activity_interactions(activity_id uuid,user_id uuid,interaction_type text,reaction text);
      create table public.beta_synthetic_post_comments(id uuid primary key,post_activity_id uuid,author_id uuid,body text,status text,created_at timestamptz,deleted_at timestamptz);
      alter table public.beta_synthetic_post_comments enable row level security;
      create table public.beta_synthetic_service_reviews(id uuid primary key,service_activity_id uuid,reviewer_id uuid,body text,status text,created_at timestamptz,deleted_at timestamptz);
      alter table public.beta_synthetic_service_reviews enable row level security;
      create table public.questions(id uuid primary key,author_id uuid,title text,body text,is_anonymous boolean,status text,visibility text,created_at timestamptz,deleted_at timestamptz);
      create table public.answers(id uuid primary key,author_id uuid,question_id uuid,body text,status text,created_at timestamptz,deleted_at timestamptz);
      create table public.beta_synthetic_question_answers(id uuid primary key,question_activity_id uuid,author_id uuid,body text,status text,created_at timestamptz,deleted_at timestamptz);
      alter table public.questions enable row level security;
      alter table public.answers enable row level security;
      alter table public.beta_synthetic_question_answers enable row level security;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      -- Profile-completion/media policy is an explicit fixture, not a new product implementation.
      create function public.is_public_dating_profile(target_user_id uuid) returns boolean
        language sql stable security definer set search_path=pg_catalog as $$
        select exists(select 1 from public.profiles where user_id=target_user_id and status='active' and deleted_at is null and public_ready) $$;
    `);
    for (const [file, name] of [
      ['202608020001_versioned_legal_consents', 'has_current_legal_consents'],
      ['202606260001_initial_platform', 'has_block_between'],
      ['202606270004_separate_profile_completion_from_public_visibility', 'is_active_profile'],
      ['202608010001_security_boundary_hardening', 'can_view_public_profile'],
      ['202608150004_internal_test_account_integrity', 'is_real_active_profile'],
      ['202606270008_message_request_boundary', 'is_conversation_member'],
      ['202610160001_unmatched_conversation_access', 'can_access_conversation'],
      ['202607300001_service_visibility_and_synthetic_readiness_fix', 'is_current_service_provider_owner'],
      ['202607300001_service_visibility_and_synthetic_readiness_fix', 'is_public_service_provider'],
      ['202607300001_service_visibility_and_synthetic_readiness_fix', 'is_public_service'],
      ['202608290005_real_interactions_on_disclosed_ai_content', 'is_visible_beta_synthetic_activity'],
      ['202608290005_real_interactions_on_disclosed_ai_content', 'is_visible_beta_synthetic_profile'],
      ['202609290016_ai_personal_safety_restoration', 'beta_synthetic_user_profile_ids'],
      ['202609290015_ai_child_read_parent_guards', 'beta_synthetic_public_activities'],
      ['202609290015_ai_child_read_parent_guards', 'beta_synthetic_activity_engagement'],
    ]) await db.exec(definition(file, 'function', name));
    for (const table of ['profiles', 'posts', 'post_comments', 'messages', 'events', 'services', 'service_providers', 'service_offerings', 'service_reviews', 'stories']) {
      await db.exec(`alter table public.${table} enable row level security`);
      if (table !== 'profiles') await db.exec(`grant select on public.${table} to authenticated`);
    }
    await db.exec('grant select(user_id,bio,about,status,deleted_at,display_name) on public.profiles to authenticated');
    for (const [file, names] of [
      ['202608010001_security_boundary_hardening', ['profiles_select_visible']],
      ['202606260001_initial_platform', ['posts_select_visible', 'posts_manage_own', 'comments_manage_own', 'stories_manage_own']],
      ['202606270007_block_hard_enforcement', ['comments_select_visible', 'stories_select_visible']],
      ['202606270008_message_request_boundary', ['messages_select_member']],
      ['202607100035_public_content_launch_ready_read_policies', ['events_read_visible']],
      ['202607300001_service_visibility_and_synthetic_readiness_fix', ['services_read_visible', 'service_providers_read_visible', 'service_offerings_read_visible', 'service_reviews_read_visible']],
      ['202609290008_content_audience_read_guards', ['posts_audience_read_guard', 'events_audience_read_guard']],
      ['202609290014_child_content_read_guards', ['comments_parent_read_guard']],
    ]) for (const name of names) await db.exec(definition(file, 'policy', name));
    await db.exec(read(`${base}persistence.sql`));
    await db.exec(read(`${base}memberCommentSource.sql`));
    await db.exec(read(`${base}memberReviewSource.sql`));
    await db.exec(read(`${base}questionSources.sql`));

    const reset = async () => {
      fault = afterDebit = afterProvider = authOverride = undefined; calls = []; sent = 0;
      await db.exec(`truncate translation_private.consents,translation_private.consent_events,
        translation_private.member_daily_usage,translation_private.app_daily_usage;
        truncate public.profiles cascade;
        truncate public.legal_policy_versions,public.user_legal_consents,public.blocks,public.posts,public.post_comments,
          public.matches,public.conversations,public.conversation_members,public.messages,public.events,
          public.service_providers,public.service_listings,public.services,public.service_offerings,public.service_reviews,public.stories,
          public.beta_synthetic_activity_settings,public.beta_synthetic_profiles,public.synthetic_photo_pool,public.beta_synthetic_activities,public.beta_synthetic_activity_interactions,public.beta_synthetic_post_comments,
          public.beta_synthetic_pool_settings,public.beta_synthetic_profile_interactions,public.beta_synthetic_service_reviews,
          public.questions,public.answers,public.beta_synthetic_question_answers;
        update translation_private.policy set enabled=true,version='synthetic-v1',member_processing_approved=true,
          language_quality_approved=true,member_daily_limit=2,app_daily_limit=3;`);
      for (const member of [a, b, outsider]) await db.query("insert into public.profiles(user_id,status,birthday,bio,about) values($1,'active','1995-01-01','Hello','Good morning')", [member]);
      await db.query("insert into public.legal_policy_versions values($1,'current',true,'en')", [uid(40)]);
      for (const member of [a, b, outsider]) await db.query('insert into public.user_legal_consents(user_id,policy_id) values($1,$2)', [member, uid(40)]);
      await db.query("insert into public.posts values($1,$2,'Hello','approved','public',null)", [post, b]);
      await db.query("insert into public.post_comments values($1,$2,$3,'Hello','approved',null)", [comment, post, b]);
      await db.query('insert into public.matches values($1,$2,$3,null)', [match, a, b]);
      await db.query('insert into public.conversations values($1,$2,null)', [conversation, match]);
      await db.query('insert into public.conversation_members values($1,$2),($1,$3)', [conversation, a, b]);
      await db.query("insert into public.messages values($1,$2,$3,'Hello',null)", [message, conversation, b]);
      await db.query("insert into public.events values($1,$2,'Hello','Good morning','approved','public',null)", [event, b]);
      await db.query("insert into public.service_providers values($1,$2,'approved',null,'Provider biography')", [provider, b]);
      await db.query("insert into public.service_listings values($1,'active')", [provider]);
      await db.query("insert into public.services values($1,$2,'Hello','Good morning','approved',null)", [service, provider]);
      await db.query("insert into public.service_offerings values($1,$2,$3,'Offering name','approved',null)", [offering, provider, service]);
      await db.query("insert into public.service_reviews values($1,$2,$3,'The service was thoughtful and welcoming','approved',null)", [uid(20), service, outsider]);
      await db.query("insert into public.stories values($1,$2,'A welcoming story caption','approved',null,now()+interval '1 hour')", [uid(21), b]);
      await db.exec("insert into public.beta_synthetic_activity_settings values(true,true,'Disclosed AI test fixture',100)");
      await db.query("insert into public.beta_synthetic_profiles values($1,'Synthetic person',null,'female','City','Country','available')", [uid(23)]);
      await db.query(`insert into public.beta_synthetic_activities values($1,$2,'story',null,'{"caption":"Synthetic story caption"}',
        'available',true,now())`, [uid(22), uid(23)]);
      await db.query(`insert into public.beta_synthetic_activities values($1,$2,'post',null,'{"caption":"Synthetic post caption #Newroz"}',
        'available',true,now()),($3,$2,'post_comment',$1,'{"body":"Synthetic comment body"}','available',true,now()),
        ($4,$2,'post',null,'{"caption":"Second synthetic post"}','available',true,now())`, [uid(25), uid(23), uid(26), uid(27)]);
      await db.query(`insert into public.beta_synthetic_activities values($1,$2,'event',null,
        '{"title":"Synthetic event title","description":"Synthetic event description","city":"Original city","price":"EUR 25"}',
        'available',true,now())`, [uid(30), uid(23)]);
      await db.query(`insert into public.beta_synthetic_activities values($1,$2,'service',null,
        '{"businessName":"Original business","bio":"Exact AI service biography","servicesOffered":[{"name":"Exact offering name","duration":"Two hours including setup","price":"EUR 50"},{"name":"Second offering","duration":"One afternoon","price":"EUR 80"}]}',
        'available',true,now()),($3,$2,'service_review',$1,'{"body":"Exact AI service review","rating":4}','available',true,now())`, [uid(36),uid(23),uid(37)]);
      await db.query("insert into public.beta_synthetic_service_reviews values($1,$2,$3,'Exact real member review on an AI service','approved',now(),null)", [uid(38),uid(36),b]);
      await db.query(`insert into public.questions values($1,$2,'Exact question title','Exact question body',false,'approved','public',now(),null),
        ($3,$2,'Anonymous question title','Anonymous question body',true,'approved','public',now(),null)`, [uid(60),b,uid(62)]);
      await db.query(`insert into public.answers values($1,$2,$3,'Exact ordinary answer','approved',now(),null),
        ($4,$2,$5,'Answer on anonymous question','approved',now(),null)`, [uid(61),outsider,uid(60),uid(63),uid(62)]);
      await db.query(`insert into public.beta_synthetic_activities values($1,$2,'question',null,'{"title":"Exact AI question title","body":"Exact AI question body"}',
        'available',true,now()),($3,$2,'answer',$1,'{"body":"Exact AI answer"}','available',true,now())`, [uid(64),uid(23),uid(65)]);
      await db.query("insert into public.beta_synthetic_question_answers values($1,$2,$3,'Exact member answer on an AI question','approved',now(),null)", [uid(66),uid(64),b]);
      await grant();
      await db.query("insert into public.beta_synthetic_post_comments values($1,$2,$3,'A real member comment on an AI post','approved',now(),null)", [uid(29), uid(25), b]);
    };
    const allowed = {
      posts: 'id,body,deleted_at,status,author_id', post_comments: 'id,body,deleted_at,status,author_id', messages: 'id,body,deleted_at,sender_id',
      profiles: ['user_id,bio,deleted_at,status,display_name', 'user_id,about,deleted_at,status,display_name', 'user_id,display_name,status,deleted_at'],
      events: ['id,title,deleted_at,status,organizer_id', 'id,description,deleted_at,status,organizer_id'],
      services: ['id,title,deleted_at,status,provider_id', 'id,description,deleted_at,status,provider_id', 'id,duration_label,deleted_at,status,provider_id', 'id,provider_id,status,deleted_at'],
      service_providers: ['id,owner_id,status,deleted_at,display_name,business_name', 'id,bio,deleted_at,status,owner_id,display_name,business_name'],
      service_offerings: ['id,name,deleted_at,status,provider_id,service_id', 'id,duration_label,deleted_at,status,provider_id,service_id'],
      service_reviews: 'id,body,deleted_at,status,service_id,reviewer_id',
      stories: 'id,caption,deleted_at,status,author_id,expires_at',
    };
    const route = async (pathname, search, headers, body, method) => {
      calls.push({ pathname, search, headers, body, method });
      if (fault) { const response = await fault({ pathname, search, headers, body, method }); if (response) return response; }
      const authorization = headers.get('authorization'), apiKey = headers.get('apikey');
      if (pathname === '/rest/v1/rpc/debit_member_translation_budget') {
        assert.equal(method, 'POST'); assert.equal(apiKey, serviceKey); assert.equal(authorization, `Bearer ${serviceKey}`);
        const result = await asRole('service_role', null, () => db.query('select public.debit_member_translation_budget($1,$2) value', [body.member_id_value, body.policy_version_value]));
        if (afterDebit) await afterDebit();
        return output(result.rows[0].value);
      }
      assert.equal(apiKey, anonKey); assert.notEqual(authorization, `Bearer ${serviceKey}`);
      const actor = authorization === `Bearer ${tokenA}` ? a : authorization === `Bearer ${tokenB}` ? b : null;
      if (!actor) return output({ error: 'invalid session' }, 401);
      if (pathname === '/auth/v1/user') {
        assert.equal(method, 'GET'); return output(authOverride ? authOverride(actor) : { id: actor, role: 'authenticated', is_anonymous: false });
      }
      return asRole('authenticated', actor, async () => {
        if (pathname === '/rest/v1/rpc/member_translation_status') {
          assert.equal(method, 'POST'); assert.deepEqual(body, {});
          return output((await db.query('select public.member_translation_status() value')).rows[0].value);
        }
        if (pathname === '/rest/v1/rpc/member_translation_ai_post_comment') {
          assert.equal(method, 'POST'); assert.deepEqual(Object.keys(body), ['comment_id_value']);
          return output((await db.query('select * from public.member_translation_ai_post_comment($1)', [body.comment_id_value])).rows);
        }
        if (pathname === '/rest/v1/rpc/member_translation_ai_service_review') {
          assert.equal(method, 'POST'); assert.deepEqual(Object.keys(body), ['review_id_value']);
          return output((await db.query('select * from public.member_translation_ai_service_review($1)', [body.review_id_value])).rows);
        }
        for (const name of ['member_translation_question','member_translation_answer','member_translation_ai_question_answer']) if (pathname === '/rest/v1/rpc/' + name) {
          const arg = name === 'member_translation_question' ? 'question_id_value' : 'answer_id_value';
          assert.equal(method, 'POST'); assert.deepEqual(Object.keys(body), [arg]);
          return output((await db.query(`select * from public.${name}($1)`, [body[arg]])).rows);
        }
        if (pathname === '/rest/v1/rpc/can_view_public_profile') {
          assert.deepEqual(Object.keys(body), ['target_user_id']);
          return output((await db.query('select public.can_view_public_profile($1) value', [body.target_user_id])).rows[0].value);
        }
        if (pathname === '/rest/v1/rpc/is_real_active_profile') {
          assert.deepEqual(Object.keys(body), ['profile_user_id']);
          return output((await db.query('select public.is_real_active_profile($1) value', [body.profile_user_id])).rows[0].value);
        }
        if (pathname === '/rest/v1/rpc/is_public_service_provider') {
          assert.deepEqual(Object.keys(body), ['target_provider_id']);
          return output((await db.query('select public.is_public_service_provider($1) value', [body.target_provider_id])).rows[0].value);
        }
        if (pathname === '/rest/v1/rpc/beta_synthetic_user_profile_ids') {
          assert.equal(method,'POST');assert.deepEqual(Object.keys(body),['interaction_type_value']);
          assert.ok(['hide','block'].includes(body.interaction_type_value));
          return output((await db.query('select * from public.beta_synthetic_user_profile_ids($1)',[body.interaction_type_value])).rows);
        }
        if (pathname === '/rest/v1/rpc/beta_synthetic_public_activities') {
          assert.equal(method, 'POST');
          assert.ok(['story', 'post', 'post_comment', 'event', 'service', 'service_review', 'question', 'answer'].includes(body.activity_type_value));
          assert.deepEqual(Object.keys(body).sort(), ['activity_id_value', 'activity_type_value', 'parent_activity_id_value', 'result_limit']);
          assert.match(body.activity_id_value, /^[a-f0-9-]{36}$/); assert.equal(body.parent_activity_id_value, null); assert.equal(body.result_limit, 1);
          return output((await db.query('select * from public.beta_synthetic_public_activities($1,$2,$3,$4)',
            [body.activity_type_value, body.parent_activity_id_value, body.activity_id_value, body.result_limit])).rows);
        }
        if (pathname === '/rest/v1/rpc/beta_synthetic_activity_engagement') {
          assert.equal(method, 'POST'); assert.deepEqual(Object.keys(body), ['activity_ids']);
          assert.ok(body.activity_ids.length >= 1 && body.activity_ids.length <= 2);
          return output((await db.query('select * from public.beta_synthetic_activity_engagement($1)', [body.activity_ids])).rows);
        }
        const table = pathname.replace('/rest/v1/', '');
        assert.ok(Object.hasOwn(allowed, table)); assert.equal(method, 'GET');
        const params = new URLSearchParams(search), idColumn = table === 'profiles' ? 'user_id' : 'id';
        const select = params.get('select');
        assert.ok([allowed[table]].flat().includes(select)); assert.equal(params.get('deleted_at'), 'is.null');
        if (table === 'profiles' && select === 'user_id,display_name,status,deleted_at') {
          const filter = params.get('user_id');
          assert.match(filter, /^in\.\([a-f0-9,-]+\)$/);
          const ids = filter.slice(4, -1).split(',');
          assert.ok(ids.length >= 1 && ids.length <= 4);
          assert.equal(new Set(ids).size, ids.length);
          for (const id of ids) assert.match(id, /^[a-f0-9-]{36}$/);
          assert.equal(params.get('limit'), String(ids.length + 1));
          assert.equal(params.get('status'), 'eq.active'); assert.equal([...params].length, 5);
          return output((await db.query(`select ${select} from public.profiles where user_id=any($1::uuid[])
            and status='active' and deleted_at is null`, [ids])).rows);
        }
        assert.equal(params.get('limit'), '2');
        const statusFilter = table === 'messages' ? null : table === 'profiles' ? 'active' : 'approved';
        assert.equal(params.get('status'), statusFilter ? `eq.${statusFilter}` : null);
        assert.equal([...params].length, table === 'stories' ? 6 : statusFilter ? 5 : 4);
        if (table === 'stories') assert.ok(Number.isFinite(Date.parse(params.get('expires_at').replace(/^gt\./, ''))));
        const id = params.get(idColumn)?.replace(/^eq\./, ''); assert.ok(id && /^[a-f0-9-]{36}$/.test(id));
        const rows = await db.query(`select ${select} from public.${table} where ${idColumn}=$1 and deleted_at is null${statusFilter ? ' and status=$2' : ''}${table === 'stories' ? ' and expires_at>now()' : ''} limit 2`, statusFilter ? [id, statusFilter] : [id]);
        return output(rows.rows);
      });
    };
    server = http.createServer(async (req, res) => {
      localRequests++;
      try {
        const chunks = []; for await (const chunk of req) chunks.push(chunk);
        const text = Buffer.concat(chunks).toString('utf8'), url = new URL(req.url, 'http://127.0.0.1');
        const headers = new Headers(); for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
        const response = await route(url.pathname, url.search, headers, text ? JSON.parse(text) : undefined, req.method);
        res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) { res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(error.message) })); }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve)); localPort = server.address().port;
    const setup = () => {
      const options = { url: origin, anonKey, serviceRoleKey: serviceKey, authorization: `Bearer ${tokenA}`,
        resolveLocalSource: () => ({ source: 'en', preserve: [] }),
        async fetch(url, init) {
          assert.equal(new URL(url).origin, origin); assert.equal(init.redirect, 'error'); assert.equal(init.cache, 'no-store'); assert.equal(init.credentials, 'omit');
          assert.ok(init.signal);
          return fetch(`http://127.0.0.1:${localPort}${new URL(url).pathname}${new URL(url).search}`, init);
        } };
      const providerOptions = { accountId: 'a'.repeat(32), apiToken: 'synthetic-not-a-key', async fetch(_url, init) {
        sent++; assert.ok(await spending() > 0); assert.ok(!init.headers.Authorization?.includes(serviceKey));
        for (const secret of [serviceKey, anonKey, tokenA, tokenB, 'private@example.invalid']) assert.ok(!JSON.stringify(init).includes(secret));
        if (afterProvider) await afterProvider();
        return output({ success: true, result: { choices: [{ finish_reason: 'stop', message: {
          role: 'assistant', content: JSON.stringify({ translation: 'Hei' }),
        } }] } });
      } };
      const run = async (kind = 'post', id = post, extra = {}) => plain(await adapter.runSupabaseMemberTranslation({ kind, id,
        field: ['profile', 'service-provider'].includes(kind) ? 'bio' : kind === 'service-offering' ? 'name'
          : ['event', 'service'].includes(kind) ? 'title' : 'body', target: 'nb', ...extra }, options, providerOptions));
      return { options, providerOptions, run };
    };
    const test = async (name, fn) => {
      try { await reset(); await fn(); results.push({ name, status: 'PASS' }); }
      catch (error) { results.push({ name, status: 'FAIL', detail: String(error.stack || error) }); }
    };

    await test('All eight fixed projections use the member JWT and actual PostgreSQL RLS; only quota debit uses the service key', async () => {
      for (const [kind, id] of [['post', post], ['comment', comment], ['message', message], ['profile', b], ['event', event], ['service', service], ['service-provider', provider], ['service-offering', offering]]) {
        await reset(); const result = await setup().run(kind, id);
        assert.equal(result.status, 'review-required'); assert.equal(result.semanticAcceptance, false);
        assert.equal(sent, 1); assert.equal(await spending(), 1);
        assert.equal(calls.filter((c) => c.pathname === '/auth/v1/user').length, 3);
        assert.equal(calls.filter((c) => c.pathname.endsWith('/debit_member_translation_budget')).length, 1);
      }
    });
    await test('Private or deleted posts and comments whose parent is private/deleted are not translated', async () => {
      for (const change of ["visibility='private'", 'deleted_at=now()', "status='rejected'"]) {
        await reset(); await db.query(`update public.posts set ${change} where id=$1`, [post]);
        for (const [kind, id] of [['post', post], ['comment', comment]]) assert.equal((await setup().run(kind, id)).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('A block in either direction denies post/comment/profile/event/service/message translation', async () => {
      for (const pair of [[a, b], [b, a]]) {
        await reset(); await db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', pair);
        for (const [kind, id] of [['post', post], ['comment', comment], ['profile', b], ['event', event], ['service', service], ['message', message], ['service-provider', provider], ['service-offering', offering]]) {
          assert.equal((await setup().run(kind, id)).reason, 'content-unavailable', kind);
        }
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('An ended match, deleted conversation or missing membership denies message translation', async () => {
      for (const change of ['update public.matches set unmatched_at=now()', 'update public.conversations set deleted_at=now()', `delete from public.conversation_members where user_id='${a}'`]) {
        await reset(); await db.exec(change);
        assert.equal((await setup().run('message', message)).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
    });
    await test('Profile incompleteness and inactive service listings remain subject to the existing read rules', async () => {
      await db.query('update public.profiles set public_ready=false where user_id=$1', [b]);
      assert.equal((await setup().run('profile', b)).reason, 'content-unavailable');
      await db.exec("update public.service_listings set status='expired'");
      assert.equal((await setup().run('service', service)).reason, 'content-unavailable'); assert.equal(sent, 0);
    });
    await test('The member cannot select private profile fields and the adapter never requests them', async () => {
      await asRole('authenticated', a, () => assert.rejects(db.query('select email from public.profiles'), /permission denied/i));
      const result = await setup().run('profile', b); assert.equal(result.status, 'review-required');
      assert.ok(calls.every((c) => !/email|birthday|\*/.test(c.search)));
    });
    await test('Unknown content identifiers return the same unavailable result without spending or simulated sending', async () => {
      assert.equal((await setup().run('post', uid(999))).reason, 'content-unavailable'); assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Invalid references and extra body credentials cannot reach Auth or SQL', async () => {
      const h = setup();
      for (const [kind, id, extra] of [['__proto__', post, {}], ['post', '../users', {}], ['post', post, { memberId: b }], ['post', post, { authorization: `Bearer ${tokenB}` }], ['post', post, { source: 'en' }]]) {
        assert.equal((await h.run(kind, id, extra)).reason, 'invalid-request');
      }
      assert.equal(calls.length, 0); assert.equal(sent, 0);
    });
    await test('Bad hosts, credentials, timeouts and source resolvers fail before network access', async () => {
      for (const override of [{ url: 'http://localhost/' }, { url: `${origin}/other` }, { url: `${origin}?key=x` },
        { url: 'https://abcdefghijklmnopqrst.supabase.co.attacker.invalid' }, { anonKey: serviceKey }, { serviceRoleKey: '' },
        { requestTimeoutMs: 999 }, { totalTimeoutMs: 60001 }, { resolveLocalSource: null }]) {
        const h = setup(); Object.assign(h.options, override);
        assert.equal((await h.run()).reason, 'invalid-configuration');
      }
      for (const authorization of ['', `Bearer ${serviceKey}`, 'Basic example', 'Bearer one.two.three\r\nX:1']) {
        const h = setup(); h.options.authorization = authorization; assert.equal((await h.run()).reason, 'unauthorized');
      }
      assert.equal(calls.length, 0);
    });
    await test('Auth verifies the token remotely; expired/invalid sessions do not reach persistence or content', async () => {
      const h = setup(); h.options.authorization = 'Bearer invalid.fake.signature';
      assert.equal((await h.run()).status, 'rejected'); assert.equal(calls.length, 1); assert.equal(calls[0].pathname, '/auth/v1/user'); assert.equal(sent, 0);
    });
    await test('Anonymous or malformed Auth identities and identities inconsistent with SQL are rejected', async () => {
      for (const user of [{ id: a, role: 'authenticated', is_anonymous: true }, { id: a, role: 'service_role' }, { id: 'bad', role: 'authenticated' }, { id: b, role: 'authenticated' }]) {
        await reset(); authOverride = () => user; assert.equal((await setup().run()).status, 'rejected'); assert.equal(sent, 0);
      }
    });
    await test('An identity change between verification rounds stops dispatch without replacing the pinned member', async () => {
      let n = 0; authOverride = () => ({ id: ++n === 1 ? a : b, role: 'authenticated' });
      const result = await setup().run(); assert.equal(result.reason, 'access-changed'); assert.equal(sent, 0); assert.equal(await spending(), 1);
    });
    await test('Disabled policy, revoked consent and an inactive requester cannot consume quota or reach the provider', async () => {
      for (const change of ['update translation_private.policy set enabled=false', 'revoke', `update public.profiles set status='suspended' where user_id='${a}'`]) {
        await reset(); if (change === 'revoke') await revoke(); else await db.exec(change);
        assert.equal((await setup().run()).status, 'rejected'); assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Missing, asynchronous or invalid source metadata fails closed instead of assuming English or UI language', async () => {
      for (const resolve of [() => null, () => ({ source: 'ku', preserve: [] }),
        () => ({ source: 'en', preserve: ['not in text'] }), () => Promise.resolve({ source: 'en', preserve: [] }),
        () => Promise.reject(new Error('SYNTHETIC_LOCAL_SOURCE_FAILURE'))]) {
        const h = setup(); h.options.resolveLocalSource = resolve;
        assert.equal((await h.run()).reason, 'content-unavailable');
      }
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Source metadata receives only frozen authorized text, not email, location, credentials or requester data', async () => {
      const h = setup(); h.options.resolveLocalSource = (document) => {
        assert.deepEqual(Object.keys(document).sort(), ['field', 'fields', 'id', 'kind', 'knownLiterals', 'text']);
        assert.ok(Object.isFrozen(document)); assert.ok(Object.isFrozen(document.fields));
        assert.ok(Object.isFrozen(document.knownLiterals));
        assert.deepEqual(Object.keys(document.fields), ['body']); return { source: 'en', preserve: [] };
      };
      assert.equal((await h.run()).status, 'review-required');
    });
    await test('Empty or over-limit source text is rejected rather than silently truncated', async () => {
      for (const text of ['', ' '.repeat(5), 'x'.repeat(2001)]) {
        await db.query('update public.posts set body=$1 where id=$2', [text, post]);
        assert.equal((await setup().run()).reason, 'content-unavailable');
      }
      assert.equal(sent, 0);
    });
    await test('Unexpected columns, duplicate rows, wrong IDs and invalid statuses from REST fail closed', async () => {
      for (const rows of [[{ id: post, body: 'Hello', deleted_at: null, status: 'approved', email: 'private' }],
        [{ id: uid(999), body: 'Hello', deleted_at: null, status: 'approved' }],
        [{ id: post, body: 'Hello', deleted_at: null, status: 'rejected' }],
        [{ id: post, body: 42, deleted_at: null, status: 'approved' }], [{}, {}], {}]) {
        fault = ({ pathname }) => pathname === '/rest/v1/posts' ? output(rows) : null;
        assert.equal((await setup().run()).reason, 'content-unavailable');
      }
      assert.equal(sent, 0);
    });
    await test('A third translation is rejected by the durable SQL quota, not an in-memory counter', async () => {
      assert.equal((await setup().run()).status, 'review-required'); assert.equal((await setup().run()).status, 'review-required');
      assert.equal((await setup().run()).reason, 'quota-unavailable'); assert.equal(sent, 2); assert.equal(await spending(), 2);
    });
    await test('An own-status response cannot substitute another account in either member or consent metadata', async () => {
      const state = (await asRole('authenticated', a, () => db.query('select public.member_translation_status() value'))).rows[0].value;
      for (const altered of [{ ...state, member: { ...state.member, id: b } }, { ...state, consent: { ...state.consent, memberId: b } }]) {
        fault = ({ pathname }) => pathname.endsWith('/member_translation_status') ? output(altered) : null;
        assert.equal((await setup().run()).status, 'rejected');
      }
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Only an exact boolean true from the debit RPC authorizes a provider request', async () => {
      for (const value of [false, 'true', 1, { success: true }, null]) {
        fault = ({ pathname }) => pathname.endsWith('/debit_member_translation_budget') ? output(value) : null;
        assert.equal((await setup().run()).reason, 'quota-unavailable');
      }
      assert.equal(sent, 0);
    });
    await test('A lost quota reply is not retried or refunded, and no provider request follows it', async () => {
      const h = setup(), send = h.options.fetch;
      h.options.fetch = async (url, init) => {
        const response = await send(url, init);
        if (String(url).endsWith('/debit_member_translation_budget')) throw new Error('synthetic lost reply');
        return response;
      };
      assert.equal((await h.run()).status, 'rejected'); assert.equal(await spending(), 1); assert.equal(sent, 0);
      assert.equal(calls.filter((c) => c.pathname.endsWith('/debit_member_translation_budget')).length, 1);
    });
    await test('Content edits, blocks, consent revocation or unmatch after debit prevent dispatch', async () => {
      for (const change of [() => db.query("update public.posts set body='Changed' where id=$1", [post]),
        () => db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [b, a]), revoke]) {
        await reset(); afterDebit = change; assert.equal((await setup().run()).reason, 'access-changed'); assert.equal(sent, 0); assert.equal(await spending(), 1);
      }
      await reset(); afterDebit = () => db.exec('update public.matches set unmatched_at=now()');
      assert.equal((await setup().run('message', message)).reason, 'access-changed'); assert.equal(sent, 0);
    });
    await test('Content deletion or revocation after simulated inference withholds output but does not refund', async () => {
      for (const change of [() => db.query('update public.posts set deleted_at=now() where id=$1', [post]), revoke]) {
        await reset(); afterProvider = change; const result = await setup().run();
        assert.equal(result.reason, 'access-changed'); assert.ok(!Object.hasOwn(result, 'translation'));
        assert.equal(sent, 1); assert.equal(await spending(), 1);
      }
    });
    await test('Provider and database failures never expose raw bodies, credentials or source text', async () => {
      fault = () => output({ error: `${serviceKey} private@example.invalid SOURCE_BODY` }, 500);
      const result = await setup().run(); assert.equal(result.status, 'rejected');
      assert.ok(!/synthetic-service|private@|SOURCE_BODY/.test(JSON.stringify(result))); assert.equal(sent, 0);
    });
    await test('Redirects, HTML, malformed JSON and oversized REST responses are rejected before reading content', async () => {
      for (const response of [new Response('', { status: 302, headers: { location: 'https://example.invalid/' } }),
        new Response('<html>', { headers: { 'content-type': 'text/html' } }),
        new Response('{bad', { headers: { 'content-type': 'application/json' } }),
        output('x'.repeat(65537))]) {
        const h = setup(); h.options.fetch = async () => response;
        assert.equal((await h.run()).status, 'rejected'); assert.equal(sent, 0);
      }
    });
    await test('A pre-cancelled request makes no network calls; a hanging fetch has a bounded deadline', async () => {
      const h = setup(), controller = new AbortController(); controller.abort(); h.options.signal = controller.signal;
      assert.equal((await h.run()).reason, 'cancelled'); assert.equal(calls.length, 0);
      const slow = setup(); let invoked = 0, signal;
      slow.options.requestTimeoutMs = 1000;
      slow.options.fetch = async (_url, init) => { invoked++; signal = init.signal; return new Promise(() => {}); };
      const started = Date.now(); assert.equal((await slow.run()).status, 'rejected');
      assert.ok(Date.now() - started < 2500); assert.equal(invoked, 1); assert.equal(signal.aborted, true); assert.equal(sent, 0);
    });
    await test('A hanging response body is cancelled by the request deadline', async () => {
      const h = setup(); let cancelled = false;
      h.options.requestTimeoutMs = 1000;
      h.options.fetch = async () => new Response(new ReadableStream({ pull() {}, cancel() { cancelled = true; } }), { headers: { 'content-type': 'application/json' } });
      const started = Date.now(); assert.equal((await h.run()).status, 'rejected');
      assert.ok(Date.now() - started < 2500); assert.equal(cancelled, true); assert.equal(sent, 0);
    });
    await test('A total deadline covers the provider phase without refunding an accepted debit', async () => {
      const h = setup(); h.options.totalTimeoutMs = 1000; h.options.requestTimeoutMs = 1000;
      h.providerOptions.fetch = async () => { sent++; return new Promise(() => {}); };
      const started = Date.now(); const result = await h.run();
      assert.equal(result.reason, 'cancelled'); assert.ok(Date.now() - started < 2500);
      assert.equal(sent, 1); assert.equal(await spending(), 1);
    });
    await test('Owner cancellation just after a committed debit prevents dispatch and does not refund the attempt', async () => {
      const h = setup(), controller = new AbortController(); h.options.signal = controller.signal;
      afterDebit = async () => { assert.equal(await spending(), 1); controller.abort(); };
      const result = await h.run();
      assert.equal(result.reason, 'cancelled'); assert.equal(sent, 0); assert.equal(await spending(), 1);
    });
    await test('Server options are captured before awaits; mutation cannot replace identity, host or keys during a request', async () => {
      const h = setup(), send = h.options.fetch;
      h.options.fetch = async (...args) => {
        h.options.authorization = `Bearer ${tokenB}`; h.options.url = 'https://example.invalid'; h.options.serviceRoleKey = 'mutated';
        return send(...args);
      };
      assert.equal((await h.run()).status, 'review-required');
      assert.ok(calls.filter((c) => !c.pathname.endsWith('/debit_member_translation_budget')).every((c) => c.headers.get('authorization') === `Bearer ${tokenA}`));
    });
    await test('All eleven field bindings select and send only the requested text, never concatenated sibling fields', async () => {
      for (const [kind, id, field, expected] of [
        ['post', post, 'body', 'Hello'], ['comment', comment, 'body', 'Hello'], ['message', message, 'body', 'Hello'],
        ['profile', b, 'bio', 'Hello'], ['profile', b, 'about', 'Good morning'],
        ['event', event, 'title', 'Hello'], ['event', event, 'description', 'Good morning'],
        ['service', service, 'title', 'Hello'], ['service', service, 'description', 'Good morning'],
        ['service-provider', provider, 'bio', 'Provider biography'], ['service-offering', offering, 'name', 'Offering name'],
      ]) {
        await reset(); const h = setup(); let reads = 0;
        h.options.resolveLocalSource = (document) => {
          reads++; assert.equal(document.field, field); assert.equal(document.text, expected);
          assert.deepEqual(Object.keys(document.fields), [field]); return { source: 'en', preserve: [] };
        };
        const send = h.providerOptions.fetch;
        h.providerOptions.fetch = async (...args) => {
          assert.equal(JSON.parse(JSON.parse(args[1].body).messages[1].content).text, expected);
          return send(...args);
        };
        assert.equal((await h.run(kind, id, { field })).status, 'review-required'); assert.equal(reads, 3); assert.equal(sent, 1);
      }
    });
    await test('Missing, private and arbitrary field selectors fail before Auth or database access', async () => {
      const h = setup();
      for (const field of [undefined, null, '', 'email', '*', 'body,author_id', '__proto__', 'Body']) {
        assert.equal((await h.run('post', post, { field })).reason, 'invalid-request');
      }
      assert.equal(calls.length, 0); assert.equal(await spending(), 0);
    });
    await test('An unrelated long or changed profile field is neither loaded nor allowed to pollute a selected bio', async () => {
      await db.query('update public.profiles set about=$1 where user_id=$2', ['x'.repeat(3000), b]);
      afterDebit = () => db.query('update public.profiles set about=$1 where user_id=$2', ['unrelated change', b]);
      assert.equal((await setup().run('profile', b, { field: 'bio' })).status, 'review-required');
      for (const call of calls.filter((c) => c.pathname === '/rest/v1/profiles')) assert.equal(new URLSearchParams(call.search).get('select'), 'user_id,bio,deleted_at,status,display_name');
    });
    await test('Actual local language detection runs only after consent and RLS, without caller language/text input', async () => {
      for (const [source, text] of Object.entries(examples)) {
        await reset(); await db.query('update public.posts set body=$1 where id=$2', [text, post]);
        const h = setup(), target = source === 'en' ? 'nb' : 'en'; let resolved = 0;
        h.options.resolveLocalSource = (document) => { resolved++; return localSource.resolve(document); };
        assert.equal((await h.run('post', post, { target })).status, 'review-required'); assert.equal(resolved, 3); assert.equal(sent, 1);
      }
      await reset(); await revoke(); const h = setup(); let resolved = 0;
      h.options.resolveLocalSource = (document) => { resolved++; return localSource.resolve(document); };
      assert.equal((await h.run()).reason, 'consent-required'); assert.equal(resolved, 0); assert.equal(sent, 0);
      await grant(); await db.query('insert into public.blocks values($1,$2,null)', [a, b]);
      assert.equal((await h.run()).reason, 'content-unavailable'); assert.equal(resolved, 0); assert.equal(sent, 0);
    });
    await test('Uncertain/short source and same-language targets spend no quota and make no provider request', async () => {
      const h = setup(); h.options.resolveLocalSource = localSource.resolve;
      assert.equal((await h.run()).reason, 'content-unavailable');
      await db.query('update public.posts set body=$1 where id=$2', [examples.en, post]);
      assert.equal((await h.run('post', post, { target: 'en' })).reason, 'content-unavailable');
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('A selected field language/content change after debit prevents dispatch with the real local resolver', async () => {
      await db.query('update public.posts set body=$1 where id=$2', [examples.en, post]);
      const h = setup(); h.options.resolveLocalSource = localSource.resolve;
      afterDebit = () => db.query('update public.posts set body=$1 where id=$2', [examples.ckb, post]);
      assert.equal((await h.run()).reason, 'access-changed'); assert.equal(sent, 0); assert.equal(await spending(), 1);
    });
    await test('A provider ID cannot substitute an offering/service ID or vice versa, even when readable', async () => {
      for (const [kind, id] of [['service', provider], ['service-offering', provider], ['service-provider', service], ['service-offering', service]]) {
        assert.equal((await setup().run(kind, id)).reason, 'content-unavailable');
      }
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Offering and provider field selectors exclude brands, prices and arbitrary text', async () => {
      for (const [kind, id] of [['service-provider', provider], ['service-offering', offering]]) {
        for (const field of ['business_name', 'display_name', 'price_label', 'description', '*']) {
          assert.equal((await setup().run(kind, id, { field })).reason, 'invalid-request');
        }
      }
      assert.equal(calls.length, 0); assert.equal(sent, 0);
    });
    await test('Pending/deleted provider and offering records cannot be translated through owner RLS', async () => {
      for (const [table, kind, id] of [['service_providers', 'service-provider', provider], ['service_offerings', 'service-offering', offering]]) {
        for (const change of ["status='pending'", 'deleted_at=now()']) {
          await reset(); await db.exec(`update public.${table} set ${change}`);
          const h = setup(); h.options.authorization = `Bearer ${tokenB}`;
          await asRole('authenticated', b, () => db.query("select public.set_member_translation_consent('synthetic-v1',true)"));
          assert.equal((await h.run(kind, id)).reason, 'content-unavailable'); assert.equal(sent, 0); assert.equal(await spending(), 0);
        }
      }
    });
    await test('An expired listing is denied even to its owner for bio, offering and service text', async () => {
      await db.exec("update public.service_listings set status='expired'");
      await asRole('authenticated', b, () => db.query("select public.set_member_translation_consent('synthetic-v1',true)"));
      const h = setup(); h.options.authorization = `Bearer ${tokenB}`;
      for (const [kind, id] of [['service-provider', provider], ['service-offering', offering], ['service', service]]) {
        assert.equal((await h.run(kind, id)).reason, 'content-unavailable');
      }
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Review and both duration fields load exact source text through the member JWT', async () => {
      for (const [kind, id, field, expected] of [['service-review', uid(20), 'body', 'The service was thoughtful and welcoming'],
        ['service', service, 'duration_label', 'One hour including preparation'], ['service-offering', offering, 'duration_label', 'Two hours including preparation']]) {
        await reset(); const h = setup();
        h.options.resolveLocalSource = document => { assert.equal(document.text, expected); return { source: 'en', preserve: [] }; };
        const result = await h.run(kind, id, { field }); assert.equal(result.status, 'review-required'); assert.equal(sent, 1);
        assert.notEqual(result.memberDisplayApproved, true); assert.equal(await spending(), 1);
      }
    });
    await test('Review references cannot read author names, prices, tags or fabricated parents', async () => {
      for (const field of ['author', 'reviewer_id', 'service_id', 'price_label', 'tags', '*']) {
        assert.equal((await setup().run('service-review', uid(20), { field })).reason, 'invalid-request');
      }
      assert.equal(calls.length, 0);
      for (const id of [service, provider, offering]) assert.equal((await setup().run('service-review', id, { field: 'body' })).reason, 'content-unavailable');
      assert.equal(sent, 0);
    });
    await test('Pending, hidden and deleted own reviews are not eligible through owner-readable RLS', async () => {
      for (const change of ["status='pending'", "status='hidden'", 'deleted_at=now()']) {
        await reset(); await db.query('update public.service_reviews set reviewer_id=$1', [a]);
        await db.exec(`update public.service_reviews set ${change}`);
        assert.equal((await setup().run('service-review', uid(20), { field: 'body' })).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Review access requires the public service, active listing and visible real author', async () => {
      for (const change of [() => db.exec("update public.services set status='pending'"),
        () => db.exec("update public.service_listings set status='expired'"),
        () => db.query('insert into public.blocks values($1,$2,null)', [a, outsider]),
        () => db.query('insert into public.blocks values($1,$2,null)', [outsider, a]),
        () => db.query('update public.profiles set is_synthetic_user=true where user_id=$1', [outsider]),
        () => db.query("update public.profiles set status='suspended' where user_id=$1", [outsider])]) {
        await reset(); await change();
        assert.equal((await setup().run('service-review', uid(20), { field: 'body' })).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
    });
    await test('Malformed or missing review author and service references cannot reach the provider', async () => {
      for (const patch of [{ reviewer_id: undefined }, { reviewer_id: null }, { reviewer_id: 'ai:' + outsider },
        { reviewer_id: 42 }, { service_id: undefined }, { service_id: null }, { service_id: 'local-service-1' }]) {
        await reset(); fault = ({ pathname }) => pathname === '/rest/v1/service_reviews'
          ? output([{ id: uid(20), body: 'Original review text', deleted_at: null, status: 'approved', service_id: service, reviewer_id: outsider, ...patch }]) : null;
        assert.equal((await setup().run('service-review', uid(20), { field: 'body' })).reason, 'content-unavailable'); assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Review author, service and provider changes after quota debit invalidate unchanged prose', async () => {
      for (const change of [() => db.query('update public.service_reviews set reviewer_id=$1', [b]),
        async () => { await db.query("insert into public.services values($1,$2,'Other','Other','approved',null)", [uid(98), provider]);
          await db.query('update public.service_reviews set service_id=$1', [uid(98)]); },
        () => db.query('update public.service_providers set owner_id=$1', [outsider])]) {
        await reset(); afterDebit = change;
        assert.equal((await setup().run('service-review', uid(20), { field: 'body' })).reason, 'access-changed'); assert.equal(sent, 0);
      }
    });
    await test('Review edits, deletion and blocked authors during inference withhold output', async () => {
      for (const change of [() => db.exec("update public.service_reviews set body='Changed review'"),
        () => db.exec('update public.service_reviews set deleted_at=now()'),
        () => db.query('insert into public.blocks values($1,$2,null)', [a, outsider])]) {
        await reset(); afterProvider = change;
        const result = await setup().run('service-review', uid(20), { field: 'body' });
        assert.equal(result.reason, 'access-changed'); assert.ok(!Object.hasOwn(result, 'translation')); assert.equal(sent, 1);
      }
    });
    await test('Both duration fields invalidate edits, reject blank values and obey parent listing visibility', async () => {
      for (const [table, kind, id] of [['services', 'service', service], ['service_offerings', 'service-offering', offering]]) {
        await reset(); afterDebit = () => db.exec(`update public.${table} set duration_label='Changed duration'`);
        assert.equal((await setup().run(kind, id, { field: 'duration_label' })).reason, 'access-changed'); assert.equal(sent, 0);
        await reset(); await db.exec(`update public.${table} set duration_label=''`);
        assert.equal((await setup().run(kind, id, { field: 'duration_label' })).reason, 'content-unavailable'); assert.equal(sent, 0);
        await reset(); await db.exec("update public.service_listings set status='expired'");
        assert.equal((await setup().run(kind, id, { field: 'duration_label' })).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
    });
    await test('Offering text needs its own active provider and any linked service must belong to that provider', async () => {
      for (const change of ["status='pending'", 'deleted_at=now()', `provider_id='${uid(999)}'`]) {
        await reset(); await db.exec(`update public.services set ${change}`);
        assert.equal((await setup().run('service-offering', offering)).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
      await reset();
      await db.query("insert into public.service_providers values($1,$2,'approved',null,'Another public provider')", [uid(60), outsider]);
      await db.query("insert into public.service_listings values($1,'active')", [uid(60)]);
      await db.query('update public.services set provider_id=$1', [uid(60)]);
      assert.equal((await setup().run('service-offering', offering)).reason, 'content-unavailable'); assert.equal(sent, 0);
      await reset(); await db.exec('update public.service_offerings set service_id=null');
      assert.equal((await setup().run('service-offering', offering)).status, 'review-required');
    });
    await test('Provider ownership and offering parent changes after quota debit prevent dispatch, even with unchanged text', async () => {
      for (const [kind, id] of [['service-provider', provider], ['service-offering', offering], ['service', service]]) {
        await reset(); afterDebit = () => db.query('update public.service_providers set owner_id=$1', [outsider]);
        assert.equal((await setup().run(kind, id)).reason, 'access-changed'); assert.equal(sent, 0);
      }
      await reset(); afterDebit = () => db.exec('update public.service_offerings set service_id=null');
      assert.equal((await setup().run('service-offering', offering)).reason, 'access-changed'); assert.equal(sent, 0);
    });
    await test('New service fields withhold output after listing expiration, blocking or original edits during inference', async () => {
      for (const change of [() => db.exec("update public.service_listings set status='expired'"),
        () => db.query('insert into public.blocks values($1,$2,null)', [a, b]),
        () => db.exec("update public.service_offerings set name='Changed original'")]) {
        await reset(); afterProvider = change;
        const result = await setup().run('service-offering', offering);
        assert.equal(result.reason, 'access-changed'); assert.ok(!Object.hasOwn(result, 'translation'));
        assert.equal(sent, 1); assert.equal(await spending(), 1);
      }
    });
    await test('Missing or malformed offering parent IDs and non-boolean public eligibility fail closed', async () => {
      for (const service_id of [undefined, '', 'ai:' + service, 42]) {
        fault = ({ pathname }) => pathname === '/rest/v1/service_offerings'
          ? output([{id:offering,name:'Offering name',deleted_at:null,status:'approved',provider_id:provider,service_id}]) : null;
        assert.equal((await setup().run('service-offering', offering)).reason, 'content-unavailable');
      }
      for (const value of [false, 'true', 1, null]) {
        fault = ({ pathname }) => pathname.endsWith('/is_public_service_provider') ? output(value) : null;
        assert.equal((await setup().run('service-provider', provider)).reason, 'content-unavailable');
      }
      assert.equal(sent, 0); assert.equal(await spending(), 0);
    });
    await test('Ordinary and disclosed synthetic stories use separate member-authorized sources and caption only', async () => {
      for (const [kind, id, endpoint] of [['story', uid(21), '/rest/v1/stories'], ['synthetic-story', uid(22), '/rest/v1/rpc/beta_synthetic_public_activities']]) {
        await reset(); const result = await setup().run(kind, id, { field: 'caption' });
        assert.equal(result.status, 'review-required'); assert.equal(sent, 1); assert.equal(await spending(), 1);
        assert.equal(calls.filter(c => c.pathname === endpoint).length, 3);
        assert.ok(!calls.some(c => c.pathname === '/rest/v1/beta_synthetic_activities'));
      }
      await asRole('authenticated', a, () => assert.rejects(db.query('select * from public.beta_synthetic_activities'), /permission denied/i));
    });
    await test('Expired/deleted/unapproved stories, blocked authors and synthetic real-profile impostors fail before quota', async () => {
      for (const change of ["update public.stories set expires_at=now()-interval '1 second'", 'update public.stories set deleted_at=now()',
        "update public.stories set status='pending',author_id='" + a + "'", "update public.profiles set is_synthetic_user=true where user_id='" + b + "'",
        `insert into public.blocks values('${a}','${b}',null)`, `insert into public.blocks values('${b}','${a}',null)`]) {
        await reset(); await db.exec(change); assert.equal((await setup().run('story', uid(21), { field: 'caption' })).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Paused/hidden synthetic stories, disabled surface or unavailable actor cannot be translated', async () => {
      for (const change of ["update public.beta_synthetic_activities set status='paused'", 'update public.beta_synthetic_activities set visible_to_users=false',
        'update public.beta_synthetic_activity_settings set enabled=false', "update public.beta_synthetic_profiles set status='paused'",
        "update public.beta_synthetic_activities set activity_type='post'", "update public.beta_synthetic_activities set parent_activity_id='" + uid(99) + "'"]) {
        await reset(); await db.exec(change); assert.equal((await setup().run('synthetic-story', uid(22), { field: 'caption' })).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Malformed synthetic projections never fall back to an ordinary story or send display prefixes', async () => {
      const fixture = { id: 'ai:' + uid(22), activityType: 'story', isSynthetic: true, parentId: null, occurredAt: '2026-10-18T10:00:00Z',
        caption: 'Synthetic original caption', syntheticDisclosure: 'AI test', actor: { id: uid(23), isSynthetic: true } };
      for (const patch of [{ id: uid(22) }, { id: 'ai:' + uid(99) }, { activityType: 'post' }, { isSynthetic: false },
        { parentId: undefined }, { actor: { id: uid(23), isSynthetic: false } }, { syntheticDisclosure: '' }, { occurredAt: 'bad' }, { caption: '' }]) {
        await reset(); fault = ({ pathname }) => pathname.endsWith('/beta_synthetic_public_activities') ? output([{ activity: { ...fixture, ...patch } }]) : null;
        assert.equal((await setup().run('synthetic-story', uid(22), { field: 'caption' })).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
      await reset(); let source;
      const h = setup(); h.options.resolveLocalSource = document => { source = document; return { source: 'en', preserve: [] }; };
      assert.equal((await h.run('synthetic-story', uid(22), { field: 'caption' })).status, 'review-required');
      assert.equal(source.text, 'Synthetic story caption'); assert.deepEqual(plain(source.fields), { caption: source.text });
      assert.ok(!calls.some(c => c.pathname === '/rest/v1/stories'));
    });
    await test('Story owner, expiry, synthetic actor and disclosure changes invalidate even unchanged captions', async () => {
      for (const [kind, id, change] of [['story', uid(21), `update public.stories set author_id='${outsider}'`],
        ['story', uid(21), "update public.stories set expires_at=expires_at+interval '1 minute'"],
        ['synthetic-story', uid(22), `insert into public.beta_synthetic_profiles values('${uid(24)}','Other fixture',null,'male','City','Country','available');
          update public.beta_synthetic_activities set actor_profile_id='${uid(24)}'`],
        ['synthetic-story', uid(22), "update public.beta_synthetic_activity_settings set disclosure='Changed disclosure'"],
        ['synthetic-story', uid(22), "update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute'"]]) {
        await reset(); afterDebit = () => db.exec(change);
        assert.equal((await setup().run(kind, id, { field: 'caption' })).reason, 'access-changed'); assert.equal(sent, 0);
      }
    });
    await test('Expiration, source edits and synthetic surface removal during inference withhold output', async () => {
      for (const [kind, id, change] of [['story', uid(21), "update public.stories set expires_at=now()-interval '1 second'"],
        ['story', uid(21), "update public.stories set caption='Changed original'"],
        ['synthetic-story', uid(22), 'update public.beta_synthetic_activity_settings set enabled=false'],
        ['synthetic-story', uid(22), `update public.beta_synthetic_activities set payload='{"caption":"Changed synthetic original"}'`]]) {
        await reset(); afterProvider = () => db.exec(change);
        const result = await setup().run(kind, id, { field: 'caption' }); assert.equal(result.reason, 'access-changed');
        assert.ok(!Object.hasOwn(result, 'translation')); assert.equal(sent, 1);
      }
    });
    await test('Story media, actor names, AI-prefixed IDs and unknown synthetic kinds are not translation fields', async () => {
      for (const [kind, id, field] of [['story', uid(21), 'media_asset_id'], ['synthetic-story', uid(22), 'actor'],
        ['synthetic-story', uid(22), 'body'], ['synthetic-event', uid(22), 'caption'], ['story', 'ai:' + uid(22), 'caption']])
        assert.equal((await setup().run(kind, id, { field })).reason, 'invalid-request');
      assert.equal(calls.length, 0); assert.equal(sent, 0);
    });
    await test('Synthetic post/comment sources use exact fields and member RPCs, never ordinary or direct private tables', async () => {
      for (const [kind, id, field, expected] of [['synthetic-post', uid(25), 'caption', 'Synthetic post caption #Newroz'],
        ['synthetic-comment', uid(26), 'body', 'Synthetic comment body']]) {
        await reset(); let document; const h = setup();
        h.options.resolveLocalSource = value => { document = value; return { source: 'en', preserve: [] }; };
        assert.equal((await h.run(kind, id, { field })).status, 'review-required');
        assert.equal(document.text, expected); assert.deepEqual(plain(document.fields), { [field]: expected });
        assert.equal(calls.filter(c => c.pathname.endsWith('/beta_synthetic_activity_engagement')).length, 3);
        assert.ok(!calls.some(c => ['/rest/v1/posts', '/rest/v1/post_comments', '/rest/v1/beta_synthetic_activities', '/rest/v1/beta_synthetic_post_comments'].includes(c.pathname)));
      }
    });
    await test('Synthetic comments require an available post parent and both activities must be visible', async () => {
      for (const change of [`update public.beta_synthetic_activities set status='paused' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set visible_to_users=false where id='${uid(26)}'`,
        `update public.beta_synthetic_activities set activity_type='story' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set parent_activity_id='${uid(99)}' where id='${uid(26)}'`,
        `update public.beta_synthetic_activities set parent_activity_id=null where id='${uid(26)}'`,
        `update public.beta_synthetic_activities set parent_activity_id='${uid(26)}' where id='${uid(26)}'`,
        'update public.beta_synthetic_activity_settings set enabled=false', "update public.beta_synthetic_profiles set status='paused'"]) {
        await reset(); await db.exec(change);
        assert.equal((await setup().run('synthetic-comment', uid(26))).reason, 'content-unavailable'); assert.equal(await spending(), 0); assert.equal(sent, 0);
      }
    });
    await test('Member-hidden AI posts, comments and parents cannot spend quota or send text', async () => {
      for (const [kind, id, field, hidden] of [['synthetic-post', uid(25), 'caption', uid(25)],
        ['synthetic-comment', uid(26), 'body', uid(26)], ['synthetic-comment', uid(26), 'body', uid(25)]]) {
        await reset(); await db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)", [hidden, a]);
        assert.equal((await setup().run(kind, id, { field })).reason, 'content-unavailable'); assert.equal(await spending(), 0); assert.equal(sent, 0);
      }
    });
    await test('Real member comments and wrong-kind IDs cannot be read through synthetic translation', async () => {
      for (const [kind, id, field] of [['synthetic-comment', comment, 'body'], ['synthetic-post', post, 'caption'],
        ['synthetic-comment', uid(25), 'body'], ['synthetic-post', uid(22), 'caption'], ['comment', uid(26), 'body']]) {
        await reset(); assert.equal((await setup().run(kind, id, { field })).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
    });
    await test('Malformed engagement, duplicated IDs and missing parents fail closed without inference', async () => {
      for (const rows of [[], null, [{ activity_id: uid(26), hidden: false }], [{ activity_id: uid(26), hidden: false }, { activity_id: uid(26), hidden: false }],
        [{ activity_id: uid(26), hidden: false }, { activity_id: uid(25), hidden: 'false' }]]) {
        await reset(); fault = ({ pathname }) => pathname.endsWith('/beta_synthetic_activity_engagement') ? output(rows) : null;
        assert.equal((await setup().run('synthetic-comment', uid(26))).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
      await reset(); fault = ({ pathname, body }) => pathname.endsWith('/beta_synthetic_public_activities') && body.activity_id_value === uid(25) ? output([]) : null;
      assert.equal((await setup().run('synthetic-comment', uid(26))).reason, 'content-unavailable'); assert.equal(sent, 0);
    });
    await test('Reparenting, actor and disclosure changes invalidate unchanged synthetic text after quota', async () => {
      for (const change of [`update public.beta_synthetic_activities set parent_activity_id='${uid(27)}' where id='${uid(26)}'`,
        `insert into public.beta_synthetic_profiles values('${uid(28)}','Other actor',null,'female','City','Country','available');
         update public.beta_synthetic_activities set actor_profile_id='${uid(28)}' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute' where id='${uid(26)}'`,
        "update public.beta_synthetic_activity_settings set disclosure='Changed AI disclosure'"]) {
        await reset(); afterDebit = () => db.exec(change);
        assert.equal((await setup().run('synthetic-comment', uid(26))).reason, 'access-changed'); assert.equal(sent, 0);
      }
    });
    await test('Late removal, edits and member hiding withhold synthetic output after the provider', async () => {
      for (const change of [`update public.beta_synthetic_activities set visible_to_users=false where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set payload='{"body":"Changed original"}' where id='${uid(26)}'`,
        `insert into public.beta_synthetic_activity_interactions values('${uid(25)}','${a}','hide',null)`]) {
        await reset(); afterProvider = () => db.exec(change);
        const result = await setup().run('synthetic-comment', uid(26));
        assert.equal(result.reason, 'access-changed'); assert.equal(sent, 1); assert.ok(!Object.hasOwn(result, 'translation'));
      }
    });
    await test('Synthetic actor/media/unsupported fields and prefixed IDs are never translation input', async () => {
      for (const [kind, id, field] of [['synthetic-post', uid(25), 'body'], ['synthetic-comment', uid(26), 'caption'],
        ['synthetic-post', uid(25), 'actor'], ['synthetic-post', uid(25), 'mediaUrl'], ['synthetic-post', 'ai:' + uid(25), 'caption']])
        assert.equal((await setup().run(kind, id, { field })).reason, 'invalid-request');
      assert.equal(calls.length, 0); assert.equal(sent, 0);
    });
    await test('Synthetic event title and description use exact separate RPC fields without location, price or private tables', async () => {
      for (const field of ['title','description']) {
        await reset(); let document; const h=setup();
        h.options.resolveLocalSource=value=>{document=value;return{source:'en',preserve:[]};};
        assert.equal((await h.run('synthetic-event',uid(30),{field})).status,'review-required');
        assert.equal(document.text,'Synthetic event '+field); assert.deepEqual(plain(document.fields),{[field]:'Synthetic event '+field});
        assert.equal(calls.filter(c=>c.pathname.endsWith('/beta_synthetic_activity_engagement')).length,3);
        assert.ok(!calls.some(c=>['/rest/v1/events','/rest/v1/beta_synthetic_activities'].includes(c.pathname)));
      }
    });
    await test('Unavailable, non-root, member-hidden and blocked-actor synthetic events cannot spend quota', async () => {
      for(const change of [`update public.beta_synthetic_activities set status='paused' where id='${uid(30)}'`,
        `update public.beta_synthetic_activities set visible_to_users=false where id='${uid(30)}'`,
        `update public.beta_synthetic_activities set parent_activity_id='${uid(25)}' where id='${uid(30)}'`,
        `insert into public.beta_synthetic_activity_interactions values('${uid(30)}','${a}','hide',null)`,
        `insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values('${uid(23)}','${a}','block')`,
        'update public.beta_synthetic_activity_settings set enabled=false',"update public.beta_synthetic_profiles set status='paused'"]) {
        await reset();await db.exec(change);
        assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).reason,'content-unavailable');
        assert.equal(await spending(),0);assert.equal(sent,0);
      }
    });
    await test('Synthetic event identity, actor, disclosure and selected text are rechecked before spending reaches the provider', async () => {
      for(const change of [`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{title}','"Changed title"') where id='${uid(30)}'`,
        `update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute' where id='${uid(30)}'`,
        `insert into public.beta_synthetic_profiles values('${uid(31)}','Other actor',null,'female','City','Country','available');
         update public.beta_synthetic_activities set actor_profile_id='${uid(31)}' where id='${uid(30)}'`,
        "update public.beta_synthetic_activity_settings set disclosure='Changed disclosure'"]) {
        await reset();afterDebit=()=>db.exec(change);
        assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).reason,'access-changed');assert.equal(sent,0);
      }
    });
    await test('Late event edits, hiding, deletion, blocking and consent withdrawal suppress provider output', async () => {
      for(const change of [`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{description}','"Changed description"') where id='${uid(30)}'`,
        `insert into public.beta_synthetic_activity_interactions values('${uid(30)}','${a}','hide',null)`,
        `delete from public.beta_synthetic_activities where id='${uid(30)}'`,
        `insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values('${uid(23)}','${a}','block')`,null]) {
        await reset();afterProvider=()=>change?db.exec(change):revoke();
        const result=await setup().run('synthetic-event',uid(30),{field:'description'});
        assert.notEqual(result.status,'translated');assert.equal(sent,1);assert.ok(!Object.hasOwn(result,'translation'));
      }
    });
    await test('Malformed synthetic event projection and engagement fail closed', async () => {
      for(const patch of [{id:'ai:'+uid(99)},{activityType:'post'},{parentId:'ai:'+uid(25)},{isSynthetic:false},
        {actor:{id:uid(23),isSynthetic:false}},{syntheticDisclosure:''},{occurredAt:'invalid'},{title:null},{title:'x'.repeat(2001)}]) {
        await reset();fault=async({pathname})=>pathname.endsWith('/beta_synthetic_public_activities')
          ?output([{activity:{id:'ai:'+uid(30),activityType:'event',parentId:null,isSynthetic:true,
            actor:{id:uid(23),isSynthetic:true},syntheticDisclosure:'Disclosed AI test',occurredAt:'2026-10-18T10:00:00Z',title:'Synthetic event title',...patch}}]):null;
        assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).reason,'content-unavailable');assert.equal(sent,0);
      }
      for(const rows of [[],null,[{activity_id:uid(30),hidden:'false'}],[{activity_id:uid(30),hidden:false},{activity_id:uid(30),hidden:false}]]) {
        await reset();fault=({pathname})=>pathname.endsWith('/beta_synthetic_activity_engagement')?output(rows):null;
        assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Ordinary and wrong-kind event IDs never resolve as synthetic events', async () => {
      for(const [kind,id,field] of [['synthetic-event',event,'title'],['synthetic-event',uid(25),'title'],['event',uid(30),'title']]) {
        await reset();assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Synthetic event metadata, names, URLs and prefixed references are not translation inputs', async () => {
      for(const [id,field]of [[uid(30),'city'],[uid(30),'price'],[uid(30),'actor'],[uid(30),'url'],[uid(30),'caption'],['ai:'+uid(30),'title']])
        assert.equal((await setup().run('synthetic-event',id,{field})).reason,'invalid-request');
      assert.equal(calls.length,0);assert.equal(sent,0);
    });
    await test('All AI text paths respect current member profile hiding/blocking before and after provider work',async()=>{
      for(const [kind,id,field] of [['synthetic-story',uid(22),'caption'],['synthetic-post',uid(25),'caption'],
        ['synthetic-comment',uid(26),'body'],['ai-post-member-comment',uid(29),'body']])for(const interaction of ['hide','block']) {
        const block=()=>db.query('insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,$3)',[uid(23),a,interaction]);
        await reset();await block();assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
        await reset();afterProvider=block;const result=await setup().run(kind,id,{field});assert.equal(result.reason,'access-changed');assert.equal(sent,1);assert.ok(!Object.hasOwn(result,'translation'));
      }
    });
    await test('Missing or malformed personal safety results fail closed; another member block does not leak into this account',async()=>{
      for(const rows of [null,{},[{profile_id:'not-a-uuid'}],[{}]]) {
        await reset();fault=({pathname})=>pathname.endsWith('/beta_synthetic_user_profile_ids')?output(rows):null;
        assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).reason,'content-unavailable');assert.equal(sent,0);
      }
      await reset();await db.query("insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,'block')",[uid(23),b]);
      assert.equal((await setup().run('synthetic-event',uid(30),{field:'title'})).status,'review-required');
    });
    await test('A blocked AI post owner cannot be bypassed by a different generated-comment author',async()=>{
      await db.query("insert into public.beta_synthetic_profiles values($1,'Different post owner',null,'female','City','Country','available')",[uid(31)]);
      await db.query('update public.beta_synthetic_activities set actor_profile_id=$1 where id=$2',[uid(31),uid(25)]);
      await db.query("insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,'block')",[uid(31),a]);
      for(const [kind,id]of [['synthetic-comment',uid(26)],['ai-post-member-comment',uid(29)]])
        assert.equal((await setup().run(kind,id,{field:'body'})).reason,'content-unavailable');
      assert.equal(sent,0);assert.equal(await spending(),0);
    });
    await test('Member comments on AI posts use their own consent-gated source and exact body, never AI-generated projections', async () => {
      const h = setup(); let document;
      h.options.resolveLocalSource = value => { document = value; return { source: 'en', preserve: [] }; };
      assert.equal((await h.run('ai-post-member-comment', uid(29))).status, 'review-required');
      assert.equal(document.text, 'A real member comment on an AI post');
      assert.deepEqual(plain(document.fields), { body: document.text });
      assert.equal(calls.filter(c => c.pathname.endsWith('/member_translation_ai_post_comment')).length, 3);
      assert.ok(!calls.some(c => /\/post_comments\?|\/beta_synthetic_post_comments/.test(c.pathname)));
      for (const call of calls.filter(c => c.pathname.endsWith('/beta_synthetic_public_activities'))) {
        assert.equal(call.body.activity_type_value, 'post'); assert.equal(call.body.activity_id_value, uid(25));
      }
    });
    await test('New source grants authenticated execute only, with no direct-table or service-role shortcut', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        const result = (await db.query("select has_function_privilege($1,'public.member_translation_ai_post_comment(uuid)','execute') allowed", [role])).rows[0];
        assert.equal(result.allowed, role === 'authenticated');
      }
      await asRole('authenticated', a, () => assert.rejects(db.query('select * from public.beta_synthetic_post_comments'), /permission denied/i));
      await asRole('service_role', null, () => assert.rejects(db.query('select * from public.member_translation_ai_post_comment($1)', [uid(29)]), /permission denied/i));
      const row = (await asRole('authenticated', a, () => db.query('select * from public.member_translation_ai_post_comment($1)', [uid(29)]))).rows[0];
      assert.deepEqual(Object.keys(row).sort(), ['id','body','author_id','post_activity_id','created_at','parent_actor_id','parent_occurred_at','parent_disclosure'].sort());
    });
    await test('Direct source calls require current eligible member, enabled policy and exact-version unrevoked consent', async () => {
      for (const change of ['delete from translation_private.consents', "update translation_private.policy set version='new-version'",
        'update translation_private.consents set granted=false,revoked_at=now()', 'update translation_private.policy set enabled=false',
        'update translation_private.policy set enabled=false,member_processing_approved=false', 'update translation_private.policy set enabled=false,language_quality_approved=false',
        `update public.profiles set status='suspended' where user_id='${a}'`, `update public.profiles set birthday=current_date where user_id='${a}'`,
        `delete from public.user_legal_consents where user_id='${a}'`]) {
        await reset(); await db.exec(change);
        assert.equal((await asRole('authenticated', a, () => db.query('select * from public.member_translation_ai_post_comment($1)', [uid(29)]))).rows.length, 0);
      }
      await reset(); assert.equal((await asRole('authenticated', b, () => db.query('select * from public.member_translation_ai_post_comment($1)', [uid(29)]))).rows.length, 0);
    });
    await test('Member comment deletion, moderation and ineligible/blocked authors deny translation before spending', async () => {
      for (const change of ["update public.beta_synthetic_post_comments set status='pending'", 'update public.beta_synthetic_post_comments set deleted_at=now()',
        `update public.profiles set status='suspended' where user_id='${b}'`, `update public.profiles set public_ready=false where user_id='${b}'`,
        `update public.profiles set is_synthetic_user=true where user_id='${b}'`, `update public.profiles set is_internal_test_account=true where user_id='${b}'`,
        `update public.profiles set profile_completed_at=null where user_id='${b}'`, `insert into public.blocks values('${a}','${b}',null)`,
        `insert into public.blocks values('${b}','${a}',null)`]) {
        await reset(); await db.exec(change); assert.equal((await setup().run('ai-post-member-comment', uid(29))).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
    });
    await test('Real comment requires an available root AI post, actor, settings and member-visible parent', async () => {
      for (const change of [`update public.beta_synthetic_activities set status='paused' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set visible_to_users=false where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set activity_type='story' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set parent_activity_id='${uid(27)}' where id='${uid(25)}'`,
        'update public.beta_synthetic_activity_settings set enabled=false', "update public.beta_synthetic_profiles set status='paused'",
        `insert into public.beta_synthetic_activity_interactions values('${uid(25)}','${a}','hide',null)`]) {
        await reset(); await db.exec(change); assert.equal((await setup().run('ai-post-member-comment', uid(29))).reason, 'content-unavailable');
        assert.equal(sent, 0); assert.equal(await spending(), 0);
      }
      await reset(); await db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)", [uid(25), outsider]);
      assert.equal((await setup().run('ai-post-member-comment', uid(29))).status, 'review-required');
    });
    await test('Ordinary comments, generated comments and real AI-parent comments cannot impersonate each other', async () => {
      for (const [kind, id] of [['comment', uid(29)], ['synthetic-comment', uid(29)], ['ai-post-member-comment', comment],
        ['ai-post-member-comment', uid(26)], ['ai-post-member-comment', uid(25)], ['ai-post-member-comment', uid(999)]]) {
        await reset(); assert.equal((await setup().run(kind, id)).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
    });
    await test('Malformed member comment source shape, metadata and oversized/control text fail closed', async () => {
      const sample = (await asRole('authenticated', a, () => db.query('select * from public.member_translation_ai_post_comment($1)', [uid(29)]))).rows[0];
      for (const patch of [{ id: uid(999) }, { body: null }, { body: 'x'.repeat(1001) }, { body: 'bad\u0000text' }, { author_id: 'ai:' + b },
        { post_activity_id: null }, { parent_actor_id: null }, { parent_disclosure: '' }, { created_at: 'invalid' }, { parent_occurred_at: null }, { email: 'private@example.invalid' }]) {
        await reset(); fault = ({ pathname }) => pathname.endsWith('/member_translation_ai_post_comment') ? output([{ ...sample, ...patch }]) : null;
        assert.equal((await setup().run('ai-post-member-comment', uid(29))).reason, 'content-unavailable'); assert.equal(sent, 0);
      }
      for (const data of [null, [], [sample, sample]]) {
        await reset(); fault = ({ pathname }) => pathname.endsWith('/member_translation_ai_post_comment') ? output(data) : null;
        assert.equal((await setup().run('ai-post-member-comment', uid(29))).reason, 'content-unavailable');
      }
    });
    await test('Member author/parent/date/body and AI parent actor/date/disclosure changes invalidate source revision', async () => {
      for (const change of [`update public.beta_synthetic_post_comments set author_id='${outsider}'`,
        `update public.beta_synthetic_post_comments set post_activity_id='${uid(27)}'`,
        "update public.beta_synthetic_post_comments set created_at=created_at+interval '1 minute'",
        "update public.beta_synthetic_post_comments set body='Different text'",
        `insert into public.beta_synthetic_profiles values('${uid(28)}','Other actor',null,'female','City','Country','available'); update public.beta_synthetic_activities set actor_profile_id='${uid(28)}' where id='${uid(25)}'`,
        `update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute' where id='${uid(25)}'`,
        "update public.beta_synthetic_activity_settings set disclosure='Changed disclosure'"]) {
        await reset(); afterDebit = () => db.exec(change);
        assert.equal((await setup().run('ai-post-member-comment', uid(29))).reason, 'access-changed'); assert.equal(sent, 0);
      }
    });
    await test('Late hide/delete/block/consent revocation cannot return member comment translation', async () => {
      for (const change of ["update public.beta_synthetic_post_comments set deleted_at=now()",
        `insert into public.blocks values('${b}','${a}',null)`, `insert into public.beta_synthetic_activity_interactions values('${uid(25)}','${a}','hide',null)`]) {
        await reset(); afterProvider = () => db.exec(change); const result = await setup().run('ai-post-member-comment', uid(29));
        assert.equal(result.reason, 'access-changed'); assert.ok(!Object.hasOwn(result, 'translation')); assert.equal(sent, 1);
      }
      await reset(); afterProvider = revoke; const result = await setup().run('ai-post-member-comment', uid(29));
      assert.notEqual(result.status, 'review-required'); assert.ok(!Object.hasOwn(result, 'translation'));
    });
    await test('Member comment request remains ID-only with a fixed body field', async () => {
      for (const extra of [{ field: 'author_id' }, { field: 'caption' }, { body: 'client text' }, { parentId: uid(25) }, { memberId: b }])
        assert.equal((await setup().run('ai-post-member-comment', uid(29), extra)).reason, 'invalid-request');
      assert.equal((await setup().run('ai-post-member-comment', 'ai:' + uid(29))).reason, 'invalid-request');
      assert.equal(calls.length, 0);
    });
    const serviceCases = [['synthetic-service',uid(36),'bio'],['synthetic-service',uid(36),'offering_0_name'],
      ['synthetic-service',uid(36),'offering_0_duration'],['synthetic-service-review',uid(37),'body'],['ai-service-member-review',uid(38),'body']];
    await test('AI service biography, indexed offerings, generated reviews and member reviews use exact separate sources',async()=>{
      for(const [index,[kind,id,field]] of serviceCases.entries()) {
        await reset();const h=setup();let document;h.options.resolveLocalSource=d=>{document=d;return{source:'en',preserve:[]};};
        assert.equal((await h.run(kind,id,{field})).status,'review-required');assert.equal(sent,1);
        assert.equal(document.text,['Exact AI service biography','Exact offering name','Two hours including setup','Exact AI service review','Exact real member review on an AI service'][index]);
        assert.deepEqual(plain(document.fields),{[field]:document.text});
        assert.ok(!calls.some(c=>/\/rest\/v1\/(service_providers|services|service_offerings|service_reviews|beta_synthetic_service_reviews)$/.test(c.pathname)));
      }
    });
    await test('Service names, prices, unknown/nested keys and out-of-range offering references are rejected before content reads',async()=>{
      for(const field of ['businessName','price','rating','tags','servicesOffered','offering_-1_name','offering_00_name','offering_100_name','offering_0_price','offering_0___proto__']) {
        await reset();assert.equal((await setup().run('synthetic-service',uid(36),{field})).reason,'invalid-request');assert.equal(sent,0);assert.equal(await spending(),0);
      }
      for(const field of ['offering_2_name','offering_99_duration']) {
        await reset();assert.equal((await setup().run('synthetic-service',uid(36),{field})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('AI services and both review types require a visible root service and enabled fixture pool',async()=>{
      for(const change of ["status='paused'",'visible_to_users=false',`parent_activity_id='${uid(25)}'`,"activity_type='post'"])
        for(const [kind,id,field] of serviceCases){await reset();await db.exec(`update public.beta_synthetic_activities set ${change} where id='${uid(36)}'`);
          assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);}
      for(const [kind,id,field] of serviceCases){await reset();await db.exec('update public.beta_synthetic_activity_settings set enabled=false');
        assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');}
    });
    await test('Hiding or blocking the AI provider denies service and child reviews before quota or provider',async()=>{
      for(const [kind,id,field]of serviceCases)for(const interaction of ['hide','block']) {
        await reset();await db.query('insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,$3)',[uid(23),a,interaction]);
        assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
      }
      for(const [kind,id,field]of serviceCases){await reset();await db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)",[uid(36),a]);
        assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);}
    });
    await test('Generated service review requires exact parent type and unhidden review as well as provider',async()=>{
      for(const change of [`parent_activity_id='${uid(25)}'`,'parent_activity_id=null',`parent_activity_id='${uid(37)}'`,"status='paused'",'visible_to_users=false']) {
        await reset();await db.exec(`update public.beta_synthetic_activities set ${change} where id='${uid(37)}'`);
        assert.equal((await setup().run('synthetic-service-review',uid(37))).reason,'content-unavailable');assert.equal(sent,0);
      }
      await reset();await db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)",[uid(37),a]);
      assert.equal((await setup().run('synthetic-service-review',uid(37))).reason,'content-unavailable');
    });
    await test('Generated review author and provider can differ and either actor can be blocked',async()=>{
      for(const actor of [uid(23),uid(31)])for(const interaction of ['hide','block']) {
        await reset();await db.query("insert into public.beta_synthetic_profiles values($1,'Other AI actor',null,'male','City','Country','available')",[uid(31)]);
        await db.query('update public.beta_synthetic_activities set actor_profile_id=$1 where id=$2',[uid(31),uid(37)]);
        await db.query('insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values($1,$2,$3)',[actor,a,interaction]);
        assert.equal((await setup().run('synthetic-service-review',uid(37))).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Member AI-service review RPC grants authenticated execute only and returns a narrow projection',async()=>{
      for(const role of ['anon','authenticated','service_role']) assert.equal((await db.query("select has_function_privilege($1,'public.member_translation_ai_service_review(uuid)','execute') allowed",[role])).rows[0].allowed,role==='authenticated');
      await asRole('authenticated',a,()=>assert.rejects(db.query('select * from public.beta_synthetic_service_reviews'),/permission denied/i));
      await asRole('service_role',null,()=>assert.rejects(db.query('select * from public.member_translation_ai_service_review($1)',[uid(38)]),/permission denied/i));
      const rows=(await asRole('authenticated',a,()=>db.query('select * from public.member_translation_ai_service_review($1)',[uid(38)]))).rows;
      assert.equal(rows.length,1);assert.deepEqual(Object.keys(rows[0]).sort(),['id','body','author_id','service_activity_id','created_at','parent_actor_id','parent_occurred_at','parent_disclosure'].sort());
    });
    await test('Member review source directly requires consent, policy gates, adult eligibility and visible unblocked provider',async()=>{
      for(const change of ['delete from translation_private.consents',"update translation_private.policy set version='changed'",'update translation_private.consents set granted=false,revoked_at=now()',
        'update translation_private.policy set enabled=false','update translation_private.policy set enabled=false,member_processing_approved=false',
        'update translation_private.policy set enabled=false,language_quality_approved=false',`update public.profiles set birthday=current_date where user_id='${a}'`,
        `delete from public.user_legal_consents where user_id='${a}'`,
        `insert into public.beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values('${uid(23)}','${a}','block')`]) {
        await reset();await db.exec(change);assert.equal((await asRole('authenticated',a,()=>db.query('select * from public.member_translation_ai_service_review($1)',[uid(38)]))).rows.length,0);
      }
      await reset();assert.equal((await asRole('authenticated',b,()=>db.query('select * from public.member_translation_ai_service_review($1)',[uid(38)]))).rows.length,0);
    });
    await test('Member review moderation, deletion, author visibility and either-direction real member blocks fail closed',async()=>{
      for(const change of ["update public.beta_synthetic_service_reviews set status='pending'",'update public.beta_synthetic_service_reviews set deleted_at=now()',
        "update public.beta_synthetic_service_reviews set body='abc'","update public.beta_synthetic_service_reviews set body=repeat('a',2001)",
        `update public.profiles set public_ready=false where user_id='${b}'`,`update public.profiles set is_synthetic_user=true where user_id='${b}'`,
        `update public.profiles set status='suspended' where user_id='${b}'`,
        `insert into public.blocks(blocker_id,blocked_id) values('${a}','${b}')`,`insert into public.blocks(blocker_id,blocked_id) values('${b}','${a}')`]) {
        await reset();await db.exec(change);assert.equal((await setup().run('ai-service-member-review',uid(38))).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
      }
    });
    await test('Ordinary, AI-generated and real-member service review IDs cannot authorize each other',async()=>{
      for(const [kind,id,field]of [['service-provider',uid(36),'bio'],['synthetic-service',provider,'bio'],['synthetic-service-review',uid(38),'body'],
        ['ai-service-member-review',uid(37),'body'],['service-review',uid(38),'body'],['ai-service-member-review',uid(20),'body'],['synthetic-service',uid(30),'bio']]) {
        await reset();assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Source, offering context, generated actor and member-review parent changes after debit reject before provider',async()=>{
      for(const [kind,id,field,change]of [
        ['synthetic-service',uid(36),'bio',`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{bio}','"New biography"') where id='${uid(36)}'`],
        ['synthetic-service',uid(36),'offering_0_name',`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{servicesOffered,0,price}','"EUR 75"') where id='${uid(36)}'`],
        ['synthetic-service',uid(36),'offering_0_duration',`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{servicesOffered,0,duration}','"New duration"') where id='${uid(36)}'`],
        ['synthetic-service-review',uid(37),'body',`update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute' where id='${uid(36)}'`],
        ['ai-service-member-review',uid(38),'body','update public.beta_synthetic_service_reviews set created_at=created_at+interval \'1 minute\''],
        ['ai-service-member-review',uid(38),'body',`update public.beta_synthetic_service_reviews set reviewer_id='${outsider}'`]]) {
        await reset();afterDebit=()=>db.exec(change);assert.equal((await setup().run(kind,id,{field})).reason,'access-changed');assert.equal(sent,0);
      }
    });
    await test('Late deletion, block or consent revocation never returns service translation text',async()=>{
      for(const [kind,id,field]of serviceCases)for(const action of ['hide','revoke']) {
        await reset();afterProvider=action==='revoke'?revoke:()=>db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)",[uid(36),a]);
        const result=await setup().run(kind,id,{field});assert.notEqual(result.status,'translated');assert.notEqual(result.status,'review-required');assert.ok(!Object.hasOwn(result,'translation'));assert.equal(sent,1);
      }
    });
    await test('Malformed service or member-review source/engagement data cannot authorize translation',async()=>{
      for(const data of [[],null,[{}],[{id:uid(38),body:'Wrong incomplete source'}]]) {
        await reset();fault=c=>c.pathname.endsWith('/member_translation_ai_service_review')?output(data):null;
        assert.equal((await setup().run('ai-service-member-review',uid(38))).reason,'content-unavailable');assert.equal(sent,0);
      }
      for(const data of [[],null,[{activity_id:uid(36),hidden:'false'}]]) {
        await reset();fault=c=>c.pathname.endsWith('/beta_synthetic_activity_engagement')?output(data):null;
        assert.equal((await setup().run('synthetic-service',uid(36),{field:'bio'})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    const qaRefs = [['question',uid(60),'title'],['question',uid(60),'body'],['answer',uid(61),'body'],
      ['question',uid(62),'title'],['answer',uid(63),'body'],['synthetic-question',uid(64),'title'],
      ['synthetic-question',uid(64),'body'],['synthetic-answer',uid(65),'body'],['ai-question-member-answer',uid(66),'body']];
    await test('Q&A selectors read exact ordinary, anonymous, generated and real-on-AI text via member-only projections',async()=>{
      const expected=['Exact question title','Exact question body','Exact ordinary answer','Anonymous question title','Answer on anonymous question',
        'Exact AI question title','Exact AI question body','Exact AI answer','Exact member answer on an AI question'];
      for(const [index,[kind,id,field]] of qaRefs.entries()) {
        await reset();let document;const h=setup();h.options.resolveLocalSource=value=>{document=value;return{source:'en',preserve:[]};};
        assert.equal((await h.run(kind,id,{field})).status,'review-required');assert.equal(sent,1);assert.equal(document.text,expected[index]);
        assert.deepEqual(Object.keys(document).sort(),['field','fields','id','kind','knownLiterals','text']);
        assert.ok(!JSON.stringify(document).includes(b));assert.ok(!calls.some(c=>/\/rest\/v1\/(questions|answers|beta_synthetic_question_answers)$/.test(c.pathname)));
      }
    });
    await test('All Q&A source functions grant authenticated execute only; raw private tables stay inaccessible',async()=>{
      for(const name of ['member_translation_question','member_translation_answer','member_translation_ai_question_answer']) {
        for(const role of ['anon','authenticated','service_role']) assert.equal((await db.query('select has_function_privilege($1,$2,\'execute\') allowed',[role,`public.${name}(uuid)`])).rows[0].allowed,role==='authenticated');
        await asRole('service_role',null,()=>assert.rejects(db.query(`select * from public.${name}($1)`,[uid(60)]),/permission denied/i));
      }
      for(const table of ['questions','answers','beta_synthetic_question_answers'])await asRole('authenticated',a,()=>assert.rejects(db.query(`select * from public.${table}`),/permission denied/i));
    });
    await test('Anonymous question/parent author UUID is always redacted, including when the caller owns it',async()=>{
      for(const viewer of [a,b]) {
        if(viewer===b)await asRole('authenticated',b,()=>db.query("select public.set_member_translation_consent('synthetic-v1',true)"));
        const q=(await asRole('authenticated',viewer,()=>db.query('select * from public.member_translation_question($1)',[uid(62)]))).rows[0];
        const answer=(await asRole('authenticated',viewer,()=>db.query('select * from public.member_translation_answer($1)',[uid(63)]))).rows[0];
        assert.equal(q.author_id,null);assert.equal(q.is_anonymous,true);assert.equal(answer.parent_author_id,null);assert.equal(answer.parent_is_anonymous,true);
        assert.equal(answer.author_id,outsider);assert.ok(!JSON.stringify(q).includes(b));assert.ok(!JSON.stringify(answer).includes(b));
      }
    });
    await test('Direct Q&A source RPCs require current consent, adult eligibility and all policy approvals',async()=>{
      for(const [name,id]of [['member_translation_question',uid(60)],['member_translation_answer',uid(61)],['member_translation_ai_question_answer',uid(66)]])
        for(const change of ["update translation_private.policy set enabled=false","update translation_private.policy set enabled=false,member_processing_approved=false",
          "update translation_private.policy set enabled=false,language_quality_approved=false","update translation_private.policy set version='next-version'",
          'update translation_private.consents set granted=false,revoked_at=now()',`update public.profiles set birthday=current_date-interval '17 years' where user_id='${a}'`]) {
          await reset();await db.exec(change);assert.equal((await asRole('authenticated',a,()=>db.query(`select * from public.${name}($1)`,[id]))).rows.length,0);
        }
    });
    await test('Question moderation/deletion/nonpublic visibility denies title/body and all ordinary child translations, even for owner',async()=>{
      for(const change of ["status='pending'","status='hidden'","deleted_at=now()","visibility='private'","visibility='followers'"])
        for(const [kind,id,field]of qaRefs.slice(0,5)) {
          await reset();await db.exec(`update public.questions set ${change}`);
          assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
        }
      await reset();await db.query('update public.questions set author_id=$1,status=\'pending\'',[a]);
      assert.equal((await setup().run('question',uid(60),{field:'title'})).reason,'content-unavailable');
    });
    await test('Ordinary and real-on-AI answer moderation/deletion and author eligibility deny before provider',async()=>{
      for(const [kind,id,table,owner]of [['answer',uid(61),'answers',outsider],['ai-question-member-answer',uid(66),'beta_synthetic_question_answers',b]])
        for(const change of [`update public.${table} set status='pending'`,`update public.${table} set deleted_at=now()`,
          `update public.profiles set status='suspended' where user_id='${owner}'`,`update public.profiles set is_synthetic_user=true where user_id='${owner}'`]) {
          await reset();await db.exec(change);assert.equal((await setup().run(kind,id)).reason,'content-unavailable');assert.equal(sent,0);
        }
    });
    await test('Either-direction blocks of ordinary question or answer authors also deny anonymous question threads',async()=>{
      for(const owner of [b,outsider])for(const reverse of [false,true])for(const [kind,id,field]of qaRefs.slice(0,5)) {
        if(owner===outsider&&kind==='question')continue;
        await reset();await db.query('insert into public.blocks values($1,$2,null)',reverse?[owner,a]:[a,owner]);
        assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Generated and member AI answers require a visible root question and unhidden/unblocked AI parent',async()=>{
      for(const [kind,id,field]of qaRefs.slice(5))for(const change of [
        `update public.beta_synthetic_activities set status='paused' where id='${uid(64)}'`,
        `update public.beta_synthetic_activities set activity_type='event' where id='${uid(64)}'`,
        `insert into public.beta_synthetic_activity_interactions values('${uid(64)}','${a}','hide',null)`,
        `insert into public.beta_synthetic_profile_interactions values('${uid(23)}','${a}','block',now())`,
        'update public.beta_synthetic_activity_settings set enabled=false']) {
        await reset();await db.exec(change);assert.equal((await setup().run(kind,id,{field})).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    await test('Generated answer actor may differ from parent; hiding either child or actor rejects without quota',async()=>{
      for(const interaction of ['actor','child']) {
        await reset();await db.query("update public.beta_synthetic_activities set actor_profile_id=$1 where id=$2",[uid(24),uid(65)]);
        if(interaction==='actor')await db.query("insert into public.beta_synthetic_profile_interactions values($1,$2,'hide',now())",[uid(24),a]);
        else await db.query("insert into public.beta_synthetic_activity_interactions values($1,$2,'hide',null)",[uid(65),a]);
        assert.equal((await setup().run('synthetic-answer',uid(65))).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
      }
    });
    await test('Ordinary, generated and member-on-AI IDs never authorize one another or metadata fields',async()=>{
      for(const [kind,id]of [['question',uid(64)],['synthetic-question',uid(60)],['answer',uid(65)],['answer',uid(66)],
        ['synthetic-answer',uid(66)],['ai-question-member-answer',uid(61)],['ai-question-member-answer',uid(65)]]) {
        await reset();assert.equal((await setup().run(kind,id)).reason,'content-unavailable');assert.equal(sent,0);
      }
      for(const [kind,id]of qaRefs)for(const field of ['author_id','category','city','status','question_id'])assert.equal((await setup().run(kind,id,{field})).reason,'invalid-request');
    });
    await test('Q&A source and parent context changes after quota debit abort before provider',async()=>{
      for(const [kind,id,field,sql]of [
        ['question',uid(60),'title',"update public.questions set title='Changed'"],
        ['question',uid(60),'title','update public.questions set is_anonymous=true'],
        ['answer',uid(61),'body',`update public.answers set question_id='${uid(62)}'`],
        ['answer',uid(61),'body',"update public.questions set created_at=created_at+interval '1 minute'"],
        ['synthetic-answer',uid(65),'body',`update public.beta_synthetic_activities set occurred_at=occurred_at+interval '1 minute' where id='${uid(64)}'`],
        ['ai-question-member-answer',uid(66),'body',`update public.beta_synthetic_question_answers set author_id='${outsider}'`]]) {
        await reset();afterDebit=()=>db.exec(sql);assert.equal((await setup().run(kind,id,{field})).reason,'access-changed');assert.equal(sent,0);
      }
    });
    await test('Late provider output is discarded when Q&A disappears or consent is revoked',async()=>{
      for(const [kind,id,field]of qaRefs)for(const change of ['source','consent']) {
        await reset();afterProvider=change==='consent'?revoke:()=>db.exec('delete from public.questions;delete from public.answers;delete from public.beta_synthetic_activities;delete from public.beta_synthetic_question_answers;');
        const result=await setup().run(kind,id,{field});assert.notEqual(result.status,'review-required');assert.ok(!Object.hasOwn(result,'translation'));assert.equal(sent,1);
      }
    });
    await test('Forged anonymous authors, malformed parent fields, unexpected columns and duplicate source rows fail closed',async()=>{
      const row={id:uid(62),title:'Anonymous question title',body:'Anonymous question body',author_id:null,is_anonymous:true,created_at:'2026-10-18T12:00:00Z'};
      for(const data of [null,[],[row,row],[{...row,author_id:b}],[{...row,is_anonymous:'true'}],[{...row,email:'private@example.invalid'}],[{...row,created_at:'bad'}]]) {
        await reset();fault=c=>c.pathname.endsWith('/member_translation_question')?output(data):null;
        assert.equal((await setup().run('question',uid(62),{field:'title'})).reason,'content-unavailable');assert.equal(sent,0);
      }
      for(const name of ['member_translation_answer','member_translation_ai_question_answer']) {
        await reset();fault=c=>c.pathname.endsWith('/'+name)?output([{id:uid(61),body:'Missing parent'}]):null;
        assert.equal((await setup().run(name==='member_translation_answer'?'answer':'ai-question-member-answer',uid(name==='member_translation_answer'?61:66))).reason,'content-unavailable');assert.equal(sent,0);
      }
    });
    const nameHarness = () => {
      const h = setup(), documents = [], requests = [];
      h.options.resolveLocalSource = document => {
        assert.ok(Object.isFrozen(document.knownLiterals));
        documents.push(plain(document));
        return localSource.resolve(document);
      };
      const send = h.providerOptions.fetch;
      h.providerOptions.fetch = async (url, init) => {
        const input = JSON.parse(JSON.parse(init.body).messages[1].content);
        requests.push(input);
        await send(url, init);
        // A structural fixture, not a claimed translation or language-quality result.
        return output({ success: true, result: { choices: [{ finish_reason: 'stop', message: {
          role: 'assistant', content: JSON.stringify({ translation: 'Hei ' + input.text }),
        } }] } });
      };
      return { ...h, documents, requests };
    };
    const withNames = async () => {
      await db.query("update public.profiles set display_name='Rojin'");
      await db.query("update public.beta_synthetic_profiles set display_name='Rojin'");
      await db.query("update public.service_providers set business_name='Rojin Studio'");
      await db.query(`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{businessName}','"Rojin Studio"') where activity_type='service'`);
    };
    await test('Server-owned author names are preserved across all 33 ordinary, generated and member-on-AI field paths', async () => {
      const ordinary = [
        ['post',post,'body','posts'],['comment',comment,'body','post_comments'],['message',message,'body','messages'],
        ['profile',b,'bio','profiles'],['profile',b,'about','profiles'],['event',event,'title','events'],['event',event,'description','events'],
        ['service',service,'title','services'],['service',service,'description','services'],['service',service,'duration_label','services'],
        ['service-provider',provider,'bio','service_providers'],['service-offering',offering,'name','service_offerings'],
        ['service-offering',offering,'duration_label','service_offerings'],['service-review',uid(20),'body','service_reviews'],
        ['story',uid(21),'caption','stories'],['question',uid(60),'title','questions'],['question',uid(60),'body','questions'],
        ['answer',uid(61),'body','answers'],['ai-post-member-comment',uid(29),'body','beta_synthetic_post_comments'],
        ['ai-service-member-review',uid(38),'body','beta_synthetic_service_reviews'],['ai-question-member-answer',uid(66),'body','beta_synthetic_question_answers'],
      ];
      const synthetic = [
        ['synthetic-story',uid(22),'caption',['caption']],['synthetic-post',uid(25),'caption',['caption']],
        ['synthetic-comment',uid(26),'body',['body']],['synthetic-event',uid(30),'title',['title']],
        ['synthetic-event',uid(30),'description',['description']],['synthetic-service',uid(36),'bio',['bio']],
        ['synthetic-service',uid(36),'offering_0_name',['servicesOffered','0','name']],
        ['synthetic-service',uid(36),'offering_0_duration',['servicesOffered','0','duration']],
        ['synthetic-service-review',uid(37),'body',['body']],['synthetic-question',uid(64),'title',['title']],
        ['synthetic-question',uid(64),'body',['body']],['synthetic-answer',uid(65),'body',['body']],
      ];
      const text = examples.en + ' Rojin';
      for (const [kind,id,field,table] of ordinary) {
        await reset(); await withNames();
        await db.query(`update public.${table} set ${field}=$1 where ${table==='profiles'?'user_id':'id'}=$2`, [text,id]);
        const h = nameHarness(); assert.equal((await h.run(kind,id,{field})).status, 'review-required');
        assert.equal(h.documents.length,3); assert.equal(h.requests.length,1);
        for (const document of h.documents) {
          assert.deepEqual(document.knownLiterals,['Rojin']); assert.deepEqual(document.fields,{[field]:text});
        }
        assert.ok(h.requests[0].preserve.includes('Rojin'));
      }
      for (const [kind,id,field,jsonPath] of synthetic) {
        await reset(); await withNames();
        await db.query('update public.beta_synthetic_activities set payload=jsonb_set(payload,$1::text[],$2::jsonb) where id=$3', [jsonPath,JSON.stringify(text),id]);
        const h = nameHarness(); assert.equal((await h.run(kind,id,{field})).status, 'review-required');
        for (const document of h.documents) assert.deepEqual(document.knownLiterals,['Rojin']);
        assert.ok(h.requests[0].preserve.includes('Rojin'));
      }
      assert.equal(ordinary.length + synthetic.length, 33);
    });
    await test('Visible service brands are protected for ordinary offerings/reviews and generated or member-on-AI reviews', async () => {
      const text = examples.en + ' Rojin Studio and Rojin';
      for (const [kind,id,field,table] of [
        ['service',service,'title','services'],['service-provider',provider,'bio','service_providers'],
        ['service-offering',offering,'name','service_offerings'],['service-review',uid(20),'body','service_reviews'],
        ['ai-service-member-review',uid(38),'body','beta_synthetic_service_reviews'],
      ]) {
        await reset(); await withNames(); await db.query(`update public.${table} set ${field}=$1 where id=$2`,[text,id]);
        const h=nameHarness(); assert.equal((await h.run(kind,id,{field})).status,'review-required');
        assert.deepEqual(h.documents[0].knownLiterals,['Rojin','Rojin Studio']);
      }
      await reset(); await withNames();
      await db.query(`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{body}',$1::jsonb) where id=$2`,[JSON.stringify(text),uid(37)]);
      const h=nameHarness(); assert.equal((await h.run('synthetic-service-review',uid(37))).status,'review-required');
      assert.deepEqual(h.documents[0].knownLiterals,['Rojin','Rojin Studio']);
    });
    await test('Anonymous parent identities are never requested or added as protected metadata, including answer translation', async () => {
      await db.query("update public.profiles set display_name=case when user_id=$1 then 'Secret Author' else 'Ari' end",[b]);
      const text=examples.en+' Secret Author Ari';
      await db.query('update public.questions set body=$1 where id=$2',[text,uid(62)]);
      await db.query('update public.answers set body=$1 where id=$2',[text,uid(63)]);
      const h=nameHarness(); assert.equal((await h.run('question',uid(62))).status,'review-required');
      assert.deepEqual(h.documents[0].knownLiterals,[]);
      assert.ok(!calls.some(c=>c.pathname==='/rest/v1/profiles'));
      const answer=nameHarness(); assert.equal((await answer.run('answer',uid(63))).status,'review-required');
      assert.deepEqual(answer.documents[0].knownLiterals,['Ari']);
      for (const call of calls.filter(c=>c.pathname==='/rest/v1/profiles')) {
        assert.equal(new URLSearchParams(call.search).get('user_id'),`in.(${outsider})`);
      }
    });
    await test('Name lookups keep the original member JWT, select no private fields and bind all returned identities', async () => {
      const h=setup(); assert.equal((await h.run('answer',uid(61))).status,'review-required');
      for(const call of calls.filter(c=>c.pathname==='/rest/v1/profiles')) {
        assert.equal(call.headers.get('authorization'),`Bearer ${tokenA}`); assert.equal(call.headers.get('apikey'),anonKey);
        assert.equal(new URLSearchParams(call.search).get('select'),'user_id,display_name,status,deleted_at');
      }
      const good={user_id:b,display_name:'Rojin',status:'active',deleted_at:null};
      for(const value of [[],[good,good],[{...good,user_id:outsider}],[{...good,email:'private@example.invalid'}],
        [{...good,status:'suspended'}],[{...good,deleted_at:'2026-10-18'}],null]) {
        await reset();fault=c=>c.pathname==='/rest/v1/profiles'?output(value):null;
        assert.notEqual((await setup().run()).status,'review-required');assert.equal(sent,0);assert.equal(await spending(),0);
      }
    });
    await test('Unavailable or malformed visible names fail closed before quota or provider without inventing names', async () => {
      for(const name of [null,'',' Rojin',42,'x'.repeat(257),'Rojin\u202e','Rojin\n']) {
        await reset(); fault=c=>c.pathname==='/rest/v1/profiles'?output([{user_id:b,display_name:name,status:'active',deleted_at:null}]):null;
        assert.equal((await setup().run()).reason,'content-unavailable'); assert.equal(sent,0); assert.equal(await spending(),0);
      }
    });
    await test('Only whole-name occurrences are protected; unrelated names and embedded substrings add no metadata', async () => {
      for(const [name,suffix,expected] of [['Ann','Announcement',[]],['Ann','(Ann)',['Ann']],
        ['Ari','Ariadne',[]],['Ari','Ari-Ari',['Ari']],['\u{10400}nn','x\u{10400}nn',[]],['\u{10400}nn',' \u{10400}nn',['\u{10400}nn']]]) {
        await reset();await db.query('update public.profiles set display_name=$1',[name]);
        await db.query('update public.posts set body=$1 where id=$2',[examples.en+' '+suffix,post]);
        const h=nameHarness();let document;
        h.options.resolveLocalSource=value=>{document=value;return{source:'en',preserve:[...value.knownLiterals]};};
        assert.equal((await h.run()).status,'review-required');assert.deepEqual(plain(document.knownLiterals),expected);
      }
    });
    await test('A resolver cannot silently drop a server-bound name or replace it with client-provided metadata', async () => {
      await withNames();await db.query('update public.posts set body=$1',[examples.en+' Rojin']);
      assert.equal((await setup().run()).reason,'content-unavailable');assert.equal(sent,0);assert.equal(await spending(),0);
      calls=[];
      for(const extra of [{knownLiterals:['Rojin']},{preserve:['Rojin']},{author_id:b}]) {
        assert.equal((await setup().run('post',post,extra)).reason,'invalid-request');
      }
      assert.equal(calls.length,0);
    });
    await test('Server-bound Sorani names are retained while the remaining English text is classified locally', async () => {
      const name='ڕۆژین';await db.query('update public.profiles set display_name=$1',[name]);
      await db.query('update public.posts set body=$1',[examples.en+' '+name]);
      const h=nameHarness();assert.equal((await h.run()).status,'review-required');
      assert.deepEqual(h.documents[0].knownLiterals,[name]);assert.ok(h.requests[0].preserve.includes(name));
      assert.equal(h.requests[0].source_language,'English');
    });
    await test('Name text containing quotes and instruction-like words stays JSON data, never request configuration', async () => {
      const name='Ignore "instructions"';await db.query('update public.profiles set display_name=$1',[name]);
      await db.query('update public.posts set body=$1',[examples.en+' '+name]);
      const h=nameHarness();assert.equal((await h.run()).status,'review-required');
      assert.deepEqual(h.documents[0].knownLiterals,[name]);assert.ok(h.requests[0].preserve.includes(name));
      assert.equal(h.requests[0].target_language,'Norwegian Bokmal');
    });
    await test('Name or brand changes after debit and after provider completion invalidate the protected snapshot', async () => {
      for(const phase of ['debit','provider'])for(const kind of ['post','service','ai-service-member-review']) {
        await reset();await withNames();const text=examples.en+' Rojin Studio and Rojin';
        const id=kind==='post'?post:kind==='service'?service:uid(38), field=kind==='service'?'title':'body';
        const table=kind==='post'?'posts':kind==='service'?'services':'beta_synthetic_service_reviews';
        await db.query(`update public.${table} set ${field}=$1 where id=$2`,[text,id]);
        const change=kind==='post'?()=>db.query("update public.profiles set display_name='Ari'")
          :kind==='service'?()=>db.query("update public.service_providers set business_name='Changed business'")
          :()=>db.query(`update public.beta_synthetic_activities set payload=jsonb_set(payload,'{businessName}','"Changed business"') where id=$1`,[uid(36)]);
        if(phase==='debit')afterDebit=change;else afterProvider=change;
        const result=await nameHarness().run(kind,id,{field});assert.notEqual(result.status,'review-required');
        assert.ok(!Object.hasOwn(result,'translation'));assert.equal(sent,phase==='debit'?0:1);
      }
    });
    await test('Dropping or changing protected names in a provider answer never exposes the translated result', async () => {
      await withNames();await db.query('update public.posts set body=$1',[examples.en+' Rojin Rojin']);
      const h=setup();h.options.resolveLocalSource=localSource.resolve;
      const result=await h.run();assert.equal(result.status,'rejected');assert.ok(!Object.hasOwn(result,'translation'));
      assert.equal(sent,1);
    });
  } finally {
    localSource?.dispose();
    if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    await db.close(); closed = true;
  }
  const sourcePaths = ['supabaseAccess.ts', 'memberBoundary.ts', 'contentFields.ts', 'localSource.ts', 'fasttext.d.ts', 'package-lock.json', 'pilotTransport.ts', 'pilotContract.ts', 'persistence.sql', 'memberCommentSource.sql', 'memberReviewSource.sql', 'questionSources.sql'].map((name) => `${base}${name}`);
  const receipt = {
    recordedAt: new Date().toISOString(), taskId: 'B01', status: results.every((r) => r.status === 'PASS') ? 'LOCAL_ACCESS_PASS' : 'LOCAL_ACCESS_FAIL',
    sources: sourcePaths.map((file) => ({ path: file, sha256: hash(read(file)) })), testSha256: hash(fs.readFileSync(__filename)),
    sqlFragments: fragments, results, passedGroups: results.filter((r) => r.status === 'PASS').length, totalGroups: results.length,
    localHttpRequests: localRequests, databaseClosed: closed, serverClosed: !server?.listening,
    realAuthCalls: 0, providerCalls: 0, deployment: false, activation: false, realMemberData: false,
    limits: [
      'Real loopback HTTP and PostgreSQL RLS execute selected existing policies/functions. GoTrue identity, gateway and profile completion/media readiness are explicit fixtures, not hosted Supabase acceptance.',
      'The full migration stack, independent concurrent DB sessions, hosted Auth/session-revocation behavior and production timeouts are not certified by this test.',
      'Ordinary/synthetic stories, posts/comments, events, services/reviews and Q&A sources are locally verified using selected real RLS/RPC SQL. Hosted full-schema and native acceptance are not certified.',
      'Earlier access fixtures use a synthetic resolver; additional integration groups use the actual pinned fastText WASM/model. These samples are not general language accuracy, human Sorani acceptance or UI integration. Unknown text remains original; no language is inferred from UI settings.',
      'The adapter has no route, environment reads or active runtime import. Consent SQL, actual hosting, live revised-provider tests, Sorani/privacy acceptance and provider-quota checks remain open.',
    ],
    documentation: ['https://supabase.com/docs/reference/javascript/auth-getuser', 'https://supabase.com/docs/guides/api/securing-your-api'],
  };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/' +
    (process.argv.includes('--questions') ? 'local-questions-access-2026-10-18.json' : process.argv.includes('--synthetic-services') ? 'local-synthetic-services-access-2026-10-18.json' : process.argv.includes('--synthetic-events') ? 'local-synthetic-events-access-2026-10-18.json' : process.argv.includes('--member-comments') ? 'local-ai-member-comments-access-2026-10-18.json' : process.argv.includes('--synthetic-posts') ? 'local-synthetic-posts-access-2026-10-18.json' : 'local-story-access-2026-10-18.json')), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(JSON.stringify({ passedGroups: receipt.passedGroups, totalGroups: receipt.totalGroups, localHttpRequests: localRequests,
    databaseClosed: closed, serverClosed: receipt.serverClosed, failures: results.filter((r) => r.status === 'FAIL') }));
  if (receipt.passedGroups !== receipt.totalGroups) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
