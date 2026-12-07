const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {FILE,SOURCE_SHA,validateRun,validateCandidate}=require('./a06-identity-lock-check.cjs');
const {STAGING_REF,STAGING_HOST,hash}=require('./supabase-stage-chat-package.cjs');
test('Pinned candidate and exact staging rollback required',()=>{
  assert.equal(hash(fs.readFileSync(FILE)),SOURCE_SHA);
  const env={SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
  validateRun(env,['--rollback-only']);validateRun(env,['--candidate-rollback']);
  for(const args of [[],['--apply'],['--candidate-rollback','--apply']])assert.throws(()=>validateRun(env,args));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'production'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])assert.throws(()=>validateRun({...env,...patch},['--candidate-rollback']));
});
test('Candidate may only add the private function and exact trigger',()=>{
  const before={data:[1],profileTriggers:[],identityFunctions:[]},after=structuredClone(before);
  after.profileTriggers.push({tgname:'profiles_identity_completion_guard',definition:'CREATE TRIGGER profiles_identity_completion_guard BEFORE UPDATE OF status, profile_completed_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION guard_member_identity_completion()'});
  after.identityFunctions.push({proname:'guard_member_identity_completion',acl:'{postgres=X/postgres}'});
  validateCandidate(before,after);
  for(const change of [x=>x.data.push(2),x=>x.identityFunctions[0].acl+='PUBLIC',x=>x.profileTriggers.pop(),x=>x.profileTriggers[0].definition+='wrong']){const x=structuredClone(after);change(x);assert.throws(()=>validateCandidate(before,x));}
});
test('Probe rolls back all mutations and checks an independent unchanged snapshot',()=>{
  const source=fs.readFileSync(require.resolve('./a06-identity-lock-check.cjs'),'utf8');
  for(const text of ['snapshot(observer)','result.afterFingerprint===result.beforeFingerprint','Object.values(result.residue).every(n=>n===0)','validateCandidate(before,after)','assert.equal(hash(sql),SOURCE_SHA)'])assert.ok(source.includes(text));
  assert.doesNotMatch(source,/query\(['"]commit['"]\)/i);
  assert.doesNotMatch(source,/role='(?:admin|super_admin)'/);
});
test('Actual identity SQL preserves first completion without breaking drafts and onboarding',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create function auth.role() returns text language sql as $$select current_setting('test.role',true)$$;
      create function public.is_admin() returns boolean language sql as $$select current_setting('test.admin',true)='true'$$;
      create table profiles(user_id int primary key,display_name text,birthday date,gender text,status text,profile_completed_at timestamptz,bio text);
      alter default privileges grant execute on functions to anon,authenticated,service_role;`);
    for(const file of ['202608160001_lock_member_display_names.sql','202608290004_lock_member_birthdays_after_onboarding.sql','202608290007_lock_member_gender_after_onboarding.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
    await db.exec(fs.readFileSync(FILE,'utf8'));
    const role=async(role='authenticated',admin=false)=>db.query("select set_config('test.role',$1,false),set_config('test.admin',$2,false)",[role,String(admin)]);
    const reset=async(status,stamp)=>{await role('service_role');await db.query("insert into profiles values(1,'Fixture','1997-04-12','female',$1,$2,'Bio') on conflict(user_id) do update set display_name='Fixture',birthday='1997-04-12',gender='female',status=$1,profile_completed_at=$2",[status,stamp]);await role();};
    const read=async()=> (await db.query('select display_name,birthday::text,gender,status,profile_completed_at::text,bio from profiles where user_id=1')).rows[0];
    for(const [status,stamp]of [['active','2026-09-01T00:00:00Z'],['active',null],['incomplete','2026-09-01T00:00:00Z']]){
      await reset(status,stamp);const initial=await read();
      for(const [field,value]of [['display_name','Changed'],['birthday','1991-01-01'],['gender','male']])await t.test(status+'/'+stamp+': direct '+field+' remains locked',async()=>{
        await assert.rejects(()=>db.query(`update profiles set ${field}=$1 where user_id=1`,[value]),e=>e.code==='42501');
      });
      await t.test(status+'/'+stamp+': incomplete draft still saves and retains lock',async()=>{
        await db.exec("update profiles set status='incomplete',profile_completed_at=null,bio='Draft biography' where user_id=1");
        const row=await read();assert.equal(row.status,'incomplete');assert.equal(row.bio,'Draft biography');assert.ok(row.profile_completed_at);
        if(stamp)assert.equal(row.profile_completed_at,initial.profile_completed_at);
        for(const [field,value]of [['birthday','1991-01-01'],['gender','male']])await assert.rejects(()=>db.query(`update profiles set ${field}=$1 where user_id=1`,[value]),e=>e.code==='42501');
      });
      await t.test(status+'/'+stamp+': repeated saves cannot replace or clear marker',async()=>{
        const first=(await read()).profile_completed_at;
        for(const value of [null,'2050-01-01T00:00:00Z','2000-01-01T00:00:00Z']){await db.query('update profiles set profile_completed_at=$1 where user_id=1',[value]);assert.equal((await read()).profile_completed_at,first);}
      });
      await t.test(status+'/'+stamp+': same-payload identity/reset bypass denied',async()=>{
        await assert.rejects(()=>db.exec("update profiles set birthday='1990-01-01',gender='male',status='incomplete',profile_completed_at=null where user_id=1"),e=>e.code==='42501');
      });
    }
    await t.test('First onboarding can set and correct birthday/gender before completion',async()=>{
      await reset('incomplete',null);await db.exec("update profiles set birthday='1998-05-16',gender='male' where user_id=1");
      assert.equal((await read()).profile_completed_at,null);await db.exec("update profiles set birthday='1998-05-17',gender='female' where user_id=1");
      await db.exec("update profiles set status='active',profile_completed_at='2026-09-02T00:00:00Z' where user_id=1");
      await assert.rejects(()=>db.exec("update profiles set gender='male' where user_id=1"),e=>e.code==='42501');
    });
    for(const [roleName,admin]of [['service_role',false],['authenticated',true]])await t.test('Existing trusted correction bypass retained: '+roleName+'/'+admin,async()=>{
      await role(roleName,admin);await db.exec("update profiles set display_name='Corrected',birthday='1990-01-01',gender='male',profile_completed_at=null where user_id=1");
      assert.equal((await read()).profile_completed_at,null);
    });
    await t.test('New function has no direct client or service execute grant despite default privileges',async()=>{
      for(const roleName of ['anon','authenticated','service_role'])assert.equal((await db.query("select has_function_privilege($1,'public.guard_member_identity_completion()','EXECUTE') as allowed",[roleName])).rows[0].allowed,false);
    });
  }finally{await db.close();}
});
