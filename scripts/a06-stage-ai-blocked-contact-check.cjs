const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, readState: readActiveState, validateApplied } = require('./a06-activate-stage-ai-blocked-contact.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { validateRequest: preferenceRequest, app: preferencesApp } = require('./a06-stage-ai-profile-preferences-check.cjs');
const RPCS = ['beta_synthetic_user_profile_ids', 'beta_synthetic_profile_engagement', 'set_beta_synthetic_profile_interaction', 'create_beta_synthetic_service_contact', 'beta_message_shared_entities', 'send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page'];
const TABLES = ['blocks', 'profile_hides', 'user_settings', 'dating_preferences', 'beta_synthetic_profile_interactions', 'beta_synthetic_service_contacts', 'beta_synthetic_profile_messages'];
async function readState(db) {
  const active = await readActiveState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname", [RPCS])).rows;
  assert.equal(functions.length, RPCS.length);
  return { active, data, functions };
}
const CHOICES = ['follow', 'like', 'superlike', 'photo_request', 'block', 'hide', 'save', 'pass'];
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
        exact(['interaction_type_value']); assert.ok(CHOICES.includes(body.interaction_type_value)); return;
      case 'beta_synthetic_profile_engagement':
        exact(['profile_ids']); assert.deepEqual(body.profile_ids, [s.aiId]); return;
      case 'set_beta_synthetic_profile_interaction':
        exact(['profile_id_value', 'interaction_type_value', 'enabled_value']);
        assert.ok([s.aiId, s.recipientId].includes(body.profile_id_value));
        assert.ok(CHOICES.includes(body.interaction_type_value)); assert.equal(typeof body.enabled_value, 'boolean'); return;
      case 'create_beta_synthetic_service_contact':
        exact(['service_activity_id_value', 'service_name_value', 'message_value']);
        assert.equal(body.service_activity_id_value, s.serviceId);
        assert.equal(body.service_name_value, 'Fixture service'); assert.equal(body.message_value, 'Fixture contact'); return;
      case 'beta_message_shared_entities':
        exact(['entities']); assert.equal(body.entities.length, 1);
        assert.deepEqual(Object.keys(body.entities[0]).sort(), ['id', 'type']);
        assert.ok(['profile', 'post', 'event', 'service'].includes(body.entities[0].type));
        assert.equal(body.entities[0].id, s[body.entities[0].type === 'profile' ? 'aiId' : body.entities[0].type + 'Id']); return;
      case 'send_beta_synthetic_profile_message_v2':
        exact(['profile_id_value', 'body_value', 'client_message_id_value', 'shared_entity_type_value', 'shared_entity_id_value']);
        assert.ok([s.aiId, s.recipientId].includes(body.profile_id_value));
        assert.equal(body.body_value, 'Fixture message'); assert.ok(s.attempts.has(body.client_message_id_value));
        if (body.shared_entity_type_value === null) assert.equal(body.shared_entity_id_value, null);
        else {
          assert.ok(['profile', 'post', 'event', 'service'].includes(body.shared_entity_type_value));
          assert.equal(body.shared_entity_id_value, s[body.shared_entity_type_value === 'profile' ? 'aiId' : body.shared_entity_type_value + 'Id']);
        }
        return;
      case 'beta_synthetic_profile_message_page':
        exact(['profile_id_value']); assert.equal(body.profile_id_value, s.aiId); return;
      default: throw Error('Unapproved RPC');
    }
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
  const file = root + 'services.ts', source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const nodes = source.statements.filter(n => ts.isFunctionDeclaration(n) && n.name?.text === 'createLiveServiceContact');
  assert.equal(nodes.length, 1);
  const contacts = evaluate(nodes[0].getText(source) + ';module.exports={createLiveServiceContact};', file, {
    globals: { ...config, ...wrapper, isSyntheticActivityId: activities.isSyntheticActivityId, rawSyntheticActivityId: activities.rawSyntheticActivityId },
  });
  return { preferences: preferencesApp(client, f), contacts, interactions };
}

async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), aiId: crypto.randomUUID(), postId: crypto.randomUUID(), eventId: crypto.randomUUID(), serviceId: crypto.randomUUID(), recipientId: crypto.randomUUID(), attempts: new Set(), fixtures: [], anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const identityKey = 'a06-ai-blocked-contact-' + s.runId;
  const directory = path.join('tmp/a06-ai-blocked-contact-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [], limits: [
    'Actual app settings functions with real Auth/HTTP. Publication account wrapper is isolated to a fixed fixture token; account switching has separate local tests.',
    'Blocked AI contact intent/service writes, settings block/unblock, per-member isolation, messaging/share regressions. No native UI acceptance.',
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
    for (const [id, suffix] of [[s.aiId, ''], [s.recipientId, '-recipient']]) {
      const inserted = await db.query("insert into public.beta_synthetic_profiles select (jsonb_populate_record(null::public.beta_synthetic_profiles,to_jsonb(p)||jsonb_build_object('id',$1::text,'identity_key',$2::text))).* from public.beta_synthetic_profiles p where status='available' order by id limit 1", [id, identityKey + suffix]);
      assert.equal(inserted.rowCount, 1);
    }
    for (const type of ['post', 'event', 'service']) await db.query("insert into public.beta_synthetic_activities(id,seed_key,actor_profile_id,activity_type,payload,visible_to_users,status,occurred_at) values($1,$2,$3,$4,'{}',true,'available',now())", [s[type + 'Id'], identityKey + '-' + type, s.aiId, type]);
    result.contentFixtures = { profile: s.aiId, recipient: s.recipientId, post: s.postId, event: s.eventId, service: s.serviceId }; save();
    phase = 'blocked-contact-contracts';
    const [owner, actor] = s.fixtures, choices = ['follow', 'like', 'superlike', 'photo_request'];
    const rpc = (name, body, who = owner) => request('/rest/v1/rpc/' + name, { method: 'POST', token: who.token, body });
    const write = (choice, enabled, who = owner, target = s.aiId) => who.app.interactions.setSyntheticProfileInteraction(target, choice, enabled, who.id);
    const contact = (who = owner) => who.app.contacts.createLiveServiceContact({ providerId: 'ai:' + s.serviceId, userId: who.id, serviceName: 'Fixture service', message: 'Fixture contact' });
    const contactCount = async who => (await observer.query('select count(*)::int as n from public.beta_synthetic_service_contacts where requester_id=$1 and service_activity_id=$2', [who.id, s.serviceId])).rows[0].n;
    const rows = async () => (await observer.query('select * from public.beta_synthetic_profile_interactions where profile_id=$1 and user_id=$2 order by interaction_type', [s.aiId, owner.id])).rows;
    const deniedApp = async (label, run) => {
      let error; try { await run(); } catch (e) { error = e; }
      check(label, error?.code === '42501');
    };
    const deniedHttp = (label, r) => check(label, [400, 401, 403].includes(r.status) && ['42501', '22023'].includes(r.data?.code));
    const block = async enabled => {
      const prefs = await owner.app.preferences.updateLiveUserPreferences({ blockedProfileIds: enabled ? [s.aiId] : [] }, owner.id);
      check('App settings: ' + (enabled ? 'block saved' : 'block removed'), enabled ? prefs.blockedProfileIds.length === 1 && prefs.blockedProfileIds[0] === s.aiId : prefs.blockedProfileIds.length === 0);
    };
    const share = (type, who = owner) => rpc('beta_message_shared_entities', { entities: [{ type, id: s[type === 'profile' ? 'aiId' : type + 'Id'] }] }, who);
    const attempt = () => { const id = crypto.randomUUID(); s.attempts.add(id); return id; };
    const send = (target, id, who = owner, type = null) => rpc('send_beta_synthetic_profile_message_v2', {
      profile_id_value: target, body_value: 'Fixture message', client_message_id_value: id,
      shared_entity_type_value: type, shared_entity_id_value: type ? s[type === 'profile' ? 'aiId' : type + 'Id'] : null,
    }, who);
    const history = (who = owner) => rpc('beta_synthetic_profile_message_page', { profile_id_value: s.aiId }, who);
    const originalAttempt = attempt(), receipt = must(await send(s.aiId, originalAttempt));
    check('Available message history positive control', must(await history()).messages.some(m => m.id === receipt.id));
    for (const type of ['profile', 'post', 'event', 'service']) check(type + ': available share resolves', must(await share(type)).length === 1);
    await contact(); check('Available service contact through actual app', await contactCount(owner) === 1);

    for (const choice of choices) {
      check(choice + ': available app positive control', (await write(choice, true)).enabled === true);
      await block(true);
      const beforeRows = JSON.stringify(await rows());
      await deniedApp(choice + ': blocked new contact intent rejected by actual app', () => write(choice, true));
      check(choice + ': failed call leaves existing choices unchanged', JSON.stringify(await rows()) === beforeRows);
      check(choice + ': existing own choice can be removed', (await write(choice, false)).enabled === false);
      check(choice + ': other member unaffected', (await write(choice, true, actor)).enabled === true);
      check(choice + ': unrelated AI recipient unaffected', (await write(choice, true, owner, s.recipientId)).enabled === true);
      await write(choice, false, actor); await write(choice, false, owner, s.recipientId);
      await block(false);
      check(choice + ': app contact intent restored after unblock', (await write(choice, true)).enabled === true);
      await write(choice, false);
    }

    await owner.app.preferences.updateLiveUserPreferences({ hiddenProfileIds: [s.aiId] }, owner.id);
    for (const choice of choices) {
      check('Hide only/' + choice + ': contact intent remains allowed', (await write(choice, true)).enabled === true);
      await write(choice, false);
    }
    let n = await contactCount(owner); await contact();
    check('Hide only: service contact remains allowed', await contactCount(owner) === n + 1);
    check('Hide only: messaging remains allowed', Boolean(must(await send(s.aiId, attempt())).id));
    await owner.app.preferences.updateLiveUserPreferences({ hiddenProfileIds: [] }, owner.id);

    await block(true); n = await contactCount(owner);
    await deniedApp('Blocked service contact rejected through actual app', () => contact());
    check('Blocked service: no row written', await contactCount(owner) === n);
    const otherN = await contactCount(actor); await contact(actor);
    check('Blocked service: other member unaffected', await contactCount(actor) === otherN + 1);
    for (const choice of ['save', 'hide', 'pass']) {
      check('Blocked/' + choice + ': private choice remains allowed', (await write(choice, true)).enabled === true);
      check('Blocked/' + choice + ': private choice removable', (await write(choice, false)).enabled === false);
    }
    check('Blocked own history retained', must(await history()).messages.some(m => m.id === receipt.id));
    check('Other member cannot read owner history', must(await history(actor)).messages.length === 0);
    deniedHttp('Blocked recipient: new message denied', await send(s.aiId, attempt()));
    deniedHttp('Blocked recipient: old attempt denied', await send(s.aiId, originalAttempt));
    for (const type of ['profile', 'post', 'event', 'service']) {
      check('Blocked ' + type + ': own share omitted', must(await share(type)).length === 0);
      check('Blocked ' + type + ': other member share retained', must(await share(type, actor)).length === 1);
      deniedHttp('Blocked ' + type + ': sharing to unrelated recipient denied', await send(s.recipientId, attempt(), owner, type));
    }
    await block(false); n = await contactCount(owner); await contact();
    check('Unblocked service contact restored', await contactCount(owner) === n + 1);
    check('Unblocked message retry returns original receipt', JSON.stringify(must(await send(s.aiId, originalAttempt))) === JSON.stringify(receipt));
    for (const type of ['profile', 'post', 'event', 'service']) check('Unblocked ' + type + ': share restored', must(await share(type)).length === 1);
    for (const choice of choices) deniedHttp('Anonymous/' + choice + ': new intent denied', await rpc('set_beta_synthetic_profile_interaction', { profile_id_value: s.aiId, interaction_type_value: choice, enabled_value: true }, { token: s.anon }));
    deniedHttp('Anonymous service contact denied', await rpc('create_beta_synthetic_service_contact', { service_activity_id_value: s.serviceId, service_name_value: 'Fixture service', message_value: 'Fixture contact' }, { token: s.anon }));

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
        must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
        const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,(select count(*)::int from public.profiles where user_id=$1) as profiles,
          (select count(*)::int from public.blocks where blocker_id=$1 or blocked_id=$1) as blocks,
          (select count(*)::int from public.profile_hides where viewer_id=$1 or hidden_user_id=$1) as hides,
          (select count(*)::int from public.beta_synthetic_profiles where id=any($2::uuid[])) as ai_profiles,
          (select count(*)::int from public.beta_synthetic_profile_interactions where profile_id=any($2::uuid[]) or user_id=$1) as ai_choices,
          (select count(*)::int from public.beta_synthetic_activities where id=any($3::uuid[])) as ai_activities,
          (select count(*)::int from public.beta_synthetic_service_contacts where service_activity_id=any($3::uuid[]) or requester_id=$1) as contacts,
          (select count(*)::int from public.beta_synthetic_profile_messages where profile_id=any($2::uuid[]) or sender_id=$1) as messages`, [f.id, [s.aiId, s.recipientId], [s.postId, s.eventId, s.serviceId]])).rows[0];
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
