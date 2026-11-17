const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, readState: readActiveState, validateApplied } = require('./a06-activate-stage-ai-child-read.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const RPCS = ['beta_synthetic_user_profile_ids', 'beta_synthetic_profile_engagement', 'set_beta_synthetic_profile_interaction'];
const TABLES = ['blocks', 'profile_hides', 'user_settings', 'dating_preferences', 'beta_synthetic_profile_interactions'];
async function readState(db) {
  const active = await readActiveState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) as digest from public.${table} t`)).rows[0];
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) as definition,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname", [RPCS])).rows;
  assert.equal(functions.length, 3);
  return { active, data, functions };
}
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN);
  assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (u.pathname.startsWith('/auth/v1/')) return authRequest(route, { method, token, body }, s);
  const actor = s.fixtures.find(f => f.token === token);
  assert.ok(actor || token === s.anon); assert.notEqual(token, s.service);
  if (u.pathname.startsWith('/rest/v1/rpc/')) {
    assert.equal(method, 'POST'); assert.equal(u.search, '');
    const name = u.pathname.slice('/rest/v1/rpc/'.length); assert.ok(RPCS.includes(name));
    if (name === RPCS[0]) {
      assert.deepEqual(Object.keys(body), ['interaction_type_value']); assert.ok(['hide', 'block'].includes(body.interaction_type_value));
    } else if (name === RPCS[1]) {
      assert.deepEqual(Object.keys(body), ['profile_ids']); assert.ok(Array.isArray(body.profile_ids) && body.profile_ids.length > 0 && body.profile_ids.length <= 3);
      assert.ok(body.profile_ids.every(id => id === s.aiId || s.fixtures.some(f => f.id === id)));
    } else {
      assert.deepEqual(Object.keys(body).sort(), ['enabled_value', 'interaction_type_value', 'profile_id_value']);
      assert.equal(body.profile_id_value, s.aiId); assert.ok(['hide', 'block'].includes(body.interaction_type_value)); assert.equal(typeof body.enabled_value, 'boolean');
    }
    return;
  }
  const table = u.pathname.slice('/rest/v1/'.length); assert.equal(u.pathname, '/rest/v1/' + table); assert.ok(TABLES.includes(table));
  if (table === 'beta_synthetic_profile_interactions') {
    assert.equal(method, 'GET'); assert.equal(body, undefined);
    assert.deepEqual([...u.searchParams.keys()].sort(), ['profile_id', 'select']);
    assert.equal(u.searchParams.get('profile_id'), 'eq.' + s.aiId); assert.equal(u.searchParams.get('select'), 'profile_id'); return;
  }
  assert.ok(actor);
  if (table === 'user_settings' || table === 'dating_preferences') {
    assert.equal(method, 'GET'); assert.equal(body, undefined);
    assert.deepEqual([...u.searchParams.keys()].sort(), ['select', 'user_id']);
    assert.equal(u.searchParams.get('user_id'), 'eq.' + actor.id); assert.equal(u.searchParams.get('select'), '*'); return;
  }
  const owner = table === 'blocks' ? 'blocker_id' : 'viewer_id', target = table === 'blocks' ? 'blocked_id' : 'hidden_user_id';
  if (method === 'POST') {
    assert.ok([...u.searchParams.keys()].every(k => ['columns', 'on_conflict'].includes(k)));
    assert.equal(u.searchParams.get('on_conflict'), owner + ',' + target);
    if (u.searchParams.has('columns')) assert.equal(u.searchParams.get('columns'), `"${owner}","${target}","deleted_at"`);
    assert.ok(Array.isArray(body) && body.length === 1);
    for (const row of body) {
      assert.deepEqual(Object.keys(row).sort(), [owner, target, 'deleted_at'].sort());
      assert.equal(row[owner], actor.id); assert.ok(s.fixtures.some(f => f.id === row[target] && f.id !== actor.id)); assert.equal(row.deleted_at, null);
    }
  } else if (method === 'GET') {
    assert.equal(body, undefined); assert.deepEqual([...u.searchParams.keys()].sort(), ['select', owner, 'deleted_at'].sort());
    assert.equal(u.searchParams.get('select'), target); assert.equal(u.searchParams.get(owner), 'eq.' + actor.id); assert.equal(u.searchParams.get('deleted_at'), 'is.null');
  } else {
    assert.equal(method, 'PATCH'); assert.deepEqual([...u.searchParams.keys()].sort(), [owner, target].sort());
    assert.equal(u.searchParams.get(owner), 'eq.' + actor.id);
    const ids = u.searchParams.get(target).match(/^in\.\(([^)]+)\)$/)?.[1].split(',');
    assert.ok(ids?.length === 1 && s.fixtures.some(f => f.id === ids[0] && f.id !== actor.id));
    assert.deepEqual(Object.keys(body), ['deleted_at']); assert.ok(Number.isFinite(Date.parse(body.deleted_at)));
  }
}
function app(client, f) {
  const root = 'rork-2026-main/expo/lib/api/';
  const imports = {
    '@/lib/api/client': { apiClient: {} }, '@/lib/i18n': { normalizeAppLanguage: value => value || 'en' },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: client },
    '@/lib/api/publicationAccount': { async withPublicationAccount(id, run) {
      assert.equal(id, f.id);
      return run({ client, userId: id, assertCurrent() { assert.equal(id, f.id); } });
    } },
  };
  imports['@/lib/api/profileSafetyPreferences'] = loadSource(root + 'profileSafetyPreferences.ts', { imports });
  return loadSource(root + 'settings.ts', { imports });
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
  const secret = key => { const v = new Entry(key, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), aiId: crypto.randomUUID(), fixtures: [], anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const identityKey = 'a06-ai-profile-preferences-' + s.runId;
  const directory = path.join('tmp/a06-ai-profile-preferences-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [], limits: [
    'Actual app settings functions with real Auth/HTTP. Publication account wrapper is isolated to a fixed fixture token; account switching has separate local tests.',
    'Available AI profile hide/block, mixed member preferences, per-member scope and restoration only. No paused AI profile, post hide, messaging/share block or native UI acceptance.',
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
    phase = 'profile-preference-contracts';
    const [owner, actor] = s.fixtures;
    const raw = async (who, choice) => must(await request('/rest/v1/rpc/beta_synthetic_user_profile_ids', { method: 'POST', token: who.token, body: { interaction_type_value: choice } }));
    for (const choice of ['hide', 'block']) {
      const key = choice === 'hide' ? 'hiddenProfileIds' : 'blockedProfileIds';
      check(choice + ': empty initial state', (await owner.app.fetchLiveUserPreferences(owner.id))[key].length === 0);
      let prefs = await owner.app.updateLiveUserPreferences({ [key]: [s.aiId, actor.id] }, owner.id);
      check(choice + ': app saves mixed AI/member choices', prefs[key].length === 2 && prefs[key].includes(s.aiId) && prefs[key].includes(actor.id));
      check(choice + ': raw own AI choice exists', (await raw(owner, choice)).some(r => r.profile_id === s.aiId));
      check(choice + ': another member sees no own AI choice', (await raw(actor, choice)).length === 0);
      check(choice + ': another member app remains unmodified', (await actor.app.fetchLiveUserPreferences(actor.id))[key].length === 0);
      await actor.app.updateLiveUserPreferences({ [key]: [s.aiId] }, actor.id);
      prefs = await owner.app.updateLiveUserPreferences({ [key]: [actor.id] }, owner.id);
      check(choice + ': settings removes AI and keeps member', prefs[key].length === 1 && prefs[key][0] === actor.id);
      check(choice + ': removal is persisted in AI RPC', (await raw(owner, choice)).length === 0);
      check(choice + ': other member choice survives removal', (await raw(actor, choice)).some(r => r.profile_id === s.aiId));
      prefs = await owner.app.updateLiveUserPreferences({ [key]: [actor.id, s.aiId, s.aiId] }, owner.id);
      check(choice + ': repeated choice is deduplicated', prefs[key].length === 2);
      prefs = await owner.app.updateLiveUserPreferences({ [key]: [] }, owner.id);
      check(choice + ': clear restores both types', prefs[key].length === 0);
      await actor.app.updateLiveUserPreferences({ [key]: [] }, actor.id);
      check(choice + ': second member can also restore', (await raw(actor, choice)).length === 0);
      const denied = await request('/rest/v1/rpc/set_beta_synthetic_profile_interaction', { method: 'POST', body: { profile_id_value: s.aiId, interaction_type_value: choice, enabled_value: true } });
      check(choice + ': anonymous write denied', [401, 403].includes(denied.status) && denied.data?.code === '42501');
    }
    for (const who of [owner, actor, { label: 'anonymous', token: s.anon }]) {
      const denied = await request('/rest/v1/beta_synthetic_profile_interactions?profile_id=eq.' + s.aiId + '&select=profile_id', { token: who.token });
      check(who.label + ': direct interaction table denied', [401, 403].includes(denied.status) && denied.data?.code === '42501');
    }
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
          (select count(*)::int from public.beta_synthetic_profile_interactions where profile_id=$2 or user_id=$1) as ai_choices`, [f.id, s.aiId])).rows[0];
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
