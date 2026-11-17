const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/', migration = 'supabase/migrations/202611040005_pending_service_media_edit.sql';
const sql = fs.readFileSync(migration,'utf8'), id = n => '55555555-5555-4555-8555-' + String(n).padStart(12,'0');
const [A,B,P,S,L,C,G1,G2,N1,N2] = [1,2,3,4,10,11,12,13,14,15].map(id), time='2026-11-01T00:00:00+00:00';
const original={id:P,ownerId:A,serviceId:S,name:'QA service',logoId:L,coverId:C,galleryIds:[G1,G2],revision:{provider:time,service:time,gallery:[{id:id(20),assetId:G1,sortOrder:0,createdAt:time},{id:id(21),assetId:G2,sortOrder:1,createdAt:time}]}};
const desired={logoId:N1,coverId:null,galleryIds:[G2,N2]}, results=[];
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',message:error.stack});}}
function apiFixture(options={}){
 const listeners=new Set(),state={user:A,row:structuredClone(original),calls:[],hook:()=>{}};
 state.change=user=>{state.user=user;for(const fn of listeners)fn('SIGNED_IN',user?{user:{id:user}}:null);};
 const clients={createAccountSupabaseClient:pinned=>({rpc:async(name,args)=>{
  state.calls.push({name,args,pinned});state.hook(name);
  if(name==='get_pending_service_media'){if(options.readError)throw Error('offline');return{data:options.missing?null:{...state.row,...(options.foreign?{ownerId:B}:{})},error:null};}
  if(!options.noCommit&&!options.denied)state.row={...state.row,...args.p_value,revision:{...state.row.revision,provider:'2026-11-04T00:00:00+00:00',gallery:args.p_value.galleryIds.map((assetId,i)=>({id:id(100+i),assetId,sortOrder:i,createdAt:time}))}};
  if(options.lostAck)throw Error('lost reply');return{data:{untrusted:true},error:options.denied?{code:options.denied}:null};
 }}),supabase:{auth:{getUser:async()=>({data:{user:state.user?{id:state.user}:null},error:null}),getSession:async()=>({data:{session:state.user?{user:{id:state.user},access_token:state.user}:null},error:null}),onAuthStateChange:fn=>{listeners.add(fn);return{data:{subscription:{unsubscribe:()=>listeners.delete(fn)}}};}}}};
 const account=loadSource(root+'lib/supabase/accountScope.ts',{imports:{'@/lib/supabase/client':clients}});
 const publication=loadSource(root+'lib/api/publicationAccount.ts',{imports:{'@/lib/supabase/client':clients,'@/lib/supabase/accountScope':account}});
 const basics=loadSource(root+'lib/api/serviceEditing.ts',{imports:{'./publicationAccount':publication}});
 const api=loadSource(root+'lib/api/serviceMediaEditing.ts',{imports:{'./publicationAccount':publication,'./serviceEditing':basics,'@/lib/supabase/mediaUrls':{}}});
 return{api,basics,state,listeners,read:()=>api.fetchPendingServiceMedia(P,A),save:(value=desired,expected=original)=>api.savePendingServiceMedia(expected,value)};
}
async function databaseFixture(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;grant usage on schema auth,public to anon,authenticated,service_role;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table profiles(user_id uuid primary key,status text default 'active',deleted_at timestamptz,profile_completed_at timestamptz default now(),completion_score int default 100,is_synthetic_user boolean default false,is_internal_test_account boolean default false);
 insert into profiles(user_id)values('${A}'),('${B}');
 create type media_bucket as enum('service-media','post-media');
 create table media_assets(id uuid primary key,owner_id uuid,bucket media_bucket,storage_path text,external_url text,status text default 'approved',deleted_at timestamptz);
 create table service_providers(id uuid primary key,owner_id uuid,status text default 'pending',deleted_at timestamptz,updated_at timestamptz default '${time}',profile_media_asset_id uuid references media_assets,cover_media_asset_id uuid references media_assets,business_name text default 'QA service',display_name text default 'QA service',bio text default 'Unchanged',category text default 'food',subcategories text[] default '{Catering}',tags text[] default '{custom}',location_label text default 'Oslo',price_indication text default '100 NOK',approved_at timestamptz);
 create table services(id uuid primary key,provider_id uuid references service_providers,status text default 'pending',deleted_at timestamptz,updated_at timestamptz default '${time}',title text default 'Unchanged',description text default 'Unchanged',price_label text default '100 NOK',tags text[] default '{custom}');
 create table service_gallery(id uuid primary key default gen_random_uuid(),service_id uuid references services,media_asset_id uuid references media_assets,sort_order int not null default 0,created_at timestamptz not null default '${time}');
 create table service_offerings(id uuid primary key,provider_id uuid,name text);
 create table service_listings(id uuid primary key,provider_id uuid,status text,starts_at timestamptz,expires_at timestamptz,payment_transaction_id uuid);
 insert into media_assets(id,owner_id,bucket,storage_path)select value::uuid,'${A}','service-media','${A}/composer-'||value||'.jpg' from unnest(array['${L}','${C}','${G1}','${G2}','${N1}','${N2}'])value;
 insert into service_providers(id,owner_id,profile_media_asset_id,cover_media_asset_id)values('${P}','${A}','${L}','${C}');
 insert into services(id,provider_id)values('${S}','${P}');
 insert into service_gallery(id,service_id,media_asset_id,sort_order)values('${id(20)}','${S}','${G1}',0),('${id(21)}','${S}','${G2}',1);
 insert into service_offerings values('${id(30)}','${P}','Unchanged');insert into service_listings values('${id(31)}','${P}','draft',null,null,null);
 grant select,insert,update,delete on service_providers,services,service_gallery to authenticated;grant select,update on media_assets to authenticated;
 alter table service_providers enable row level security;create policy owner_access on service_providers for all to authenticated using(owner_id=auth.uid())with check(owner_id=auth.uid());
 alter table services enable row level security;create policy owner_access on services for all to authenticated using(exists(select 1 from service_providers p where p.id=provider_id and p.owner_id=auth.uid()))with check(exists(select 1 from service_providers p where p.id=provider_id and p.owner_id=auth.uid()));
 alter table service_gallery enable row level security;create policy owner_access on service_gallery for all to authenticated using(exists(select 1 from services s join service_providers p on p.id=s.provider_id where s.id=service_id and p.owner_id=auth.uid()))with check(exists(select 1 from services s join service_providers p on p.id=s.provider_id where s.id=service_id and p.owner_id=auth.uid()));
 alter table media_assets enable row level security;create policy owner_access on media_assets for select to authenticated using(owner_id=auth.uid());`);
 const active=fs.readFileSync('supabase/migrations/202608150004_internal_test_account_integrity.sql','utf8'),start=active.indexOf('create or replace function public.is_real_active_profile(');
 await db.exec(active.slice(start,active.indexOf('$$;',start)+3));
 const guards=fs.readFileSync('supabase/migrations/202609300003_content_media_reference_guards.sql','utf8'),begin=guards.indexOf('create or replace function public.guard_owned_content_media_reference(');
 await db.exec(guards.slice(begin,guards.indexOf('$$;',begin)+3));
 await db.exec(`create trigger service_logo_guard before insert or update of owner_id,profile_media_asset_id,status,deleted_at on service_providers for each row execute function public.guard_owned_content_media_reference('owner_id','profile_media_asset_id','service-media');
 create trigger service_cover_guard before insert or update of owner_id,cover_media_asset_id,status,deleted_at on service_providers for each row execute function public.guard_owned_content_media_reference('owner_id','cover_media_asset_id','service-media');
 create trigger service_gallery_guard before insert or update of service_id,media_asset_id on service_gallery for each row execute function public.guard_owned_content_media_reference('service_id','media_asset_id','service-media');`);
 await db.exec(sql);
 const snapshot=async()=>{const out={};for(const table of ['service_providers','services','service_gallery','service_offerings','service_listings','media_assets'])out[table]=(await db.query('select * from '+table+' order by id')).rows;return out;};
 const scoped=async work=>{await db.exec('begin');try{await work();}finally{await db.exec('rollback');}};
 const asUser=async(work,actor=A,role='authenticated')=>{await db.exec('savepoint actor');try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[actor||'']);await db.exec('set local role '+role);const out=await work();await db.exec('reset role;release savepoint actor');return out;}catch(error){await db.exec('rollback to savepoint actor;release savepoint actor');throw error;}};
 const read=(actor=A,role='authenticated')=>asUser(async()=>(await db.query('select public.get_pending_service_media($1) as value',[P])).rows[0].value,actor,role);
 const save=(expected,value=desired,actor=A,role='authenticated')=>asUser(async()=>(await db.query('select public.update_pending_service_media($1,$2,$3) as value',[P,expected,value])).rows[0].value,actor,role);
 return{db,snapshot,scoped,read,save};
}
async function main(){
 for(const action of ['read','save']){
  await test(action+': pinned account and listeners released',async()=>{const f=apiFixture();await f[action]();assert(f.state.calls.every(c=>c.pinned===A));assert.equal(f.listeners.size,0);});
  for(const user of [null,B])await test(action+': missing/foreign account sends nothing '+user,async()=>{const f=apiFixture();f.state.user=user;await assert.rejects(f[action]());assert.equal(f.state.calls.length,0);});
  for(const back of [false,true])await test(action+': account departure'+(back?' and return':''),async()=>{const f=apiFixture();f.state.hook=()=>{f.state.change(B);if(back)f.state.change(A);};await assert.rejects(f[action]());assert.equal(f.state.calls.length,1);assert.equal(f.listeners.size,0);});
  for(const option of [{missing:true},{foreign:true}])await test(action+': invalid response '+JSON.stringify(option),async()=>{const f=apiFixture(option);await assert.rejects(f[action]());});
 }
 await test('Lost reply recovered by exact readback, one mutation only',async()=>{const f=apiFixture({lostAck:true});assert.equal((await f.save()).logoId,N1);assert.equal(f.state.calls.length,2);});
 for(const option of [{noCommit:true},{lostAck:true,readError:true}])await test('Unconfirmed write never passes '+JSON.stringify(option),async()=>{await assert.rejects(apiFixture(option).save());});
 await test('Different current images report conflict',async()=>{const f=apiFixture({denied:'40001'});f.state.row.logoId=N2;await assert.rejects(f.save(),f.basics.ServiceEditConflictError);});
 for(const [name,value]of Object.entries({extra:{...desired,status:'approved'},invalidLogo:{...desired,logoId:'bad'},undefinedCover:{...desired,coverId:undefined},nullGallery:{...desired,galleryIds:null},duplicate:{...desired,galleryIds:[G1,G1]},nullItem:{...desired,galleryIds:[null]},tooMany:{...desired,galleryIds:Array.from({length:9},(_,i)=>id(200+i))},url:{...desired,logoId:'https://foreign.invalid/p.jpg'}}))await test('Reject invalid media '+name+' before request',async()=>{const f=apiFixture();await assert.rejects(f.save(value));assert.equal(f.state.calls.length,0);});
 await test('Invalid revision rejected before transport',async()=>{const f=apiFixture();await assert.rejects(f.save(desired,{...original,revision:{...original.revision,gallery:[]}}));assert.equal(f.state.calls.length,0);});
 const f=await databaseFixture(),{db,snapshot,scoped,read,save}=f;
 try{
  const before=await snapshot();
  await test('SQL atomic logo/cover/gallery update preserves assets, offers, listings, basics, category and approval',()=>scoped(async()=>{const initial=await read(),saved=await save(initial);assert.deepEqual(JSON.parse(JSON.stringify(apiFixture().api.serviceMediaValue(saved))),desired);const after=await snapshot();for(const table of ['media_assets','service_offerings','service_listings'])assert.deepEqual(after[table],before[table]);const stable=row=>Object.fromEntries(Object.entries(row).filter(([key])=>!['updated_at','profile_media_asset_id','cover_media_asset_id'].includes(key)));assert.deepEqual(stable(after.service_providers[0]),stable(before.service_providers[0]));assert.deepEqual(stable(after.services[0]),stable(before.services[0]));assert.equal(after.service_gallery.find(row=>row.media_asset_id===G2).id,id(21));assert.equal(after.service_gallery.find(row=>row.media_asset_id===G2).sort_order,0);}));
  await test('SQL exact retry is a no-op with stable IDs and timestamps',()=>scoped(async()=>{const initial=await read(),saved=await save(initial),state=await snapshot();assert.deepEqual(await save(initial),saved);assert.deepEqual(await snapshot(),state);}));
  await test('SQL stale edit cannot overwrite newer images',()=>scoped(async()=>{const initial=await read();await save(initial);await assert.rejects(save(initial,{...desired,logoId:N2}),e=>e.code==='40001');}));
  await test('SQL gallery child change detected without parent timestamp',()=>scoped(async()=>{const initial=await read();await db.query('update service_gallery set sort_order=4 where id=$1',[id(20)]);await assert.rejects(save(initial),e=>e.code==='40001');}));
  await test('SQL remove all only removes references, no stored assets',()=>scoped(async()=>{const initial=await read();const saved=await save(initial,{logoId:null,coverId:null,galleryIds:[]});assert.equal(saved.logoId,null);assert.equal(saved.coverId,null);assert.deepEqual(saved.galleryIds,[]);assert.deepEqual((await snapshot()).media_assets,before.media_assets);}));
  await test('SQL reorder preserves both gallery row IDs',()=>scoped(async()=>{const initial=await read();await save(initial,{logoId:L,coverId:C,galleryIds:[G2,G1]});const rows=(await snapshot()).service_gallery;assert.deepEqual(rows.map(row=>row.id),before.service_gallery.map(row=>row.id));assert.equal(rows[0].sort_order,1);}));
  for(const [name,patch]of Object.entries({extra:{status:'approved'},duplicate:{galleryIds:[G1,G1]},nullGallery:{galleryIds:null},nullItem:{galleryIds:[null]},badUUID:{logoId:'bad'},number:{coverId:42},tooMany:{galleryIds:Array.from({length:9},(_,i)=>id(300+i))}}))await test('SQL malformed '+name+' rolls back',()=>scoped(async()=>{const initial=await read();await assert.rejects(save(initial,{...desired,...patch}),e=>e.code==='22023');assert.deepEqual(await snapshot(),before);}));
  for(const condition of ["owner_id='"+B+"'","bucket='post-media'","status='rejected'",'deleted_at=now()',"external_url='https://invalid.test/a.jpg'","storage_path='"+B+"/a.jpg'","storage_path='"+A+"/../a.jpg'","storage_path='"+A+"/a%2fb.jpg'","storage_path='"+A+"//a.jpg'"])await test('SQL forbidden media '+condition,()=>scoped(async()=>{const initial=await read();await db.exec('update media_assets set '+condition+` where id='${N1}'`);const state=await snapshot();await assert.rejects(save(initial),e=>e.code==='42501');assert.deepEqual(await snapshot(),state);}));
  for(const status of ['approved','rejected','hidden'])await test('SQL refuses '+status+' provider',()=>scoped(async()=>{const initial=await read();await db.query('update service_providers set status=$1 where id=$2',[status,P]);await assert.rejects(save(initial),e=>e.code==='42501');}));
  for(const change of ["status='approved'",'deleted_at=now()'])await test('SQL refuses unavailable root '+change,()=>scoped(async()=>{const initial=await read();await db.exec('update services set '+change+` where id='${S}'`);await assert.rejects(save(initial));}));
  await test('SQL refuses multiple roots',()=>scoped(async()=>{await db.exec(`insert into services(id,provider_id)values('${id(100)}','${P}')`);await assert.rejects(read(),e=>e.code==='22023');}));
  for(const actor of [null,B])await test('SQL rejects missing/foreign actor '+actor,()=>scoped(async()=>{await assert.rejects(read(actor),e=>e.code==='42501');await assert.rejects(save(original,desired,actor),e=>e.code==='42501');}));
  for(const condition of ['deleted_at=now()',"status='hidden'",'profile_completed_at=null','completion_score=20','is_synthetic_user=true','is_internal_test_account=true'])await test('SQL refuses inactive account '+condition,()=>scoped(async()=>{await db.exec('update profiles set '+condition+` where user_id='${A}'`);await assert.rejects(read(),e=>e.code==='42501');}));
  for(const role of ['anon','service_role'])await test('SQL no '+role+' execute',()=>scoped(async()=>{await assert.rejects(read(A,role),e=>e.code==='42501');await assert.rejects(save(original,desired,A,role),e=>e.code==='42501');}));
  await test('SQL invoker-only fixed empty search path, no schema or policies changed',async()=>{const rows=(await db.query("select prosecdef,proconfig from pg_proc where proname in ('get_pending_service_media','update_pending_service_media')")).rows;assert.equal(rows.length,2);for(const row of rows){assert.equal(row.prosecdef,false);assert.deepEqual(row.proconfig,['search_path=""']);}assert.doesNotMatch(sql,/create\s+(table|policy|trigger)|alter\s+table/i);});
  await test('SQL all test data restored',async()=>assert.deepEqual(await snapshot(),before));
 }finally{await db.close();}
 const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',passed:results.filter(r=>r.status==='PASS').length,total:results.length,migration,migrationSha256:crypto.createHash('sha256').update(sql).digest('hex'),results};
 const index=process.argv.indexOf('--out');if(index>=0){const target=path.resolve(process.argv[index+1]);assert(target.startsWith(path.resolve('docs/verification')+path.sep));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'});}
 console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={apiFixture,databaseFixture,original,desired,A,B,P,S,L,C,G1,G2,N1,N2,id,time};
