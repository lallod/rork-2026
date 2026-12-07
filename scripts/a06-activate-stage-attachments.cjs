const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { snapshot } = require('./a06-stage-attachment-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'supabase/migrations/202609280002_private_attachment_reference_guards.sql';
const VERSION = '202609280002';
const SHA256 = 'd2d3091761507fcae0504f411d9bab964b6d00074eace3bb6f494901f8ea7022';
const BASELINE = '5199b8f05b845abb0ed4736c184b50291f8ec5d57d751c05fadac1af35e2cdb1';
const NAME = 'private_attachment_reference_guards';
const GUARD = 'guard_message_attachment_visible_target()';
const HELPERS = ['guard_message_media_reference', 'guard_private_media_storage_reference'];
const POLICIES = ['media_private_attachment_read_guard', 'storage_message_reference_guard'];
const TRIGGERS = {
  media_assets_private_storage_reference_guard: 'CREATE TRIGGER media_assets_private_storage_reference_guard BEFORE INSERT OR UPDATE OF owner_id, bucket, storage_path, external_url ON public.media_assets FOR EACH ROW EXECUTE FUNCTION guard_private_media_storage_reference()',
  messages_private_media_reference_guard: 'CREATE TRIGGER messages_private_media_reference_guard BEFORE INSERT OR UPDATE OF sender_id, media_asset_id, media_uri, deleted_at ON public.messages FOR EACH ROW EXECUTE FUNCTION guard_message_media_reference()',
  message_attachments_visible_target_guard: 'CREATE TRIGGER message_attachments_visible_target_guard BEFORE INSERT OR UPDATE OF message_id, media_asset_id, storage_path, media_url, deleted_at ON public.message_attachments FOR EACH ROW EXECUTE FUNCTION guard_message_attachment_visible_target()',
};
const canonical = (value) => value.replace(/\r\n/g, '\n').trim();

function validateActivation(env, args, sql, manifest) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--apply-approved-package']);
  assert.equal(hash(sql), SHA256, 'Source differs from the exact owner-approved package');
  assert.equal(manifest.projectRef, STAGING_REF);
  assert.equal(manifest.baselineFingerprint, BASELINE);
  assert.deepEqual(manifest.files, [{ file: FILE, version: VERSION, sha256: SHA256 }]);
}

async function readState(db) {
  const core = await snapshot(db);
  const helpers = (await db.query(`select p.proname as name,p.prosrc as body,p.prosecdef as security_definer,p.proconfig as config,
    pg_get_function_result(p.oid) as result,has_function_privilege('anon',p.oid,'EXECUTE') as anon,
    has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated,has_function_privilege('service_role',p.oid,'EXECUTE') as service,
    exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1) order by p.proname`, [HELPERS])).rows;
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows;
  const data = [];
  for (const table of ['public.media_assets', 'public.messages', 'public.message_attachments', 'public.reports', 'public.profiles', 'auth.users', 'auth.mfa_factors']) {
    const row = (await db.query(`select count(*)::int as count,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from ${table} t`)).rows[0];
    data.push({ table, ...row });
  }
  data.push({ table: 'storage.private-attachments', ...(await db.query(`select count(*)::int as count,
    md5(coalesce(string_agg(to_jsonb(t)::text,'' order by bucket_id,name),'')) as fingerprint
    from storage.objects t where bucket_id in ('message-media','reports-media')`)).rows[0] });
  return { core, helpers, ledger, data };
}

function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.core)), BASELINE, 'Approved staging baseline changed');
  assert.equal(before.core.versions.length, 172);
  assert.deepEqual(before.helpers, []); assert.deepEqual(before.ledger, []);
  assert.ok(!before.core.policies.some((row) => POLICIES.includes(row.policyname)));
}

function checkAfter(before, after, sql) {
  assert.deepEqual(after.core.versions, [...before.core.versions, { version: VERSION }]);
  assert.deepEqual(after.ledger, [{ version: VERSION, name: NAME, statements: [sql] }]);
  for (const key of ['flags', 'buckets']) assert.deepEqual(after.core[key], before.core[key], `${key} unchanged`);
  assert.deepEqual(after.data, before.data, 'Existing media, users and MFA must remain unchanged');
  assert.deepEqual(after.core.policies.filter((row) => !POLICIES.includes(row.policyname)), before.core.policies);
  const policies = after.core.policies.filter((row) => POLICIES.includes(row.policyname));
  assert.equal(policies.length, 2);
  for (const policy of policies) {
    assert.equal(policy.permissive, 'RESTRICTIVE'); assert.equal(policy.cmd, 'SELECT');
    assert.deepEqual([...policy.roles].sort(), ['anon', 'authenticated']); assert.equal(policy.with_check, null);
    assert.match(policy.qual, /can_access_conversation/);
    assert.match(policy.qual, /message\.media_asset_id/);
    assert.match(policy.qual, /attachment\.deleted_at IS NULL/);
  }
  assert.deepEqual(policies.map((row) => [row.schemaname, row.tablename, row.policyname]), [
    ['public', 'media_assets', POLICIES[0]], ['storage', 'objects', POLICIES[1]],
  ]);
  assert.deepEqual(after.core.functions.filter((row) => row.signature !== GUARD), before.core.functions.filter((row) => row.signature !== GUARD));
  const oldGuard = before.core.functions.find((row) => row.signature === GUARD);
  const newGuard = after.core.functions.find((row) => row.signature === GUARD);
  assert.ok(oldGuard && newGuard); assert.equal(newGuard.acl, oldGuard.acl);
  const bodies = [...sql.matchAll(/as \$\$([\s\S]*?)\$\$;/g)].map((match) => canonical(match[1]));
  assert.equal(bodies.length, 3);
  assert.equal(canonical(newGuard.definition.split('$function$')[1]), bodies[2]);
  assert.match(newGuard.definition, /SECURITY DEFINER/); assert.match(newGuard.definition, /SET search_path TO 'public'/);
  assert.deepEqual(after.helpers.map((row) => row.name), HELPERS);
  for (const helper of after.helpers) {
    assert.ok(helper.security_definer && !helper.anon && !helper.authenticated && !helper.service && !helper.public_execute);
    assert.equal(helper.result, 'trigger'); assert.deepEqual(helper.config, ['search_path=public']);
    assert.equal(canonical(helper.body), bodies[helper.name === HELPERS[0] ? 1 : 0]);
  }
  assert.deepEqual(after.core.triggers.filter((row) => !TRIGGERS[row.tgname]), before.core.triggers.filter((row) => !TRIGGERS[row.tgname]));
  const changedTriggers = after.core.triggers.filter((row) => TRIGGERS[row.tgname]);
  assert.equal(changedTriggers.length, 3);
  assert.equal(after.core.triggers.length, before.core.triggers.length + 2);
  for (const row of changedTriggers) assert.equal(row.definition, TRIGGERS[row.tgname]);
  return { migrations: after.core.versions.length, changedFunctions: 1, addedHelpers: 2, addedRestrictivePolicies: 2,
    addedTriggers: 2, replacedTriggers: 1, dataAndMfaUnchanged: true, existingPoliciesAndGrantsUnchanged: true, flagsAndBucketsUnchanged: true };
}

async function applyAtomic(db, { before, sql, read, validate = checkAfter, persist }) {
  let commitAttempted = false;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='60s'");
    await db.query("set local idle_in_transaction_session_timeout='60s'");
    await db.query('select pg_advisory_xact_lock(260928,8)');
    await db.query(`lock table supabase_migrations.schema_migrations,storage.objects,storage.buckets,public.feature_flags,
      public.media_assets,public.messages,public.message_attachments,public.reports in share row exclusive mode`);
    assert.deepEqual(await read(), before, 'Staging changed after the fresh preflight');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)', [VERSION, [sql], NAME]);
    const after = await read(); const checks = validate(before, after, sql);
    await persist(after, checks);
    commitAttempted = true; await db.query('commit');
    return { after, checks };
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    if (commitAttempted) throw new Error('Commit acknowledgement uncertain: inspect read-only before any retry', { cause: error });
    throw error;
  }
}

async function main() {
  const sql = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
  const evidence = path.join(ROOT, 'docs/verification/a06-attachments-2026-09-28');
  const manifest = JSON.parse(fs.readFileSync(path.join(evidence, 'candidate-package.json'), 'utf8'));
  validateActivation(process.env, process.argv.slice(2), sql, manifest);
  const rollback = fs.readFileSync(path.join(evidence, 'rollback-reference.sql'), 'utf8');
  assert.equal(hash(rollback), manifest.rollbackReferenceSha256);
  const { Client } = require('pg'); const { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const options = { ...packageConnectionOptions(process.env), password };
  const db = new Client(options);
  const runId = crypto.randomUUID(), directory = path.join(ROOT, 'tmp/a06-attachment-activation', runId);
  const write = (name, data) => fs.writeFileSync(path.join(directory, name), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    const before = await readState(db); validateBefore(before); await db.query('rollback');
    fs.mkdirSync(directory, { recursive: true }); write('before.json', before);
    write('approved-package.json', { ...manifest, acceptedBy: 'Owner: Ja, aktiver og ettertest i staging (exact single-file question)', runId });
    write('rollback-reference.sql', rollback);
    const applied = await applyAtomic(db, { before, sql, read: () => readState(db), persist: async (after, checks) => write('precommit.json', { after, checks }) });
    const observer = new Client(options);
    let checks;
    try {
      await observer.connect(); await observer.query('begin isolation level repeatable read read only');
      const after = await readState(observer); checks = checkAfter(before, after, sql);
      write('after.json', after); await observer.query('rollback');
    } finally { await observer.end(); }
    const receipt = { task: 'A06/H03', runId, projectRef: STAGING_REF, status: 'APPLIED_AND_READ_BACK', completedAt: new Date().toISOString(),
      files: manifest.files, checks, atomic: true, separateConnectionReadback: true, beforeFingerprint: BASELINE,
      afterFingerprint: hash(JSON.stringify(applied.after.core)), productionChanged: false };
    write('receipt.json', receipt); console.log(JSON.stringify({ ...receipt, evidence: path.relative(ROOT, directory) }, null, 2));
  } finally { await db.query('rollback').catch(() => undefined); await db.end(); }
}

module.exports = { FILE, VERSION, SHA256, BASELINE, NAME, GUARD, HELPERS, POLICIES, TRIGGERS, validateActivation, validateBefore, checkAfter, applyAtomic, readState };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
