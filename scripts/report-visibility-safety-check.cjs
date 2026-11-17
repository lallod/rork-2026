const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {validateRun,EXTRA}=require('./a06-report-visibility-check.cjs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
test('Only staging with verified TLS and explicit rollback invocation',()=>{
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--rollback-only']);
  for(const args of [[],['--apply'],['--rollback-only','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--rollback-only']));
});
test('Additional touched content tables included in independent fingerprint',()=>{
  assert.deepEqual(EXTRA,['post_comments','stories','questions','answers','services','service_reviews']);
  const source=fs.readFileSync(require.resolve('./a06-report-visibility-check.cjs'),'utf8');
  assert.match(source,/before=await snapshot\(db\)/);
  assert.match(source,/after=await snapshot\(observer\)/);
  assert.match(source,/result\.beforeFingerprint===result\.afterFingerprint/);
  assert.match(source,/Object\.values\(result\.residue\)\.every\(n=>n===0\)/);
  assert.doesNotMatch(source,/query\(['"]commit['"]\)/i);
  assert.doesNotMatch(source,/update public\.(feature_flags|beta_synthetic_activity_settings|beta_synthetic_pool_settings)/i);
});
test('Report assertions run under ordinary role, with no fixture admin',()=>{
  const source=fs.readFileSync(require.resolve('./a06-report-visibility-check.cjs'),'utf8');
  assert.match(source,/ordinary\(db,ids\.reporter/);
  assert.match(source,/role='member'/);
  assert.doesNotMatch(source,/role='(?:admin|super_admin)'/);
  assert.match(source,/await db\.query\('rollback'\);result\.rollbackConfirmed=true/);
});
