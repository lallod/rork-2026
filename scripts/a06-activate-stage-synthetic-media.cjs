const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, NAMES, snapshot } = require('./a06-synthetic-media-rollback-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = 'docs/verification/a06-synthetic-media-2026-09-29';
const SHA256 = '255880813c1dbdca689f77de5649cca563cfd301cafe5b5068fcc22eae42c04e';
const BASELINE = 'f8059af02115e636f55db8de27d5fd07b0a894888c9334d9cceeb25a16566e0a';
const NAME = 'synthetic_message_private_media';
const canonical = value => value.replace(/\r\n/g, '\n').trim();

function validateActivation(env, args, sql, manifest) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--apply-approved-package']);
  assert.equal(hash(sql), SHA256, 'Exact approved SQL source required');
  assert.equal(manifest.projectRef, STAGING_REF);
  assert.equal(manifest.baselineFingerprint, BASELINE);
  assert.deepEqual(manifest.files, [{ file: FILE, version: VERSION, sha256: SHA256 }]);
}

async function readState(db) {
  const core = await snapshot(db);
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows;
  const data = [];
  for (const table of ['public.beta_synthetic_profiles','public.beta_synthetic_profile_messages','public.beta_synthetic_profile_interactions',
    'public.media_assets','public.profiles','auth.users','auth.mfa_factors']) {
    data.push({ table, ...(await db.query(`select count(*)::int as count,
      md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from ${table} t`)).rows[0] });
  }
  return { core, ledger, data };
}

function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.core)), BASELINE, 'Approved staging baseline changed');
  assert.equal(before.core.attachments.versions.length, 173);
  assert.deepEqual(before.ledger, []);
}

function checkAfter(before, after, sql) {
  assert.deepEqual(after.ledger, [{ version: VERSION, name: NAME, statements: [sql] }]);
  assert.deepEqual(after.data, before.data, 'Existing identities, MFA and data must remain unchanged');
  assert.deepEqual(after.core.attachments, { ...before.core.attachments,
    versions: [...before.core.attachments.versions, { version: VERSION }] });
  for (const key of ['policies','triggers','privileges']) assert.deepEqual(after.core[key],before.core[key]);
  assert.deepEqual(after.core.functions.filter(row => row.name !== NAMES[0]), before.core.functions.filter(row => row.name !== NAMES[0]));
  const old = before.core.functions.find(row => row.name === NAMES[0]);
  const changed = after.core.functions.find(row => row.name === NAMES[0]);
  assert.ok(old && changed);
  assert.deepEqual({ ...changed, definition: old.definition },old, 'Signature and ACL unchanged');
  const pieces = old.definition.split('$function$'); assert.equal(pieces.length,3);
  const expected = pieces[0] + '$function$' + sql.split('$$')[1] + '$function$' + pieces[2];
  assert.equal(canonical(changed.definition),canonical(expected),'Only approved function body changes');
  return { migrations: 174, changedFunctions: 1, dataAndMfaUnchanged: true,
    policiesTriggersPrivilegesUnchanged: true, flagsAndBucketsUnchanged: true };
}

async function applyAtomic(db, { before, sql, read, validate = checkAfter, persist }) {
  let commitAttempted = false;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='60s'");
    await db.query("set local idle_in_transaction_session_timeout='60s'");
    await db.query('select pg_advisory_xact_lock(260929,1)');
    await db.query(`lock table supabase_migrations.schema_migrations,public.beta_synthetic_profile_messages,
      public.beta_synthetic_profile_interactions,public.media_assets,public.feature_flags,storage.buckets in share row exclusive mode`);
    assert.deepEqual(await read(),before,'Staging changed after preflight');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)',[VERSION,[sql],NAME]);
    const after = await read(), checks = validate(before,after,sql);
    await persist(after,checks);
    commitAttempted = true;
    await db.query('commit');
    return { after, checks };
  } catch (error) {
    await db.query('rollback').catch(() => undefined);
    if (commitAttempted) throw new Error('Commit acknowledgement uncertain: inspect read-only before any retry',{cause:error});
    throw error;
  }
}

async function main() {
  const sql = fs.readFileSync(path.join(ROOT,FILE),'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT,EVIDENCE,'candidate-package.json'),'utf8'));
  validateActivation(process.env,process.argv.slice(2),sql,manifest);
  const rollback = fs.readFileSync(path.join(ROOT,EVIDENCE,'rollback-reference.sql'),'utf8');
  assert.equal(hash(rollback),manifest.rollbackReferenceSha256);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase',STAGING_REF).getPassword(); assert.ok(password);
  const options = { ...packageConnectionOptions(process.env), password }, db = new Client(options);
  const runId = crypto.randomUUID(), directory = path.join(ROOT,'tmp/a06-synthetic-media-activation',runId);
  const write = (name,data) => fs.writeFileSync(path.join(directory,name),typeof data === 'string' ? data : JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    const before = await readState(db); validateBefore(before); await db.query('rollback');
    fs.mkdirSync(directory,{recursive:true}); write('before.json',before);
    write('approved-package.json',{...manifest,acceptedBy:'Owner: Neste, following exact single-file staging approval question',runId});
    write('rollback-reference.sql',rollback);
    const applied = await applyAtomic(db,{before,sql,read:() => readState(db),persist:async (after,checks) => write('precommit.json',{after,checks})});
    const observer = new Client(options);
    let checks;
    try {
      await observer.connect(); await observer.query('begin isolation level repeatable read read only');
      const after = await readState(observer); checks = checkAfter(before,after,sql);
      write('after.json',after); await observer.query('rollback');
    } finally { await observer.end(); }
    const receipt = {task:'A06/H03',runId,projectRef:STAGING_REF,status:'APPLIED_AND_READ_BACK',completedAt:new Date().toISOString(),
      files:manifest.files,checks,atomic:true,separateConnectionReadback:true,beforeFingerprint:BASELINE,
      afterFingerprint:hash(JSON.stringify(applied.after.core)),productionChanged:false};
    write('receipt.json',receipt); console.log(JSON.stringify({...receipt,evidence:path.relative(ROOT,directory)},null,2));
  } finally { await db.query('rollback').catch(() => undefined); await db.end(); }
}
module.exports={FILE,VERSION,SHA256,BASELINE,NAME,EVIDENCE,validateActivation,validateBefore,checkAfter,applyAtomic,readState};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
