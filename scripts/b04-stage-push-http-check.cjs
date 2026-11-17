const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { STAGING_REF, packageConnectionOptions, hash } = require('./supabase-stage-chat-package.cjs');
const { snapshot } = require('./b04-push-server-contract-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const ORIGIN = `https://${STAGING_REF}.supabase.co`, PURPOSE = 'b04_push_http';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validateRun(env, args) {
  packageConnectionOptions(env); assert.equal(env.SUPABASE_TARGET_CONFIRM, STAGING_REF);
  assert.deepEqual(args, ['--disposable-fixtures', '--confirm-cleanup']);
}
function validateFixture(row, f, runId) {
  assert.ok(row && UUID.test(row.id) && UUID.test(runId)); assert.ok(!f.id || row.id === f.id);
  assert.equal(row.email, f.email); assert.equal(row.purpose, PURPOSE); assert.equal(row.run_id, runId);
  assert.ok(!row.role || row.role === 'member', 'Never touch an administrator');
}
function validateRequest(route, o, s) {
  const u = new URL(route, ORIGIN); assert.equal(u.origin, ORIGIN); assert.ok(route.startsWith('/') && !route.startsWith('//'));
  if (o.token === s.service) {
    if (route === '/auth/v1/admin/users' && o.method === 'POST') {
      assert.ok(s.fixtures.some(f => f.email === o.body.email));
      assert.match(o.body.email, new RegExp(`^b04-push-(owner|other)-${s.runId}@qa\\.invalid$`));
      assert.deepEqual(Object.keys(o.body).sort(), ['email','email_confirm','password','user_metadata']);
      assert.equal(o.body.email_confirm, true);
      assert.deepEqual(o.body.user_metadata, { purpose: PURPOSE, run_id: s.runId, display_name: 'B04 push fixture' }); return;
    }
    const id = route.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]{36})$/)?.[1];
    assert.ok(o.method === 'DELETE' && s.fixtures.some(f => f.id === id && f.cleanupValidated)); return;
  }
  assert.ok(o.token === s.anon || s.fixtures.some(f => f.token === o.token));
  if (route === '/auth/v1/token?grant_type=password') {
    assert.equal(o.method, 'POST'); assert.equal(o.token, s.anon); assert.ok(s.fixtures.some(f => f.email === o.body.email)); return;
  }
  if (route === '/auth/v1/user') { assert.equal(o.method, 'GET'); return; }
  const rpc = u.pathname.match(/^\/rest\/v1\/rpc\/(register_push_device|disable_push_device)$/)?.[1];
  if (rpc) {
    assert.equal(o.method, 'POST'); assert.ok(!u.search);
    assert.ok(Object.keys(o.body).every(k => ['push_token','push_platform','push_installation_id','push_device_name','push_app_version','push_project_id','push_permission_status'].includes(k)));
    assert.ok(o.body.push_token === null || s.tokens.includes(o.body.push_token));
    assert.ok(o.body.push_installation_id === null || s.installations.includes(o.body.push_installation_id)); return;
  }
  assert.equal(u.pathname, '/rest/v1/push_devices'); assert.ok(['GET','POST','PATCH','DELETE'].includes(o.method));
  if (o.method === 'POST') {
    assert.ok(!u.search); assert.ok(s.fixtures.some(f => f.id === o.body.user_id));
    assert.ok(s.tokens.includes(o.body.expo_push_token));
    assert.deepEqual(Object.keys(o.body).sort(), ['expo_push_token','platform','user_id']);
  } else {
    assert.deepEqual([...u.searchParams.keys()], ['installation_id']);
    assert.ok(s.installations.some(i => u.searchParams.get('installation_id') === 'eq.' + i));
    if (o.method === 'PATCH') { assert.deepEqual(Object.keys(o.body), ['user_id']); assert.ok(s.fixtures.some(f => f.id === o.body.user_id)); }
  }
}
async function main() {
  validateRun(process.env, process.argv.slice(2));
  const { Client } = require('pg'), { Entry } = require('@napi-rs/keyring');
  const secret = k => { const v = new Entry(k, STAGING_REF).getPassword(); assert.ok(v); return v; };
  const options = { ...packageConnectionOptions(process.env), password: secret('kurdlove-supabase') };
  const db = new Client({ ...options, options: '-c default_transaction_read_only=off' }), observer = new Client(options);
  const s = { runId: crypto.randomUUID(), anon: secret('kurdlove-supabase-anon'), service: secret('kurdlove-supabase-service-role'), fixtures: [], installations: [crypto.randomUUID(),crypto.randomUUID()], tokens: [] };
  s.tokens = [1,2,3,4].map(n => `ExponentPushToken[b04-http-${s.runId}-${n}]`);
  const dir = path.join('tmp/b04-push-http', s.runId); fs.mkdirSync(dir, { recursive: true });
  const result = { task: 'B04', projectRef: STAGING_REF, runId: s.runId, startedAt: new Date().toISOString(), checks: [], cleanup: [],
    sourceSha256: hash(fs.readFileSync(__filename)), appSha256: hash(fs.readFileSync('rork-2026-main/expo/lib/api/push.ts')),
    limits: ['Real ordinary Auth/HTTP and actual app push API functions. Test-supplied tokens are not real device tokens.',
      'No provider delivery, worker call, flags, admin/MFA, migration or production change.',
      'API source runs in an isolated harness with real Supabase transport; native SecureStore/permissions, process races and OS delivery remain separate.',
      'Token/installation possession is not cryptographically attested; unknown legacy registration provenance remains unresolved.'] };
  const save = () => fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(result,null,2)+'\n');
  const check = (name, ok, detail) => { result.checks.push({ name, status: ok ? 'PASS' : 'FAIL', detail }); save(); assert.ok(ok,name); };
  const request = async (route, config = {}) => {
    const o = { method: 'GET', token: s.anon, ...config }; validateRequest(route,o,s);
    const response = await fetch(ORIGIN+route, { method: o.method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { apikey: o.token === s.service ? s.service : s.anon, Authorization: 'Bearer '+o.token, 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: o.body === undefined ? undefined : JSON.stringify(o.body) });
    const data = await response.json().catch(() => null);
    assert.ok(response.status < 500, 'Server failure is not an authorization denial: '+response.status);
    return { status: response.status, data };
  };
  const must = r => { assert.ok([200,201,204].includes(r.status), 'Fixture HTTP '+r.status+' '+(r.data?.code ?? r.data?.error ?? '')); return r.data; };
  const identity = email => observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const rows = async () => (await observer.query('select user_id,expo_push_token,installation_id,disabled_at from public.push_devices where user_id=any($1::uuid[]) order by expo_push_token',[s.fixtures.map(f=>f.id).filter(Boolean)])).rows;
  const denied = r => [401,403].includes(r.status);
  let before;
  try {
    await db.connect(); await observer.connect(); before = await snapshot(observer);
    result.beforeFingerprint = hash(JSON.stringify(before));
    check('Staging push delivery gate disabled', before.flags.length === 1 && before.flags[0].enabled === false);
    const { createClient } = createRequire(path.resolve('rork-2026-main/expo/package.json'))('@supabase/supabase-js');
    for (const label of ['owner','other']) {
      const f = { label, email: `b04-push-${label}-${s.runId}@qa.invalid` }; s.fixtures.push(f);
      const password = crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id = must(await request('/auth/v1/admin/users', { method: 'POST', token: s.service, body: { email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'B04 push fixture'} } })).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_completed_at=now(),completion_score=100 where user_id=$1 and role='member'",[f.id]);
      const session = must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));
      assert.equal(session.user.id,f.id); f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));
      check(label+': ordinary AAL1 authenticated JWT',claims.sub===f.id&&claims.role==='authenticated'&&claims.aal==='aal1');
      const client = createClient(ORIGIN,s.anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:'Bearer '+f.token},fetch:async(input,init={})=>{
        const url=new URL(typeof input==='string'?input:input.url??input.toString()); assert.equal(url.origin,ORIGIN);
        const headers=new Headers(init.headers); const token=headers.get('authorization')?.replace(/^Bearer /,'');
        const body=init.body?JSON.parse(init.body):undefined;
        validateRequest(url.pathname+url.search,{method:init.method??'GET',token,body},s);
        return fetch(url,{...init,redirect:'error',signal:AbortSignal.timeout(20000)});
      }}});
      const account = async expected => { assert.equal(expected,f.id); const r=await client.auth.getUser(f.token); assert.equal(r.error,null); assert.equal(r.data.user.id,f.id); return f.token; };
      f.app=loadSource('rork-2026-main/expo/lib/api/push.ts',{imports:{
        '@/lib/api/client':{captureApiAuthScope:()=>{throw Error('Wrong provider');},requestJson:()=>{throw Error('Wrong provider');}},
        '@/lib/supabase/client':{isSupabaseAuthEnabled:()=>true,supabase:{rpc:client.rpc.bind(client),auth:{getUser:()=>client.auth.getUser(f.token)}}},
        '@/lib/notifications/pushAccount':{requirePushAccount:account},
      }});
      check(label+': Auth confirms account',must(await request('/auth/v1/user',{token:f.token})).id===f.id);
    }
    const [owner,other]=s.fixtures,[installation,secondInstallation]=s.installations,[t1,t2,t3,t4]=s.tokens;
    const register=(f,t,i)=>f.app.registerLivePushDevice({token:t,installationId:i,platform:'ios',projectId:'d0416f74-338a-46dc-a15d-b5488aee30a3',permissionStatus:'granted'},f.id);
    const remove=(f,t,i)=>f.app.removeLivePushDevice(t,i,f.id);
    const r=await register(owner,t1,installation);
    check('Actual app registration receives timestamp and redacted token',!!r.updatedAt&&r.tokenPreview!==t1);
    await register(owner,t1,installation); check('HTTP duplicate registration creates one row',(await rows()).length===1);
    const route='/rest/v1/push_devices?installation_id=eq.'+installation;
    for(const [f,count] of [[owner,1],[other,0]]) check(f.label+': HTTP own-row visibility',must(await request(route,{token:f.token})).length===count);
    for(const f of s.fixtures) for(const [method,body,target] of [
      ['POST',{user_id:f.id,expo_push_token:t4,platform:'ios'},'/rest/v1/push_devices'],
      ['PATCH',{user_id:f.id},route],['DELETE',undefined,route],
    ]) {const x=await request(target,{method,body,token:f.token});check(f.label+': HTTP direct '+method+' denied',denied(x),{http:x.status});}
    for(const name of ['register_push_device','disable_push_device']) {
      const x=await request('/rest/v1/rpc/'+name,{method:'POST',body:{push_token:t1,push_installation_id:installation}});
      check('Anonymous HTTP '+name+' denied',denied(x),{http:x.status});
    }
    check('Other account cannot disable token',await remove(other,t1,undefined)===false);
    check('Other account cannot disable installation',await remove(other,undefined,installation)===false);
    check('Other account attempt preserves active owner',(await rows())[0].disabled_at===null);
    await register(owner,t2,installation);
    check('HTTP rotation retires previous token',(await rows()).find(r=>r.expo_push_token===t1).disabled_at!==null);
    await register(owner,t3,secondInstallation);
    check('Two installations can remain active',(await rows()).filter(r=>r.disabled_at===null).length===2);
    await register(other,t2,installation);
    check('HTTP same-device account transfer updates owner',(await rows()).find(r=>r.expo_push_token===t2).user_id===other.id);
    check('Old-account cleanup cannot remove new-account token',await remove(owner,t2,installation)===false);
    check('Transferred token is no longer readable to old account',must(await request(route,{token:owner.token})).every(r=>r.expo_push_token!==t2));
    check('New account removes transferred token',await remove(other,undefined,installation)===true);
    check('Repeated disable is false rather than error',await remove(other,undefined,installation)===false);
    check('Independent installation remains active',(await rows()).find(r=>r.expo_push_token===t3).disabled_at===null);
    await register(owner,t4,installation);
    check('Re-enable plus changed token has one active installation',(await rows()).filter(r=>r.installation_id===installation&&r.disabled_at===null).length===1);
    for(const status of ['hidden','suspended','deleted']) {
      await db.query("select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false),set_config('request.jwt.claim.role','service_role',false)");
      await db.query('update public.profiles set status=$2 where user_id=$1 and role=\'member\'',[owner.id,status]);
      let error;try{await register(owner,t4,installation);}catch(e){error=e;}
      check(status+': real JWT registration rejected',!!error&&error.code==='P0001',{code:error?.code});
      check(status+': no active owner device',(await rows()).filter(r=>r.user_id===owner.id&&r.disabled_at===null).length===0);
      await db.query("update public.profiles set status='active' where user_id=$1 and role='member'",[owner.id]);
      await register(owner,t4,installation);
    }
    check('Restored account can disable after re-enable',await remove(owner,undefined,installation)===true);
    check('No delivery was queued',(await observer.query('select count(*)::int n from public.push_delivery_queue where user_id=any($1::uuid[])',[s.fixtures.map(f=>f.id)])).rows[0].n===0);
  } catch(e) {result.error={message:e.message,code:e.code};}
  finally {
    for(const f of s.fixtures) try {
      const found=(await identity(f.email)).rows;assert.ok(found.length<=1);
      if(!found.length){result.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
      validateFixture(found[0],f,s.runId);f.id=found[0].id;f.cleanupValidated=true;
      must(await request('/auth/v1/admin/users/'+f.id,{method:'DELETE',token:s.service}));
      const residue=(await observer.query(`select (select count(*) from auth.users where id=$1)::int users,
        (select count(*) from auth.sessions where user_id=$1)::int sessions,(select count(*) from public.profiles where user_id=$1)::int profiles,
        (select count(*) from public.push_devices where user_id=$1)::int devices`,[f.id])).rows[0];
      assert.ok(Object.values(residue).every(n=>n===0));result.cleanup.push({label:f.label,status:'PASS',residue});save();
    } catch(e){result.cleanup.push({label:f.label,status:'FAIL',message:e.message});}
    if(before)try{const after=await snapshot(observer);result.afterFingerprint=hash(JSON.stringify(after));check('Independent observer: pre-existing data/functions/policies/flags unchanged',result.beforeFingerprint===result.afterFingerprint);}catch(e){result.afterError=e.message;}
    await db.end();await observer.end();result.finishedAt=new Date().toISOString();
    result.status=result.error||result.afterError||result.cleanup.some(c=>c.status==='FAIL')||result.checks.some(c=>c.status==='FAIL')?'FAIL':'PASS';save();
  }
  console.log(JSON.stringify({dir,status:result.status,checks:result.checks.length,error:result.error,afterError:result.afterError,cleanup:result.cleanup},null,2));
  if(result.status!=='PASS')process.exitCode=1;
}
module.exports={validateRun,validateFixture,validateRequest,ORIGIN,PURPOSE};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
