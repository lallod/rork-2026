const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const current = require('./a06-activate-stage-ai-blocked-content.cjs');
const { readMetadata } = require('./a06-stage-read-evidence.cjs');
const { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest: authRequest } = require('./a06-stage-reaction-values-check.cjs');
const TARGETS = [
  { name: 'process-account-deletions', snapshot: 'account', header: 'x-kurdlove-deletion-secret' },
  { name: 'process-media-deletions', snapshot: 'media', header: 'x-kurdlove-media-cleanup-secret' },
];
const BAD_SECRET = 'a06-invalid-secret';
function validateRequest(route, options, scope) {
  const url = new URL(route, ORIGIN);
  assert.equal(url.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (url.pathname.startsWith('/auth/v1/')) return authRequest(route, options, scope);
  const target = TARGETS.find(t => route === '/functions/v1/' + t.name);
  assert.ok(target && scope.sourcesVerified, 'Exact verified worker only');
  assert.equal(options.method, 'POST'); assert.deepEqual(options.body, { limit: 1 });
  assert.notEqual(options.token, scope.service);
  assert.ok([null, 'a06-invalid-jwt', scope.anon, scope.fixtures[0]?.token].includes(options.token));
  assert.ok(options.token !== undefined);
  assert.deepEqual(options.extraHeaders ?? {}, options.badSecret ? { [target.header]: BAD_SECRET } : {});
}
function verifySources(readFile = fs.readFileSync) {
  const records = [];
  for (const target of TARGETS) {
    for (const file of [target.name + '/index.ts', '_shared/supabase.ts', '_shared/cors.ts']) {
      const local = readFile(path.join('supabase/functions', file));
      const remote = readFile(path.join('tmp/a06-worker-access-2026-09-30', target.snapshot, 'supabase/functions', file));
      assert.ok(local.equals(remote), 'Deployed source drift: ' + target.name + '/' + file);
      records.push({ worker: target.name, file, sha256: hash(remote), byteIdentical: true });
    }
    const source = readFile('supabase/functions/' + target.name + '/index.ts', 'utf8');
    assert.match(source, /configured\.length < 32 \|\| supplied\.length === 0/);
    const body = source.slice(source.indexOf('Deno.serve('));
    const guardEnd = body.indexOf('if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });');
    assert.ok(guardEnd > 0 && guardEnd < body.indexOf('const body = await request.json()'));
    assert.match(body.slice(0, guardEnd), /superAdminOnly: true/);
    assert.ok(body.indexOf('const supabase = createServiceClient()') > guardEnd);
  }
  return records;
}
async function readState(db) {
  const active = await current.readState(db), metadata = await readMetadata(db), data = {};
  for (const table of ['operations_heartbeats', 'account_deletion_requests', 'account_deletion_worker_activations', 'media_deletion_queue']) {
    data[table] = (await db.query(`select count(*)::int count, md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.${table} t`)).rows[0];
  }
  return { active, metadata, data };
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const sources = verifySources();
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = key => { const value = new Entry(key, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const db = new Client({ ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') });
  const s = { runId: crypto.randomUUID(), fixtures: [], sourcesVerified: true,
    anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-worker-access', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06/C05', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(), sources,
    sourceSha256: hash(fs.readFileSync(__filename)), checks: [], cleanup: [],
    limits: ['Deny-only deployed endpoint checks; no successful worker invocation or scheduling.', 'No administrator MFA acceptance test, alert delivery or restore rehearsal.'] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n');
  const check = (name, pass, detail) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL', detail }); save(); assert.ok(pass, name); };
  let httpRequests = 0;
  const request = async (route, options = {}) => {
    const config = { method: 'GET', token: s.anon, ...options };
    validateRequest(route, config, s); httpRequests++;
    const headers = { apikey: config.token === s.service ? s.service : s.anon, 'Content-Type': 'application/json', ...config.extraHeaders };
    if (config.token) headers.Authorization = 'Bearer ' + config.token;
    const response = await fetch(ORIGIN + route, { method: config.method, headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      body: config.body === undefined ? undefined : JSON.stringify(config.body) });
    let data; try { data = await response.json(); } catch { data = null; }
    return { status: response.status, data };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), 'Auth HTTP ' + r.status); return r.data; };
  const identity = email => db.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  let before, phase = 'preflight';
  try {
    await db.connect(); before = await readState(db); current.validateApplied(before.active, fs.readFileSync(current.FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); result.metadata = before.metadata;
    check('Both deployed entrypoints and their isolated shared source match local source', sources.length === 6 && sources.every(r => r.byteIdentical));
    phase = 'ordinary-fixture';
    const f = { label: 'actor', email: `a06-reaction-actor-${s.runId}@qa.invalid` }; s.fixtures.push(f);
    const password = crypto.randomBytes(32).toString('base64url') + '!a9';
    f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: {
      email: f.email, password, email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'A06 reaction fixture' },
    } })).id;
    validateFixture((await identity(f.email)).rows[0], f, s.runId);
    const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } }));
    assert.equal(session.user.id, f.id); f.token = session.access_token;
    const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url'));
    check('Real ordinary authenticated AAL1 fixture', claims.sub === f.id && claims.role === 'authenticated' && claims.aal === 'aal1');
    check('Auth confirms fixture identity', must(await request('/auth/v1/user', { token: f.token })).id === f.id);
    const fixtureState = await readState(db); phase = 'endpoint-denials';
    for (const target of TARGETS) {
      for (const probe of [
        { label: 'missing authorization', token: null, expected: 401 },
        { label: 'invalid token', token: 'a06-invalid-jwt', expected: 401 },
        { label: 'anonymous key', token: s.anon, expected: 401 },
        { label: 'ordinary member', token: f.token, expected: 403 },
        { label: 'ordinary member plus invalid worker secret', token: f.token, expected: 403, badSecret: true },
      ]) {
        const r = await request('/functions/v1/' + target.name, { method: 'POST', token: probe.token, body: { limit: 1 },
          badSecret: probe.badSecret, extraHeaders: probe.badSecret ? { [target.header]: BAD_SECRET } : {} });
        check(target.name + ': ' + probe.label + ' rejected', r.status === probe.expected && (probe.expected !== 403 || r.data?.message === 'Super admin access is required'), { httpStatus: r.status });
      }
    }
    check('Denied calls changed no queues, heartbeat, existing data or flags', hash(JSON.stringify(await readState(db))) === hash(JSON.stringify(fixtureState)));
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    for (const f of s.fixtures) try {
      const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
      if (!rows.length) { result.cleanup.push({ status: 'NOT_CREATED' }); continue; }
      validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true;
      must(await request('/auth/v1/admin/users/' + f.id, { method: 'DELETE', token: s.service }));
      const residue = (await db.query(`select (select count(*)::int from auth.users where id=$1) auth,
        (select count(*)::int from auth.sessions where user_id=$1) sessions,
        (select count(*)::int from public.profiles where user_id=$1) profiles,
        (select count(*)::int from public.media_assets where owner_id=$1) assets,
        (select count(*)::int from public.profile_photos where user_id=$1) photos,
        (select count(*)::int from public.user_legal_consents where subject_hash=encode(extensions.digest(($1::uuid)::text,'sha256'),'hex')) consents`, [f.id])).rows[0];
      assert.ok(Object.values(residue).every(n => n === 0)); result.cleanup.push({ status: 'PASS', residue });
    } catch (error) { result.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(db); current.validateApplied(after.active, fs.readFileSync(current.FILE, 'utf8'));
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent schema/data/admin/MFA/flags/schedules unchanged', result.afterFingerprint === result.beforeFingerprint);
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); result.finishedAt = new Date().toISOString(); result.httpRequests = httpRequests;
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, checks: result.checks.length, failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { TARGETS, BAD_SECRET, validateRequest, verifySources, readState };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
