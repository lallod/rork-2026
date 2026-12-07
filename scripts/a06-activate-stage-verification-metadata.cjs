const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const previous=require('./a06-activate-stage-content-reference.cjs');
const FILE='supabase/migrations/202609300004_private_verification_media_metadata.sql';
const VERSION='202609300004',NAME='private_verification_media_metadata',POLICY='media_verification_metadata_read_guard';
const SOURCE_SHA='12b092353efa999e65b82857e3f027d39db9459e252ef31212d33adbf4e1b196';
const EVIDENCE=previous.EVIDENCE;
const json=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function validateActivation(env,args,sql,proof){
  packageConnectionOptions(env);assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);assert.deepEqual(args,['--apply-approved-package']);assert.equal(hash(sql),SOURCE_SHA);
  assert.equal(proof.projectRef,STAGING_REF);assert.equal(proof.metadataOnly,true);assert.ok(!proof.failure&&!proof.afterFailure);
  assert.equal(proof.beforeFingerprint,proof.afterFingerprint);assert.equal(proof.cleanup.length,2);assert.ok(proof.cleanup.every(c=>c.status==='PASS'));
  const p=proof.metadataCandidate;assert.equal(p.file,FILE);assert.equal(p.sha256,SOURCE_SHA);assert.equal(p.passed,26);assert.equal(p.failed,0);assert.equal(p.rolledBack,true);assert.equal(p.beforeFingerprint,p.afterFingerprint);
  assert.deepEqual(proof.checks.filter(c=>c.status==='FAIL').map(c=>c.name).sort(),['actor: approved: other member verification metadata private','owner: approved: other member verification metadata private']);
}
async function readState(db){return {core:await previous.readState(db),ledger:(await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1',[VERSION])).rows};}
function stripAdditions(value){
  if(Array.isArray(value))return value.filter(r=>r?.version!==VERSION&&r?.policyname!==POLICY).map(stripAdditions);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,stripAdditions(v)]));
  return value;
}
function validateDelta(before,after,sql){
  assert.deepEqual(stripAdditions(after),before,'Only the approved SELECT policy and ledger entry may change');
  assert.deepEqual(after.ledger,[{version:VERSION,name:NAME,statements:[sql]}]);
  const policies=after.core.policies.filter(p=>p.policyname===POLICY);assert.equal(policies.length,1);
  const p=policies[0];assert.equal(p.schemaname,'public');assert.equal(p.tablename,'media_assets');assert.equal(p.permissive,'RESTRICTIVE');assert.equal(p.cmd,'SELECT');assert.equal(p.with_check,null);
}
function validateApplied(state,sql){
  assert.equal(hash(sql),SOURCE_SHA);assert.deepEqual(state.ledger,[{version:VERSION,name:NAME,statements:[sql]}]);
  const expected=json(path.join(EVIDENCE,'metadata-activation-after.json'));
  assert.deepEqual(state.core.policies,expected.core.policies);
  previous.validateApplied(stripAdditions(state.core),fs.readFileSync(previous.FILE,'utf8'));
}
async function main(){
  const sql=fs.readFileSync(FILE,'utf8'),proof=json(path.join(EVIDENCE,'verification-metadata-diagnostic.json'));validateActivation(process.env,process.argv.slice(2),sql,proof);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID(),directory=path.join('tmp/a06-verification-metadata-activation',runId);fs.mkdirSync(directory,{recursive:true});
  const write=(name,value)=>fs.writeFileSync(path.join(directory,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});let committing=false;
  await db.connect();
  try{
    const before=await readState(db);previous.validateApplied(before.core,fs.readFileSync(previous.FILE,'utf8'));assert.deepEqual(before.ledger,[]);assert.ok(!before.core.policies.some(p=>p.policyname===POLICY));write('before.json',before);
    await db.query('begin read write');await db.query("set local lock_timeout='5s';set local statement_timeout='60s';set local idle_in_transaction_session_timeout='60s'");
    await db.query("select pg_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe'))");
    await db.query('lock table supabase_migrations.schema_migrations,public.media_assets,public.feature_flags,storage.buckets in share row exclusive mode');
    assert.deepEqual(await readState(db),before,'Staging changed since preflight');await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3::text[])',[VERSION,NAME,[sql]]);
    const after=await readState(db);validateDelta(before,after,sql);write('precommit.json',after);committing=true;await db.query('commit');
    await observer.connect();const readback=await readState(observer);assert.deepEqual(readback,after);write('after.json',readback);
    const receipt={task:'A06/H03',projectRef:STAGING_REF,runId,status:'APPLIED_AND_READ_BACK',file:FILE,sha256:SOURCE_SHA,
      acceptedBy:'Owner: Neste directly following exact 202609300004 staging approval question',policies:1,migrations:193,existingDataUnchanged:true,separateConnectionReadback:true,
      productionChanged:false,adminChanged:false,beforeFingerprint:hash(JSON.stringify(before)),afterFingerprint:hash(JSON.stringify(after)),completedAt:new Date().toISOString()};
    write('receipt.json',receipt);console.log(JSON.stringify({directory,...receipt}));
  }catch(e){await db.query('rollback').catch(()=>{});if(committing)throw new Error('Commit/readback uncertain; inspect staging before any retry: '+e.message);throw e;}
  finally{await db.end();await observer.end();}
}
module.exports={FILE,VERSION,NAME,POLICY,SOURCE_SHA,EVIDENCE,validateActivation,readState,stripAdditions,validateDelta,validateApplied};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
