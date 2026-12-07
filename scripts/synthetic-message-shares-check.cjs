const assert = require('node:assert/strict');
const fs = require('node:fs');
const { fixture, uid, owner, peer } = require('./synthetic-message-send-check.cjs');
const { fixture: historyFixture } = require('./message-history-account-check.cjs');
const { transport } = require('./chat-image-account-safety-check.cjs');
const migration = 'supabase/migrations/202609290002_synthetic_message_shared_entities.sql';
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function definition(text, name) {
  const start = text.indexOf(`create or replace function public.${name}(`);
  assert.ok(start >= 0, name);
  return text.slice(start, text.indexOf('$$;', start) + 3);
}
async function database() {
  const f = await fixture(), { db, call } = f;
  const event=uid(100), post=uid(101), service=uid(102), profile=uid(103), actor=uid(104), photo=uid(105), asset=uid(106), profileAsset=uid(107);
  let attempt=200;
  const send = (patch={}, name='send_beta_synthetic_profile_message_v2') => call({ body_value:'Shared content',client_message_id_value:uid(attempt++),...patch },owner,'authenticated',name);
  async function resolve(refs,user=owner,role='authenticated') {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user || '']);
    await db.exec(`set role ${role}`);
    try { return (await db.query('select beta_message_shared_entities($1::jsonb) as result',[JSON.stringify(refs)])).rows[0].result; }
    finally { await db.exec('reset role'); }
  }
  try {
    await db.exec(`alter table media_assets add column bucket text,add column storage_path text,add column external_url text,add column status text default 'approved';
      alter table profiles add column display_name text default 'Real member',add column public_visible boolean default true;
      alter table beta_synthetic_profiles add column display_name text default 'Synthetic member';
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
      create table service_listings(provider_id uuid,status text);
      create table profile_photos(id uuid primary key,user_id uuid,external_url text,storage_path text,status text,deleted_at timestamptz,media_asset_id uuid,is_primary boolean,sort_order int);
      create table profile_photo_privacy_settings(user_id uuid primary key,visibility_mode text not null default 'visible');
      insert into profiles(user_id) values('${profile}'),('${actor}');
      insert into events values('${event}','${actor}','Canonical event',null,'https://trusted.invalid/event.png','approved',null,'public');
      insert into posts values('${post}','${actor}','Canonical post','approved','public',null);
      insert into service_providers values('${service}','${actor}','Provider','Canonical service',null,null,'approved',null);
      insert into service_listings values('${service}','active');
      insert into profile_photos values('${photo}','${profile}',null,'${profile}/public.png','approved',null,'${profileAsset}',true,0);
      insert into profile_photo_privacy_settings(user_id) values('${profile}');
      insert into media_assets(id,owner_id,bucket,storage_path,status) values('${asset}','${actor}','event-media','${actor}/event.png','approved');
      insert into media_assets(id,owner_id,bucket,storage_path,status) values('${profileAsset}','${profile}','profile-photos','${profile}/public.png','approved');
    `);
    await db.exec(definition(fs.readFileSync('supabase/migrations/202607300001_service_visibility_and_synthetic_readiness_fix.sql','utf8'),'is_public_service_provider'));
    await db.exec(fs.readFileSync('supabase/migrations/202609290001_synthetic_message_private_media.sql','utf8'));
    await test('baseline reproduces nonexistent reference and arbitrary preview acceptance',async()=>{
      const row=await send({shared_entity_type_value:'event',shared_entity_id_value:uid(999),shared_entity_image_value:'https://untrusted.invalid/pixel'});
      assert.equal(row.sharedEntityId,uid(999)); assert.equal(row.sharedEntityImage,'https://untrusted.invalid/pixel');
    });
    const textBefore=await send({client_message_id_value:uid(190)});
    await db.exec(fs.readFileSync(migration,'utf8'));
    await test('text-only saved receipt is unchanged after candidate migration',async()=>assert.deepEqual(await send({client_message_id_value:uid(190)}),textBefore));
    const privateAsset=uid(108);
    await db.query("insert into media_assets(id,owner_id,bucket,storage_path,status) values($1,$2,'message-media',$3,'pending')",[privateAsset,owner,`${owner}/message.png`]);
    for(const status of ['pending','approved']) for(const messageType of ['image','voice']) await test(`candidate retains owned ${status} ${messageType} media receipts`,async()=>{
      await db.query('update media_assets set status=$1 where id=$2',[status,privateAsset]);
      const args={media_asset_id_value:privateAsset,message_type_value:messageType,client_message_id_value:uid(attempt++)};
      const row=await send(args); assert.deepEqual(await send(args),row); assert.equal(row.mediaAssetId,privateAsset);
    });
    for(const [label,change,restore] of [
      ['foreign owner',`owner_id='${actor}'`,`owner_id='${owner}'`],
      ['wrong bucket',"bucket='event-media'","bucket='message-media'"],
      ['hidden status',"status='hidden'","status='approved'"],
      ['deleted asset','deleted_at=now()','deleted_at=null'],
      ['external URL',"external_url='https://untrusted.invalid/image'",'external_url=null'],
      ['traversal path',`storage_path='${owner}/../private.png'`,`storage_path='${owner}/message.png'`],
    ]) await test(`candidate preserves private media rejection: ${label}`,async()=>{
      await db.exec(`update media_assets set ${change} where id='${privateAsset}'`);
      try {await assert.rejects(send({media_asset_id_value:privateAsset,message_type_value:'image'}),/Message media is not available/);}
      finally {await db.exec(`update media_assets set ${restore} where id='${privateAsset}'`);}
    });
    await test('candidate still rejects raw message attachment URLs',async()=>{
      await assert.rejects(send({media_uri_value:'https://untrusted.invalid/image',message_type_value:'image'}),/Message media is not available/);
    });
    for(const kind of ['post','event','service']) await db.query(`insert into beta_synthetic_activities(id,actor_profile_id,status,visible_to_users,activity_type,payload)
      values($1,$2,'available',true,$3,$4)`,[uid(110+['post','event','service'].indexOf(kind)),peer,kind,JSON.stringify({title:'AI event',content:'AI post',businessName:'AI service',cover:'https://trusted.invalid/ai.png',mediaUrl:'https://trusted.invalid/ai.png',profileImage:'https://trusted.invalid/ai.png'})]);
    const refs=[{type:'event',id:event},{type:'post',id:post},{type:'service',id:service},{type:'profile',id:profile},
      ...['post','event','service'].map((type,i)=>({type,id:uid(110+i)})),{type:'profile',id:peer}];
    for(const ref of refs) await test(`valid ${ref.type}/${ref.id} keeps exact retry and legacy receipt`,async()=>{
      const args={shared_entity_type_value:ref.type,shared_entity_id_value:ref.id,shared_entity_title_value:'Local snapshot',client_message_id_value:uid(attempt++)};
      const row=await send(args); assert.deepEqual(await send(args),row);
      assert.deepEqual(await send(args,'send_beta_synthetic_profile_message'),row);
      const [preview]=await resolve([ref]); assert.equal(preview.id,ref.id); assert.notEqual(preview.title,'Local snapshot');
      assert.equal(preview.routeId,preview.isSynthetic && ref.type!=='profile' ? `ai:${ref.id}` : ref.id);
    });
    const invalid=[{shared_entity_type_value:'event',shared_entity_id_value:uid(999)},
      {shared_entity_type_value:'event',shared_entity_id_value:post},{shared_entity_type_value:'event'},
      {shared_entity_id_value:event},{shared_entity_type_value:'story',shared_entity_id_value:event},
      {shared_entity_title_value:'Orphan'},{shared_entity_image_value:'https://untrusted.invalid/pixel'},
      {shared_entity_type_value:'event',shared_entity_id_value:event,shared_entity_image_value:'https://trusted.invalid/event.png'},
      {shared_entity_type_value:'event',shared_entity_id_value:event,shared_entity_title_value:'x'.repeat(301)},
      {shared_entity_meta_value:'x'.repeat(501)}];
    for(const [i,args] of invalid.entries()) for(const name of ['send_beta_synthetic_profile_message','send_beta_synthetic_profile_message_v2']) {
      await test(`${name} rejects invalid shared payload ${i}`,async()=>assert.rejects(send(args,name),/Shared content is not available/));
    }
    for(const [label,ref,change,restore] of [
      ['nonpublic post',refs[1],`update posts set visibility='private'`,`update posts set visibility='public'`],
      ['nonpublic event',refs[0],`update events set visibility='private'`,`update events set visibility='public'`],
      ['hidden event',refs[0],`update events set status='hidden'`,`update events set status='approved'`],
      ['deleted event',refs[0],`update events set deleted_at=now()`,`update events set deleted_at=null`],
      ['inactive actor',refs[0],`update profiles set active=false where user_id='${actor}'`,`update profiles set active=true where user_id='${actor}'`],
      ['blocked actor',refs[0],`insert into blocks values('${actor}','${owner}')`,'delete from blocks'],
      ['unlisted service',refs[2],`update service_listings set status='expired'`,`update service_listings set status='active'`],
      ['private profile',refs[3],`update profiles set public_visible=false where user_id='${profile}'`,`update profiles set public_visible=true where user_id='${profile}'`],
      ['hidden synthetic activity',refs[4],`update beta_synthetic_activities set visible_to_users=false`,`update beta_synthetic_activities set visible_to_users=true`],
      ['disabled activity surface',refs[5],`update beta_synthetic_activity_settings set enabled=false`,`update beta_synthetic_activity_settings set enabled=true`],
      ['blocked AI actor',refs[5],`insert into beta_synthetic_profile_interactions(profile_id,user_id,interaction_type) values('${peer}','${owner}','block')`,'delete from beta_synthetic_profile_interactions'],
    ]) await test(`${label} denies new/retry sharing and omits current preview`,async()=>{
      const args={shared_entity_type_value:ref.type,shared_entity_id_value:ref.id,client_message_id_value:uid(attempt++)};
      const row=await send(args); await db.exec(change);
      try { assert.deepEqual(await resolve([ref]),[]); await assert.rejects(send(args),/not available|Unblock/);
        await assert.rejects(send({...args,client_message_id_value:uid(attempt++)}),/not available|Unblock/); }
      finally { await db.exec(restore); }
      assert.deepEqual(await send(args),row);
    });
    for(const mode of ['blur_until_match','blur_until_approved']) await test(`${mode} profile photo never enters a shared card`,async()=>{
      await db.query('update profile_photo_privacy_settings set visibility_mode=$1',[mode]);
      const [row]=await resolve([refs[3]]); assert.equal(row.profilePath,null); assert.equal(row.image,null);
      await db.exec("update profile_photo_privacy_settings set visibility_mode='visible'");
    });
    for(const [label,change,restore] of [
      ['hidden profile asset',`update media_assets set status='hidden' where id='${profileAsset}'`,`update media_assets set status='approved' where id='${profileAsset}'`],
      ['deleted profile asset',`update media_assets set deleted_at=now() where id='${profileAsset}'`,`update media_assets set deleted_at=null where id='${profileAsset}'`],
      ['mismatched profile asset',`update media_assets set owner_id='${actor}' where id='${profileAsset}'`,`update media_assets set owner_id='${profile}' where id='${profileAsset}'`],
    ]) await test(`${label} cannot supply a shared profile image`,async()=>{
      await db.exec(change);
      try {const [row]=await resolve([refs[3]]);assert.equal(row.profilePath,null);assert.equal(row.image,null);}
      finally {await db.exec(restore);}
    });
    await test('unavailable attached asset never falls back to legacy URL',async()=>{
      await db.query('update events set cover_media_asset_id=$1',[asset]);
      assert.equal((await resolve([refs[0]]))[0].mediaAssetId,asset);
      await db.exec("update media_assets set status='hidden'");
      const [row]=await resolve([refs[0]]); assert.equal(row.mediaAssetId,null); assert.equal(row.image,null);
    });
    for(const bad of [null,{},Array(201).fill(refs[0]),[{type:'story',id:event}],[{type:'event',id:'ai:'+event}],[{type:'event'}]]) {
      await test('bounded reader rejects invalid inputs',async()=>assert.rejects(resolve(bad),/Invalid shared content/));
    }
    await test('ordinary callers cannot invoke private resolver directly',async()=>{
      await db.exec('set role authenticated');
      try { await assert.rejects(db.query('select resolve_beta_message_share($1,$2)',['event',event]),/permission denied/); }
      finally { await db.exec('reset role'); }
    });
    await test('anonymous reader cannot acquire previews',async()=>assert.rejects(resolve(refs,null,'anon'),/permission denied/));
    await test('no auth and inactive users cannot use reader',async()=>{
      await assert.rejects(resolve(refs,null),/Authentication required/);
      await db.query('update profiles set active=false where user_id=$1',[owner]);
      try { await assert.rejects(resolve(refs),/active real profile/); }
      finally { await db.query('update profiles set active=true where user_id=$1',[owner]); }
    });
    await test('migration reapplication preserves valid message receipt',async()=>{
      await db.exec(fs.readFileSync(migration,'utf8')); assert.deepEqual(await send({client_message_id_value:uid(190)}),textBefore);
    });
  } finally { await f.close(); }
}

const event=uid(100);
const message={id:uid(300),conversationId:`ai-chat:${peer}`,senderId:'owner',recipientId:peer,createdAt:'2026-09-29T00:00:00Z',read:true,
  text:'See this',type:'text',sharedEntityType:'event',sharedEntityId:event,sharedEntityTitle:'Forged title',sharedEntityImage:'https://untrusted.invalid/track'};
const preview={type:'event',id:event,routeId:`ai:${event}`,title:'AI test: Canonical event',image:'https://trusted.invalid/event.png',mediaAssetId:null,profilePath:null,isSynthetic:true};
function history({rows=[message],previews=[preview],...options}={}) {
  return historyFixture({synthetic:true,recipient:peer,
    rpcResponse:(name)=>name==='beta_message_shared_entities' ? {data:previews,error:null} : {data:{messages:rows,hasMore:false},error:null},...options});
}
async function client() {
  await test('history uses canonical preview, not stored title/image, and restores AI route alias',async()=>{
    const f=history(),[row]=await f.run(); assert.equal(row.sharedEventName,preview.title); assert.equal(row.sharedEventImage,preview.image);
    assert.equal(row.sharedEventId,`ai:${event}`);
  });
  await test('unavailable shared entity preserves text but no clickable stale preview',async()=>{
    const [row]=await history({previews:[]}).run(); assert.equal(row.text,'See this'); assert.equal(row.sharedEventId,undefined); assert.equal(row.sharedEventImage,undefined);
  });
  for(const sharedEntityType of ['story','unknown',null]) await test('unknown historical type cannot render or query a preview',async()=>{
    const f=history({rows:[{...message,sharedEntityType}]}); await assert.rejects(f.run(),/Could not load messages/);
    assert.ok(!f.state.calls.some(c=>c.details?.name==='beta_message_shared_entities'));
  });
  for(const image of ['javascript:alert(1)','data:image/png;base64,AAA','http://trusted.invalid/image','https://user:password@trusted.invalid/image','file:///private']) {
    await test(`unsafe resolved image scheme/credentials suppressed: ${image.split(':')[0]}`,async()=>{
      const [row]=await history({previews:[{...preview,image}]}).run(); assert.equal(row.sharedEventImage,undefined);
    });
  }
  for(const previews of [null,{},[preview,preview],[{...preview,id:uid(999)}],[{...preview,routeId:event}],[{...preview,isSynthetic:undefined}],
    [{...preview,profilePath:'other/photo.png'}],[{...preview,title:'x'.repeat(301)}]]) {
    await test('malformed, mismatched or duplicate preview response fails closed',async()=>assert.rejects(history({previews}).run(),/Could not load messages/));
  }
  await test('repeated share uses one deduplicated lookup on captured token',async()=>{
    const f=history({rows:[message,{...message,id:uid(301)}]}); await f.run();
    const calls=f.state.calls.filter(c=>c.details?.name==='beta_message_shared_entities'); assert.equal(calls.length,1);
    assert.equal(calls[0].details.token,'token-owner'); assert.equal(calls[0].details.args.entities.length,1);
  });
  for(const next of ['other',null,'same']) await test(`account departure during preview lookup rejects late data: ${next}`,async()=>{
    const f=history({step:(name,state,change)=>{if(name==='rpc' && state.calls.at(-1)?.details?.name==='beta_message_shared_entities') {change(next==='same'?'other':next);if(next==='same')change('owner');}}});
    await assert.rejects(f.run(),/Not signed in|changed/);
  });
  await test('screen departure during preview lookup rejects late history',async()=>{
    let current=true;
    const f=history({isCurrent:()=>current,step:(name,state)=>{if(name==='rpc' && state.calls.at(-1)?.details?.name==='beta_message_shared_entities')current=false;}});
    await assert.rejects(f.run(),/Not signed in|changed/);
  });
  await test('missing preview RPC does not fall back to stored title or URL',async()=>{
    const f=history({rpcResponse:name=>name==='beta_message_shared_entities' ? {data:null,error:Error('Function unavailable')} : {data:{messages:[message],hasMore:false},error:null}});
    await assert.rejects(f.run(),/Function unavailable/);
  });
  const profile=uid(103);
  const profileRow={...message,sharedEntityType:'profile',sharedEntityId:profile};
  const profilePreview={...preview,type:'profile',id:profile,routeId:profile,isSynthetic:false,image:null,profilePath:`${profile}/public.png`};
  await test('public profile photo is signed with the captured account',async()=>{
    const f=history({rows:[profileRow],previews:[profilePreview]});
    const [row]=await f.run(); assert.equal(row.sharedProfileImage,'https://media.test/signed');
    const signing=f.state.calls.find(c=>c.name==='sign').details;
    assert.equal(signing.token,'token-owner'); assert.equal(signing.bucket,'profile-photos'); assert.equal(signing.path,profilePreview.profilePath);
  });
  for(const path of [`${profile}/../private.png`,`${profile}/%2e%2e/private.png`,`${profile}//image.png`,`${profile}/image.png?token=x`,`${uid(999)}/image.png`]) {
    await test('invalid profile preview path is never signed',async()=>{
      const f=history({rows:[profileRow],previews:[{...profilePreview,profilePath:path}]});
      await assert.rejects(f.run(),/Could not load messages/); assert.ok(!f.state.calls.some(c=>c.name==='sign'));
    });
  }
  for(const phase of ['media_assets','sign']) await test(`share asset account departure at ${phase} is rejected`,async()=>{
    const asset=uid(106);
    const f=history({previews:[{...preview,mediaAssetId:asset}],transform:(name,data)=>name==='media_assets' ? [{id:asset,bucket:'event-media',storage_path:'actor/image.png'}] : data,
      step:(name,state,change)=>{if(name===phase)change('other');}});
    await assert.rejects(f.run(),/Not signed in|changed/);
  });
  await test('canonical asset has priority over external preview URL',async()=>{
    const asset=uid(106);
    const f=history({previews:[{...preview,mediaAssetId:asset}],transform:(name,data)=>name==='media_assets' ? [{id:asset,bucket:'event-media',storage_path:'actor/image.png'}] : data});
    assert.equal((await f.run())[0].sharedEventImage,'https://media.test/signed');
  });
  await test('RLS-hidden canonical asset has no URL fallback',async()=>{
    const f=history({previews:[{...preview,mediaAssetId:uid(106)}],transform:(name,data)=>name==='media_assets' ? [] : data});
    assert.equal((await f.run())[0].sharedEventImage,undefined); assert.ok(!f.state.calls.some(c=>c.name==='sign'));
  });
  await test('send strips raw preview URL and returns canonical card',async()=>{
    const f=transport({shareResponse:[preview]}); const row=await f.send({recipientId:peer,recipientIsSynthetic:true,text:'Share',sharedEventId:`ai:${event}`,sharedEventName:'Snapshot',sharedEventImage:message.sharedEntityImage},'owner');
    assert.equal(f.state.lastArgs.shared_entity_image_value,null); assert.equal(row.sharedEventImage,preview.image); assert.equal(row.sharedEventId,`ai:${event}`);
  });
  await test('missing target stops sending rather than silently dropping sharing',async()=>{
    const f=transport(); await assert.rejects(f.send({recipientId:peer,recipientIsSynthetic:true,text:'Share',sharedEventId:event},'owner'),/Could not send message/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_beta_synthetic_profile_message_v2'));
  });
  await test('preview RPC failure stops dispatch',async()=>{
    const f=transport({shareError:Error('Function unavailable')});
    await assert.rejects(f.send({recipientId:peer,recipientIsSynthetic:true,text:'Share',sharedEventId:event},'owner'),/Function unavailable/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_beta_synthetic_profile_message_v2'));
  });
  for(const next of ['other',null,'same','screen']) await test(`departure during share preflight stops dispatch: ${next}`,async()=>{
    const f=transport({shareResponse:[preview],step:(name,state,change)=>{
      if(name!=='rpc' || state.calls.at(-1)?.data?.name!=='beta_message_shared_entities')return;
      if(next==='screen')state.screen=false;
      else {change(next==='same'?'other':next);if(next==='same')change('owner');}
    }});
    await assert.rejects(f.send({recipientId:peer,recipientIsSynthetic:true,text:'Share',sharedEventId:event},'owner',()=>f.state.screen),/Not signed in|changed|Could not send message/);
    assert.ok(!f.state.calls.some(c=>c.data?.name==='send_beta_synthetic_profile_message_v2'));
  });
  for(const id of ['local:event','ai:ai:'+event,'ai:'+uid(999)]) await test('invalid or mismatched alias cannot dispatch',async()=>{
    const f=transport({shareResponse:[preview]}); await assert.rejects(f.send({recipientId:peer,recipientIsSynthetic:true,text:'Share',sharedEventId:id},'owner'),/Could not send message|Could not load messages/);
  });
}
async function main() {
  await database(); await client();
  const failures=results.filter(r=>r.status==='FAIL');
  console.log(JSON.stringify({checks:results.length,passed:results.length-failures.length,failures,
    results,
    scope:'Local PGlite actual candidate SQL plus actual client functions. Fixture auth/profile dependencies; not staging, real HTTP or native UI.'},null,2));
  if(failures.length)process.exitCode=1;
}
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
