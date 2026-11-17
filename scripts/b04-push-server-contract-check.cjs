const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { ordinary } = require('./a06-private-media-rollback-check.cjs');

const FUNCTIONS = ['register_push_device', 'disable_push_device', 'is_real_active_profile', 'guard_push_device_active_profile'];
const TABLES = ['auth.users', 'public.profiles', 'public.user_settings', 'public.push_devices',
  'public.notifications', 'public.push_delivery_queue', 'public.push_delivery_attempts',
  'public.feature_flags', 'supabase_migrations.schema_migrations'];
function validateRun(env, args) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--rollback-only']);
}
async function snapshot(db) {
  const data = {};
  for (const table of TABLES) data[table] = (await db.query(`select count(*)::int count,
    md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from ${table} t`)).rows[0];
  const functions = (await db.query(`select p.proname,pg_get_functiondef(p.oid) definition,p.proacl::text acl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname`, [FUNCTIONS])).rows;
  const policies = (await db.query("select * from pg_policies where schemaname='public' and tablename='push_devices' order by policyname")).rows;
  const triggers = (await db.query(`select n.nspname,c.relname,t.tgname,pg_get_functiondef(t.tgfoid) definition
    from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
    where not t.tgisinternal and ((n.nspname='auth' and c.relname='users') or
    (n.nspname='public' and c.relname in ('profiles','push_devices'))) order by 1,2,3`)).rows;
  const flags = (await db.query("select enabled,metadata->>'production_ready' production_ready from public.feature_flags where key='push_delivery_enabled'")).rows;
  return { data, functions, policies, triggers, flags };
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const options = { ...packageConnectionOptions(process.env), password: new Entry('kurdlove-supabase', STAGING_REF).getPassword() };
  assert.ok(options.password, 'Staging credential required');
  const db = new Client(options), observer = new Client(options);
  const runId = crypto.randomUUID(), users = [crypto.randomUUID(), crypto.randomUUID()];
  const dir = path.join('tmp/b04-push-server', runId); fs.mkdirSync(dir, { recursive: true });
  const report = { task: 'B04', projectRef: STAGING_REF, runId, startedAt: new Date().toISOString(), checks: [],
    sourceSha256: hash(fs.readFileSync(__filename)), limits: [
      'Actual staging database functions, ordinary roles and RLS inside one rolled-back transaction; not real Auth/HTTP JWT validation.',
      'No Expo/APNs/FCM requests, notification insertion, worker call, provider flags, admin/MFA or production changes.',
      'A supplied token/installation remains a client assertion, not attestation of physical device possession; no legacy provenance is inferred.',
      'Sequential rotation/account-transfer tests do not establish multi-session concurrency or physical delivery.'
    ] };
  const save = () => fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  const check = (name, ok, detail) => { report.checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail }); save(); assert.ok(ok, name); };
  const as = (id, work, role) => ordinary(db, id, work, role);
  const register = (id, token, installation, permission = 'granted') => as(id, () => db.query(
    'select * from public.register_push_device($1,$2,$3,$4,$5,$6,$7)',
    [token, 'ios', installation, 'B04 isolated fixture', 'qa', 'd0416f74-338a-46dc-a15d-b5488aee30a3', permission]));
  const disable = async (id, token, installation) => (await as(id, () => db.query(
    'select public.disable_push_device($1,$2) value', [token, installation]))).rows[0].value;
  const rows = async () => (await db.query('select * from public.push_devices where user_id=any($1::uuid[]) order by expo_push_token', [users])).rows;
  const expectDenied = async (name, work, codes = ['42501']) => {
    let error; try { await work(); } catch (e) { error = e; }
    check(name, !!error && codes.includes(error.code), { code: error?.code });
  };
  let before, transaction = false;
  try {
    await db.connect(); await observer.connect(); before = await snapshot(observer);
    report.beforeFingerprint = hash(JSON.stringify(before));
    report.activeFunctionHashes = before.functions.map(f => ({ name: f.proname, sha256: hash(f.definition), acl: f.acl }));
    report.migrations = before.data['supabase_migrations.schema_migrations'].count;
    check('Push gate remains disabled before probe', before.flags.length === 1 && before.flags[0].enabled === false);
    check('Four expected active function definitions found', before.functions.length === FUNCTIONS.length);
    check('No external trigger invocation in tested entry points', !before.triggers.some(t => /(?:net\s*\.\s*http_|http_post\s*\(|dblink\s*\(|pg_notify\s*\()/i.test(t.definition)));
    await db.query('begin read write'); transaction = true;
    await db.query("set local lock_timeout='3s'; set local statement_timeout='12s'; set local idle_in_transaction_session_timeout='30s'");
    for (const id of users) {
      await db.query(`insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
        values($1,'authenticated','authenticated',$2,'','{"provider":"email","providers":["email"]}',jsonb_build_object('purpose','b04_push_rollback','run_id',$3::text),now(),now())`, [id, `b04-push-${id}@qa.invalid`, runId]);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'", [id]);
      check('Fixture is ordinary and active: ' + users.indexOf(id), (await db.query("select role='member' and public.is_real_active_profile(user_id) ok from public.profiles where user_id=$1", [id])).rows[0]?.ok === true);
    }
    const [owner, other] = users, installation = crypto.randomUUID(), secondInstallation = crypto.randomUUID();
    const token = n => `ExponentPushToken[b04-${runId}-${n}]`;
    for (const name of ['register_push_device', 'disable_push_device']) {
      const sql = name === 'register_push_device' ? 'select * from public.register_push_device($1,\'ios\',$2)' : 'select public.disable_push_device($1,$2)';
      await expectDenied('Anonymous cannot call ' + name, () => as(null, () => db.query(sql, [token(1), installation]), 'anon'));
    }
    const first = await register(owner, token(1), installation);
    check('Owner registration returns one receipt without full token', first.rows.length === 1 && !!first.rows[0].updated_at && first.rows[0].token_preview !== token(1));
    check('Owner registration persists exact account/token/installation', (await rows()).length === 1 && (await rows())[0].user_id === owner && (await rows())[0].installation_id === installation);
    await register(owner, token(1), installation);
    check('Repeated registration is idempotent', (await rows()).length === 1);
    for (const [id, count] of [[owner, 1], [other, 0]]) {
      const read = await as(id, () => db.query('select id from public.push_devices where installation_id=$1', [installation]));
      check('Own-row read isolation: ' + users.indexOf(id), read.rows.length === count);
    }
    const row = (await rows())[0];
    for (const id of users) for (const [verb, sql, args] of [
      ['insert', 'insert into public.push_devices(user_id,expo_push_token,platform) values($1,$2,\'ios\')', [id, token('direct')]],
      ['update', 'update public.push_devices set user_id=$1 where id=$2', [id, row.id]],
      ['delete', 'delete from public.push_devices where id=$1', [row.id]],
    ]) await expectDenied('Direct ' + verb + ' denied: ' + users.indexOf(id), () => as(id, () => db.query(sql, args)));
    check('Foreign token disable returns false', await disable(other, token(1), null) === false);
    check('Foreign installation disable returns false', await disable(other, null, installation) === false);
    check('Foreign disable leaves owner device active', (await rows())[0].disabled_at === null);
    check('Empty disable does not disable all devices', await disable(owner, null, null) === false && (await rows())[0].disabled_at === null);
    await register(owner, token(2), installation);
    check('Token rotation disables old token', (await rows()).find(r => r.expo_push_token === token(1)).disabled_at !== null);
    check('Token rotation keeps exactly one active installation', (await rows()).filter(r => r.installation_id === installation && r.disabled_at === null).length === 1);
    await register(owner, token(3), secondInstallation);
    check('Second installation remains independent', (await rows()).filter(r => r.disabled_at === null).length === 2);
    check('Own installation disable succeeds', await disable(owner, null, installation) === true);
    check('Own disable preserves other installation', (await rows()).find(r => r.expo_push_token === token(3)).disabled_at === null);
    check('Repeated disable is false without error', await disable(owner, null, installation) === false);
    await register(owner, token(2), installation);
    check('Explicit re-enable reuses token row', (await rows()).length === 3 && (await rows()).find(r => r.expo_push_token === token(2)).disabled_at === null);
    await register(other, token(2), installation);
    check('Same-device account transfer has one new owner', (await rows()).filter(r => r.expo_push_token === token(2) && r.user_id === other && r.disabled_at === null).length === 1);
    check('Previous account cannot remove transferred device', await disable(owner, token(2), installation) === false);
    check('New owner retains transferred active device', (await rows()).find(r => r.expo_push_token === token(2)).disabled_at === null);
    check('Old owner no longer reads transferred token', (await as(owner, () => db.query('select id from public.push_devices where expo_push_token=$1', [token(2)]))).rowCount === 0);
    await register(owner, token(4), installation);
    check('Account plus token rotation disables former device row', (await rows()).find(r => r.expo_push_token === token(2)).disabled_at !== null);
    check('Account plus token rotation installs only new token', (await rows()).filter(r => r.installation_id === installation && r.disabled_at === null).map(r => r.expo_push_token).join() === token(4));
    const unchanged = hash(JSON.stringify(await rows()));
    for (const [label, t, i] of [['empty token', '', installation], ['invalid token', 'invalid', installation], ['empty installation', token(8), ''], ['oversized installation', token(8), 'x'.repeat(121)]]) {
      await expectDenied(label + ' rejected', () => register(owner, t, i), ['P0001']);
      check(label + ' does not alter stored devices', hash(JSON.stringify(await rows())) === unchanged);
    }
    for (const [label, patch] of [
      ['hidden', "status='hidden'"], ['suspended', "status='suspended'"], ['deleted status', "status='deleted'"],
      ['soft deleted', 'deleted_at=now()'], ['incomplete synthetic', "status='incomplete',profile_completed_at=null,is_synthetic_user=true"],
      ['internal test', 'is_internal_test_account=true'], ['incomplete', 'profile_completed_at=null'], ['low completion', 'completion_score=0'],
    ]) {
      await db.query('savepoint profile_case');
      try {
        // Only fixture preparation is privileged; the RPC below switches back to an ordinary member.
        await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('request.jwt.claim.sub','',true),set_config('request.jwt.claim.role','service_role',true)");
        await db.query(`update public.profiles set ${patch} where user_id=$1`, [owner]);
        await expectDenied(label + ' profile cannot register', () => register(owner, token('restricted'), crypto.randomUUID()), ['P0001']);
        check(label + ' creates no device', !(await rows()).some(r => r.expo_push_token === token('restricted')));
      } finally { await db.query('rollback to savepoint profile_case'); await db.query('release savepoint profile_case'); }
    }
    check('Successful fixture operations did not enqueue deliveries', (await db.query('select count(*)::int n from public.push_delivery_queue where user_id=any($1::uuid[])', [users])).rows[0].n === 0);
    check('New owner can disable its remaining device', await disable(owner, token(4), null) === true);
  } catch (e) { report.error = { code: e.code, message: e.message }; }
  finally {
    if (transaction) { await db.query('rollback'); report.rolledBack = true; }
    if (before) {
      const after = await snapshot(observer); report.afterFingerprint = hash(JSON.stringify(after));
      const unchanged = report.beforeFingerprint === report.afterFingerprint;
      report.checks.push({ name: 'Separate observer: existing data/functions/policies/flags unchanged', status: unchanged ? 'PASS' : 'FAIL' });
      const residue = (await observer.query('select (select count(*) from auth.users where id=any($1::uuid[]))::int users,(select count(*) from public.push_devices where user_id=any($1::uuid[]))::int devices', [users])).rows[0];
      report.checks.push({ name: 'Disposable accounts and devices absent after rollback', status: residue.users === 0 && residue.devices === 0 ? 'PASS' : 'FAIL', detail: residue });
    }
    await db.end(); await observer.end(); report.finishedAt = new Date().toISOString();
    report.passed = report.checks.filter(c => c.status === 'PASS').length; report.failed = report.checks.filter(c => c.status === 'FAIL').length; save();
  }
  console.log(JSON.stringify({ dir, passed: report.passed, failed: report.failed, rolledBack: report.rolledBack, error: report.error }));
  if (report.error || report.failed) process.exitCode = 1;
}
module.exports = { validateRun, snapshot, TABLES };
if (require.main === module) main().catch(e => { console.error(e.code || '', e.message); process.exitCode = 1; });
