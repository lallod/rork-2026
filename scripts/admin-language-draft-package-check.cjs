const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {evaluate,buildPackage,prepare,outputPath,FILES,SQL_FILE}=require('./admin-language-draft-package.cjs');
const {packageConnectionOptions,STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const argv=process.argv.slice(2);
const out=argv.length?outputPath(argv):null;
const results=[];
const comparison={pending:[],remoteOnly:[],differentRecordedSource:[],unavailableRecordedSource:[]};
const snapshot=()=>({identity:{readOnly:'on',database:'postgres',role:'postgres',projectRef:STAGING_REF},
  collisions:{privateSchema:false,rpcNames:[]},builtins:{uuid:true,sha256:true},
  roles:['anon','authenticated','service_role','authenticator'].map(name=>({name,superuser:false,bypassRls:false})),
  tables:['profiles','admin_actions'].map(name=>({name,rls:true})),
  columns:Object.entries({profiles:{user_id:'uuid',role:'user_role',status:'profile_status',deleted_at:'timestamp with time zone',is_synthetic_user:'boolean'},
    admin_actions:{admin_id:'uuid',action:'text',target_type:'text',target_id:'uuid',metadata:'jsonb'}})
    .flatMap(([table,columns])=>Object.entries(columns).map(([name,type])=>({table,name,type,nullable:false,default:null}))),
  enums:[{type:'user_role',value:'super_admin'},{type:'profile_status',value:'active'}],
  functions:[{signature:'auth.uid()'},{signature:'auth.jwt()'}],
  triggers:[{relation:'admin_actions',enabled:'O',definition:'guard_admin_action_active_admin()'}],
  adminReadiness:{activeSuperAdmins:1,withVerifiedMfa:1},history:[]});
async function check(name,fn){try{await fn();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.message});throw error;}}
async function main(){
  await check('Staging-only connection keeps TLS verification and server-side default read-only',()=>{
    const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
    const options=packageConnectionOptions(env);assert.equal(options.ssl.rejectUnauthorized,true);assert.equal(options.options,'-c default_transaction_read_only=on');
    for(const change of [{SUPABASE_TARGET_PROJECT_REF:'wrong'},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>packageConnectionOptions({...env,...change}));
  });
  await check('No activation mode, output overwrite, remote path or workspace escape is accepted',()=>{
    for(const argv of [[],['--apply','true'],['--out','../outside'],['--out','PLAN.md'],['--out','https://example.com']])assert.throws(()=>outputPath(argv));
    assert.ok(outputPath(['--out',`tmp/c02-package-${crypto.randomUUID()}`]).startsWith(process.cwd()+path.sep));
  });
  await check('Both evidence runners reject linked output directories before running tests',()=>{
    const root=path.resolve(__dirname,'..');
    fs.mkdirSync(path.join(root,'tmp'),{recursive:true});
    const base=fs.mkdtempSync(path.join(root,'tmp/c02-evidence-link-'));
    const target=path.join(base,'target'),link=path.join(base,'alias');
    fs.mkdirSync(target);
    try {
      fs.symlinkSync(target,link,process.platform==='win32'?'junction':'dir');
      const linkedOut=path.join(link,'result.json');
      assert.throws(()=>outputPath(['--out',linkedOut]),/Linked evidence directories/);
      for(const args of [
        ['scripts/admin-language-draft-runtime-check.cjs','--deno',process.execPath,'--out',linkedOut],
        ['scripts/admin-language-draft-package-check.cjs','--out',linkedOut],
      ]) {
        const result=spawnSync(process.execPath,args,{cwd:root,encoding:'utf8',windowsHide:true,timeout:10000});
        assert.ifError(result.error);assert.notEqual(result.status,0);
        assert.match(result.stderr,/Linked evidence directories/);
        assert.equal(result.stdout,'');assert.equal(fs.existsSync(path.join(target,'result.json')),false);
      }
    } finally {
      if(fs.existsSync(link))fs.unlinkSync(link);
      fs.rmdirSync(target);fs.rmdirSync(base);
    }
  });
  await check('Expected dependency fixture satisfies all 16 prerequisites',()=>{const checks=evaluate(snapshot(),comparison);assert.equal(checks.length,16);assert.ok(checks.every(row=>row.ok));});
  for(const [name,mutate] of Object.entries({
    identity:s=>{s.identity.readOnly='off';},project:s=>{s.identity.projectRef='wrong';},schemaCollision:s=>{s.collisions.privateSchema=true;},
    rpcCollision:s=>{s.collisions.rpcNames=['admin_language_draft_read(jsonb)'];},builtins:s=>{s.builtins.sha256=false;},
    missingRole:s=>{s.roles.pop();},bypass:s=>{s.roles[0].bypassRls=true;},profilesRls:s=>{s.tables[0].rls=false;},auditRls:s=>{s.tables[1].rls=false;},
    column:s=>{s.columns[0].type='text';},newRequiredColumn:s=>{s.columns.push({table:'admin_actions',name:'unexpected',nullable:false,default:null});},
    enums:s=>{s.enums=[];},auth:s=>{s.functions=[];},auditTrigger:s=>{s.triggers[0].enabled='D';},
  }))await check(`Changed ${name} fails dependency preflight`,()=>{const value=snapshot();mutate(value);assert.ok(evaluate(value,comparison).some(row=>!row.ok));});
  await check('Pending, remote-only and mismatched migration sources cannot pass',()=>{
    for(const key of Object.keys(comparison))assert.ok(evaluate(snapshot(),{...comparison,[key]:['changed']}).some(row=>!row.ok));
  });
  await check('Prepared manifest never grants activation/full-schema/Auth acceptance',()=>{
    const prepared=buildPackage(snapshot(),[]);assert.equal(prepared.manifest.prerequisitesPassed,true);
    for(const key of ['activationApproved','fullSchemaAcceptance','realAuthMfaHttpAcceptance'])assert.equal(prepared.manifest[key],false);
    assert.equal(prepared.manifest.sources.length,11);assert.ok(prepared.manifest.sources.every(row=>/^[a-f0-9]{64}$/.test(row.sha256)));
    assert.equal(prepared.metadata.history.length,0);
  });
  await check('Actual preparation uses one read-only transaction, one SELECT and rollback',async()=>{
    const calls=[];const fake={query:async query=>{calls.push(query);return {rows:[{snapshot:snapshot()}]};}};
    await prepare(fake,[]);assert.equal(calls[0],'begin isolation level repeatable read read only');assert.equal(calls[2],'rollback');assert.equal(calls.length,3);
    assert.equal(calls[1].queryMode,'extended');assert.equal(calls[1].text,fs.readFileSync(SQL_FILE,'utf8'));
    assert.match(calls[1].text,/^with scoped_tables/);assert.equal(calls[1].text.split(';').length,2);
  });
  await check('Read failures rollback and never return a prepared package',async()=>{
    const calls=[];await assert.rejects(()=>prepare({query:async query=>{calls.push(query);if(typeof query==='object')throw new Error('fixture error');return{};}},[]));
    assert.equal(calls.at(-1),'rollback');assert.equal(calls.length,3);
  });
  await check('Pinned Deno config and frozen lock isolate candidate dependencies without a listener',()=>{
    const config=JSON.parse(fs.readFileSync('supabase/candidates/c02-language-drafts/deno.json'));
    assert.equal(config.imports['https://esm.sh/@supabase/supabase-js@2'],'https://esm.sh/@supabase/supabase-js@2.117.2');
    assert.equal(config.lock.frozen,true);assert.equal(config.nodeModulesDir,'none');
    const lock=JSON.parse(fs.readFileSync('supabase/candidates/c02-language-drafts/deno.lock'));assert.ok(Object.keys(lock.remote).length>5);
    for(const file of FILES.filter(f=>f.endsWith('.ts')&&f.includes('/candidates/')))assert.doesNotMatch(fs.readFileSync(file,'utf8'),/Deno\.serve\s*\(/);
    assert.ok(!fs.existsSync('supabase/functions/admin-language-drafts'));
  });
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>{
  const report={ok:results.length>0&&results.every(row=>row.status==='PASS'),scope:'Local package/preflight safeguards, not live acceptance',results};
  if(out){outputPath(argv);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify({ok:report.ok,checks:results.length}));
});
