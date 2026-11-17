const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {STAGING_REF,packageConnectionOptions,hash}=require('./supabase-stage-chat-package.cjs');
const active=require('./a06-activate-stage-content-reference.cjs');
const {PURPOSE,ORIGIN,validateRun,validateFixture,validateRequest:authRequest}=require('./a06-stage-reaction-values-check.cjs');
const {PNG}=require('./a06-stage-content-file-access-check.cjs');
const {readMetadata}=require('./a06-stage-read-evidence.cjs');
const BUCKETS=['post-media','story-media','event-media','service-media','verification-media'];
const TABLES=['media_assets','posts','post_media','stories','events','service_providers','services','service_gallery','profile_verifications'];
function validateRequest(route,o,s) {
  const u=new URL(route,ORIGIN);assert.equal(u.origin,ORIGIN);assert.ok(route.startsWith('/')&&!route.startsWith('//'));
  if(u.pathname.startsWith('/auth/v1/')) return authRequest(route,o,s);
  if(o.token===s.service) {
    assert.equal(route,'/storage/v1/object/verification-media');assert.equal(o.method,'DELETE');assert.deepEqual(Object.keys(o.body),['prefixes']);assert.ok(o.body.prefixes.length);
    for(const name of o.body.prefixes) assert.ok(s.files.some(f=>f.name===name&&s.fixtures.some(a=>a.id===f.ownerId&&a.cleanupValidated)));
    return;
  }
  assert.ok(o.token===s.anon||s.fixtures.some(f=>f.token===o.token));
  if(u.pathname.startsWith('/rest/v1/')) {
    const table=u.pathname.slice('/rest/v1/'.length);assert.ok(TABLES.includes(table));
    assert.ok(['POST','PATCH','GET','DELETE'].includes(o.method));
    if(o.method==='POST') {assert.ok(!u.search);assert.ok(s.rowIds[table]?.has(o.body.id));}
    else {assert.deepEqual([...u.searchParams.keys()],['id']);assert.ok(s.rowIds[table]?.has(u.searchParams.get('id')?.slice(3)));assert.ok(u.searchParams.get('id').startsWith('eq.'));}
    assert.ok(s.operations.some(p=>p.route===route&&p.method===o.method&&p.token===o.token&&JSON.stringify(p.body)===JSON.stringify(o.body)),'Only exact registered fixture operation');
    return;
  }
  const m=u.pathname.match(/^\/storage\/v1\/object\/(?:(sign|authenticated|public)\/)?verification-media\/(.+)$/);
  assert.ok(m&&s.files.some(f=>f.name===decodeURIComponent(m[2])),'Exact verification fixture file only');
  if(!m[1]) {assert.equal(o.method,'POST');assert.ok(!u.search&&Buffer.isBuffer(o.raw)&&o.raw.equals(PNG));assert.ok(s.fixtures.some(f=>f.token===o.token&&s.files.some(x=>x.ownerId===f.id&&x.name===m[2])));}
  else if(m[1]==='sign'&&o.method==='POST') {assert.ok(!u.search);assert.deepEqual(o.body,{expiresIn:60});}
  else {
    assert.equal(o.method,'GET');
    if(m[1]==='sign') assert.ok(s.signed.has(route));
    else if(m[1]==='authenticated') {assert.deepEqual([...u.searchParams.keys()],['cacheNonce']);assert.match(u.searchParams.get('cacheNonce'),new RegExp(`^${s.runId}-[0-9]+$`));}
    else assert.ok(!u.search);
  }
}
async function snapshot(db,applied=active) {
  const state=await applied.readState(db),metadata=await readMetadata(db);
  const storage=(await db.query("select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) digest from storage.objects t")).rows[0];
  return {state,metadata,storage};
}
async function main() {
  const args=process.argv.slice(2),metadataAfter=args[0]==='--verification-metadata-aftercheck';
  const metadataOnly=metadataAfter||args[0]==='--verification-metadata-only';
  validateRun(process.env,metadataOnly?args.slice(1):args);
  const applied=metadataAfter?require('./a06-activate-stage-verification-metadata.cjs'):active;
  const {Client}=require('pg'),{Entry}=require('@napi-rs/keyring');
  const secret=k=>{const v=new Entry(k,STAGING_REF).getPassword();assert.ok(v);return v;};
  const options={...packageConnectionOptions(process.env),password:secret('kurdlove-supabase')};
  const db=new Client({...options,options:'-c default_transaction_read_only=off'}),observer=new Client(options);
  const s={runId:crypto.randomUUID(),anon:secret('kurdlove-supabase-anon'),service:secret('kurdlove-supabase-service-role'),fixtures:[],files:[],signed:new Set(),operations:[],rowIds:{}};
  const dir=path.join('tmp/a06-content-reference-http',s.runId);fs.mkdirSync(dir,{recursive:true});
  const result={task:'A06',projectRef:STAGING_REF,runId:s.runId,metadataOnly,metadataAfter,startedAt:new Date().toISOString(),checks:[],cleanup:[],
    limits:['Real ordinary Auth/JWT HTTP writes and verification Storage signing. SQL only prepares/varies exact fixtures.', 'No admin action, worker, schedule, flags, production or new SQL activation in this probe.', 'No physical camera capture, device UI or immediate revocation of issued signed URLs.']};
  const write=(name,value)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(value,null,2)+'\n');
  const save=()=>write('results.json',result);
  const check=(name,ok,detail)=>{result.checks.push({name,status:ok?'PASS':'FAIL',detail});save();};
  const request=async(route,config={})=>{
    const o={method:'GET',token:s.anon,...config};validateRequest(route,o,s);
    const r=await fetch(ORIGIN+route,{method:o.method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),headers:{apikey:o.token===s.service?s.service:s.anon,Authorization:'Bearer '+o.token,'Content-Type':o.raw?'image/png':'application/json',Prefer:'return=representation',...(o.raw?{'x-upsert':'false','cache-control':'0'}:{})},body:o.raw??(o.body===undefined?undefined:JSON.stringify(o.body))});
    const bytes=Buffer.from(await r.arrayBuffer());let data;try{data=JSON.parse(bytes.toString());}catch{data=null;}
    assert.ok(r.status<500,'HTTP server failure is not a valid denial: '+r.status+' '+(data?.code??data?.error??''));
    return {status:r.status,data,bytes};
  };
  const must=r=>{assert.ok([200,201,204].includes(r.status),'Fixture HTTP '+r.status+' '+(r.data?.code??r.data?.error??''));return r.data;};
  const register=(table,id=crypto.randomUUID())=>{(s.rowIds[table]??=new Set()).add(id);return id;};
  const rest=(table,method,body,who,id)=>{
    const route='/rest/v1/'+table+(id?'?id=eq.'+id:'');const o={method,body,token:who?.token??s.anon};s.operations.push({route,...o});return request(route,o);
  };
  const identity=email=>observer.query("select a.id,a.email,a.raw_user_meta_data->>'purpose' purpose,a.raw_user_meta_data->>'run_id' run_id,p.role from auth.users a left join public.profiles p on p.user_id=a.id where a.email=$1",[email]);
  const denied=r=>[400,401,403,404].includes(r.status);
  let before,phase='preflight',nonce=0;
  try {
    await db.connect();await observer.connect();before=await snapshot(observer,applied);applied.validateApplied(before.state,fs.readFileSync(applied.FILE,'utf8'));
    result.beforeFingerprint=hash(JSON.stringify(before));write('before.json',before);
    phase='fixtures';
    for(const label of ['owner','actor']) {
      const f={label,email:`a06-reaction-${label}-${s.runId}@qa.invalid`};s.fixtures.push(f);const password=crypto.randomBytes(32).toString('base64url')+'!a9';
      f.id=must(await request('/auth/v1/admin/users',{method:'POST',token:s.service,body:{email:f.email,password,email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:s.runId,display_name:'A06 reaction fixture'}}})).id;
      validateFixture((await identity(f.email)).rows[0],f,s.runId);
      await db.query("update public.profiles set status='active',is_synthetic_user=false,is_internal_test_account=false,profile_visibility='everyone',profile_completed_at=now(),completion_score=100,birthday='1997-04-12',gender='female',bio='A06 reference fixture',about='A06 isolated reference fixture.',interests=(select array_agg(label) from(select label from public.profile_options where active and group_slug like 'interest_%' order by group_slug,sort_order limit 3) q) where user_id=$1 and role='member'",[f.id]);
      await db.query("insert into public.user_locations(user_id,city,country,latitude,longitude,source) values($1,'Oslo','Norway',59.9139,10.7522,'a06_reference_http')",[f.id]);
      await db.query("insert into public.profile_photos(user_id,storage_path,is_primary,status) values($1,$2,true,'approved')",[f.id,`${f.id}/a06-reference-${s.runId}/profile-metadata.png`]);
      await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,policy_version,policy_title,policy_checksum,source,client_platform,evidence)
        select $1::uuid,encode(extensions.digest(($1::uuid)::text,'sha256'),'hex'),id,policy_type,version,title,checksum,'email_registration','a06_reference_http','{"fixture":true}'::jsonb from public.legal_policy_versions where status='current' on conflict(user_id,policy_id) do nothing`,[f.id]);
      assert.equal((await db.query('select public.is_public_dating_profile($1) ok',[f.id])).rows[0].ok,true);
      const session=must(await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:f.email,password}}));assert.equal(session.user.id,f.id);f.token=session.access_token;
      const claims=JSON.parse(Buffer.from(f.token.split('.')[1],'base64url'));check(label+': ordinary authenticated AAL1 JWT',claims.role==='authenticated'&&claims.sub===f.id&&claims.aal==='aal1');
      check(label+': Auth confirms identity',must(await request('/auth/v1/user',{token:f.token})).id===f.id);
      f.assets={};
      for(const bucket of BUCKETS) {
        const id=register('media_assets'),name=`${f.id}/a06-reference-${s.runId}/${bucket}.png`;
        if(bucket==='verification-media') {const file={ownerId:f.id,name,bucket};s.files.push(file);result.files=s.files;save();must(await request('/storage/v1/object/verification-media/'+name,{method:'POST',token:f.token,raw:PNG}));}
        const body={id,owner_id:f.id,bucket,storage_path:name,mime_type:'image/png',byte_size:PNG.length,status:bucket==='verification-media'?'pending':'approved'};
        const r=await rest('media_assets','POST',body,f);must(r);assert.equal(r.data[0]?.id,id);f.assets[bucket]=id;
        check(label+': own '+bucket+' metadata accepted',true);
      }
    }
    const [owner,other]=s.fixtures;
    if(!metadataOnly) {
    const post=register('posts'),provider=register('service_providers'),service=register('services');
    must(await rest('posts','POST',{id:post,author_id:owner.id,body:'A06 reference fixture',status:'approved',visibility:'public'},owner));
    must(await rest('service_providers','POST',{id:provider,owner_id:owner.id,display_name:'A06 reference fixture',status:'pending'},owner));
    must(await rest('services','POST',{id:service,provider_id:provider,title:'A06 reference fixture',status:'pending'},owner));
    const targets=[
      ['post','post-media','post_media','media_asset_id',{post_id:post,sort_order:0}],
      ['story','story-media','stories','media_asset_id',{author_id:owner.id,status:'approved',expires_at:new Date(Date.now()+86400000).toISOString()}],
      ['event','event-media','events','cover_media_asset_id',{organizer_id:owner.id,title:'A06 reference fixture',starts_at:new Date(Date.now()+864000000).toISOString(),status:'pending'}],
      ['provider-cover','service-media','service_providers','cover_media_asset_id',{owner_id:owner.id,display_name:'A06 reference fixture',status:'pending'}],
      ['provider-profile','service-media','service_providers','profile_media_asset_id',{owner_id:owner.id,display_name:'A06 reference fixture',status:'pending'}],
      ['gallery','service-media','service_gallery','media_asset_id',{service_id:service,sort_order:0}],
      ['verification','verification-media','profile_verifications','selfie_media_asset_id',{user_id:owner.id,status:'pending'}],
    ];
    phase='reference-writes';let verificationId;
    for(const [label,bucket,table,column,base] of targets) {
      const positiveId=register(table),body={...base,id:positiveId,[column]:owner.assets[bucket]};
      const positive=await rest(table,'POST',body,owner);check(label+': real member own reference accepted',positive.status===201&&positive.data?.[0]?.id===positiveId);must(positive);
      if(label==='verification') verificationId=positiveId;
      const wrong=owner.assets[bucket==='post-media'?'story-media':'post-media'];
      for(const [kind,asset] of [['foreign',other.assets[bucket]],['wrong bucket',wrong]]) {
        const id=register(table);const r=await rest(table,'POST',{...base,id,[column]:asset},owner);
        check(label+': '+kind+' insert denied',denied(r),{http:r.status,code:r.data?.code});
        check(label+': '+kind+' row absent',(await observer.query(`select count(*)::int n from public.${table} where id=$1`,[id])).rows[0].n===0);
        const update=await rest(table,'PATCH',{[column]:asset},owner,positiveId);
        const stored=(await observer.query(`select ${column} as asset from public.${table} where id=$1`,[positiveId])).rows[0]?.asset;
        check(label+': '+kind+' update has no effect',(denied(update)||(update.status===200&&Array.isArray(update.data)&&update.data.length===0))&&stored===owner.assets[bucket],{http:update.status,code:update.data?.code});
      }
      for(const status of ['rejected','hidden','deleted']) {
        await db.query('update public.media_assets set status=$2 where id=$1 and owner_id=$3',[owner.assets[bucket],status,owner.id]);
        try {const id=register(table),r=await rest(table,'POST',{...base,id,[column]:owner.assets[bucket]},owner);check(label+': '+status+' asset denied',denied(r),{http:r.status,code:r.data?.code});}
        finally {await db.query('update public.media_assets set status=$2 where id=$1 and owner_id=$3',[owner.assets[bucket],bucket==='verification-media'?'pending':'approved',owner.id]);}
      }
    }
    phase='metadata-forgery';
    for(const bucket of BUCKETS) for(const [kind,name,external] of [['foreign folder',`${other.id}/a06-reference-${s.runId}/forged.png`,null],['traversal',`${owner.id}/../forged.png`,null],['encoded path',`${owner.id}/%2e%2e/forged.png`,null],['empty filename',`${owner.id}/`,null],['external URL',null,'https://example.invalid/fixture.png']]) {
      const id=register('media_assets'),r=await rest('media_assets','POST',{id,owner_id:owner.id,bucket,storage_path:name,external_url:external,mime_type:'image/png',byte_size:68,status:'pending'},owner);
      check(bucket+': '+kind+' metadata denied',denied(r)&&r.data?.code==='42501',{http:r.status,code:r.data?.code});
      check(bucket+': '+kind+' metadata absent',(await observer.query('select count(*)::int n from public.media_assets where id=$1',[id])).rows[0].n===0);
    }
    phase='verification-files';
    for(const file of s.files) {
      const uploader=s.fixtures.find(f=>f.id===file.ownerId),peer=s.fixtures.find(f=>f.id!==file.ownerId);
      for(const [label,who,allowed] of [['owner',uploader,true],['other member',peer,false],['anonymous',null,false]]) {
        const base='/storage/v1/object/',token=who?.token??s.anon;
        const d=await request(base+'authenticated/verification-media/'+file.name+`?cacheNonce=${s.runId}-${++nonce}`,{token});
        check(uploader.label+': '+label+' verification download',allowed?d.status===200&&d.bytes.equals(PNG):denied(d),{http:d.status});
        const signed=await request(base+'sign/verification-media/'+file.name,{method:'POST',token,body:{expiresIn:60}});
        check(uploader.label+': '+label+' verification signing',allowed?signed.status===200&&typeof signed.data?.signedURL==='string':denied(signed),{http:signed.status});
        if(allowed&&signed.data?.signedURL) {const route='/storage/v1'+signed.data.signedURL;s.signed.add(route);const r=await request(route);check(uploader.label+': signed verification PNG bytes',r.status===200&&r.bytes.equals(PNG));}
      }
      check(uploader.label+': public unsigned verification URL denied',denied(await request('/storage/v1/object/public/verification-media/'+file.name)));
    }
    for(const [label,who,expected] of [['owner',owner,1],['other member',other,0],['anonymous',null,0]]) {
      const r=await rest('profile_verifications','GET',undefined,who,verificationId);
      check(label+': verification request row isolation',expected===1?r.status===200&&r.data?.length===1:(r.status===200&&r.data?.length===0)||denied(r),{http:r.status});
    }
    } else {
      phase='verification-metadata';
      for(const f of s.fixtures) {
        const peer=s.fixtures.find(x=>x.id!==f.id),asset=f.assets['verification-media'],file=s.files.find(x=>x.ownerId===f.id);
        for(const status of metadataAfter?['pending','approved','rejected','hidden']:['pending','approved']) {
          await db.query('update public.media_assets set status=$2 where id=$1 and owner_id=$3',[asset,status,f.id]);
          for(const [label,who,allowed] of [['owner',f,true],['other member',peer,false],['anonymous',null,false]]) {
            const r=await rest('media_assets','GET',undefined,who,asset);
            check(f.label+': '+status+': '+label+' verification metadata private',allowed?r.status===200&&r.data?.length===1:(r.status===200&&r.data?.length===0)||denied(r),{http:r.status,rows:Array.isArray(r.data)?r.data.length:null});
            const signed=await request('/storage/v1/object/sign/verification-media/'+file.name,{method:'POST',token:who?.token??s.anon,body:{expiresIn:60}});
            check(f.label+': '+status+': '+label+' verification file signing',allowed?signed.status===200:denied(signed),{http:signed.status});
          }
        }
        await db.query("update public.media_assets set status='pending' where id=$1 and owner_id=$2",[asset,f.id]);
      }
      if(metadataAfter) {
        for(const f of s.fixtures) {
          const peer=s.fixtures.find(x=>x.id!==f.id),r=await rest('media_assets','GET',undefined,peer,f.assets['post-media']);
          check(f.label+': ordinary public post metadata retained',r.status===200&&r.data?.length===1);
        }
      } else {
      phase='metadata-candidate-rollback';
      const {ordinary}=require('./a06-private-media-rollback-check.cjs');
      const candidateFile='supabase/migrations/202609300004_private_verification_media_metadata.sql',candidate=fs.readFileSync(candidateFile,'utf8');
      const candidateBefore=await active.readState(observer),start=result.checks.length;
      result.metadataCandidate={file:candidateFile,sha256:hash(candidate),beforeFingerprint:hash(JSON.stringify(candidateBefore))};save();
      await db.query('begin read write');
      try {
        await db.query("set local lock_timeout='3s';set local statement_timeout='15s';set local idle_in_transaction_session_timeout='60s'");
        await db.query(candidate);
        for(const f of s.fixtures) for(const status of ['pending','approved','rejected','hidden']) {
          await db.query('update public.media_assets set status=$2 where id=$1 and owner_id=$3',[f.assets['verification-media'],status,f.id]);
          const peer=s.fixtures.find(x=>x.id!==f.id);
          for(const [label,who,expected] of [['owner',f,1],['other member',peer,0],['anonymous',null,0]]) {
            let count;
            try {count=await ordinary(db,who?.id??null,async()=>(await db.query('select count(*)::int n from public.media_assets where id=$1',[f.assets['verification-media']])).rows[0].n,who?'authenticated':'anon');}
            catch(e) {if(!who&&e.code==='42501')count=0;else throw e;}
            check('Candidate: '+f.label+' '+status+' '+label+' metadata',count===expected);
          }
        }
        check('Candidate: ordinary public post metadata retained',await ordinary(db,other.id,async()=>(await db.query('select count(*)::int n from public.media_assets where id=$1',[owner.assets['post-media']])).rows[0].n)===1);
      } finally {await db.query('rollback');result.metadataCandidate.rolledBack=true;}
      const candidateAfter=await active.readState(observer);result.metadataCandidate.afterFingerprint=hash(JSON.stringify(candidateAfter));
      check('Candidate: entire pre-probe state restored',result.metadataCandidate.beforeFingerprint===result.metadataCandidate.afterFingerprint);
      result.metadataCandidate.checks=result.checks.slice(start);result.metadataCandidate.passed=result.metadataCandidate.checks.filter(c=>c.status==='PASS').length;result.metadataCandidate.failed=result.metadataCandidate.checks.filter(c=>c.status==='FAIL').length;
      }
    }
    phase='cleanup';
  } catch(e) {result.failure={phase,message:e.message};}
  finally {
    for(const f of s.fixtures) try {
      const rows=(await identity(f.email)).rows;assert.ok(rows.length<=1);if(!rows.length){result.cleanup.push({label:f.label,status:'NOT_CREATED'});continue;}
      validateFixture(rows[0],f,s.runId);f.id=rows[0].id;f.cleanupValidated=true;
      await db.query('delete from public.posts where author_id=$1',[f.id]);await db.query('delete from public.stories where author_id=$1',[f.id]);await db.query('delete from public.events where organizer_id=$1',[f.id]);
      await db.query('delete from public.service_providers where owner_id=$1',[f.id]);await db.query('delete from public.profile_verifications where user_id=$1',[f.id]);
      await db.query("delete from public.user_legal_consents where user_id=$1 and client_platform='a06_reference_http' and evidence='{\"fixture\":true}'::jsonb",[f.id]);
      const prefixes=s.files.filter(x=>x.ownerId===f.id).map(x=>x.name);if(prefixes.length)must(await request('/storage/v1/object/verification-media',{method:'DELETE',token:s.service,body:{prefixes}}));
      must(await request('/auth/v1/admin/users/'+f.id,{method:'DELETE',token:s.service}));
      const residue=(await observer.query(`select (select count(*)::int from auth.users where id=$1) auth,(select count(*)::int from auth.sessions where user_id=$1) sessions,
        (select count(*)::int from public.profiles where user_id=$1) profiles,(select count(*)::int from public.media_assets where owner_id=$1) assets,
        (select count(*)::int from public.profile_verifications where user_id=$1) verification,(select count(*)::int from storage.objects where name=any($2::text[])) files`,[f.id,prefixes])).rows[0];
      assert.ok(Object.values(residue).every(n=>n===0));result.cleanup.push({label:f.label,status:'PASS',residue});save();
    } catch(e) {result.cleanup.push({label:f.label,status:'FAIL',message:e.message});}
    if(before)try{const after=await snapshot(observer,applied);result.afterFingerprint=hash(JSON.stringify(after));write('after.json',after);check('Separate observer: existing data, schema, Storage, admin/MFA, flags and jobs unchanged',result.beforeFingerprint===result.afterFingerprint);}catch(e){result.afterFailure=e.message;}
    await db.end();await observer.end();result.finishedAt=new Date().toISOString();result.status=result.failure||result.afterFailure||result.checks.some(c=>c.status==='FAIL')||result.cleanup.some(c=>c.status==='FAIL')?'FAIL':'PASS';save();
    console.log(JSON.stringify({directory:dir,status:result.status,checks:result.checks.length,failed:result.checks.filter(c=>c.status==='FAIL'),failure:result.failure,cleanup:result.cleanup}));if(result.status!=='PASS')process.exitCode=1;
  }
}
module.exports={validateRequest,TABLES,BUCKETS,snapshot};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});
