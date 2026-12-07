const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { validateRun, FILE, BUCKETS } = require('./a06-content-reference-rollback-check.cjs');
const { STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com',
  SUPABASE_TARGET_DB_CA_FILE: require('node:path').resolve('tmp/certificates/supabase-prod-ca-2021.crt') };
test('Only pinned staging with explicit rollback mode', () => {
  for (const mode of ['--baseline-rollback-only','--candidate-rollback-only']) validateRun(env, [mode]);
  for (const args of [[],['--activate'],['--candidate-rollback-only','--commit']]) assert.throws(() => validateRun(env,args));
  assert.throws(() => validateRun({...env,SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},['--candidate-rollback-only']));
  assert.throws(() => validateRun({...env,SUPABASE_TARGET_CONFIRM:''},['--candidate-rollback-only']));
});
test('Candidate changes only the bounded reference triggers, not RLS, data, or privileges of existing APIs', () => {
  const sql = fs.readFileSync(FILE,'utf8');
  assert.equal((sql.match(/create trigger /g)||[]).length,8);
  assert.equal((sql.match(/create or replace function /g)||[]).length,2);
  assert.doesNotMatch(sql,/\b(?:drop|grant|delete from|update public\.|alter table|create policy|notify|commit)\b/i);
  assert.equal((sql.match(/set search_path = ''/g)||[]).length,2);
  assert.equal((sql.match(/revoke all on function/g)||[]).length,2);
  assert.doesNotMatch(sql,/session_user|is_admin\(|service_role/);
});
test('Ownership checks bind exact bucket and path; all seven references are guarded', () => {
  const sql = fs.readFileSync(FILE,'utf8');
  for(const bucket of BUCKETS) assert.ok(sql.includes(`'${bucket}'`));
  for(const column of ['media_asset_id','cover_media_asset_id','profile_media_asset_id','selfie_media_asset_id']) assert.ok(sql.includes(column));
  assert.match(sql,/asset\.owner_id = owner_id_value/);
  assert.match(sql,/asset\.bucket = expected_bucket/);
  assert.match(sql,/expected_bucket public\.media_bucket := tg_argv\[2\]::public\.media_bucket/);
  assert.match(sql,/asset\.external_url is null/);
  assert.match(sql,/asset\.status in \('pending', 'approved'\)/);
  assert.match(sql,/split_part\(asset\.storage_path, '\/', 1\) = owner_id_value::text/);
});
test('Probe has no HTTP/deploy/commit path and restores transaction in finally', () => {
  const script = fs.readFileSync('scripts/a06-content-reference-rollback-check.cjs','utf8');
  assert.doesNotMatch(script,/fetch\(|\.query\(['"`]commit|execSync|spawn\(/);
  assert.match(script,/finally[\s\S]+db\.query\('rollback'\)/);
  assert.match(script,/readState\(observer\)/);
  assert.match(script,/Separate observer: existing state unchanged/);
});
