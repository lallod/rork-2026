const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, readState: readActiveState, validateApplied } = require('./a06-activate-stage-ai-safety-restoration.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { validateRequest: preferenceRequest, app: preferencesApp } = require('./a06-stage-ai-profile-preferences-check.cjs');
const RPCS = ['beta_synthetic_user_profile_ids', 'beta_synthetic_profile_engagement', 'set_beta_synthetic_profile_interaction', 'beta_synthetic_user_activity_ids', 'set_beta_synthetic_activity_interaction', 'beta_synthetic_public_activities', 'beta_synthetic_activity_engagement'];
const TABLES = ['blocks', 'profile_hides', 'user_settings', 'dating_preferences', 'beta_synthetic_profile_interactions', 'beta_synthetic_activity_interactions', 'post_hides'];
async function readState(db) {
  const active = await readActiveState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname", [RPCS])).rows;
  assert.equal(functions.length, RPCS.length);
  return { active, data, functions };
}
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN);
  assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (u.pathname.startsWith('/auth/v1/')) return authRequest(route, { method, token, body }, s);
  const actor = s.fixtures.find(f => f.token === token);
  assert.ok(actor || token === s.anon); assert.notEqual(token, s.service);
  const exact = keys => assert.deepEqual(Object.keys(body).sort(), keys.sort());
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST'); assert.equal(u.search, '');
    const name = u.pathname.slice('/rest/v1/rpc/'.length);
    switch (name) {
      case 'beta_synthetic_user_profile_ids':
        exact(['interaction_type_value']); assert.ok(['hide', 'block', 'follow'].includes(body.interaction_type_value)); return;
      case 'beta_synthetic_profile_engagement':
        exact(['profile_ids']); assert.deepEqual(body.profile_ids, [s.aiId]); return;
      case 'set_beta_synthetic_profile_interaction':
        exact(['profile_id_value', 'interaction_type_value', 'enabled_value']);
        assert.ok([s.aiId, s.unknownId].includes(body.profile_id_value));
        assert.ok(['hide', 'block', 'follow'].includes(body.interaction_type_value)); assert.equal(typeof body.enabled_value, 'boolean'); return;
      case 'beta_synthetic_user_activity_ids':
        exact(['interaction_type_value', 'activity_type_value']);
        assert.ok(['hide', 'like'].includes(body.interaction_type_value)); assert.equal(body.activity_type_value, 'post'); return;
      case 'set_beta_synthetic_activity_interaction':
        exact(['activity_id_value', 'interaction_type_value', 'enabled_value', 'reaction_value']);
        assert.ok([s.postId, s.unknownId].includes(body.activity_id_value));
        assert.ok(['hide', 'like'].includes(body.interaction_type_value));
        assert.equal(typeof body.enabled_value, 'boolean'); assert.equal(body.reaction_value, null); return;
      case 'beta_synthetic_public_activities':
        exact(['activity_type_value', 'parent_activity_id_value', 'activity_id_value', 'result_limit']);
        assert.equal(body.activity_type_value, 'post'); assert.equal(body.parent_activity_id_value, null);
        assert.equal(body.activity_id_value, s.postId); assert.equal(body.result_limit, 1); return;
      case 'beta_synthetic_activity_engagement':
        exact(['activity_ids']); assert.deepEqual(body.activity_ids, [s.postId]); return;
      default: throw Error('Unapproved RPC');
    }
  }
  if (u.pathname === '/rest/v1/post_hides') {
    assert.ok(actor); assert.equal(method, 'GET'); assert.equal(body, undefined);
    assert.deepEqual([...u.searchParams.keys()].sort(), ['select', 'user_id']);
    assert.equal(u.searchParams.get('select'), 'post_id'); assert.equal(u.searchParams.get('user_id'), 'eq.' + actor.id); return;
  }
  return preferenceRequest(route, { method, token, body }, s);
}
function app(client, f) {
  const root = 'rork-2026-main/expo/lib/api/', config = { isSupabaseAuthEnabled: () => true, supabase: client };
  const wrapper = { async withPublicationAccount(id, run) {
    assert.equal(id, f.id); return run({ client, userId: id, assertCurrent() { assert.equal(id, f.id); } });
  } };
  const activities = loadSource(root + 'syntheticActivity.ts', { imports: { '@/lib/supabase/client': config } });
  const interactions = loadSource(root + 'syntheticInteractions.ts', { imports: {
    '@/lib/api/syntheticActivity': activities, '@/lib/api/publicationAccount': wrapper, '@/lib/supabase/client': config,
  } });
  const file = root + 'social.ts', source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['fetchLiveHiddenPostIds', 'hideLiveFeedPost', 'unhideLiveFeedPost'];
  const nodes = source.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text));
  assert.equal(nodes.length, names.length);
  const posts = evaluate(nodes.map(n => n.getText(source)).join('\n') + ';module.exports={' + names.join(',') + '};', file, {
    globals: { ...config, ...wrapper, ...interactions, isSyntheticActivityId: activities.isSyntheticActivityId },
  });
  return { preferences: preferencesApp(client, f), posts, interactions };
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), aiId: crypto.randomUUID(), postId: crypto.randomUUID(), unknownId: crypto.randomUUID(), fixtures: [], anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const identityKey = 'a06-ai-safety-restoration-' + s.runId;
  const directory = path.join('tmp/a06-ai-safety-restoration-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [], limits: [
    'Actual app settings functions with real Auth/HTTP. Publication account wrapper is isolated to a fixed fixture token; account switching has separate local tests.',
    'Paused AI profile hide/block and unavailable post restoration via app helpers, privacy and per-member ownership. No messaging/share block or native UI acceptance.',
    'No schema changes, production/admin/MFA, pool settings, schedules or deployment changes.',
  ] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  let httpCount = 0;
  const request = async (route, { method = 'GET', token = s.anon, body } = {}) => {
    validateRequest(route, { method, token, body }, s); httpCount++;
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === s.service ? s.service : s.anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), `HTTP ${r.status}: ${r.data?.code ?? r.data?.error ?? 'unknown'}`); return r.data; };
  const guardedFetch = async (input, init = {}) => {
    const u = new URL(typeof input === 'string' ? input : input.url), headers = new Headers(init.headers); assert.equal(u.origin, ORIGIN);
    validateRequest(u.pathname + u.search, { method: init.method ?? 'GET', token: headers.get('Authorization')?.replace(/^Bearer /, ''), body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined }, s);
    httpCount++; return fetch(input, { ...init, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
  };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  let before, phase = 'preflight'; save();
  try {
    await db.connect(); await observer.connect(); before = await readState(observer); validateApplied(before.active, fs.readFileSync(FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2));
    phase = 'fixtures';
    for (const label of ['owner', 'actor']) {
      const f = { label, email: `a06-reaction-${label}-${s.runId}@qa.invalid` }; s.fixtures.push(f);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: { email: f.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 reaction fixture' } } })).id;
      validateFixture((await identity(f.email)).rows[0], f, s.runId);
      result.fixtures = s.fixtures.map(({ id, label }) => ({ id, label })); save();
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='none',profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [f.id]);
      const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } })); assert.equal(session.user.id, f.id); f.token = session.access_token;
      const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url')); check(label + ': ordinary authenticated JWT', claims.role === 'authenticated' && claims.sub === f.id);
      f.client = createClient(ORIGIN, s.anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${f.token}` }, fetch: guardedFetch } });
      f.app = app(f.client, f);
    }
    await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [s.aiId, identityKey]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'post','{}',true,'available',now())", [s.postId, identityKey + '-post', s.aiId]);
    result.contentFixtures = { profile: s.aiId, post: s.postId }; save();
    phase = 'restoration-contracts';
    const [owner, actor] = s.fixtures, postId = 'ai:' + s.postId;
    const rpc = (name, body, who = owner) => request('/rest/v1/rpc/' + name, { method: 'POST', token: who.token, body });
    const profileWrite = (choice, enabled, who = owner, target = s.aiId) => rpc('set_beta_synthetic_profile_interaction', {
      profile_id_value: target, interaction_type_value: choice, enabled_value: enabled,
    }, who);
    const postWrite = (choice, enabled, who = owner, target = s.postId) => rpc('set_beta_synthetic_activity_interaction', {
      activity_id_value: target, interaction_type_value: choice, enabled_value: enabled, reaction_value: null,
    }, who);
    const profileIds = async (choice, who = owner) => must(await rpc('beta_synthetic_user_profile_ids', { interaction_type_value: choice }, who));
    const postIds = async (choice, who = owner) => must(await rpc('beta_synthetic_user_activity_ids', { interaction_type_value: choice, activity_type_value: 'post' }, who));
    const unavailable = (label, r) => check(label, r.status === 400 && r.data?.code === '22023');
    const forbidden = (label, r) => check(label, [401, 403].includes(r.status) && r.data?.code === '42501');
    const reset = async () => {
      const p = await db.query("update public.beta_synthetic_profiles set status='available' where id=$1 and identity_key=$2", [s.aiId, identityKey]);
      const a = await db.query("update public.beta_synthetic_activities set status='available',visible_to_users=true where id=$1 and seed_key=$2", [s.postId, identityKey + '-post']);
      assert.equal(p.rowCount, 1); assert.equal(a.rowCount, 1);
    };
    for (const choice of ['hide', 'block']) {
      await reset(); const key = choice === 'hide' ? 'hiddenProfileIds' : 'blockedProfileIds';
      for (const who of [owner, actor]) {
        const prefs = await who.app.preferences.updateLiveUserPreferences({ [key]: [s.aiId] }, who.id);
        check(choice + '/' + who.label + ': available app save', prefs[key].length === 1 && prefs[key][0] === s.aiId);
      }
      must(await profileWrite('follow', true));
      await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1 and identity_key=$2", [s.aiId, identityKey]);
      const prefs = await owner.app.preferences.fetchLiveUserPreferences(owner.id);
      check(choice + ': paused preference remains in app settings', prefs[key].length === 1 && prefs[key][0] === s.aiId);
      check(choice + ': paused profile engagement stays private', must(await rpc('beta_synthetic_profile_engagement', { profile_ids: [s.aiId] })).length === 0);
      check(choice + ': paused follow IDs stay private', (await profileIds('follow')).length === 0);
      unavailable(choice + ': follow removal not widened', await profileWrite('follow', false));
      const restored = await owner.app.preferences.updateLiveUserPreferences({ [key]: [] }, owner.id);
      check(choice + ': app restores paused profile', restored[key].length === 0 && (await profileIds(choice)).length === 0);
      check(choice + ': other member choice retained', (await profileIds(choice, actor)).some(row => row.profile_id === s.aiId));
      const neutral = must(await profileWrite(choice, false));
      check(choice + ': retry returns only neutral acknowledgement', Object.keys(neutral).sort().join(',') === 'count,enabled,interactionType,profileId' && neutral.count === 0 && neutral.enabled === false && neutral.profileId === s.aiId && neutral.interactionType === choice);
      unavailable(choice + ': cannot add on paused profile', await profileWrite(choice, true));
      await actor.app.preferences.updateLiveUserPreferences({ [key]: [] }, actor.id);
      check(choice + ': second member restores independently', (await profileIds(choice, actor)).length === 0);
    }
    for (const variant of ['paused-post', 'hidden-post', 'paused-author']) {
      await reset();
      for (const who of [owner, actor]) {
        const ids = await who.app.posts.hideLiveFeedPost(postId, who.id);
        check(variant + '/' + who.label + ': available app hide', ids.length === 1 && ids[0] === postId);
      }
      must(await postWrite('like', true));
      if (variant === 'paused-author') await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1 and identity_key=$2", [s.aiId, identityKey]);
      else if (variant === 'paused-post') await db.query("update public.beta_synthetic_activities set status='paused' where id=$1 and seed_key=$2", [s.postId, identityKey + '-post']);
      else await db.query("update public.beta_synthetic_activities set visible_to_users=false where id=$1 and seed_key=$2", [s.postId, identityKey + '-post']);
      const saved = await owner.app.posts.fetchLiveHiddenPostIds(owner.id);
      check(variant + ': unavailable hide remains in app', saved.length === 1 && saved[0] === postId);
      const publicBody = { activity_type_value: 'post', parent_activity_id_value: null, activity_id_value: s.postId, result_limit: 1 };
      for (const who of [owner, actor, { label: 'anonymous', token: s.anon }]) {
        const body = await rpc('beta_synthetic_public_activities', publicBody, who);
        const engagement = await rpc('beta_synthetic_activity_engagement', { activity_ids: [s.postId] }, who);
        if (who.token === s.anon) {
          forbidden(variant + '/anonymous: public reader denied', body);
          forbidden(variant + '/anonymous: engagement denied', engagement);
        } else {
          check(variant + '/' + who.label + ': public body unavailable', must(body).length === 0);
          check(variant + '/' + who.label + ': engagement unavailable', must(engagement).length === 0);
        }
      }
      check(variant + ': like IDs remain unavailable', (await postIds('like')).length === 0);
      check(variant + ': app unhide succeeds', (await owner.app.posts.unhideLiveFeedPost(postId, owner.id)).length === 0);
      const other = await actor.app.posts.fetchLiveHiddenPostIds(actor.id);
      check(variant + ': other member hide remains', other.length === 1 && other[0] === postId);
      const neutral = must(await postWrite('hide', false));
      check(variant + ': retry does not disclose aggregate', Object.keys(neutral).sort().join(',') === 'activityId,count,enabled,interactionType,reaction' && neutral.activityId === postId && neutral.interactionType === 'hide' && neutral.enabled === false && neutral.count === 0 && neutral.reaction === null);
      unavailable(variant + ': cannot add hide while unavailable', await postWrite('hide', true));
      unavailable(variant + ': like removal not widened', await postWrite('like', false));
      check(variant + ': second member app unhide succeeds', (await actor.app.posts.unhideLiveFeedPost(postId, actor.id)).length === 0);
    }
    for (const [label, call] of [
      ['profile hide', () => profileWrite('hide', false, owner, s.unknownId)],
      ['profile block', () => profileWrite('block', false, owner, s.unknownId)],
      ['post hide', () => postWrite('hide', false, owner, s.unknownId)],
    ]) for (let i = 0; i < 2; i++) {
      const value = must(await call()); check(label + ': unknown ID idempotent neutral reply/' + i, value.count === 0 && value.enabled === false);
    }
    for (const choice of ['hide', 'block']) forbidden('anonymous profile/' + choice + ': restoration denied', await profileWrite(choice, false, { token: s.anon }));
    forbidden('anonymous post: restoration denied', await postWrite('hide', false, { token: s.anon }));
    // Fixture moderation is privileged setup; the subsequent HTTP calls still use the member JWT.
    validateFixture((await identity(owner.email)).rows[0], owner, s.runId);
    await db.query('begin');
    try {
      await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.role','service_role',true)");
      const changed = await db.query("update public.profiles set status='suspended' where user_id=$1 and role='member'", [owner.id]);
      assert.equal(changed.rowCount, 1); await db.query('commit');
    } catch (error) { await db.query('rollback'); throw error; }
    const inactive = (label, r) => check(label, r.status === 400 && r.data?.code === 'P0001');
    for (const choice of ['hide', 'block']) inactive('inactive member profile/' + choice + ': restoration denied', await profileWrite(choice, false));
    inactive('inactive member post: restoration denied', await postWrite('hide', false));
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    try {
      for (const f of s.fixtures) {
        const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
        if (rows.length) { validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true; }
      }
      await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2', [s.aiId, identityKey]);
      for (const f of s.fixtures) {
        if (!f.cleanupValidated) { result.cleanup.push({ label: f.label, status: 'NOT_CREATED' }); continue; }
        must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
        const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.profile_hides where viewer_id=$1 or hidden_user_id=$1) as hides,
          (select count(*)::int from public.beta_synthetic_profiles where id=$2) as ai_profiles,
          (select count(*)::int from public.beta_synthetic_profile_interactions where profile_id=$2 or user_id=$1) as ai_choices,
          (select count(*)::int from public.beta_synthetic_activities where id=$3) as ai_posts,
          (select count(*)::int from public.beta_synthetic_activity_interactions where activity_id=$3 or user_id=$1) as ai_post_choices,
          (select count(*)::int from public.post_hides where user_id=$1) as post_hides`, [f.id, s.aiId, s.postId])).rows[0];
        assert.ok(Object.values(residue).every(n => n === 0), 'Fixture residues remain'); result.cleanup.push({ label: f.label, status: 'PASS', residue }); save();
      }
    } catch (error) { result.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(observer); validateApplied(after.active, fs.readFileSync(FILE, 'utf8'));
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent existing state unchanged', result.afterFingerprint === result.beforeFingerprint);
      fs.writeFileSync(path.join(directory, 'after.json'), JSON.stringify(after, null, 2));
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); await observer.end(); result.finishedAt = new Date().toISOString(); result.httpRequests = httpCount;
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, runId: s.runId, checks: result.checks.length, failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { validateRequest, readState, app };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
