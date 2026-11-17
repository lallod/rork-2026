const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, SOURCE_SHA, snapshot } = require('./a06-ordinary-sharing-rollback-check.cjs');

const EVIDENCE = 'docs/verification/a06-ordinary-sharing-2026-09-29/staging';
const BASELINE = '95916efef075b5209e054db0a72e7835832c6b84de0ddbb4f9bcfd962bb06416';
const CANDIDATE = '8f6204c79bfd236e4d99ec0c263845b776040e7ee19563ba400e2e2a16abb82b';
const NAME = 'message_shared_content_reference_guard';
const TABLES = ['public.posts','public.post_media','public.events','public.service_providers','public.service_listings',
  'public.profile_photos','public.profile_photo_privacy_settings','public.user_locations','public.user_legal_consents',
  'public.blocks','public.payment_transactions','public.profiles','public.media_assets','public.beta_synthetic_profiles',
  'public.beta_synthetic_activities','public.beta_synthetic_pool_settings','public.beta_synthetic_activity_settings',
  'public.synthetic_photo_pool','public.beta_synthetic_profile_messages','public.beta_synthetic_profile_interactions',
  'auth.users','auth.mfa_factors','public.messages','public.message_attachments','public.conversations',
  'public.conversation_members','public.matches','public.notifications','public.push_delivery_queue'];

function validateActivation(env, args, sql, manifest) {
  packageConnectionOptions(env);
  assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--apply-approved-package']);
  assert.equal(hash(sql), SOURCE_SHA, 'Exact approved SQL required');
  assert.equal(manifest.projectRef, STAGING_REF);
  assert.equal(manifest.status, 'PREPARED_NOT_ACTIVATED');
  assert.equal(manifest.baselineFingerprint, BASELINE);
  assert.equal(manifest.candidateFingerprint, CANDIDATE);
  assert.deepEqual(manifest.files, [{ file: FILE, version: VERSION, sha256: SOURCE_SHA }]);
}

async function readState(db) {
  const core = await snapshot(db);
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1', [VERSION])).rows;
  const data = [];
  for (const table of TABLES) data.push({ table, ...(await db.query(`select count(*)::int as count,
    md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) as fingerprint from ${table} t`)).rows[0] });
  return { core, ledger, data };
}

function validateBefore(before) {
  assert.equal(hash(JSON.stringify(before.core)), BASELINE, 'Approved baseline changed');
  assert.equal(before.core.sharing.media.attachments.versions.length, 175);
  assert.deepEqual(before.ledger, []);
}

function validateApplied(state, sql) {
  assert.equal(hash(sql), SOURCE_SHA);
  assert.deepEqual(state.ledger, [{ version: VERSION, name: NAME, statements: [sql] }]);
  const core = structuredClone(state.core);
  assert.equal(core.sharing.media.attachments.versions.length, 176);
  assert.deepEqual(core.sharing.media.attachments.versions.pop(), { version: VERSION });
  assert.equal(hash(JSON.stringify(core)), CANDIDATE, 'Applied functions, grants and all captured boundaries match tested candidate');
}

function checkAfter(before, after, sql) {
  validateApplied(after, sql);
  assert.deepEqual(after.data, before.data, 'Existing content, identities and MFA unchanged');
  return { migrations: 176, changedFunctions: 1, changedTriggers: 1, dataAndMfaUnchanged: true, exactTestedCandidate: true };
}

async function applyAtomic(db, { before, sql, read, validate = checkAfter, persist }) {
  let commitAttempted = false;
  await db.query('begin read write');
  try {
    await db.query("set local lock_timeout='5s'");
    await db.query("set local statement_timeout='60s'");
    await db.query("set local idle_in_transaction_session_timeout='60s'");
    await db.query("select pg_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe'))");
    await db.query(`lock table supabase_migrations.schema_migrations,public.feature_flags,storage.buckets,${TABLES.join(',')} in share row exclusive mode`);
    assert.deepEqual(await read(), before, 'Staging changed since preflight');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,statements,name) values($1,$2::text[],$3)', [VERSION,[sql],NAME]);
    const after = await read(), checks = validate(before, after, sql);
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
  const sql = fs.readFileSync(FILE, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(EVIDENCE,'candidate-package.json'), 'utf8'));
  validateActivation(process.env, process.argv.slice(2), sql, manifest);
  const rollback = fs.readFileSync(path.join(EVIDENCE,'rollback-reference.sql'), 'utf8');
  assert.equal(hash(rollback), manifest.rollbackReferenceSha256);
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword(); assert.ok(password);
  const options = { ...packageConnectionOptions(process.env), password };
  const db = new Client(options), observer = new Client(options);
  const runId = crypto.randomUUID(), directory = path.join('tmp/a06-ordinary-sharing-activation',runId);
  const write = (name,data) => fs.writeFileSync(path.join(directory,name),typeof data === 'string' ? data : JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    const before = await readState(db); validateBefore(before); await db.query('rollback');
    fs.mkdirSync(directory,{recursive:true}); write('before.json',before);
    write('approved-package.json',{...manifest,acceptedBy:'Owner: Neste, following exact single-file staging activation question',runId});
    write('rollback-reference.sql',rollback);
    const applied = await applyAtomic(db,{before,sql,read:()=>readState(db),persist:async(after,checks)=>write('precommit.json',{after,checks})});
    await observer.connect(); await observer.query('begin isolation level repeatable read read only');
    const after = await readState(observer), checks = checkAfter(before,after,sql);
    write('after.json',after); await observer.query('rollback');
    const receipt = {task:'A06/H03',runId,projectRef:STAGING_REF,status:'APPLIED_AND_READ_BACK',completedAt:new Date().toISOString(),
      files:manifest.files,checks,atomic:true,separateConnectionReadback:true,beforeFingerprint:BASELINE,
      afterFingerprint:hash(JSON.stringify(applied.after.core)),sourceSha256:hash(fs.readFileSync(__filename)),productionChanged:false};
    write('receipt.json',receipt); console.log(JSON.stringify({...receipt,evidence:directory},null,2));
  } finally {
    await db.query('rollback').catch(()=>undefined); await db.end(); await observer.end();
  }
}
module.exports = { FILE, VERSION, SOURCE_SHA, BASELINE, CANDIDATE, NAME, EVIDENCE, TABLES,
  validateActivation, validateBefore, validateApplied, readState, checkAfter, applyAtomic };
if (require.main === module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
