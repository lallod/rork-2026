const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {validateActivation,stripAdditions,FILE,SOURCE_SHA,FUNCTIONS,TRIGGERS,VERSION}=require('./a06-activate-stage-content-reference.cjs');
const {STAGING_REF}=require('./supabase-stage-chat-package.cjs');
const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:'aws-0-eu-central-1.pooler.supabase.com',SUPABASE_TARGET_DB_CA_FILE:path.resolve('tmp/certificates/supabase-prod-ca-2021.crt')};
const sql=fs.readFileSync(FILE,'utf8'),proof=JSON.parse(fs.readFileSync('docs/verification/a06-content-reference-2026-09-30/rollback-results.json','utf8'));
test('Accepts only exact approved staging package and complete rollback proof',()=>{validateActivation(env,['--apply-approved-package'],sql,proof);});
test('Rejects production, absent confirmation and broad apply modes',()=>{
  assert.throws(()=>validateActivation({...env,SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},['--apply-approved-package'],sql,proof));
  assert.throws(()=>validateActivation({...env,SUPABASE_TARGET_CONFIRM:''},['--apply-approved-package'],sql,proof));
  for(const args of [[],['--push-all'],['--apply-approved-package','--production']]) assert.throws(()=>validateActivation(env,args,sql,proof));
});
test('Rejects candidate or evidence drift',()=>{
  assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql+'\n',proof));
  for(const patch of [{candidateSha256:'bad'},{failed:1},{passed:112},{rolledBack:false},{afterFingerprint:'changed'},{projectRef:'other'}]) assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql,{...proof,...patch}));
  assert.equal(proof.candidateSha256,SOURCE_SHA);
});
test('Delta exclusion removes only named additions, retains unrelated changes',()=>{
  const base={functions:[{proname:'unrelated',definition:'unchanged'}],triggers:[],ledger:[],nested:{versions:[{version:'previous'}]}};
  const after={...base,functions:[...base.functions,{proname:FUNCTIONS[0]}],triggers:[{tgname:TRIGGERS[0]}],ledger:[{version:VERSION}],nested:{versions:[{version:'previous'},{version:VERSION}]}};
  assert.deepEqual(stripAdditions(after),base);
  after.functions[0]={proname:'unrelated',definition:'changed'};assert.notDeepEqual(stripAdditions(after),base);
});
test('Activation validates under lock and before commit, then independently reads back',()=>{
  const source=fs.readFileSync('scripts/a06-activate-stage-content-reference.cjs','utf8');
  assert.ok(source.indexOf("assert.deepEqual(await readState(db),before")<source.indexOf('await db.query(sql)'));
  assert.ok(source.indexOf('validateDelta(before,after)')<source.indexOf("await db.query('commit')"));
  assert.match(source,/observer\.connect\(\);const readback=await readState\(observer\);assert\.deepEqual\(readback,after\)/);
  assert.match(source,/Commit\/readback uncertain; inspect staging before retry/);
});
