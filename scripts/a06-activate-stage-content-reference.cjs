const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const previous = require('./a06-activate-stage-ai-blocked-content.cjs');
const FILE = 'supabase/migrations/202609300003_content_media_reference_guards.sql';
const VERSION = '202609300003', NAME = 'content_media_reference_guards';
const SOURCE_SHA = '3b19c164f325cf05715884c4d3f10119b368735848992b6f637b2ceac84008de';
const EVIDENCE = 'docs/verification/a06-content-reference-2026-09-30';
const FUNCTIONS = ['guard_content_media_storage_identity','guard_owned_content_media_reference'];
const TRIGGERS = ['media_assets_content_storage_identity_guard','post_media_owned_reference_guard','stories_owned_reference_guard','events_owned_reference_guard','service_providers_cover_owned_reference_guard','service_providers_profile_owned_reference_guard','service_gallery_owned_reference_guard','profile_verifications_owned_reference_guard'];
const TABLES = ['media_assets','posts','post_media','stories','events','service_providers','services','service_gallery','profile_verifications'];
const json = file => JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function validateActivation(env,args,sql,proof) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM,STAGING_REF);
  assert.deepEqual(args,['--apply-approved-package']); assert.equal(hash(sql),SOURCE_SHA);
  assert.equal(proof.projectRef,STAGING_REF); assert.equal(proof.candidateSha256,SOURCE_SHA);
  assert.equal(proof.passed,113); assert.equal(proof.failed,0); assert.equal(proof.rolledBack,true);
  assert.equal(proof.beforeFingerprint,proof.afterFingerprint); assert.ok(!proof.error);
}
async function readState(db) {
  const core = await previous.readState(db), data = {};
  for(const table of TABLES) data[table] = (await db.query(`select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from public.${table} t`)).rows[0];
  const functions = (await db.query("select p.proname,pg_get_functiondef(p.oid) definition,p.proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' order by p.proname,p.oid")).rows;
  const triggers = (await db.query("select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','storage','auth') order by 1,2,3")).rows;
  const policies = (await db.query("select * from pg_policies where schemaname in ('public','storage') order by schemaname,tablename,policyname")).rows;
  const ledger = (await db.query('select version,name,statements from supabase_migrations.schema_migrations where version=$1',[VERSION])).rows;
  return { core,data,functions,triggers,policies,ledger };
}
function stripAdditions(value) {
  if(Array.isArray(value)) return value.filter(r => !FUNCTIONS.includes(r?.proname) && !TRIGGERS.includes(r?.tgname) && r?.version !== VERSION).map(stripAdditions);
  if(value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,stripAdditions(v)]));
  return value;
}
function validateDelta(before,after) {
  assert.deepEqual(stripAdditions(after),before,'Only approved additions and ledger version may change');
  assert.equal(after.functions.filter(f=>FUNCTIONS.includes(f.proname)).length,2);
  assert.equal(after.triggers.filter(t=>TRIGGERS.includes(t.tgname)).length,8);
  for(const f of after.functions.filter(f=>FUNCTIONS.includes(f.proname))) {
    assert.match(f.definition,/SECURITY DEFINER/); assert.match(f.definition,/search_path TO ''/);
    assert.ok(!/(?:^|,)(?:anon|authenticated|)=/.test((f.acl||'').replace(/[{}]/g,'')));
  }
}
function validateApplied(state,sql) {
  assert.equal(hash(sql),SOURCE_SHA);
  assert.deepEqual(state.ledger,[{version:VERSION,name:NAME,statements:[sql]}]);
  const activation = json(path.join(EVIDENCE,'activation-after.json'));
  assert.deepEqual(state.functions,activation.functions); assert.deepEqual(state.triggers,activation.triggers); assert.deepEqual(state.policies,activation.policies);
  const prior = stripAdditions(state.core); previous.validateApplied(prior,fs.readFileSync(previous.FILE,'utf8'));
}
async function main() {
  const sql=fs.readFileSync(FILE,'utf8'),proof=json(path.join(EVIDENCE,'rollback-results.json'));
  validateActivation(process.env,process.argv.slice(2),sql,proof);
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const options={...packageConnectionOptions(process.env),password:new Entry('kurdlove-supabase',STAGING_REF).getPassword()};
  const db=new Client(options),observer=new Client(options),runId=crypto.randomUUID();
  const dir=path.join('tmp/a06-content-reference-activation',runId);fs.mkdirSync(dir,{recursive:true});
  const write=(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  let committing=false;
  await db.connect();
  try {
    const before=await readState(db);previous.validateApplied(before.core,fs.readFileSync(previous.FILE,'utf8'));
    assert.deepEqual(before.ledger,[]);assert.ok(!before.functions.some(f=>FUNCTIONS.includes(f.proname)));assert.ok(!before.triggers.some(t=>TRIGGERS.includes(t.tgname)));
    write('before.json',before);
    await db.query('begin read write');
    await db.query("set local lock_timeout='5s'; set local statement_timeout='60s'; set local idle_in_transaction_session_timeout='60s'");
    await db.query("select pg_advisory_xact_lock(hashtext('kurdlove-a06-contract-probe'))");
    await db.query(`lock table supabase_migrations.schema_migrations,public.feature_flags,storage.buckets,${TABLES.map(t=>'public.'+t).join(',')} in share row exclusive mode`);
    assert.deepEqual(await readState(db),before,'Preflight drift');
    await db.query(sql);
    await db.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3::text[])',[VERSION,NAME,[sql]]);
    const after=await readState(db);validateDelta(before,after);
    write('precommit.json',after);committing=true;await db.query('commit');
    await observer.connect();const readback=await readState(observer);assert.deepEqual(readback,after);write('after.json',readback);
    const receipt={task:'A06/H03',projectRef:STAGING_REF,runId,status:'APPLIED_AND_READ_BACK',file:FILE,sha256:SOURCE_SHA,
      acceptedBy:'Owner: Neste directly following exact single-file staging activation and aftertest request',
      functions:2,triggers:8,migrations:192,existingDataUnchanged:true,separateConnectionReadback:true,productionChanged:false,
      beforeFingerprint:hash(JSON.stringify(before)),afterFingerprint:hash(JSON.stringify(after)),completedAt:new Date().toISOString()};
    write('receipt.json',receipt);console.log(JSON.stringify({directory:dir,...receipt}));
  } catch(e) {await db.query('rollback').catch(()=>{});if(committing) throw new Error('Commit/readback uncertain; inspect staging before retry: '+e.message);throw e;}
  finally {await db.end();await observer.end();}
}
module.exports={FILE,VERSION,SOURCE_SHA,FUNCTIONS,TRIGGERS,TABLES,EVIDENCE,validateActivation,readState,stripAdditions,validateDelta,validateApplied};
if(require.main===module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
