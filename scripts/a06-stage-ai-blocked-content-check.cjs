const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, readState: readActiveState, validateApplied } = require('./a06-activate-stage-ai-blocked-content.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { validateRequest: preferenceRequest, app: preferencesApp } = require('./a06-stage-ai-profile-preferences-check.cjs');
const RPCS = ['set_beta_synthetic_activity_interaction', 'set_beta_synthetic_post_comment_reaction', 'create_beta_synthetic_post_comment', 'create_beta_synthetic_question_answer', 'upsert_beta_synthetic_service_review', 'delete_beta_synthetic_post_comment', 'delete_beta_synthetic_question_answer', 'delete_beta_synthetic_service_review'];
const TABLES = ['blocks', 'profile_hides', 'user_settings', 'dating_preferences', 'beta_synthetic_profile_interactions', 'beta_synthetic_activity_interactions', 'beta_synthetic_post_comments', 'beta_synthetic_post_comment_reactions', 'beta_synthetic_question_answers', 'beta_synthetic_service_reviews'];
async function readState(db) {
  const active = await readActiveState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname", [RPCS])).rows;
  assert.equal(functions.length, RPCS.length);
  return { active, data, functions };
}
const RESPONSE_TYPES = {
  comment: { create: 'create_beta_synthetic_post_comment', remove: 'delete_beta_synthetic_post_comment', parent: 'post', field: 'post_activity_id_value', idField: 'comment_id_value', table: 'beta_synthetic_post_comments', owner: 'author_id' },
  answer: { create: 'create_beta_synthetic_question_answer', remove: 'delete_beta_synthetic_question_answer', parent: 'question', field: 'question_activity_id_value', idField: 'answer_id_value', table: 'beta_synthetic_question_answers', owner: 'author_id' },
  review: { create: 'upsert_beta_synthetic_service_review', remove: 'delete_beta_synthetic_service_review', parent: 'service', field: 'service_activity_id_value', idField: 'review_id_value', table: 'beta_synthetic_service_reviews', owner: 'reviewer_id' },
};
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN);
  assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (u.pathname.startsWith('/auth/v1/')) return authRequest(route, { method, token, body }, s);
  assert.ok(typeof token === 'string' && token.length > 0 && (token === s.anon || s.fixtures.some(f => f.token === token)));
  assert.notEqual(token, s.service);
  const exact = keys => assert.deepEqual(Object.keys(body).sort(), keys.sort());
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST'); assert.equal(u.search, '');
    const name = u.pathname.slice('/rest/v1/rpc/'.length);
    if (name === 'beta_synthetic_user_profile_ids') {
      exact(['interaction_type_value']); assert.ok(['hide', 'block'].includes(body.interaction_type_value)); return;
    }
    if (name === 'beta_synthetic_profile_engagement') {
      exact(['profile_ids']); assert.equal(body.profile_ids.length, 1);
      assert.ok([s.aiId, s.recipientId].includes(body.profile_ids[0])); return;
    }
    if (name === 'set_beta_synthetic_profile_interaction') {
      exact(['profile_id_value', 'interaction_type_value', 'enabled_value']);
      assert.ok([s.aiId, s.recipientId].includes(body.profile_id_value)); assert.ok(['hide', 'block'].includes(body.interaction_type_value));
      assert.equal(typeof body.enabled_value, 'boolean'); return;
    }
    if (name === 'set_beta_synthetic_activity_interaction') {
      exact(['activity_id_value', 'interaction_type_value', 'enabled_value', 'reaction_value']);
      assert.ok(['postId', 'storyId', 'aiCommentId', 'eventId', 'questionId', 'serviceId'].some(k => s[k] === body.activity_id_value));
      assert.ok(['like', 'rsvp', 'hide', 'save', 'view'].includes(body.interaction_type_value));
      assert.equal(typeof body.enabled_value, 'boolean'); assert.ok([null, 'like', 'love'].includes(body.reaction_value)); return;
    }
    if (name === 'set_beta_synthetic_post_comment_reaction') {
      exact(['post_activity_id_value', 'comment_id_value', 'liked_value']);
      assert.equal(body.post_activity_id_value, s.postId); assert.equal(body.comment_id_value, s.memberCommentId);
      assert.equal(typeof body.liked_value, 'boolean'); return;
    }
    for (const [key, spec] of Object.entries(RESPONSE_TYPES)) {
      if (name === spec.create) {
        exact([spec.field, 'body_value', ...(key === 'review' ? ['rating_value'] : [])]);
        assert.equal(body[spec.field], s[spec.parent + 'Id']);
        assert.ok(['Fixture original response', 'Fixture replacement response'].includes(body.body_value));
        if (key === 'review') assert.equal(body.rating_value, 5); return;
      }
      if (name === spec.remove) {
        exact([spec.field, spec.idField]); assert.equal(body[spec.field], s[spec.parent + 'Id']);
        assert.ok(s.created[key].has(body[spec.idField])); return;
      }
    }
    throw Error('Unapproved RPC');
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
  const extract = (file, names) => {
    const source = ts.createSourceFile(root + file, fs.readFileSync(root + file, 'utf8'), ts.ScriptTarget.Latest, true);
    const nodes = source.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text));
    assert.equal(nodes.length, names.length);
    return evaluate(nodes.map(n => n.getText(source)).join('\n') + ';module.exports={' + names.join(',') + '};', root + file, {
      globals: { ...config, ...wrapper, ...interactions, isSyntheticActivityId: activities.isSyntheticActivityId, rawSyntheticActivityId: activities.rawSyntheticActivityId, Crypto: crypto },
    });
  };
  return {
    preferences: preferencesApp(client, f), interactions,
    comments: extract('social.ts', ['isUuid', 'createLivePostComment', 'deleteLivePostComment', 'likeLivePostComment']),
    answers: extract('questions.ts', ['syntheticMemberAnswerRows', 'createLiveQuestionAnswer', 'deleteLiveQuestionAnswer']),
    reviews: extract('services.ts', ['syntheticMemberServiceReviewRows', 'createLiveServiceReview', 'deleteLiveServiceReview']),
  };
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), aiId: crypto.randomUUID(), postId: crypto.randomUUID(), eventId: crypto.randomUUID(), serviceId: crypto.randomUUID(), recipientId: crypto.randomUUID(), storyId: crypto.randomUUID(), questionId: crypto.randomUUID(), aiCommentId: crypto.randomUUID(), memberCommentId: crypto.randomUUID(), created: { comment: new Set(), answer: new Set(), review: new Set() }, fixtures: [], anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const identityKey = 'a06-ai-blocked-content-' + s.runId;
  const directory = path.join('tmp/a06-ai-blocked-content-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [], limits: [
    'Actual app settings functions with real Auth/HTTP. Publication account wrapper is isolated to a fixed fixture token; account switching has separate local tests.',
    'Blocked AI activity/comment reactions, RSVP, comments, answers and reviews with actual app write/delete functions. No native UI acceptance.',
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
    const [owner, actor] = s.fixtures;
    await db.query(`update public.profiles set birthday='1997-04-12',gender='female',bio='A06 disposable reaction fixture',about='A06 isolated reaction fixture for HTTP checks.',
      profile_visibility='everyone',interests=(select array_agg(label) from (select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) choices) where user_id=$1`, [actor.id]);
    await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reaction_http')", [actor.id]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
      select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reaction_http','{"fixture":true}'::jsonb
      from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`, [actor.id]);
    await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')", [actor.id, actor.id + '/a06-reaction.png']);
    check('Public launch-ready fixture comment author', (await db.query('select public.is_public_dating_profile($1) as ok', [actor.id])).rows[0].ok);
    for (const [id, suffix] of [[s.aiId, ''], [s.recipientId, '-recipient']]) {
      const inserted = await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [id, identityKey + suffix]);
      assert.equal(inserted.rowCount, 1);
    }
    for (const type of ['post', 'story', 'event', 'question', 'service']) await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,'{}',true,'available',now())", [s[type + 'Id'], identityKey + '-' + type, s.aiId, type]);
    await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,parent_activity_id,payload,visible_to_users,status,occurred_at) values($1,$2,$3,'post_comment',$4,'{}',true,'available',now())", [s.aiCommentId, identityKey + '-comment', s.recipientId, s.postId]);
    await db.query("insert into public.beta_synthetic_post_comments(id,post_activity_id,author_id,body,status) values($1,$2,$3,'Fixture original response','approved')", [s.memberCommentId, s.postId, actor.id]);
    result.contentFixtures = Object.fromEntries(['aiId', 'recipientId', 'postId', 'storyId', 'questionId', 'eventId', 'serviceId', 'aiCommentId', 'memberCommentId'].map(k => [k, s[k]])); save();
    phase = 'blocked-content-contracts';
    const rpc = (name, body, who = owner) => request('/rest/v1/rpc/' + name, { method: 'POST', token: who.token, body });
    const block = async (enabled, target = s.aiId) => {
      const prefs = await owner.app.preferences.updateLiveUserPreferences({ blockedProfileIds: enabled ? [target] : [] }, owner.id);
      check('App settings: ' + (enabled ? 'block saved' : 'block removed'), enabled ? prefs.blockedProfileIds.length === 1 && prefs.blockedProfileIds[0] === target : prefs.blockedProfileIds.length === 0);
    };
    const activity = (target, choice, enabled, who = owner, reaction = 'like') => who.app.interactions.setSyntheticActivityInteraction('ai:' + target, choice, enabled, who.id, choice === 'like' ? reaction : null);
    const dataState = async () => {
      const out = {};
      for (const table of TABLES.filter(t => t.startsWith('beta_'))) out[table] = (await observer.query(`select md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
      return JSON.stringify(out);
    };
    const deniedApp = async (label, call, expectedCode = '42501') => {
      const beforeData = await dataState(); let error;
      try { await call(); } catch (e) { error = e; }
      check(label + ': rejected by actual app function', error?.code === expectedCode);
      check(label + ': stored data unchanged', await dataState() === beforeData);
    };
    const reactions = [
      { name: 'post-like', call: (enabled, who, reaction) => activity(s.postId, 'like', enabled, who, reaction) },
      { name: 'story-like', call: (enabled, who, reaction) => activity(s.storyId, 'like', enabled, who, reaction) },
      { name: 'AI-comment-like', call: (enabled, who, reaction) => activity(s.aiCommentId, 'like', enabled, who, reaction) },
      { name: 'member-comment-like', call: (enabled, who = owner) => who.app.comments.likeLivePostComment('ai:' + s.postId, s.memberCommentId, who.id, enabled) },
      { name: 'event-rsvp', call: (enabled, who) => activity(s.eventId, 'rsvp', enabled, who) },
    ];
    const isEnabled = value => value.enabled ?? value.liked;
    for (const spec of reactions) {
      check(spec.name + ': app positive control', isEnabled(await spec.call(true)) === true);
      await block(true);
      await deniedApp(spec.name + '/blocked replacement', () => spec.call(true, owner, 'love'));
      check(spec.name + ': own removal allowed', isEnabled(await spec.call(false)) === false);
      await deniedApp(spec.name + '/blocked new', () => spec.call(true));
      check(spec.name + ': other member unaffected', isEnabled(await spec.call(true, actor)) === true);
      await spec.call(false, actor);
      await block(false);
      check(spec.name + ': unblock restores write', isEnabled(await spec.call(true)) === true);
      await spec.call(false);
    }
    await activity(s.aiCommentId, 'like', true); await block(true, s.recipientId);
    await deniedApp('AI comment/blocked child author', () => activity(s.aiCommentId, 'like', true, owner, 'love'));
    check('AI comment/blocked child author: own removal allowed', (await activity(s.aiCommentId, 'like', false)).enabled === false);
    check('Blocked child author: parent remains interactable', (await activity(s.postId, 'like', true)).enabled === true);
    await activity(s.postId, 'like', false); await block(false);
    check('Child-author unblock restores write', (await activity(s.aiCommentId, 'like', true)).enabled === true);
    await activity(s.aiCommentId, 'like', false);
    const create = async (key, who = owner, body = 'Fixture original response') => {
      const value = key === 'comment' ? await who.app.comments.createLivePostComment('ai:' + s.postId, body, who.id)
        : key === 'answer' ? await who.app.answers.createLiveQuestionAnswer('ai:' + s.questionId, body, who.id)
        : await who.app.reviews.createLiveServiceReview('ai:' + s.serviceId, body, 5, who.id);
      assert.match(value.id, /^[0-9a-f-]{36}$/i); s.created[key].add(value.id); return value;
    };
    const remove = (key, id, who = owner) => key === 'comment' ? who.app.comments.deleteLivePostComment('ai:' + s.postId, id, who.id)
      : key === 'answer' ? who.app.answers.deleteLiveQuestionAnswer('ai:' + s.questionId, id)
      : who.app.reviews.deleteLiveServiceReview('ai:' + s.serviceId, id);
    for (const [key, spec] of Object.entries(RESPONSE_TYPES)) {
      const initial = await create(key); check(key + ': app positive control', initial.authorId === owner.id);
      await block(true);
      await deniedApp(key + '/blocked create or update', () => create(key, owner, 'Fixture replacement response'));
      check(key + ': other member unaffected', (await create(key, actor)).authorId === actor.id);
      const foreign = must(await rpc(spec.remove, { [spec.field]: s[spec.parent + 'Id'], [spec.idField]: initial.id }, actor));
      check(key + ': foreign delete refused', foreign === false);
      await remove(key, initial.id);
      check(key + ': own app deletion while blocked succeeds', (await observer.query('select deleted_at is not null as removed from public.' + spec.table + ' where id=$1 and ' + spec.owner + '=$2', [initial.id, owner.id])).rows[0]?.removed === true);
      await deniedApp(key + '/blocked create or revive', () => create(key));
      await block(false);
      check(key + ': unblock restores app write', (await create(key)).authorId === owner.id);
    }
    await db.query("update public.beta_synthetic_profiles set status='paused' where id=$1 and identity_key=$2", [s.aiId, identityKey]);
    await deniedApp('Comment/paused AI author', () => create('comment'), '22023');
    await db.query("update public.beta_synthetic_profiles set status='available' where id=$1 and identity_key=$2", [s.aiId, identityKey]);
    check('Comment: available author restores app write', (await create('comment')).authorId === owner.id);
    for (const mode of ['hide', 'unrelated-block']) {
      if (mode === 'hide') await owner.app.preferences.updateLiveUserPreferences({ hiddenProfileIds: [s.aiId] }, owner.id);
      else await block(true, s.recipientId);
      for (const key of Object.keys(RESPONSE_TYPES)) check(mode + '/' + key + ': no wider restriction', (await create(key)).authorId === owner.id);
      for (const spec of reactions.filter(r => r.name !== 'AI-comment-like')) {
        check(mode + '/' + spec.name + ': allowed', isEnabled(await spec.call(true)) === true); await spec.call(false);
      }
      if (mode === 'hide') await owner.app.preferences.updateLiveUserPreferences({ hiddenProfileIds: [] }, owner.id);
      else await block(false);
    }
    await block(true);
    for (const [type, choice] of [['post', 'save'], ['post', 'hide'], ['question', 'save'], ['event', 'save'], ['service', 'save'], ['story', 'view']]) {
      check('Blocked/' + type + '/' + choice + ': non-contact choice preserved', (await activity(s[type + 'Id'], choice, true)).enabled === true);
      check('Blocked/' + type + '/' + choice + ': own removal preserved', (await activity(s[type + 'Id'], choice, false)).enabled === false);
    }
    await block(false);
    for (const [key, spec] of Object.entries(RESPONSE_TYPES)) {
      const r = await rpc(spec.create, { [spec.field]: s[spec.parent + 'Id'], body_value: 'Fixture original response', ...(key === 'review' ? { rating_value: 5 } : {}) }, { token: s.anon });
      check('Anonymous/' + key + ': denied', [401, 403].includes(r.status) && r.data?.code === '42501');
    }
    for (const [name, body] of [
      ['set_beta_synthetic_activity_interaction', { activity_id_value: s.postId, interaction_type_value: 'like', enabled_value: true, reaction_value: 'like' }],
      ['set_beta_synthetic_post_comment_reaction', { post_activity_id_value: s.postId, comment_id_value: s.memberCommentId, liked_value: true }],
    ]) {
      const r = await rpc(name, body, { token: s.anon }); check('Anonymous/' + name + ': denied', [401, 403].includes(r.status) && r.data?.code === '42501');
    }

  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    try {
      for (const f of s.fixtures) {
        const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
        if (rows.length) { validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true; }
      }
      for (const [id, suffix] of [[s.aiId, ''], [s.recipientId, '-recipient']]) await db.query('delete from public.beta_synthetic_profiles where id=$1 and identity_key=$2', [id, identityKey + suffix]);
      for (const f of s.fixtures) {
        if (!f.cleanupValidated) { result.cleanup.push({ label: f.label, status: 'NOT_CREATED' }); continue; }
        await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_reaction_http' and evidence='{\"fixture\":true}'::jsonb", [f.id]);
        must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
        const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.profile_hides where viewer_id=$1 or hidden_user_id=$1) as hides,
          (select count(*)::int from public.beta_synthetic_profiles where id=any($2::uuid[])) as ai_profiles,
          (select count(*)::int from public.beta_synthetic_profile_interactions where profile_id=any($2::uuid[]) or user_id=$1) as ai_choices,
          (select count(*)::int from public.beta_synthetic_activities where id=any($3::uuid[])) as ai_activities,
          (select count(*)::int from public.beta_synthetic_activity_interactions where activity_id=any($3::uuid[]) or user_id=$1) as ai_reactions,
          (select count(*)::int from public.beta_synthetic_post_comments where post_activity_id=any($3::uuid[]) or author_id=$1) as comments,
          (select count(*)::int from public.beta_synthetic_post_comment_reactions where user_id=$1) as comment_reactions,
          (select count(*)::int from public.beta_synthetic_question_answers where question_activity_id=any($3::uuid[]) or author_id=$1) as answers,
          (select count(*)::int from public.beta_synthetic_service_reviews where service_activity_id=any($3::uuid[]) or reviewer_id=$1) as reviews,
          (select count(*)::int from public.profile_photos where user_id=$1) as photos,
          (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) as consents`, [f.id, [s.aiId, s.recipientId], [s.postId, s.storyId, s.eventId, s.questionId, s.serviceId, s.aiCommentId]])).rows[0];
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
module.exports = { validateRequest, readState, app, RESPONSE_TYPES };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
