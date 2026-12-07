const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { Client } = require('pg');
const root = path.resolve(__dirname, '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((p,v,i,a)=>i%2?p:[...p,[v.slice(2),a[i+1]]],[]));
const out = path.resolve(args.out || '');
assert(out.startsWith(path.join(root,'docs/verification')+path.sep));
assert(args.run && args.data && args.port && process.env.C02_LOCAL_POSTGRES_PASSWORD);
const options={host:'127.0.0.1',port:Number(args.port),user:'postgres',database:'postgres',password:process.env.C02_LOCAL_POSTGRES_PASSWORD,connectionTimeoutMillis:5000,statement_timeout:10000,application_name:'kurdlove-isolated-service-retry'};
const migrationFile='supabase/migrations/202611030001_service_creation_idempotency.sql';
const migration=fs.readFileSync(path.join(root,migrationFile),'utf8');
const original=fs.readFileSync(path.join(root,'supabase/migrations/202608050003_onboarding_media_service_fixes.sql'),'utf8');
const legacy=original.slice(original.indexOf('create or replace function public.create_service_profile_with_offerings('),original.indexOf('\nrevoke all on function public.create_service_profile_with_offerings'));
assert(legacy.startsWith('create or replace function'));
const member=crypto.randomUUID(),other=crypto.randomUUID(),image=crypto.randomUUID();
const signature='public.create_service_profile_with_offerings(text,text,text,text[],text,text,text[],uuid,uuid,jsonb,uuid[],text';
const results=[];let db;
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',code:e.code,message:e.message});}}
async function call(owner,id,patch={},role='authenticated',old=false){
  const p={name:'Neutral QA service',bio:'Neutral isolated test',category:'food',subcategories:['Catering'],location:'Oslo, Norway',price:'Contact provider',tags:['#catering'],logo:null,cover:null,offerings:[{name:'First service',price:'50',duration:'30 min'},{name:'Second service',price:'70'}],gallery:[image],period:'week',...patch};
  const client=new Client(options);
  try{await client.connect();await client.query('begin');assert(['authenticated','anon'].includes(role));await client.query('set local role '+role);await client.query("select set_config('request.jwt.claim.sub',$1,true)",[owner||'']);
    const params=[p.name,p.bio,p.category,p.subcategories,p.location,p.price,p.tags,p.logo,p.cover,JSON.stringify(p.offerings),p.gallery,p.period];
    if(!old)params.push(id);
    const row=(await client.query('select * from public.create_service_profile_with_offerings($1::text,$2::text,$3::text,$4::text[],$5::text,$6::text,$7::text[],$8::uuid,$9::uuid,$10::jsonb,$11::uuid[],$12::text'+(old?'':',$13::uuid')+')',params)).rows[0];
    await client.query('commit');return row;
  }finally{await client.end();}
}
async function providerState(id){
  return {
    provider:(await db.query('select * from public.service_providers where id=$1',[id])).rows,
    services:(await db.query('select * from public.services where provider_id=$1 order by id',[id])).rows,
    offerings:(await db.query('select * from public.service_offerings where provider_id=$1 order by sort_order,id',[id])).rows,
    gallery:(await db.query('select g.* from public.service_gallery g join public.services s on s.id=g.service_id where s.provider_id=$1 order by g.sort_order,g.id',[id])).rows,
    listings:(await db.query('select * from public.service_listings where provider_id=$1 order by id',[id])).rows,
  };
}
async function main(){
  db=new Client(options);await db.connect();
  const identity=(await db.query("select current_setting('data_directory') as data,current_setting('cluster_name') as cluster,host(inet_server_addr()) as host")).rows[0];
  assert.equal(path.resolve(identity.data),path.resolve(args.data));assert.equal(identity.cluster,'c02_'+args.run);assert.equal(identity.host,'127.0.0.1');
  await db.query(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
    create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    create table public.profiles(user_id uuid primary key);
    create table public.media_assets(id uuid primary key);
    create table public.service_providers(
      id uuid primary key default gen_random_uuid(),owner_id uuid not null references profiles(user_id),
      display_name text,business_name text,bio text,category text,subcategories text[],location_label text,price_indication text,tags text[],
      profile_media_asset_id uuid references media_assets(id),cover_media_asset_id uuid references media_assets(id),status text,approved_at timestamptz,deleted_at timestamptz,created_at timestamptz default now()
    );
    create table public.services(id uuid primary key default gen_random_uuid(),provider_id uuid not null references service_providers(id),title text,description text,price_label text,duration_label text,location_label text,tags text[],status text,created_at timestamptz default now());
    create table public.service_offerings(id uuid primary key default gen_random_uuid(),provider_id uuid references service_providers(id),service_id uuid references services(id),name text,price_label text,duration_label text,sort_order int,status text);
    create table public.service_gallery(id uuid primary key default gen_random_uuid(),service_id uuid references services(id),media_asset_id uuid references media_assets(id),sort_order int,unique(service_id,media_asset_id));
    create table public.service_listings(id uuid primary key default gen_random_uuid(),provider_id uuid references service_providers(id),listing_period text,status text);
    grant select,insert on public.service_providers,public.services,public.service_offerings,public.service_gallery,public.service_listings to authenticated;
    alter table public.service_providers enable row level security;
    create policy member_provider on public.service_providers to authenticated using(owner_id=auth.uid()) with check(owner_id=auth.uid());
    alter table public.services enable row level security;
    create policy member_service on public.services to authenticated using(exists(select 1 from public.service_providers p where p.id=provider_id and p.owner_id=auth.uid())) with check(exists(select 1 from public.service_providers p where p.id=provider_id and p.owner_id=auth.uid()));
  `);
  await db.query('insert into public.profiles values($1),($2)',[member,other]);await db.query('insert into public.media_assets values($1)',[image]);
  await db.query(legacy);await db.query('revoke all on function '+signature+') from public');await db.query('grant execute on function '+signature+') to authenticated,service_role');
  const oldDefinition=async()=>(await db.query('select pg_get_functiondef($1::regprocedure) as definition',[signature+')'])).rows[0].definition;
  const oldAcl=async()=>(await db.query('select proacl::text as acl from pg_proc where oid=$1::regprocedure',[signature+')'])).rows[0].acl;
  const oldHash=sha(await oldDefinition()),legacyAcl=await oldAcl();await db.query(migration);
  await test('Hosted default anonymous grant is removed only from the new overload',async()=>{
    assert.equal((await db.query("select has_function_privilege('anon',$1,'execute') as allowed",[signature+')'])).rows[0].allowed,true);
    assert.equal((await db.query("select has_function_privilege('anon',$1,'execute') as allowed",[signature+',uuid)'])).rows[0].allowed,false);
    assert.equal(await oldAcl(),legacyAcl);
  });
  await test('Lost creation acknowledgement retries one complete service tree',async()=>{
    const id=crypto.randomUUID(),a=await call(member,id),before=await providerState(id),b=await call(member,id);
    assert.deepEqual(a,b);assert.equal(a.provider_id,id);assert.deepEqual(await providerState(id),before);
    assert.equal(before.provider.length,1);assert.equal(before.services.length,1);assert.equal(before.offerings.length,2);assert.equal(before.gallery.length,1);assert.equal(before.listings.length,1);
    assert.equal(before.provider[0].status,'pending');assert.equal(before.listings[0].status,'pending_payment');
  });
  await test('Six simultaneous attempts create one provider, service, listing and gallery',async()=>{
    const id=crypto.randomUUID(),responses=await Promise.all(Array.from({length:6},()=>call(member,id)));
    assert.equal(new Set(responses.map(r=>r.service_id)).size,1);const state=await providerState(id);assert.equal(state.provider.length,1);assert.equal(state.services.length,1);assert.equal(state.offerings.length,2);assert.equal(state.gallery.length,1);assert.equal(state.listings.length,1);
  });
  await test('A deliberate new attempt can create an otherwise identical service',async()=>{
    const a=await call(member,crypto.randomUUID()),b=await call(member,crypto.randomUUID());assert.notEqual(a.provider_id,b.provider_id);
  });
  await test('Retry confirms the first committed content and never edits it',async()=>{
    const id=crypto.randomUUID(),a=await call(member,id),before=await providerState(id);
    const b=await call(member,id,{name:'Changed title',bio:'Changed description',offerings:[{name:'Different'}],gallery:[],period:'year'});
    assert.deepEqual(a,b);assert.deepEqual(await providerState(id),before);
  });
  await test('Another member cannot recover, overwrite or duplicate a known attempt',async()=>{
    const id=crypto.randomUUID();await call(member,id);const before=await providerState(id);
    await assert.rejects(call(other,id));assert.deepEqual(await providerState(id),before);
  });
  await test('Concurrent cross-owner collision has exactly one winner',async()=>{
    const id=crypto.randomUUID(),r=await Promise.allSettled([call(member,id),call(other,id)]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal((await providerState(id)).provider.length,1);
  });
  await test('Deleted providers cannot be recreated or restored by a replay',async()=>{
    const id=crypto.randomUUID();await call(member,id);await db.query('update public.service_providers set deleted_at=now() where id=$1',[id]);const before=await providerState(id);await assert.rejects(call(member,id));assert.deepEqual(await providerState(id),before);
  });
  await test('Incomplete original tree fails closed instead of creating another tree',async()=>{
    const id=crypto.randomUUID();await db.query('insert into public.service_providers(id,owner_id,business_name) values($1,$2,$3)',[id,member,'Existing incomplete fixture']);await assert.rejects(call(member,id),e=>e.code==='22023');assert.equal((await providerState(id)).services.length,0);
  });
  await test('Null attempt and missing identity cannot write',async()=>{
    await assert.rejects(call(member,null),e=>e.code==='22023');await assert.rejects(call(null,crypto.randomUUID()),e=>e.code==='42501');
  });
  await test('Anonymous role cannot execute the overload; it remains security invoker',async()=>{
    await assert.rejects(call(null,crypto.randomUUID(),{},'anon'),e=>e.code==='42501');
    const row=(await db.query('select p.prosecdef,has_function_privilege(\'anon\',p.oid,\'execute\') as anon,has_function_privilege(\'authenticated\',p.oid,\'execute\') as member from pg_proc p where p.oid=$1::regprocedure',[signature+',uuid)'])).rows[0];assert.deepEqual(row,{prosecdef:false,anon:false,member:true});
  });
  await test('Invalid draft input leaves no partial provider',async()=>{
    for(const patch of [{name:''},{bio:''},{location:''},{category:''},{subcategories:[]},{offerings:[]},{offerings:[{name:' '}]}]){const id=crypto.randomUUID();await assert.rejects(call(member,id,patch));assert.equal((await providerState(id)).provider.length,0);}
  });
  await test('Invalid gallery reference rolls back all earlier inserts, then the same attempt can succeed',async()=>{
    const id=crypto.randomUUID();await assert.rejects(call(member,id,{gallery:[crypto.randomUUID()]}));assert.equal((await providerState(id)).provider.length,0);assert.equal((await call(member,id)).provider_id,id);
  });
  await test('Duplicate gallery failure is atomic and retry does not duplicate offerings',async()=>{
    const id=crypto.randomUUID();await assert.rejects(call(member,id,{gallery:[image,image]}));assert.equal((await providerState(id)).provider.length,0);await call(member,id);assert.equal((await providerState(id)).offerings.length,2);
  });
  await test('Applying twice changes no existing rows or legacy overload',async()=>{
    const id=crypto.randomUUID();await call(member,id);const before=await providerState(id);await db.query(migration);assert.equal(sha(await oldDefinition()),oldHash);assert.equal(await oldAcl(),legacyAcl);assert.deepEqual(await providerState(id),before);
  });
  await test('Rollback drops only the new overload, preserves rows, and leaves old clients usable',async()=>{
    const id=crypto.randomUUID();await call(member,id);const before=await providerState(id);await db.query('drop function '+signature+',uuid)');assert.equal(sha(await oldDefinition()),oldHash);assert.deepEqual(await providerState(id),before);assert((await call(member,null,{},'authenticated',true)).provider_id);
  });
  const result={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',scope:'Isolated local PostgreSQL, actual legacy/new function SQL, synthetic relational fixtures and owner RLS. Not hosted schema or native acceptance.',migrationFile,migrationSha256:sha(migration),legacySha256:oldHash,results};
  fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result,null,2));if(result.status!=='PASS')process.exitCode=1;
}
main().catch(e=>{console.error(JSON.stringify({code:e.code||e.name,message:e.message}));process.exitCode=1;}).finally(async()=>{if(db)await db.end();});
