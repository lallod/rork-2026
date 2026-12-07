const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {FILE,VERSION,POLICY,validateActivation,stripAdditions}=require('./a06-activate-stage-verification-metadata.cjs');
const {STAGING_REF}=require('./supabase-stage-chat-package.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:'aws-0-eu-central-1.pooler.supabase.com',SUPABASE_TARGET_DB_CA_FILE:path.resolve('tmp/certificates/supabase-prod-ca-2021.crt')};
const sql=fs.readFileSync(FILE,'utf8'),proof=JSON.parse(fs.readFileSync('docs/verification/a06-content-reference-2026-09-30/verification-metadata-diagnostic.json','utf8'));
test('Exact staged source and complete diagnostic/candidate proof accepted',()=>validateActivation(env,['--apply-approved-package'],sql,proof));
test('Production, absent confirmation and broad activation are rejected',()=>{
  assert.throws(()=>validateActivation({...env,SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},['--apply-approved-package'],sql,proof));
  assert.throws(()=>validateActivation({...env,SUPABASE_TARGET_CONFIRM:''},['--apply-approved-package'],sql,proof));
  for(const args of [[],['--push-all'],['--apply-approved-package','extra']])assert.throws(()=>validateActivation(env,args,sql,proof));
});
test('Changed candidate or incomplete cleanup/rollback proof is rejected',()=>{
  assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql+'\n',proof));
  for(const p of [{...proof,afterFingerprint:'changed'},{...proof,cleanup:[]},{...proof,metadataCandidate:{...proof.metadataCandidate,failed:1}},{...proof,metadataCandidate:{...proof.metadataCandidate,rolledBack:false}}])assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql,p));
});
test('Delta normalization preserves all unrelated policy and ledger changes',()=>{
  const before={policies:[{policyname:'existing',qual:'unchanged'}],ledger:[]};
  const after={policies:[...before.policies,{policyname:POLICY}],ledger:[{version:VERSION}]};assert.deepEqual(stripAdditions(after),before);
  after.policies[0]={policyname:'existing',qual:'changed'};assert.notDeepEqual(stripAdditions(after),before);
});
test('Commit follows locked drift check and delta validation, then separate readback',()=>{
  const source=fs.readFileSync('scripts/a06-activate-stage-verification-metadata.cjs','utf8');
  assert.ok(source.indexOf("assert.deepEqual(await readState(db),before")<source.indexOf('await db.query(sql)'));
  assert.ok(source.indexOf('validateDelta(before,after,sql)')<source.indexOf("await db.query('commit')"));
  assert.match(source,/observer\.connect\(\);const readback=await readState\(observer\);assert\.deepEqual\(readback,after\)/);
});
