const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const current = require('./a06-activate-stage-ai-blocked-content.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const { readAs } = require('./profile-access-read-audit.cjs');

// These are deny-only probes. Service credentials never invoke an RPC.
const TARGETS = [
  { name: 'admin_media_pipeline_overview', admin: true, args: [] },
  { name: 'admin_media_cleanup_dry_run', admin: true, args: [['requested_limit', 'integer', 1]] },
  { name: 'admin_capture_media_storage_snapshot', admin: true, args: [] },
  { name: 'admin_media_storage_status', admin: true, args: [] },
  { name: 'admin_media_legacy_migration_status', admin: true, args: [] },
  { name: 'admin_media_rollout_status', admin: true, args: [] },
  { name: 'sync_synthetic_profile_photos_from_pool', admin: true, args: [] },
  { name: 'admin_moderate_profile_photo_media', args: [['profile_photo_id_value', 'uuid', '@missing'], ['decision_value', 'public.moderation_status', 'rejected'], ['reason_detail_value', 'text', 'A06 isolated denied probe'], ['reviewer_id_value', 'uuid', '@member']] },
  { name: 'media_asset_reference_count', args: [['target_media_asset_id', 'uuid', '@missing']] },
  { name: 'service_claim_media_deletions', args: [['requested_limit', 'integer', 1]] },
  { name: 'service_complete_media_deletion', args: [['target_queue_id', 'uuid', '@missing']] },
  { name: 'service_fail_media_deletion', args: [['target_queue_id', 'uuid', '@missing'], ['failure_message', 'text', 'A06 isolated denied probe'], ['retry_at', 'timestamptz', '2099-01-01T00:00:00Z']] },
  { name: 'service_commit_profile_photo_legacy_migration', args: [['target_photo_id', 'uuid', '@missing'], ['expected_old_storage_path', 'text', 'a06-nonexistent'], ['migration_upload_id', 'uuid', '@missing'], ['variants_value', 'jsonb', []]] },
  { name: 'cleanup_orphan_media_visibility_dependents', args: [] },
  { name: 'cleanup_profile_media_dependents', args: [['profile_user_id', 'uuid', '@member']] },
];
const TABLES = ['media_storage_snapshots', 'media_deletion_queue', 'media_assets', 'media_variants',
  'media_moderation_decisions', 'media_processing_jobs', 'profiles', 'profile_photos', 'synthetic_photo_pool', 'synthetic_profile_photo_assignments'];
function bodyFor(target, scope) {
  return Object.fromEntries(target.args.map(([key, , value]) => [key, value === '@member' ? scope.fixtures[0].id : value === '@missing' ? scope.missingId : value]));
}
function validateRequest(route, options, scope) {
  const u = new URL(route, ORIGIN);
  assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (u.pathname.startsWith('/auth/v1/')) return authRequest(route, options, scope);
  assert.equal(options.method, 'POST'); assert.equal(u.search, '');
  assert.notEqual(options.token, scope.service);
  assert.ok(options.token === scope.anon || scope.fixtures.some(f => f.token && f.token === options.token));
  if (u.pathname === '/rest/v1/rpc/can_manage_synthetic_photo_pool') {
    assert.ok(scope.operatorGuardVerified);
    assert.equal(options.token, scope.fixtures[0].token);
    assert.deepEqual(options.body, {}); return;
  }
  const target = TARGETS.find(t => u.pathname === '/rest/v1/rpc/' + t.name);
  assert.ok(target, 'Only named deny-only RPCs');
  assert.deepEqual(options.body, bodyFor(target, scope));
  assert.ok(scope.preflightDenied?.has((options.token === scope.anon ? 'anon/' : 'authenticated/') + target.name),
    'HTTP is forbidden until this exact role/function has a verified denial preflight');
}
async function readState(db) {
  const active = await current.readState(db), data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int count,
    md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.${table} t`)).rows[0];
  const functions = (await db.query(`select p.proname, p.oid::regprocedure::text signature, pg_get_functiondef(p.oid) definition,p.prosrc body,
    p.proacl::text acl,p.prosecdef security_definer,p.proconfig,
    has_function_privilege('anon',p.oid,'execute') anon_execute,
    has_function_privilege('authenticated',p.oid,'execute') member_execute,
    has_function_privilege('service_role',p.oid,'execute') service_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any($1) order by p.proname`, [[...TARGETS.map(t => t.name), 'can_manage_synthetic_photo_pool']])).rows;
  assert.equal(functions.length, TARGETS.length + 1);
  return { active, data, functions };
}
function denied(target, role, code, message) {
  return target.admin && role === 'authenticated'
    ? code === 'P0001' && /admin|operator|permission/i.test(message || '')
    : code === '42501';
}
function validateOperatorGuard(functions) {
  const helper = functions.find(f => f.proname === 'can_manage_synthetic_photo_pool');
  assert.ok(helper?.security_definer && helper.member_execute);
  assert.equal(helper.body.replace(/\s+/g, ' ').trim(),
    "select public.is_admin() or coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres';");
  assert.deepEqual(helper.proconfig, ['search_path=public, auth']);
  const sync = functions.find(f => f.proname === 'sync_synthetic_profile_photos_from_pool');
  const firstBlock = sync.body.slice(sync.body.search(/\bbegin\b/i));
  assert.match(firstBlock, /^begin\s+if not public\.can_manage_synthetic_photo_pool\(\) then\s+raise exception 'Only active admins or trusted server operators can sync synthetic profile photos\.';\s+end if;/);
}
async function sqlProbe(db, target, scope, role) {
  const body = bodyFor(target, scope);
  let targetAttempted = false;
  try {
    await readAs(db, role, role === 'authenticated' ? scope.fixtures[0].id : null, async () => {
      const identity = (await db.query("select current_user role,auth.uid() id,current_setting('transaction_read_only') read_only")).rows[0];
      assert.equal(identity.role, role); assert.equal(identity.id, role === 'authenticated' ? scope.fixtures[0].id : null);
      assert.equal(identity.read_only, 'on');
      const args = target.args.map(([, type], i) => `$${i + 1}::${type}`).join(',');
      const values = target.args.map(([key, type]) => type === 'jsonb' ? JSON.stringify(body[key]) : body[key]);
      targetAttempted = true;
      await db.query({ text: `select * from public.${target.name}(${args})`, values, queryMode: 'extended' });
    });
    return { denied: false, code: null };
  } catch (error) {
    if (!targetAttempted) throw error;
    return { denied: denied(target, role, error.code, error.message), code: error.code ?? 'PROBE_ERROR' };
  }
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = key => { const value = new Entry(key, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client(options), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), missingId: crypto.randomUUID(), fixtures: [], anon: secret('kurdlove-supabase-anon'),
    service: secret('kurdlove-supabase-service-role'), preflightDenied: new Set() };
  const directory = path.join('tmp/a06-privileged-media-rpc', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(),
    sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [], limits: [
      'Deny-only access checks for 15 named media RPCs. No successful administrator or server-worker execution is attempted.',
      '29 role/function checks use read-only SQL. The session-user-sensitive sync guard uses its exact read-only predicate under real member HTTP before invocation.',
      'No production, migration, feature flag, scheduler, worker, storage object or existing member is changed.',
    ] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  const check = (name, pass, detail) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL', ...(detail ? { detail } : {}) }); save(); assert.ok(pass, name); };
  let httpRequests = 0;
  const request = async (route, options = {}) => {
    const { method = 'GET', token = s.anon, body } = options;
    validateRequest(route, { method, token, body }, s); httpRequests++;
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === s.service ? s.service : s.anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) });
    let data; try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), `HTTP ${r.status}: ${r.data?.code ?? r.data?.error ?? 'unknown'}`); return r.data; };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  let before, phase = 'preflight'; save();
  try {
    await db.connect(); await observer.connect(); before = await readState(observer);
    current.validateApplied(before.active, fs.readFileSync(current.FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before));
    result.privileges = before.functions.map(({ definition, body, acl, proconfig, ...row }) => row); save();
    for (const target of TARGETS) {
      const row = before.functions.find(f => f.proname === target.name);
      check(target.name + ': exact client/server grants', row && !row.anon_execute && row.member_execute === Boolean(target.admin) && row.service_execute);
      check(target.name + ': definer has fixed search path', row.security_definer && row.proconfig?.some(v => v.startsWith('search_path=')));
    }
    phase = 'ordinary-fixture';
    const f = { label: 'actor', email: `a06-reaction-actor-${s.runId}@qa.invalid` }; s.fixtures.push(f);
    const password = crypto.randomBytes(32).toString('base64url') + '!a9';
    f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: {
      email: f.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 reaction fixture' },
    } })).id;
    validateFixture((await identity(f.email)).rows[0], f, s.runId);
    result.fixtureId = f.id; save();
    const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } }));
    assert.equal(session.user.id, f.id); f.token = session.access_token;
    const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url'));
    check('Real ordinary session, not elevated', claims.sub === f.id && claims.role === 'authenticated' && claims.aal === 'aal1');
    check('Auth confirms same fixture', must(await request('/auth/v1/user', { token: f.token })).id === f.id);
    const fixtureState = await readState(observer);
    phase = 'read-only-denial-preflight';
    validateOperatorGuard(before.functions); s.operatorGuardVerified = true;
    const operator = await request('/rest/v1/rpc/can_manage_synthetic_photo_pool', { method: 'POST', token: f.token, body: {} });
    check('Real member session cannot manage synthetic photo pool', operator.status === 200 && operator.data === false);
    s.preflightDenied.add('authenticated/sync_synthetic_profile_photos_from_pool');
    await db.query('begin isolation level repeatable read read only');
    try {
      for (const target of TARGETS) for (const role of ['anon', 'authenticated']) {
        if (target.name === 'sync_synthetic_profile_photos_from_pool' && role === 'authenticated') continue;
        const probe = await sqlProbe(db, target, s, role), key = role + '/' + target.name;
        check(key + ': SQL denies before side effects', probe.denied, { code: probe.code });
        s.preflightDenied.add(key);
      }
    } finally { await db.query('rollback'); }
    check('Read-only preflight changed no existing or fixture data', hash(JSON.stringify(await readState(observer))) === hash(JSON.stringify(fixtureState)));
    phase = 'real-http-denials';
    for (const target of TARGETS) for (const role of ['anon', 'authenticated']) {
      const r = await request('/rest/v1/rpc/' + target.name, { method: 'POST', token: role === 'anon' ? s.anon : f.token, body: bodyFor(target, s) });
      check(role + '/' + target.name + ': HTTP denies', [400, 401, 403].includes(r.status) && denied(target, role, r.data?.code, r.data?.message), { httpStatus: r.status, code: r.data?.code });
    }
    check('HTTP denial attempts changed no existing or fixture data', hash(JSON.stringify(await readState(observer))) === hash(JSON.stringify(fixtureState)));
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    await db.query('rollback').catch(() => undefined);
    for (const f of s.fixtures) try {
      const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
      if (!rows.length) { result.cleanup.push({ status: 'NOT_CREATED' }); continue; }
      validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true;
      must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
      const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) auth,
        (select count(*)::int from auth.sessions where user_id=$1) sessions,
        (select count(*)::int from public.profiles where user_id=$1) profiles,
        (select count(*)::int from public.media_assets where owner_id=$1) assets,
        (select count(*)::int from public.profile_photos where user_id=$1) photos,
        (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) consents`, [f.id])).rows[0];
      assert.ok(Object.values(residue).every(n => n === 0)); result.cleanup.push({ status: 'PASS', residue }); save();
    } catch (error) { result.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(observer); current.validateApplied(after.active, fs.readFileSync(current.FILE, 'utf8'));
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent existing data/schema/admin/MFA/flags unchanged', result.afterFingerprint === result.beforeFingerprint);
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); await observer.end(); result.finishedAt = new Date().toISOString(); result.httpRequests = httpRequests;
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, runId: s.runId, checks: result.checks.length, failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { TARGETS, bodyFor, validateRequest, denied, sqlProbe, readState, validateOperatorGuard };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
