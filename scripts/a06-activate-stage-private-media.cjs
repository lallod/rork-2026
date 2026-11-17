const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { snapshot } = require('./a06-stage-private-media-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'supabase/migrations/202609280001_private_profile_photo_access.sql';
const VERSION = '202609280001';
const SHA256 = '8f86cb595fea26d352604a1fa04bb14b551012e624d1f6413c2fa55f6c4f6e4b';
const BASELINE = 'f08833a61333885d48dc8e4fa0ed755b9333ac9ab93f0e226c63ff6761278799';
const POLICY = 'storage_profile_photo_privacy_guard';
const RESPONSE = 'respond_profile_photo_access(uuid,boolean)';
const canonical = (value) => value.replace(/\r\n/g, '\n').trim();

function validateActivation(env, args, sql, manifest) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--apply-approved-package']);
  assert.equal(hash(sql), SHA256, 'Source differs from the exact owner-approved package');
  assert.equal(manifest.projectRef, STAGING_REF);
  assert.equal(manifest.beforeFingerprint, BASELINE);
  assert.equal(manifest.recordedMigrations, 171);
  assert.deepEqual(manifest.files, [{ file: FILE, version: VERSION, sha256: SHA256 }]);
}

async function readState(db) {
  const core = await snapshot(db);
  const helper = (await db.query(`select p.prosrc as body,p.prosecdef as security_definer,p.proconfig as config,
    pg_get_function_result(p.oid) as result,
    has_function_privilege('anon',p.oid,'EXECUTE') as anon,
    has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated,
    has_function_privilege('service_role',p.oid,'EXECUTE') as service,
    exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname='can_read_profile_storage_object'`)).rows;
  const guard = (await db.query("select policyname,permissive,roles::text[] as roles,cmd,qual from pg_policies where schemaname='storage' and tablename='objects' and policyname=$1", [POLICY])).rows;
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows;
  const data = [];
  for (const table of ['media_assets', 'media_variants', 'profile_photos', 'profile_photo_privacy_settings', 'photo_access_requests', 'photo_access_grants']) {
    const row = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from public.${table} t`)).rows[0];
    data.push({ table, ...row });
  }
  data.push({ table: 'storage.profile-photos', ...(await db.query("select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by name),'')) as fingerprint from storage.objects t where bucket_id='profile-photos'")).rows[0] });
  return { core, helper, guard, ledger, data };
}

function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.core)), BASELINE, 'Approved staging baseline changed; do not silently broaden the package');
  assert.deepEqual(before.helper, []); assert.deepEqual(before.guard, []); assert.deepEqual(before.ledger, []);
}

function checkAfter(before, after, sql) {
  assert.deepEqual(after.core.versions, [...before.core.versions, VERSION]);
  assert.deepEqual(after.ledger, [{ version: VERSION, name: 'private_profile_photo_access', statements: [sql] }]);
  assert.deepEqual(after.core.flags, before.core.flags, 'Rollout flags must stay unchanged');
  assert.deepEqual(after.core.buckets, before.core.buckets, 'Bucket configuration must stay unchanged');
  assert.deepEqual(after.data, before.data, 'Migration must not change media rows or files');
  assert.deepEqual(after.core.policies.filter((entry) => entry.policyname !== POLICY), before.core.policies);
  assert.equal(after.core.policies.length, before.core.policies.length + 1);
  assert.deepEqual(after.core.functions.filter((entry) => entry.signature !== RESPONSE), before.core.functions.filter((entry) => entry.signature !== RESPONSE));
  const oldResponse = before.core.functions.find((entry) => entry.signature === RESPONSE);
  const newResponse = after.core.functions.find((entry) => entry.signature === RESPONSE);
  assert.ok(oldResponse && newResponse);
  assert.equal(newResponse.acl, oldResponse.acl, 'Existing response permissions must remain unchanged');
  const expected = oldResponse.definition.replace("status = case when approve then 'approved' else 'rejected' end,",
    "status = (case when approve then 'approved' else 'rejected' end)::public.photo_access_request_status,");
  assert.notEqual(expected, oldResponse.definition, 'Expected baseline CASE must be present');
  assert.equal(canonical(newResponse.definition), canonical(expected));
  assert.equal(after.helper.length, 1);
  const helper = after.helper[0];
  assert.ok(helper.security_definer && helper.anon && helper.authenticated && helper.service && !helper.public_execute);
  assert.equal(helper.result, 'boolean'); assert.deepEqual(helper.config, ['search_path=public']);
  assert.equal(canonical(helper.body), canonical(sql.split('$$')[1]));
  assert.equal(after.guard.length, 1);
  const guard = after.guard[0];
  assert.equal(guard.permissive, 'RESTRICTIVE'); assert.equal(guard.cmd, 'SELECT');
  assert.deepEqual([...guard.roles].sort(), ['anon', 'authenticated']);
  assert.equal(guard.qual, "((bucket_id <> 'profile-photos'::text) OR can_read_profile_storage_object(name))");
  return { migrations: after.core.versions.length, changedFunctions: 1, addedHelpers: 1, addedRestrictivePolicies: 1,
    mediaRowsAndFilesUnchanged: true, existingPoliciesAndGrantsUnchanged: true, flagsAndBucketsUnchanged: true };
}

async function applyAtomic(db, { before, sql, read, validate = checkAfter, persist }) {
  let commitAttempted = false;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='60s'");
    await db.query("set local idle_in_transaction_session_timeout='60s'");
    await db.query('select pg_advisory_xact_lock(260928,7)');
    await db.query(`lock table supabase_migrations.schema_migrations,storage.objects,public.media_assets,public.media_variants,
      public.profile_photos,public.profile_photo_privacy_settings,public.photo_access_requests,public.photo_access_grants in share row exclusive mode`);
    assert.deepEqual(await read(), before, 'Staging changed after the fresh preflight');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)', [VERSION, [sql], 'private_profile_photo_access']);
    const after = await read();
    const checks = validate(before, after, sql);
    await persist(after, checks);
    commitAttempted = true;
    await db.query('commit');
    return { after, checks };
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    if (commitAttempted) throw new Error('Commit acknowledgement uncertain: inspect read-only before any retry', { cause: error });
    throw error;
  }
}

async function main() {
  const sql = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/a06-private-media-2026-09-28/candidate-package.json'), 'utf8'));
  validateActivation(process.env, process.argv.slice(2), sql, manifest);
  const { Client } = require('pg'); const { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const options = { ...packageConnectionOptions(process.env), password };
  const db = new Client(options);
  const runId = crypto.randomUUID(), directory = path.join(ROOT, 'tmp/a06-private-media-activation', runId);
  const write = (name, data) => fs.writeFileSync(path.join(directory, name), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    const before = await readState(db); validateBefore(before);
    await db.query('rollback');
    fs.mkdirSync(directory, { recursive: true });
    write('before.json', before);
    write('approved-package.json', { ...manifest, acceptedBy: 'Owner: Neste after the exact single-file staging approval question', runId });
    const response = before.core.functions.find((entry) => entry.signature === RESPONSE);
    assert.ok(response);
    write('rollback-reference.sql', ['-- Reference only; compare applied state and obtain rollback approval first.', 'begin;',
      `drop policy if exists "${POLICY}" on storage.objects;`, 'drop function if exists public.can_read_profile_storage_object(text);',
      response.definition, "notify pgrst, 'reload schema';", 'commit;', ''].join('\n'));
    const applied = await applyAtomic(db, { before, sql, read: () => readState(db),
      persist: async (after, checks) => write('precommit.json', { after, checks }) });
    const observer = new Client(options);
    let checks;
    try {
      await observer.connect(); await observer.query('begin isolation level repeatable read read only');
      const after = await readState(observer); checks = checkAfter(before, after, sql);
      write('after.json', after); await observer.query('rollback');
    } finally { await observer.end(); }
    const receipt = { task: 'A06', runId, projectRef: STAGING_REF, status: 'APPLIED_AND_READ_BACK',
      completedAt: new Date().toISOString(), files: manifest.files, checks, atomic: true, separateConnectionReadback: true,
      beforeFingerprint: BASELINE, afterFingerprint: hash(JSON.stringify(applied.after.core)), productionChanged: false };
    write('receipt.json', receipt);
    console.log(JSON.stringify({ ...receipt, evidence: path.relative(ROOT, directory) }, null, 2));
  } finally { await db.query('rollback').catch(() => undefined); await db.end(); }
}

module.exports = { FILE, VERSION, SHA256, BASELINE, validateActivation, validateBefore, checkAfter, applyAtomic, readState };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
