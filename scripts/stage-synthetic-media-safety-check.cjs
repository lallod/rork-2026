const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, NAMES, validateRun } = require('./a06-synthetic-media-rollback-check.cjs');
const source = fs.readFileSync(require.resolve('./a06-synthetic-media-rollback-check.cjs'), 'utf8');
const sql = fs.readFileSync(FILE, 'utf8');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

test('only exact staging with explicit rollback mode is accepted', () => {
  assert.doesNotThrow(() => validateRun(env, ['--rollback-only']));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, { SUPABASE_TARGET_CONFIRM: '' },
    { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }])
    assert.throws(() => validateRun({ ...env, ...patch }, ['--rollback-only']));
  for (const args of [[], ['--apply'], ['--rollback-only','--commit']]) assert.throws(() => validateRun(env,args));
});
test('connection requires TLS verification and read-only default', () => {
  const options = packageConnectionOptions(env);
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.match(options.options, /default_transaction_read_only=on/);
});
test('probe always rolls back, never commits or registers a migration', () => {
  assert.match(source, /finally\s*\{\s*await db\.query\('rollback'\)/);
  assert.doesNotMatch(source, /\.query\(['"`]commit\b|insert into supabase_migrations|fetch\(|service.role|\/functions\/v1\//i);
  assert.match(source, /set local lock_timeout='3s'/);
  assert.match(source, /set local statement_timeout='15s'/);
  assert.match(source, /set local idle_in_transaction_session_timeout='45s'/);
});
test('fixtures and writes occur after transaction begins, using two fresh identities', () => {
  assert.ok(source.indexOf("await db.query('begin read write')") < source.indexOf('insert into auth.users'));
  assert.match(source, /sender = crypto\.randomUUID\(\), other = crypto\.randomUUID\(\)/);
  assert.match(source, /\[sender, other\]\.entries\(\)/);
  assert.match(source, /'member','active',false,'none'/);
  assert.doesNotMatch(source, /update public\.(?:feature_flags|beta_synthetic_pool_settings|beta_synthetic_profiles)|update storage\.buckets|disable (?:trigger|row level security)/i);
});
test('application writes use verified ordinary roles, not privileged direct RPCs', () => {
  assert.match(source, /return ordinary\(db, who, async/);
  assert.match(source, /assert\.ok\(\[NAMES\[0\],NAMES\[1\]\]\.includes\(name\)\)/);
  const helper = fs.readFileSync(require.resolve('./a06-private-media-rollback-check.cjs'),'utf8');
  assert.match(helper, /assert\.equal\(identity\.role, role\)/);
  assert.match(helper, /assert\.equal\(identity\.id, id\)/);
  assert.match(helper, /assert\.equal\(identity\.admin, false\)/);
});
test('independent cleanup checks schema, data hashes and all fixture residue', () => {
  assert.match(source, /report\.afterFingerprint === report\.beforeFingerprint/);
  assert.match(source, /JSON\.stringify\(await dataSnapshot\(db\)\) === JSON\.stringify\(beforeData\)/);
  assert.match(source, /Object\.values\(report\.residue\)\.every\(value => value === 0\)/);
  for (const table of ['auth.users','public.profiles','public.media_assets','public.beta_synthetic_profile_messages'])
    assert.ok(source.includes(`count(*)::int from ${table}`));
});
test('package records exact source and baseline, without claiming activation', () => {
  assert.equal(VERSION,'202609290001');
  assert.equal(FILE,`supabase/migrations/${VERSION}_synthetic_message_private_media.sql`);
  assert.equal(NAMES[0],'send_beta_synthetic_profile_message');
  assert.match(source, /PREPARED_NOT_ACTIVATED/);
  assert.match(source, /baselineFingerprint:report\.beforeFingerprint/);
  assert.match(source, /rollbackReferenceSha256:hash\(rollback\)/);
});
test('SQL only replaces existing core send function and preserves all other statements in its body', () => {
  assert.equal((sql.match(/create or replace function/gi)||[]).length,1);
  assert.match(sql, /create or replace function public\.send_beta_synthetic_profile_message\(/);
  assert.doesNotMatch(sql, /\b(?:grant|revoke|drop|alter)\b|update (?:public\.)?(?:profiles|feature_flags)|update storage\.buckets/i);
  const old = fs.readFileSync('supabase/migrations/202609250002_synthetic_message_send_receipts.sql','utf8');
  const body = text => text.split('$$')[1].replace(/\r\n/g,'\n').trim();
  const oldBody = body(old), newBody = body(sql);
  const start = oldBody.indexOf('  if media_asset_id_value is not null');
  const end = oldBody.indexOf('\n\n  insert into public.beta_synthetic_profile_messages', start);
  const newStart = newBody.indexOf('  if clean_media_uri is not null then');
  const newEnd = newBody.indexOf('\n\n  insert into public.beta_synthetic_profile_messages',newStart);
  assert.ok(start > 0 && end > start && newStart > 0 && newEnd > newStart);
  assert.equal(oldBody.slice(0,start)+oldBody.slice(end), newBody.slice(0,newStart)+newBody.slice(newEnd));
});
test('validation precedes writing and retry receipts and requires owned canonical private media', () => {
  assert.ok(sql.indexOf('if clean_media_uri is not null then') < sql.indexOf('insert into public.beta_synthetic_profile_messages'));
  for (const required of ["asset.owner_id = current_user_id", "asset.bucket = 'message-media'", 'asset.external_url is null',
    "asset.status in ('pending', 'approved')", 'asset.deleted_at is null', "split_part(asset.storage_path, '/', 1) = current_user_id::text",
    "asset.storage_path not like '%//%'"]) assert.ok(sql.includes(required),required);
});
