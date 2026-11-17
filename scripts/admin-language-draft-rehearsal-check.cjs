const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const {block}=require('./admin-language-draft-concurrency-check.cjs');
const {APPROVED,candidateBody,validateRun,validateBaseline,withRollback,exercise}=require('./admin-language-draft-stage-rehearsal.cjs');
const {STAGING_REF,STAGING_HOST}=require('./supabase-stage-chat-package.cjs');
const {outputPath}=require('./admin-language-draft-package.cjs');
const argv=process.argv.slice(2),out=argv.length?outputPath(argv):null;
const sources=Object.fromEntries(Object.keys(APPROVED).map(name=>[name,fs.readFileSync('supabase/candidates/c02-language-drafts/'+name)]));
const results=[];
async function check(name,fn){try{await fn();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',code:error.code,detail:error.message});throw error;}}
async function main(){
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_CA_FILE:__filename};
  const args=['--rollback-only','--out',`tmp/c02-rehearsal-${crypto.randomUUID()}.json`];
  await check('Exact staging confirmation, verified TLS and no activation mode',()=>{
    const opt=validateRun(env,args);assert.equal(opt.options.ssl.rejectUnauthorized,true);
    assert.equal(opt.options.options,'-c default_transaction_read_only=on');
    for(const key of ['SUPABASE_TARGET_PROJECT_REF','SUPABASE_TARGET_DB_HOST','SUPABASE_TARGET_CONFIRM'])assert.throws(()=>validateRun({...env,[key]:'wrong'},args));
    for(const bad of [[],['--apply','--out','tmp/result.json'],[...args,'--commit'],['--rollback-only','--out','../escape.json'],['--rollback-only','--out','PLAN.md']])assert.throws(()=>validateRun(env,bad));
  });
  await check('Only exact reviewed SQL can have its outer transaction removed',()=>{
    for(const [name,bytes] of Object.entries(sources)){
      const body=candidateBody(name,bytes);assert.match(body,/create (schema|index)/);assert.doesNotMatch(body,/\b(?:commit|rollback)\b/i);
      for(const changed of [Buffer.concat([bytes,Buffer.from('\ncommit;')]),Buffer.from(bytes.toString().replace('begin;','begin; commit;'))])assert.throws(()=>candidateBody(name,changed));
    }
    assert.throws(()=>candidateBody('unknown.sql',Buffer.from('begin; commit;')));
  });
  await check('Preflight, dependency and source drift refuse rehearsal',()=>{
    const directory='docs/verification/c02-language-draft-package-2026-10-05/staging/';
    const metadata=JSON.parse(fs.readFileSync(directory+'metadata.json')),manifest=JSON.parse(fs.readFileSync(directory+'manifest.json'));
    const current={metadata:structuredClone(metadata),manifest:structuredClone(manifest)};
    validateBaseline(current,metadata,manifest);
    for(const mutate of [x=>{x.manifest.prerequisitesPassed=false;},x=>{x.metadata.adminReadiness.activeSuperAdmins=2;},
      x=>{x.metadata.eventTriggers=[];},x=>{x.metadata.triggers=[];},x=>{x.metadata.defaultGrants=[];},x=>{x.manifest.sources=[];}]){
      const changed=structuredClone(current);mutate(changed);assert.throws(()=>validateBaseline(changed,metadata,manifest));
    }
  });
  for(const failure of [false,true])await check(`Transaction ${failure?'failure':'success'} always rolls back, never commits`,async()=>{
    const calls=[];
    const db={query:async sql=>{calls.push(sql);return {rows:[{database:'postgres',role:'postgres',read_only:'off'}]};}};
    const operation=()=>withRollback(db,async()=>{if(failure)throw new Error('fixture');return 7;});
    if(failure)await assert.rejects(operation);else assert.equal(await operation(),7);
    assert.equal(calls.at(-1),'rollback');assert.equal(calls.some(x=>/^commit\b/i.test(x)),false);
  });
  await check('Unexpected transaction identity rolls back before fixture work',async()=>{
    let ran=false;const calls=[];
    await assert.rejects(()=>withRollback({query:async sql=>{calls.push(sql);return {rows:[{database:'wrong',role:'postgres',read_only:'off'}]};}},async()=>{ran=true;}));
    assert.equal(ran,false);assert.equal(calls.at(-1),'rollback');
  });
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth;create table auth.users(id uuid primary key);
      alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;`);
    const captured=JSON.parse(fs.readFileSync('docs/verification/c02-language-draft-package-2026-10-05/staging/metadata.json'));
    for(const name of ['auth.uid()','auth.jwt()'])await db.exec(captured.functions.find(f=>f.signature===name).definition);
    const initial='supabase/migrations/202606260001_initial_platform.sql',audit='supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
    await db.exec(block(initial,'do $$','do $$\nbegin\n  create type public.moderation_status'));
    await db.exec(block(initial,'create table if not exists public.profiles (','create table if not exists public.user_locations ('));
    await db.exec(block(initial,'create table if not exists public.admin_actions (','create or replace function public.touch_updated_at()'));
    await db.exec(block('supabase/migrations/202606290001_synthetic_user_metadata.sql','alter table public.profiles','\n\n'));
    await db.exec(block(audit,'create or replace function public.is_active_admin_profile(','create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await db.exec(block(audit,'create or replace function public.guard_admin_action_active_admin()','create or replace function public.guard_moderation_status_event_admin_actor()'));
    await db.exec("insert into auth.users values('00000000-0000-4000-8000-000000000001');insert into public.profiles(user_id,role,status) values('00000000-0000-4000-8000-000000000001','super_admin','active');");
    const fingerprintSql=fs.readFileSync('scripts/sql/c02-language-draft-schema-fingerprint.sql','utf8');
    const before=(await db.query(fingerprintSql)).rows;
    const adapter={query:async(sql,values)=>values||sql.trimStart().startsWith('select')?db.query(sql,values):db.exec(sql).then(rows=>rows.at(-1)||{rows:[]})};
    await withRollback(adapter,()=>exercise(adapter,{query:async()=>({rows:[{absent:true}]})},sources,(name,fn)=>check('Local rehearsal: '+name,fn)));
    await check('Local rehearsal actually removes all candidate objects and audit rows on rollback',async()=>{
      assert.equal((await db.query("select to_regnamespace('language_private') is null as absent")).rows[0].absent,true);
      assert.equal((await db.query('select count(*)::int n from public.admin_actions')).rows[0].n,0);
    });
    await check('Broad schema fingerprint remains identical after actual local rollback',async()=>{
      assert.ok(before.length>=12);assert.deepEqual((await db.query(fingerprintSql)).rows,before);
    });
    const protectedBefore=(await db.query("select jsonb_build_object('profiles',(select jsonb_agg(to_jsonb(p) order by user_id) from public.profiles p),'audit',(select jsonb_agg(to_jsonb(a) order by id) from public.admin_actions a)) as value")).rows[0].value;
    for(const checkpoint of [
      'DDL stays inside the uncommitted transaction',
      'New private registry starts disabled and rejects writing',
      'Existing admin SQL fixture creates draft, audit and receipt together',
      'Edit preserves pinned history and rejects stale revision',
      'Archive and history respect full-schema audit constraints',
    ])await check('Injected SQL failure rolls back after: '+checkpoint,async()=>{
      let injected=false;
      await assert.rejects(()=>withRollback(adapter,()=>exercise(adapter,{query:async()=>({rows:[{absent:true}]})},sources,async(name,fn)=>{
        await fn();
        if(name===checkpoint){injected=true;await adapter.query('select 1/0');}
      })),{code:'22012'});
      assert.equal(injected,true);
      assert.deepEqual((await db.query(fingerprintSql)).rows,before);
      const protectedAfter=(await db.query("select jsonb_build_object('profiles',(select jsonb_agg(to_jsonb(p) order by user_id) from public.profiles p),'audit',(select jsonb_agg(to_jsonb(a) order by id) from public.admin_actions a)) as value")).rows[0].value;
      assert.deepEqual(protectedAfter,protectedBefore);
      assert.equal((await db.query("select to_regnamespace('language_private') is null as absent")).rows[0].absent,true);
    });
  }finally{await db.close();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>{
  const report={ok:!process.exitCode&&results.length>0&&results.every(x=>x.status==='PASS'),scope:'Local harness checks and PGlite fixture rehearsal; observer isolation is mocked here, not staging proof',results};
  if(out){outputPath(argv);fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
  console.log(JSON.stringify({ok:report.ok,checks:results.length}));
});
