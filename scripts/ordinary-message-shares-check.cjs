const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture: databaseFixture, uid, owner, peer } = require('./synthetic-message-send-check.cjs');
const { fixture: historyFixture } = require('./message-history-account-check.cjs');
const { transport } = require('./chat-image-account-safety-check.cjs');
const migration = 'supabase/migrations/202609290003_message_shared_content_reference_guard.sql';
const translationCandidate = process.argv.includes('--synthetic-translation-candidate');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function definition(file, name) {
  const text = fs.readFileSync(file, 'utf8'), start = text.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf('$$;', start) + 3);
}
async function database() {
  const f = await databaseFixture(), { db } = f;
  const actor=uid(104), recipient=uid(2), conversation=uid(150);
  const ids={ event:uid(100), post:uid(101), service:uid(102), profile:uid(103) };
  const args=['target_user_id','message_client_id','message_body','message_kind_value','message_media_asset_id','message_media_uri',
    'shared_entity_type_value','shared_entity_id_value','shared_entity_title_value','shared_entity_image_value','shared_entity_meta_value',
    'attachment_storage_path','attachment_media_url','attachment_media_type'];
  let attempt=200;
  async function asUser(user, query, params=[], role='authenticated') {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user || '']);
    await db.exec(`set role ${role}`);
    try { return await db.query(query,params); } finally { await db.exec('reset role'); }
  }
  const send = async (patch={}, user=owner, role='authenticated') => {
    const values={target_user_id:recipient,message_client_id:uid(attempt++),message_body:'See this',message_kind_value:'text',shared_entity_meta_value:{},attachment_media_type:'image',...patch};
    return (await asUser(user,`select row_to_json(send_message_idempotent(${args.map((_,i)=>'$'+(i+1)).join(',')})) as receipt`,
      args.map(key=>key==='shared_entity_meta_value' ? JSON.stringify(values[key] ?? {}) : values[key] ?? null),role)).rows[0].receipt;
  };
  const resolve = async (refs,user=owner) => (await asUser(user,'select beta_message_shared_entities($1::jsonb) as value',[JSON.stringify(refs)])).rows[0].value;
  try {
    await db.exec(`
      grant usage on schema auth to authenticated,anon;
      alter table profiles add column display_name text default 'Member',add column public_visible boolean default true,
        add column deleted_at timestamptz,add column status text default 'active',add column is_synthetic_user boolean default false;
      alter table media_assets add column bucket text,add column storage_path text,add column external_url text,add column status text default 'approved';
      alter table beta_synthetic_profiles add column display_name text default 'AI member';
      alter table beta_synthetic_activities add column payload jsonb default '{}';
      create table blocks(a uuid,b uuid);
      create function has_block_between(a_id uuid,b_id uuid) returns boolean language sql stable security definer as $$
        select exists(select 1 from blocks where (a=a_id and b=b_id) or (a=b_id and b=a_id)) $$;
      create function can_view_public_profile(target uuid,viewer uuid) returns boolean language sql stable security definer as $$
        select exists(select 1 from profiles where user_id=target and active and public_visible) and not has_block_between(target,viewer) $$;
      create table events(id uuid primary key,organizer_id uuid,title text,cover_media_asset_id uuid,cover_image_url text,status text,deleted_at timestamptz,visibility text default 'public');
      create table posts(id uuid primary key,author_id uuid,body text,status text,visibility text,deleted_at timestamptz);
      create table post_media(id uuid primary key,post_id uuid,media_asset_id uuid,media_url text,sort_order int,deleted_at timestamptz);
      create table service_providers(id uuid primary key,owner_id uuid,display_name text,business_name text,profile_media_asset_id uuid,cover_media_asset_id uuid,status text,deleted_at timestamptz);
      create table service_listings(id uuid,provider_id uuid,status text);
      create table profile_photos(id uuid primary key,user_id uuid,external_url text,storage_path text,status text,deleted_at timestamptz,media_asset_id uuid,is_primary boolean,sort_order int);
      create table profile_photo_privacy_settings(user_id uuid primary key,visibility_mode text not null default 'visible');
      create table profile_verifications(id uuid,user_id uuid,deleted_at timestamptz);
      create table post_comments(id uuid,post_id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table beta_synthetic_post_comments(id uuid,post_activity_id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table stories(id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table questions(id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table answers(id uuid,question_id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table beta_synthetic_question_answers(id uuid,question_activity_id uuid,author_id uuid,status text,deleted_at timestamptz);
      create table services(id uuid,provider_id uuid,status text,deleted_at timestamptz);
      create table service_reviews(id uuid,service_id uuid,reviewer_id uuid,status text,deleted_at timestamptz);
      create table beta_synthetic_service_reviews(id uuid,service_activity_id uuid,reviewer_id uuid,status text,deleted_at timestamptz);
      create table conversations(id uuid primary key,deleted_at timestamptz);
      create table conversation_members(conversation_id uuid,user_id uuid);
      create type message_kind as enum('text','image','voice','gif');
      create table messages(id uuid primary key default gen_random_uuid(),conversation_id uuid,sender_id uuid,body text,
        message_type message_kind,media_asset_id uuid,media_uri text,shared_entity_type text,shared_entity_id uuid,
        shared_entity_title text,shared_entity_image text,shared_entity_meta jsonb,created_at timestamptz default now(),read_at timestamptz,deleted_at timestamptz);
      create table message_attachments(id uuid primary key default gen_random_uuid(),message_id uuid,media_asset_id uuid,
        storage_path text,media_url text,media_type text,deleted_at timestamptz);
      create function profile_meets_minimum_completion(target uuid) returns boolean language sql stable as $$ select is_real_active_profile(target) $$;
      create function create_dating_conversation(target uuid) returns uuid language sql stable security definer as $$
        select cm.conversation_id from conversation_members cm where cm.user_id=target
          and exists(select 1 from conversation_members mine where mine.conversation_id=cm.conversation_id and mine.user_id=auth.uid()) limit 1 $$;
      insert into profiles(user_id) values('${ids.profile}'),('${actor}');
      insert into events values('${ids.event}','${actor}','Canonical event',null,'https://trusted.invalid/event.png','approved',null,'public');
      insert into posts values('${ids.post}','${actor}','Canonical post','approved','public',null);
      insert into service_providers values('${ids.service}','${actor}','Provider','Canonical service',null,null,'approved',null);
      insert into service_listings values('${uid(151)}','${ids.service}','active');
      insert into services values('${uid(152)}','${ids.service}','approved',null);
      insert into conversations values('${conversation}',null);
      insert into conversation_members values('${conversation}','${owner}'),('${conversation}','${recipient}');
    `);
    const boundary='supabase/migrations/202606270008_message_request_boundary.sql';
    for (const name of ['is_conversation_member','can_access_conversation','can_send_message_to_conversation']) await db.exec(definition(boundary,name));
    await db.exec(definition('supabase/migrations/202607300001_service_visibility_and_synthetic_readiness_fix.sql','is_public_service_provider'));
    await db.exec(definition('supabase/migrations/202608290005_real_interactions_on_disclosed_ai_content.sql','is_visible_moderation_target'));
    await db.exec(fs.readFileSync('supabase/migrations/202608020009_message_send_idempotency.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/202607100022_message_shared_entity_visibility_guard.sql','utf8'));
    await db.exec(fs.readFileSync('supabase/migrations/202609290002_synthetic_message_shared_entities.sql','utf8'));
    await db.exec(definition('supabase/migrations/202609280002_private_attachment_reference_guards.sql','guard_message_media_reference'));
    await db.exec(`create trigger messages_private_media_reference_guard before insert or update of sender_id,media_asset_id,media_uri,deleted_at
      on messages for each row execute function guard_message_media_reference();
      alter table messages enable row level security;
      grant select,insert,update on messages to authenticated,anon;
      create policy messages_select_member on messages for select using(deleted_at is null and can_access_conversation(conversation_id,auth.uid()));
      create policy messages_insert_member on messages for insert with check(sender_id=auth.uid() and can_send_message_to_conversation(conversation_id,sender_id));`);
    for(const type of ['event','post']) await test(`baseline: actual old guard accepts private ${type} and arbitrary preview URL`,async()=>{
      const table=type==='event'?'events':'posts'; await db.exec(`update ${table} set visibility='private'`);
      try { const row=await send({shared_entity_type_value:type,shared_entity_id_value:ids[type],shared_entity_image_value:'https://untrusted.invalid/track'});
        assert.equal(row.shared_entity_image,'https://untrusted.invalid/track'); assert.deepEqual(await resolve([{type,id:ids[type]}]),[]); }
      finally { await db.exec(`update ${table} set visibility='public'`); }
    });
    await test('baseline: service-item ID accepted although card reader expects provider ID',async()=>{
      assert.equal((await send({shared_entity_type_value:'service',shared_entity_id_value:uid(152)})).shared_entity_id,uid(152));
      assert.deepEqual(await resolve([{type:'service',id:uid(152)}]),[]);
    });
    await test('baseline: old trigger allows an image-only privileged update',async()=>{
      const row=await send({shared_entity_type_value:'event',shared_entity_id_value:ids.event});
      await db.query('update messages set shared_entity_image=$1 where id=$2',['https://untrusted.invalid/replaced',row.id]);
      assert.equal((await db.query('select shared_entity_image from messages where id=$1',[row.id])).rows[0].shared_entity_image,'https://untrusted.invalid/replaced');
    });
    const snapshot=(await db.query('select * from messages order by id')).rows;
    const plain={message_client_id:uid(190)}, plainReceipt=await send(plain);
    await db.exec(fs.readFileSync(migration,'utf8'));
    await test('candidate does not rewrite historical share rows',async()=>assert.deepEqual((await db.query('select * from messages where id<>$1 order by id',[plainReceipt.id])).rows,snapshot));
    await test('existing plain-text retry remains exact',async()=>assert.deepEqual(await send(plain),plainReceipt));
    for(const type of ['event','post','service']) await db.query(`insert into beta_synthetic_activities(id,actor_profile_id,status,visible_to_users,activity_type,payload)
      values($1,$2,'available',true,$3,$4)`,[uid(110+['event','post','service'].indexOf(type)),peer,type,JSON.stringify({title:'AI event',content:'AI post',businessName:'AI service'})]);
    if (translationCandidate) {
      const ref = { type: 'post', id: uid(111) }, candidate = fs.readFileSync('supabase/candidates/b01-member-translation/sharedPostPreview.sql', 'utf8');
      await test('B01 reproduces legacy shared AI caption mismatch before the candidate', async () => {
        await db.query('update beta_synthetic_activities set payload=$1 where id=$2', [JSON.stringify({ caption: 'Canonical AI caption', content: 'Old content' }), ref.id]);
        assert.equal((await resolve([ref]))[0].title, 'AI test: Old content');
      });
      const before = (await db.query('select * from messages order by id')).rows;
      await db.exec(candidate);
      await test('B01 candidate prefers the real caption without rewriting messages or grants', async () => {
        assert.equal((await resolve([ref]))[0].title, 'AI test: Canonical AI caption');
        assert.deepEqual((await db.query('select * from messages order by id')).rows, before);
        await assert.rejects(asUser(owner, 'select resolve_beta_message_share($1,$2)', ['post', ref.id]), /permission denied/);
        await assert.rejects(asUser(owner, 'select beta_message_shared_entities($1)', [JSON.stringify([ref])], 'anon'), /permission denied/);
      });
      await test('B01 synthetic caption uses PostgreSQL 300-code-point preview including emoji and Sorani', async () => {
        const text = '  \u0626\u06ce\u0645\u06d5 ' + '\ud83c\udf3b'.repeat(320);
        await db.query('update beta_synthetic_activities set payload=$1 where id=$2', [JSON.stringify({ caption: text }), ref.id]);
        assert.equal((await resolve([ref]))[0].title, Array.from('AI test: ' + text).slice(0, 300).join(''));
      });
      await test('B01 legacy content remains available but is not mislabeled as the canonical caption', async () => {
        await db.query('update beta_synthetic_activities set payload=$1 where id=$2', [JSON.stringify({ content: 'AI post' }), ref.id]);
        assert.equal((await resolve([ref]))[0].title, 'AI test: AI post');
        await db.exec(candidate); assert.equal((await resolve([ref]))[0].title, 'AI test: AI post');
      });
    }
    const refs=[...Object.entries(ids).map(([type,id])=>({type,id})),...['event','post','service'].map((type,i)=>({type,id:uid(110+i)})),{type:'profile',id:peer}];
    for(const ref of refs) await test(`ordinary RPC permits ${ref.type}/${ref.id} with exact retry`,async()=>{
      const patch={message_client_id:uid(attempt++),shared_entity_type_value:ref.type,shared_entity_id_value:ref.id,shared_entity_title_value:'Snapshot'};
      const row=await send(patch); assert.deepEqual(await send(patch),row);
      const [card]=await resolve([ref]); assert.equal(card.id,ref.id); assert.notEqual(card.title,'Snapshot');
      await assert.rejects(send({...patch,shared_entity_title_value:'Different'}),/different content/);
    });
    const invalid=[{shared_entity_type_value:'event',shared_entity_id_value:uid(999)},
      {shared_entity_type_value:'event',shared_entity_id_value:ids.post},{shared_entity_type_value:'event'},
      {shared_entity_id_value:ids.event},{shared_entity_type_value:'story',shared_entity_id_value:ids.event},
      {shared_entity_type_value:'service',shared_entity_id_value:uid(152)},
      {shared_entity_image_value:'https://untrusted.invalid/track'},{shared_entity_title_value:'Orphan'},
      {shared_entity_meta_value:{url:'https://untrusted.invalid/track'}},{shared_entity_meta_value:[]},
      {shared_entity_type_value:'event',shared_entity_id_value:ids.event,shared_entity_image_value:'https://trusted.invalid/event.png'},
      {shared_entity_type_value:'event',shared_entity_id_value:ids.event,shared_entity_title_value:'x'.repeat(301)}];
    for(const [i,patch] of invalid.entries()) await test(`candidate rejects invalid ordinary share payload ${i}`,async()=>assert.rejects(send(patch),/Shared content is not available/));
    for(const [label,ref,change,restore] of [
      ['private event',refs[0],"update events set visibility='private'","update events set visibility='public'"],
      ['private post',refs[1],"update posts set visibility='private'","update posts set visibility='public'"],
      ['hidden event',refs[0],"update events set status='hidden'","update events set status='approved'"],
      ['deleted event',refs[0],'update events set deleted_at=now()','update events set deleted_at=null'],
      ['inactive author',refs[1],`update profiles set active=false where user_id='${actor}'`,`update profiles set active=true where user_id='${actor}'`],
      ['blocked author',refs[0],`insert into blocks values('${actor}','${owner}')`,'delete from blocks'],
      ['expired service listing',refs[2],"update service_listings set status='expired'","update service_listings set status='active'"],
      ['hidden profile',refs[3],`update profiles set public_visible=false where user_id='${ids.profile}'`,`update profiles set public_visible=true where user_id='${ids.profile}'`],
      ['hidden AI activity',refs[4],'update beta_synthetic_activities set visible_to_users=false','update beta_synthetic_activities set visible_to_users=true'],
      ['blocked AI actor',refs[4],`insert into beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values('${peer}','${owner}','block')`,'delete from beta_synthetic_profile_interactions'],
    ]) await test(`${label} rejects new/retry shares and removes reader preview`,async()=>{
      const patch={message_client_id:uid(attempt++),shared_entity_type_value:ref.type,shared_entity_id_value:ref.id};
      const row=await send(patch); await db.exec(change);
      try { await assert.rejects(send(patch),/Shared content is not available/);
        await assert.rejects(send({...patch,message_client_id:uid(attempt++)}),/Shared content is not available/);
        assert.deepEqual(await resolve([ref]),[]);
        await db.query('update messages set deleted_at=now() where id=$1',[row.id]);
        assert.ok((await db.query('select deleted_at from messages where id=$1',[row.id])).rows[0].deleted_at);
      } finally { await db.exec(restore); }
    });
    await test('recipient-specific author block suppresses only that reader preview',async()=>{
      await db.exec(`insert into blocks values('${recipient}','${actor}')`);
      try { assert.equal((await resolve([refs[0]],owner)).length,1);assert.deepEqual(await resolve([refs[0]],recipient),[]); }
      finally { await db.exec('delete from blocks'); }
    });
    for(const patch of ["shared_entity_title='Replaced'","shared_entity_image='https://untrusted.invalid/track'",
      `shared_entity_id='${ids.post}'`,"shared_entity_type='post'","shared_entity_meta='{\"url\":\"bad\"}'::jsonb"]) {
      await test(`all share fields immutable on privileged update: ${patch.split('=')[0]}`,async()=>{
        const row=await send({shared_entity_type_value:'event',shared_entity_id_value:ids.event});
        await assert.rejects(db.query(`update messages set ${patch} where id=$1`,[row.id]),/Shared content is not available/);
      });
    }
    await test('direct authenticated inserts cannot bypass preview URL guard, even soft-deleted',async()=>{
      for(const deleted of [null,new Date().toISOString()]) await assert.rejects(asUser(owner,`insert into messages(conversation_id,sender_id,body,message_type,shared_entity_type,shared_entity_id,shared_entity_image,deleted_at)
        values($1,$2,'Direct','text','event',$3,'https://untrusted.invalid/track',$4)`,[conversation,owner,ids.event,deleted]),/Shared content is not available/);
    });
    await test('direct valid insert retains table membership boundary',async()=>{
      const sql=`insert into messages(conversation_id,sender_id,body,message_type,shared_entity_type,shared_entity_id)
        values($1,$2,'Direct','text','event',$3)`;
      await asUser(owner,sql,[conversation,owner,ids.event]);
      await assert.rejects(asUser(actor,sql,[conversation,actor,ids.event]),/row-level security/);
      await assert.rejects(asUser(owner,sql,[conversation,actor,ids.event]),/Shared content is not available/);
    });
    await test('ordinary member updates affect no rows under RLS',async()=>{
      const before=(await db.query('select id,shared_entity_title from messages order by id')).rows;
      assert.deepEqual((await asUser(owner,"update messages set shared_entity_title='Changed' returning id")).rows,[]);
      assert.deepEqual((await db.query('select id,shared_entity_title from messages order by id')).rows,before);
    });
    await test('blocked conversation still rejects ordinary sends',async()=>{
      await db.exec(`insert into blocks values('${owner}','${recipient}')`);
      try {await assert.rejects(send({shared_entity_type_value:'event',shared_entity_id_value:ids.event}),/Conversation is not available/);}
      finally {await db.exec('delete from blocks');}
    });
    await test('anonymous and missing identity cannot send',async()=>{
      await assert.rejects(send({},owner,'anon'),/permission denied/);
      await assert.rejects(send({},null),/Authentication is required/);
    });
    const asset=uid(160);
    await db.query("insert into media_assets(id,owner_id,bucket,storage_path,status) values($1,$2,'message-media',$3,'approved')",[asset,owner,`${owner}/image.png`]);
    await test('ordinary share preserves owned attachment and exact retry',async()=>{
      const patch={message_client_id:uid(attempt++),shared_entity_type_value:'event',shared_entity_id_value:ids.event,
        message_kind_value:'image',message_media_asset_id:asset,attachment_storage_path:`${owner}/image.png`};
      const row=await send(patch);assert.deepEqual(await send(patch),row);
      assert.equal((await db.query('select count(*)::int as n from message_attachments where message_id=$1',[row.id])).rows[0].n,1);
      await assert.rejects(send({...patch,message_client_id:uid(attempt++),message_media_uri:'https://untrusted.invalid/media'}),/owned media asset/);
    });
    await test('repeatable migration preserves existing plain receipt',async()=>{
      await db.exec(fs.readFileSync(migration,'utf8'));assert.deepEqual(await send(plain),plainReceipt);
    });
  } finally {await f.close();}
}

const entity=uid(100);
const message={id:'message',conversation_id:'conversation',sender_id:'peer',body:'See this',created_at:'2026-09-29T00:00:00Z',message_type:'text',
  shared_entity_type:'event',shared_entity_id:entity,shared_entity_title:'Stored old title',shared_entity_image:'https://untrusted.invalid/track'};
const preview={type:'event',id:entity,routeId:entity,title:'Canonical event',image:'https://trusted.invalid/event.png',isSynthetic:false,mediaAssetId:null,profilePath:null};
function history({rows=[message],previews=[preview],...options}={}) {
  return historyFixture({transform:(name,data)=>name==='messages'?rows:data,rpcResponse:()=>({data:previews,error:null}),...options});
}
async function client() {
  for (const recipientIsSynthetic of [false,true]) await test(`Restricted post send ${recipientIsSynthetic?'AI':'real'} persists neutral reference even with an old private draft title`,async()=>{
    const f=transport({shareResponse:[{...preview,type:'post',postVisibility:'followers',title:'Secret server caption'}]});
    const row=await f.send({recipientId:'peer',recipientIsSynthetic,text:'I wanted to share this post.',sharedPostId:entity,
      sharedPostName:'Secret draft caption',sharedPostImage:'https://untrusted.invalid/private'},'owner');
    assert.equal(f.state.lastArgs.shared_entity_title_value,'Post');assert.equal(f.state.lastArgs.shared_entity_image_value,null);
    assert.equal(row.sharedPostName,'Post');assert.equal(row.sharedPostImage,undefined);assert.equal(row.sharedPostRestricted,true);
  });
  await test('Denied restricted share keeps only its neutral ID for the guarded unavailable card',async()=>{
    const f=history({rows:[{...message,shared_entity_type:'post',shared_entity_title:'Post'}],previews:[]});
    const [row]=await f.run();assert.equal(row.sharedPostId,entity);assert.equal(row.sharedPostRestricted,true);
    assert.equal(row.sharedPostName,undefined);assert.equal(row.sharedPostImage,undefined);
  });
  for (const synthetic of [false, true]) await test(`300 Unicode code points survive the share reader (${synthetic ? 'AI' : 'real'})`, async () => {
    const title = 'AI test: ' + '\ud83c\udf3b'.repeat(291), routeId = synthetic ? 'ai:' + entity : entity;
    const f = history({ rows: [{ ...message, shared_entity_type: 'post' }], previews: [{ ...preview, type: 'post', routeId, isSynthetic: synthetic, title }] });
    assert.equal((await f.run())[0].sharedPostName, title);
    const bad = history({ rows: [{ ...message, shared_entity_type: 'post' }], previews: [{ ...preview, type: 'post', routeId, isSynthetic: synthetic, title: title + 'x' }] });
    await assert.rejects(bad.run(), /Could not load messages/);
  });
  for(const conversation of [false,true]) for(const type of ['event','post','service','profile']) for(const synthetic of [false,true]) {
    await test(`${conversation?'report':'history'} resolves ${synthetic?'AI':'real'} ${type} without trusting stored previews`,async()=>{
      const routeId=synthetic && type!=='profile'?`ai:${entity}`:entity;
      const f=history({conversation,rows:[{...message,shared_entity_type:type}],previews:[{...preview,type,isSynthetic:synthetic,routeId}]});
      const [row]=await f.run(), key=type[0].toUpperCase()+type.slice(1);
      assert.equal(row[`shared${key}Id`],routeId);assert.equal(row[`shared${key}Name`],preview.title);assert.equal(row[`shared${key}Image`],preview.image);
    });
  }
  for(const conversation of [false,true]) await test(`unavailable target preserves text without stale link/image (${conversation})`,async()=>{
    const [row]=await history({conversation,previews:[]}).run();assert.equal(row.text,'See this');
    assert.equal(row.sharedEventId,undefined);assert.equal(row.sharedEventName,undefined);assert.equal(row.sharedEventImage,undefined);
  });
  await test('exact ordinary report lookup resolves current preview',async()=>{
    const f=history(); const [row]=await f.fetchLiveConversationMessages('conversation','owner','message');
    assert.equal(row.sharedEventImage,preview.image);
    assert.ok(f.state.calls.find(c=>c.name==='messages').details.filters.some(v=>v[0]==='eq' && v[1]==='id' && v[2]==='message'));
  });
  await test('ordinary history deduplicates shared targets on captured token',async()=>{
    const f=history({rows:[message,{...message,id:'second'}]});await f.run();
    const calls=f.state.calls.filter(c=>c.details?.name==='beta_message_shared_entities');assert.equal(calls.length,1);
    assert.equal(calls[0].details.token,'token-owner');assert.equal(calls[0].details.args.entities.length,1);
  });
  for(const id of ['ai:'+entity,'bad-id']) await test(`invalid stored ID is not queried or rendered: ${id}`,async()=>{
    const f=history({rows:[{...message,shared_entity_id:id}]});const [row]=await f.run();assert.equal(row.sharedEventId,undefined);
    assert.ok(!f.state.calls.some(c=>c.details?.name==='beta_message_shared_entities'));
  });
  for(const phase of ['rpc','sign']) for(const next of ['other',null,'same','screen']) await test(`${phase} account/screen departure rejects late ordinary preview: ${next}`,async()=>{
    let current=true;
    const f=history({previews:phase==='sign'?[{...preview,type:'profile',profilePath:`${entity}/public.png`,image:null}]:[preview],
      rows:[{...message,shared_entity_type:phase==='sign'?'profile':'event'}],isCurrent:()=>current,
      step:(name,state,change)=>{if(name!==phase)return;if(next==='screen')current=false;else if(next==='same'){change('other');change('owner');}else change(next);}});
    await assert.rejects(f.run(),/Not signed in/);assert.equal(f.state.listeners.size,0);
  });
  for(const previews of [null,{},[preview,preview],[{...preview,id:uid(999)}],[{...preview,routeId:'bad'}]]) await test('malformed ordinary preview response fails closed',async()=>{
    await assert.rejects(history({previews}).run(),/Could not load messages/);
  });
  await test('missing preview reader does not fall back to stored data',async()=>{
    await assert.rejects(history({rpcResponse:()=>({data:null,error:Error('Reader unavailable')})}).run(),/Reader unavailable/);
  });
  for(const type of ['event','post','service','profile']) for(const synthetic of [false,true]) await test(`ordinary send keeps ${synthetic?'AI':'real'} ${type} share with raw URL removed`,async()=>{
    const key=type[0].toUpperCase()+type.slice(1), routeId=synthetic && type!=='profile'?`ai:${entity}`:entity;
    const f=transport({shareResponse:[{...preview,type,routeId,isSynthetic:synthetic}]});
    const row=await f.send({recipientId:'peer',text:'Share',[`shared${key}Id`]:routeId,[`shared${key}Name`]:'Snapshot',[`shared${key}Image`]:'https://untrusted.invalid/track'},'owner');
    assert.equal(f.state.lastArgs.shared_entity_image_value,null);assert.equal(f.state.lastArgs.shared_entity_id_value,entity);
    assert.equal(row[`shared${key}Id`],routeId);assert.equal(row[`shared${key}Name`],preview.title);assert.equal(row[`shared${key}Image`],preview.image);
  });
  for(const patch of [{sharedEventId:'bad-id'},{sharedEventId:''},{sharedProfileId:'ai:'+entity},
    {sharedEventId:entity,sharedPostId:entity},{sharedEventId:'ai:'+entity}]) await test(`invalid or misleading share is never silently dropped: ${JSON.stringify(patch)}`,async()=>{
    const f=transport({shareResponse:[preview]});await assert.rejects(f.send({recipientId:'peer',text:'Share',...patch},'owner'),/Could not send message/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_message_idempotent'));
  });
  await test('unavailable target stops ordinary dispatch',async()=>{
    const f=transport();await assert.rejects(f.send({recipientId:'peer',text:'Share',sharedEventId:entity},'owner'),/Could not send message/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_message_idempotent'));
  });
  for(const next of ['other',null,'same','screen','dispatch']) await test(`ordinary share preflight departure prevents dispatch: ${next}`,async()=>{
    let dispatch=true;
    const f=transport({shareResponse:[preview],step:(name,state,change)=>{
      if(name!=='rpc' || state.calls.at(-1)?.data?.name!=='beta_message_shared_entities')return;
      if(next==='screen')state.screen=false;else if(next==='dispatch')dispatch=false;else if(next==='same'){change('other');change('owner');}else change(next);
    }});
    await assert.rejects(f.send({recipientId:'peer',text:'Share',sharedEventId:entity},'owner',()=>f.state.screen,()=>dispatch),/Not signed in/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_message_idempotent'));
  });
  await test('forged saved image acknowledgement cannot be rendered',async()=>{
    const f=transport({shareResponse:[preview],rpcResponse:data=>({data:{...data,shared_entity_image:'https://untrusted.invalid/track'},error:null})});
    await assert.rejects(f.send({recipientId:'peer',text:'Share',sharedEventId:entity},'owner'),/Could not read the saved message/);
  });
  await test('text-only ordinary messages make no share lookup',async()=>{
    const f=transport();await f.send({recipientId:'peer',text:'Hello'},'owner');
    assert.ok(!f.state.calls.some(c=>c.data?.name==='beta_message_shared_entities'));
  });
}
async function main() {
  await database();await client();
  const report={checks:results.length,passed:results.filter(r=>r.status==='PASS').length,results,
    scope:'Local PGlite actual ordinary send/visibility/guard SQL and extracted app functions. Fixture schema, profile/completion and conversation creation dependencies. No staging, real HTTP, native UI or concurrency proof.'};
  if(process.argv.includes('--write-evidence')) {
    const dir='docs/verification/a06-ordinary-sharing-2026-09-29';
    fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(`${dir}/local-results.json`,JSON.stringify(report,null,2)+'\n');
  }
  console.log(JSON.stringify(report,null,2));
  if(results.some(r=>r.status==='FAIL'))process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
