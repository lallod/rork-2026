const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
const {ROOT,REF,SLUG,OUT,EVIDENCE,hash}=require('./post-audience-stage-prepare.cjs');
const {readStageSnapshot,baselineFingerprint}=require('./post-audience-stage-preflight.cjs');
const {packageConnectionOptions,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const EXPECTED='5012526291b6dc1f2a2e0d98d2f909b93290aca890a2e39639fdaf6797abf3c2';
const CLI=path.join(path.dirname(require.resolve('@supabase/cli-windows-x64/package.json',{paths:['C:/Users/Lallo/AppData/Roaming/npm/node_modules/supabase']})),'bin/supabase.exe');
const read=file=>JSON.parse(fs.readFileSync(file));
function validate(){
 const m=read(path.join(OUT,'manifest.json'));
 assert.equal(m.projectRef,REF);assert.equal(m.slug,SLUG);assert.equal(m.filesSha256,EXPECTED);assert.equal(hash(JSON.stringify(m.files)),EXPECTED);
 assert.deepEqual(m,read(path.join(EVIDENCE,'stage-package.json')));
 for(const item of m.files){const file=path.resolve(OUT,item.file);assert(file.startsWith(OUT+path.sep));assert(fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink());const bytes=fs.readFileSync(file);assert.equal(bytes.length,item.bytes);assert.equal(hash(bytes),item.sha256);if(item.source)assert.equal(hash(fs.readFileSync(path.join(ROOT,item.source))),item.sha256);}
 const files=[];const visit=folder=>{for(const entry of fs.readdirSync(folder,{withFileTypes:true})){assert(!entry.isSymbolicLink());const file=path.join(folder,entry.name);if(entry.isDirectory())visit(file);else files.push(path.relative(OUT,file).replaceAll('\\','/'));}};visit(path.join(OUT,'supabase'));
 assert.deepEqual(files.sort(),m.files.filter(x=>x.file.startsWith('supabase/')).map(x=>x.file).sort());
 const android=read(path.join(OUT,'android-candidate.json'));assert.equal(hash(fs.readFileSync(path.join(ROOT,android.apk))),android.sha256);assert.equal(android.versionCode,153);
 return m;
}
function cli(args){
 const env={...process.env,NO_COLOR:'1',CI:'true'};for(const key of Object.keys(env))if(key.startsWith('SUPABASE_'))delete env[key];
 const r=spawnSync(CLI,args,{cwd:ROOT,env,windowsHide:true,encoding:'utf8',timeout:120000,maxBuffer:4e6});
 if(r.status!==0||r.error)throw Error('Scoped function command failed; reconcile the remote state before any retry');
 return r.stdout;
}
const functionIdentity=items=>items.map(({id,slug,name,status,version,verify_jwt,ezbr_sha256,updated_at})=>({id,slug,name,status,version,verify_jwt,ezbr_sha256,updated_at})).sort((a,b)=>a.slug.localeCompare(b.slug));
async function run(mode){
 const m=validate();if(mode==='validate'){console.log(JSON.stringify({status:'PASS',packageSha256:EXPECTED,files:m.files.length,liveMutation:false}));return;}
 assert(['apply-approved','rollback-approved'].includes(mode));
 const approval=read(path.join(EVIDENCE,'live-approval.json'));
 assert.equal(approval.authority,'owner');assert.equal(approval.packageSha256,EXPECTED);assert.equal(approval.approved,true);assert.equal(approval.projectRef,REF);assert(typeof approval.exactUserReply==='string'&&approval.exactUserReply.trim().length>0);
 const output=path.join(EVIDENCE,mode==='apply-approved'?'activation.json':'rollback.json');assert(!fs.existsSync(output),'Never repeat a recorded attempt blindly');
 const report={caseId:'N118',startedAt:new Date().toISOString(),mode,project:REF,packageSha256:EXPECTED,status:'STARTED',databaseCommitted:false,functionDeployed:false,fixtureWrites:false,productionChanged:false};
 const persist=()=>fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n');fs.writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 const env={...process.env,SUPABASE_TARGET_PROJECT_REF:REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:path.join(ROOT,'tmp/certificates/supabase-prod-ca-2021.crt')};
 const client=new Client({...packageConnectionOptions(env),password:new Entry('kurdlove-supabase',REF).getPassword(),application_name:'kurdlove-n118-scoped-activation'});
 await client.connect();let inTransaction=false;
 try{
  const edge=JSON.parse(cli(['functions','list','--project-ref',REF,'--output','json']));
  const retained=read(path.join(OUT,'function-baseline.json'));
  assert.deepEqual(functionIdentity(edge.filter(x=>x.slug!==SLUG)),functionIdentity(retained),'Retained function metadata changed');
  if(mode==='apply-approved')assert(!edge.some(x=>x.slug===SLUG),'Do not overwrite an existing function');
  await client.query('begin read write');inTransaction=true;
  await client.query("set local lock_timeout='5s'");
  const before=await readStageSnapshot(client);
  if(mode==='apply-approved'){
   assert.equal(baselineFingerprint(before),m.databaseBaselineFingerprint,'Touched staging baseline changed; prepare a fresh reviewed package');
   const sql=fs.readFileSync(path.join(OUT,'forward.sql'),'utf8');
   await client.query(sql);
   await client.query('insert into supabase_migrations.schema_migrations(version,name,statements) values($1,$2,$3)',[m.migrationVersion,'post_audience_access',[sql]]);
  }else{
   const activation=read(path.join(EVIDENCE,'activation.json'));assert.equal(activation.databaseCommitted,true);assert.equal(activation.packageSha256,EXPECTED);
   assert.equal(before.migrationAlreadyRecorded,true);assert.equal(before.privateBucketConfirmed,true);
   assert.equal(baselineFingerprint({...before,legacy:activation.databaseAfter.legacy}),activation.databaseAfterFingerprint,'Installed privacy rules changed; do not run a stale rollback');
   await client.query(fs.readFileSync(path.join(OUT,'rollback.sql'),'utf8'));
  }
  const contract=(await client.query('select public.post_audience_contract() value')).rows[0].value;
  assert.equal(contract,mode==='apply-approved'?1:0);
  const after=await readStageSnapshot(client);assert.equal(after.privateBucketConfirmed,true);assert.equal(after.migrationAlreadyRecorded,true);
  report.databaseAfterFingerprint=baselineFingerprint(after);report.databaseAfter=after;report.contract=contract;
  await client.query('commit');inTransaction=false;report.databaseCommitted=true;persist();
  if(mode==='apply-approved'){
   report.deploymentAttempted=true;persist();
   cli(['functions','deploy',SLUG,'--project-ref',REF,'--use-api','--workdir',OUT]);
   const deployed=JSON.parse(cli(['functions','list','--project-ref',REF,'--output','json']));
   assert.deepEqual(functionIdentity(deployed.filter(x=>x.slug!==SLUG)),functionIdentity(retained));
   const own=deployed.find(x=>x.slug===SLUG);assert(own&&own.status==='ACTIVE'&&own.verify_jwt===true&&own.version===1);
   report.functionDeployed=true;report.deployment=own;
  }
  report.status=mode==='apply-approved'?'DEPLOYED_AWAITING_LIVE_NATIVE_ACCEPTANCE':'RESTRICTIVE_ROLLBACK_APPLIED';
 }catch(error){
  if(inTransaction)await client.query('rollback').catch(()=>{});
  report.status=report.databaseCommitted?'PARTIAL_STOP_RECONCILE_BEFORE_RETRY':'STOPPED_WITHOUT_COMMIT';
  report.error={name:error.name,code:error.code??null,message:error instanceof assert.AssertionError?String(error.message).slice(0,350):'Scoped operation failed; no credentials or remote response bodies recorded'};
  throw error;
 }finally{report.finishedAt=new Date().toISOString();persist();await client.end();}
 console.log(JSON.stringify({status:report.status,databaseCommitted:report.databaseCommitted,functionDeployed:report.functionDeployed,fixtureWrites:false}));
}
module.exports={validate,functionIdentity};
if(require.main===module)run(process.argv[2]||'validate').catch(()=>{console.error('N118 scoped runner stopped; inspect its sanitized receipt. No automatic retry.');process.exitCode=1;});
