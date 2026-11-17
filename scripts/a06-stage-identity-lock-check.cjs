const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, SOURCE_SHA, readState, validateApplied } = require('./a06-activate-stage-identity-lock.cjs');
const PURPOSE = 'a06_identity_lock_http', ORIGIN = `https://${STAGING_REF}.supabase.co`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FIELDS = ['display_name', 'birthday', 'gender', 'status', 'profile_completed_at', 'bio'];
function validateRun(env, args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup']);
}
function validateFixture(row, f, runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId)); assert.ok(!f.id || row.id === f.id);
  assert.equal(row.email, f.email); assert.equal(row.purpose, PURPOSE); assert.equal(row.run_id, runId);
  assert.ok(!row.role || row.role === 'member', 'Never touch an administrator');
}
function validateRequest(route, { method, token, body }, s) {
  const u = new URL(route, ORIGIN); assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  const ids = s.fixtures.map(f => f.id).filter(Boolean);
  if (token === s.service) {
    if (route === '/auth/v1/admin/users' && method === 'POST') {
      assert.ok(s.fixtures.some(f => f.email === body.email));
      assert.match(body.email, new RegExp(`^a06-identity-(owner|other)-${s.runId}@qa\\.invalid$`));
      assert.equal(body.email_confirm, true);
      assert.deepEqual(Object.keys(body).sort(), ['email', 'email_confirm', 'password', 'user_metadata']);
      assert.deepEqual(body.user_metadata, { purpose: PURPOSE, run_id: s.runId, display_name: 'Identity fixture' }); return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(method === 'DELETE' && UUID.test(id || '') && s.fixtures.some(f => f.id === id && f.cleanupValidated)); return;
  }
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(method, 'POST'); assert.equal(token, s.anon); assert.ok(s.fixtures.some(f => f.email === body.email));
    assert.deepEqual(Object.keys(body).sort(), ['email', 'password']); return;
  }
  assert.ok(token === s.anon || s.fixtures.some(f => f.token && f.token === token));
  if (route === '/rest/v1/rpc/get_my_private_profile') {
    assert.equal(method, 'POST'); assert.deepEqual(body, {}); return;
  }
  assert.equal(u.pathname, '/rest/v1/profiles');
  assert.ok(['GET', 'POST', 'PATCH', 'DELETE'].includes(method));
  assert.ok([...u.searchParams.keys()].every(k => ['user_id', 'select', 'on_conflict'].includes(k)));
  assert.deepEqual(u.searchParams.getAll('select'), ['user_id']);
  if (method === 'POST') {
    assert.ok(ids.includes(body.user_id)); assert.deepEqual(u.searchParams.getAll('on_conflict'), ['user_id']);
    assert.ok(!u.searchParams.has('user_id'));
    assert.ok(Object.keys(body).every(k => ['user_id', ...FIELDS].includes(k)));
  } else {
    assert.equal(u.searchParams.getAll('user_id').length, 1);
    assert.ok(ids.some(id => u.searchParams.get('user_id') === 'eq.' + id)); assert.ok(!u.searchParams.has('on_conflict'));
    if (method === 'PATCH') assert.ok(body && Object.keys(body).length && Object.keys(body).every(k => FIELDS.includes(k)));
    else assert.equal(body, undefined);
  }
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = k => { const value = new Entry(k, STAGING_REF).getPassword(); assert.ok(value); return value; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), fixtures: [], anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role') };
  const directory = path.join('tmp/a06-identity-lock-http', s.runId); fs.mkdirSync(directory, { recursive: true });
  const result = { task: 'A06', runId: s.runId, projectRef: STAGING_REF, startedAt: new Date().toISOString(),
    sourceSha256: hash(fs.readFileSync(__filename)), migration: { version: VERSION, sha256: SOURCE_SHA }, checks: [], cleanup: [], limits: [
      'Actual Auth JWT and PostgREST, not native UI, app save wrapper, or physical-device acceptance.',
      'Only disposable ordinary accounts. No existing users/admin/MFA, production, flags or schedules changed.',
      'No reconstruction of historical completion markers or trusted live-admin correction testing.' ] };
  const save = () => fs.writeFileSync(path.join(directory, 'results.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  const check = (name, pass) => { result.checks.push({ name, status: pass ? 'PASS' : 'FAIL' }); save(); assert.ok(pass, name); };
  const request = async (route, { method = 'GET', token = s.anon, body } = {}) => {
    validateRequest(route, { method, token, body }, s);
    const response = await fetch(ORIGIN + route, { method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
      headers: { apikey: token === s.service ? s.service : s.anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
        Prefer: 'return=representation,resolution=merge-duplicates' }, body: body ? JSON.stringify(body) : undefined });
    let data; try { data = await response.json(); } catch { data = null; } return { status: response.status, data };
  };
  const must = r => { assert.ok([200, 201, 204].includes(r.status), `HTTP ${r.status}: ${r.data?.code ?? r.data?.error ?? 'unknown'}`); return r.data; };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' as purpose,a.raw_user_meta_data->>'run_id' as run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1", [email]);
  const route = f => `/rest/v1/profiles?user_id=eq.${f.id}&select=user_id`;
  const patch = (f, body, as = f) => request(route(f), { method: 'PATCH', token: as?.token, body });
  const upsert = (f, body, as = f) => request('/rest/v1/profiles?on_conflict=user_id&select=user_id', { method: 'POST', token: as?.token, body: { user_id: f.id, ...body } });
  const read = async f => {
    const rows = must(await request('/rest/v1/rpc/get_my_private_profile', { method: 'POST', token: f.token, body: {} }));
    assert.ok(Array.isArray(rows) && rows.length === 1 && rows[0].user_id === f.id, 'Own private profile must return exactly the signed-in fixture'); return rows[0];
  };
  const locked = async (name, promise) => { const r = await promise; check(name, r.status === 403 && r.data?.code === '42501'); };
  const reset = async (f, status, stamp) => {
    validateFixture((await identity(f.email)).rows[0], f, s.runId);
    await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false),set_config('request.jwt.claim.role','service_role',false),set_config('request.jwt.claim.sub','',false)");
    assert.equal((await db.query('select auth.role() as role')).rows[0].role, 'service_role');
    const r = await db.query("update public.profiles set display_name='Identity fixture',birthday='1997-04-12',gender='female',status=$2,profile_completed_at=$3,completion_score=100,profile_visibility='none',bio='Disposable fixture' where user_id=$1 and role='member'", [f.id, status, stamp]);
    assert.equal(r.rowCount, 1);
  };
  let before, phase = 'preflight'; save();
  try {
    await db.connect(); await observer.connect(); before = await readState(observer); validateApplied(before, fs.readFileSync(FILE, 'utf8'));
    result.beforeFingerprint = hash(JSON.stringify(before)); fs.writeFileSync(path.join(directory, 'before.json'), JSON.stringify(before, null, 2) + '\n');
    const scan = node => { if (!node || typeof node !== 'object') return; for (const [key, value] of Object.entries(node)) {
      if (key === 'function_definition' && typeof value === 'string') assert.ok(!/(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(value));
      else if (value && typeof value === 'object') scan(value);
    } }; scan(before);
    phase = 'fixtures';
    for (const label of ['owner', 'other']) {
      const f = { label, email: `a06-identity-${label}-${s.runId}@qa.invalid` }; s.fixtures.push(f);
      const password = crypto.randomBytes(32).toString('base64url') + '!a9';
      f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: { email: f.email, password,
        email_confirm: true, user_metadata: { purpose: PURPOSE, run_id: s.runId, display_name: 'Identity fixture' } } })).id;
      validateFixture((await identity(f.email)).rows[0], f, s.runId); result.fixtures = s.fixtures.map(({ id, label }) => ({ id, label })); save();
      await reset(f, 'incomplete', null);
      const session = must(await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: f.email, password } }));
      assert.equal(session.user.id, f.id); f.token = session.access_token;
      const claims = JSON.parse(Buffer.from(f.token.split('.')[1], 'base64url'));
      check(label + ': ordinary authenticated JWT', claims.role === 'authenticated' && claims.sub === f.id);
    }
    const [owner, other] = s.fixtures;
    phase = 'identity-contracts';
    for (const [status, stamp] of [['active', '2026-09-01T00:00:00Z'], ['active', null], ['incomplete', '2026-09-01T00:00:00Z']]) {
      await reset(owner, status, stamp); const initial = await read(owner), label = status + '/' + (stamp || 'legacy-null');
      for (const body of [{ display_name: 'Changed name' }, { display_name: '' }, { display_name: null }, { birthday: '1991-03-15' }, { birthday: null }, { gender: 'male' }, { gender: null }]) {
        await locked(label + ': reject ' + JSON.stringify(body), patch(owner, body));
      }
      check(label + ': unchanged identity accepted', must(await patch(owner, { display_name: initial.display_name, birthday: initial.birthday, gender: initial.gender })).length === 1);
      must(await patch(owner, { bio: 'Editable biography' })); check(label + ': biography saved', (await read(owner)).bio === 'Editable biography');
      await locked(label + ': combined reset denied', patch(owner, { status: 'incomplete', profile_completed_at: null, birthday: '1991-03-15', gender: 'male' }));
      const now = Date.now(); must(await patch(owner, { status: 'incomplete', profile_completed_at: null }));
      const cleared = await read(owner);
      check(label + ': incomplete draft allowed', cleared.status === 'incomplete');
      check(label + ': completion retained', !!cleared.profile_completed_at);
      check(label + ': timestamp correct', stamp ? cleared.profile_completed_at === initial.profile_completed_at : Math.abs(Date.parse(cleared.profile_completed_at) - now) < 60000);
      for (const replacement of [null, '2030-01-01T00:00:00Z', '2020-01-01T00:00:00Z']) {
        must(await patch(owner, { profile_completed_at: replacement }));
        check(label + ': original timestamp cannot be replaced with ' + replacement, (await read(owner)).profile_completed_at === cleared.profile_completed_at);
      }
      for (const body of [{ birthday: '1991-03-15' }, { birthday: null }, { gender: 'male' }, { gender: null }]) {
        await locked(label + ': locked after reset ' + JSON.stringify(body), patch(owner, body));
      }
      await locked(label + ': upsert identity bypass denied', upsert(owner, { status: 'incomplete', profile_completed_at: null, birthday: '1991-03-15', gender: 'male', display_name: initial.display_name }));
      const intact = await read(owner);
      check(label + ': original identity intact', intact.birthday === initial.birthday && intact.gender === initial.gender && intact.display_name === initial.display_name);
    }
    phase = 'replacement-contracts';
    const original = await read(owner);
    const deletion = await request(route(owner), { method: 'DELETE', token: owner.token });
    check('Direct profile deletion has no deleted row', [401, 403].includes(deletion.status) || deletion.status === 200 && Array.isArray(deletion.data) && deletion.data.length === 0);
    check('Profile remains after deletion attempt', (await read(owner)).birthday === original.birthday);
    await locked('Replacement via upsert cannot change locked identity', upsert(owner, { display_name: 'Replacement', birthday: '1990-01-01', gender: 'male', status: 'incomplete', profile_completed_at: null }));
    for (const method of ['PATCH', 'DELETE']) {
      const r = await request(route(owner), { method, token: other.token, body: method === 'PATCH' ? { bio: 'Forged biography' } : undefined });
      check('Other user cannot ' + method + ' owner', [401, 403].includes(r.status) || r.status === 200 && Array.isArray(r.data) && r.data.length === 0);
    }
    await locked('Other user cannot replace owner via upsert', upsert(owner, { display_name: 'Forged' }, other));
    const anonymous = await patch(owner, { bio: 'Anonymous mutation' }, null);
    check('Anonymous profile mutation denied', [401, 403].includes(anonymous.status));
    const intact = await read(owner);
    check('Identity and biography intact after replacement/foreign attempts', intact.birthday === original.birthday && intact.gender === original.gender && intact.display_name === original.display_name && intact.bio === original.bio);
    check('Private reader returns other account only', (await read(other)).user_id === other.id);
    phase = 'first-onboarding';
    check('Uncompleted new account remains uncompleted', (await read(other)).profile_completed_at === null);
    must(await patch(other, { birthday: '1998-05-16', gender: 'male', bio: 'First onboarding biography' }));
    const fresh = await read(other);
    check('First onboarding birthday/gender accepted', fresh.birthday === '1998-05-16' && fresh.gender === 'male');
    check('First onboarding biography accepted', fresh.bio === 'First onboarding biography');
    await locked('Name remains locked before completion', patch(other, { display_name: 'Other name' }));
    must(await patch(other, { status: 'active', profile_completed_at: '2026-09-02T00:00:00Z' }));
    check('First completion recorded', (await read(other)).status === 'active');
    must(await patch(other, { status: 'incomplete', profile_completed_at: null }));
    await locked('Newly completed birthday stays locked after reset', patch(other, { birthday: '1990-01-01' }));
    await locked('Newly completed gender stays locked after reset', patch(other, { gender: 'female' }));
    check('New completion timestamp retained', Date.parse((await read(other)).profile_completed_at) === Date.parse('2026-09-02T00:00:00Z'));
  } catch (error) { result.failure = { phase, message: error.message }; }
  finally {
    try {
      for (const f of s.fixtures) {
        const rows = (await identity(f.email)).rows; assert.ok(rows.length <= 1);
        if (!rows.length) { result.cleanup.push({ label: f.label, status: 'NOT_CREATED' }); continue; }
        validateFixture(rows[0], f, s.runId); f.id = rows[0].id; f.cleanupValidated = true;
        must(await request(`/auth/v1/admin/users/${f.id}`, { method: 'DELETE', token: s.service }));
        const residue = (await observer.query(`select (select count(*)::int from auth.users where id=$1) as auth,
          (select count(*)::int from auth.sessions where user_id=$1) as sessions,
          (select count(*)::int from public.profiles where user_id=$1) as profiles`, [f.id])).rows[0];
        assert.ok(Object.values(residue).every(n => n === 0), 'Fixture residues remain'); result.cleanup.push({ label: f.label, status: 'PASS', residue }); save();
      }
    } catch (error) { result.cleanup.push({ status: 'FAIL', message: error.message }); }
    if (before) try {
      const after = await readState(observer); validateApplied(after, fs.readFileSync(FILE, 'utf8'));
      result.afterFingerprint = hash(JSON.stringify(after));
      check('Independent readback: existing data/schema/grants/flags/MFA/ledger unchanged', result.afterFingerprint === result.beforeFingerprint);
      fs.writeFileSync(path.join(directory, 'after.json'), JSON.stringify(after, null, 2) + '\n');
    } catch (error) { result.afterFailure = error.message; }
    await db.end(); await observer.end(); result.finishedAt = new Date().toISOString();
    result.status = result.failure || result.afterFailure || result.cleanup.some(c => c.status === 'FAIL') || result.checks.some(c => c.status === 'FAIL') ? 'FAIL' : 'PASS'; save();
    console.log(JSON.stringify({ status: result.status, runId: s.runId, checks: result.checks.length, failure: result.failure, afterFailure: result.afterFailure, cleanup: result.cleanup, evidence: directory }, null, 2));
    if (result.status !== 'PASS') process.exitCode = 1;
  }
}
module.exports = { PURPOSE, ORIGIN, validateRun, validateFixture, validateRequest };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
