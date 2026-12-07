const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const FILE='supabase/migrations/202611280001_post_audience_access.sql';
const id=n=>`11800000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const A=id(1),B=id(2),C=id(3),PRIVATE=id(10),FOLLOWERS=id(11),PUBLIC=id(12),ASSET=id(20);

// Execute the migration in real PostgreSQL semantics with a minimal version of
// its existing parent policies. This is local contract evidence, not live staging.
test('N118 audience, protected media and revocation compose with existing RLS',async t=>{
 const db=new PGlite();
 try {
  await db.exec(`
   create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create schema storage;
   create table storage.buckets(id text primary key,public boolean);
   insert into storage.buckets values('post-media',true);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
   create function public.is_admin() returns boolean language sql stable as $$select coalesce(current_setting('test.admin',true),'')='true'$$;
   create table profiles(user_id uuid primary key,active boolean default true,public_visible boolean default true);
   create table blocks(a uuid,b uuid);
   create function public.has_block_between(x uuid,y uuid) returns boolean language sql stable security definer as $$
    select exists(select 1 from public.blocks where (a=x and b=y) or (b=x and a=y))$$;
   create function public.is_real_active_profile(x uuid) returns boolean language sql stable security definer as $$
    select exists(select 1 from public.profiles where user_id=x and active)$$;
   create function public.can_view_public_profile(x uuid,y uuid default auth.uid()) returns boolean language sql stable security definer as $$
    select public.is_real_active_profile(x) and exists(select 1 from public.profiles where user_id=x and public_visible) and not public.has_block_between(x,y)$$;
   create function public.require_real_active_profile(x uuid,label text) returns void language plpgsql security definer as $$
    begin if not public.is_real_active_profile(x) then raise exception 'Inactive actor';end if;end$$;
   create table profile_follows(follower_id uuid,followed_id uuid,deleted_at timestamptz,primary key(follower_id,followed_id));
   alter table profile_follows enable row level security;
   create policy follows_related on profile_follows for select using(follower_id=auth.uid() or followed_id=auth.uid());
   create table posts(id uuid primary key,author_id uuid,visibility text,status text default 'approved',deleted_at timestamptz,body text);
   create table media_assets(id uuid primary key,owner_id uuid,bucket text,storage_path text,external_url text,status text default 'approved',deleted_at timestamptz,mime_type text default 'image/jpeg',byte_size bigint default 1);
   create table post_media(id uuid primary key,post_id uuid references posts(id),media_asset_id uuid references media_assets(id),media_url text,media_type text default 'image',deleted_at timestamptz,sort_order integer default 0);
   create table post_comments(id uuid primary key,post_id uuid references posts(id),author_id uuid,body text,status text default 'approved',deleted_at timestamptz);
   create table post_reactions(post_id uuid references posts(id),user_id uuid,reaction text default 'like',primary key(post_id,user_id));
   create table post_comment_reactions(comment_id uuid references post_comments(id),user_id uuid,primary key(comment_id,user_id));
   create table storage.objects(id uuid primary key,bucket_id text,name text,metadata jsonb default '{"size":1,"mimetype":"image/jpeg"}');
   create table messages(id uuid,shared_entity_type text,shared_entity_id uuid,shared_entity_title text,shared_entity_image text,shared_entity_meta jsonb);
   create table beta_synthetic_profile_messages(id uuid,shared_entity_type text,shared_entity_id uuid,shared_entity_title text,shared_entity_image text,shared_entity_meta text);
   create function public.is_visible_beta_synthetic_activity(uuid,text[]) returns boolean language sql as $$select false$$;
   alter table posts enable row level security;alter table media_assets enable row level security;
   alter table post_media enable row level security;alter table post_comments enable row level security;
   alter table post_reactions enable row level security;alter table post_comment_reactions enable row level security;
   alter table storage.objects enable row level security;
   create policy posts_visible on posts for select using(is_admin() or author_id=auth.uid() or (status='approved' and deleted_at is null and can_view_public_profile(author_id)));
   create policy posts_manage on posts for all using(author_id=auth.uid() or is_admin()) with check(author_id=auth.uid() or is_admin());
   create policy posts_audience_read_guard on posts as restrictive for select to anon,authenticated using(author_id=auth.uid() or is_admin() or visibility='public');
   create policy asset_visible on media_assets for select using(owner_id=auth.uid() or is_admin() or (status='approved' and deleted_at is null and can_view_public_profile(owner_id)));
   create policy asset_manage on media_assets for all using(owner_id=auth.uid()) with check(owner_id=auth.uid());
   create policy post_media_visible on post_media for select using(is_admin() or exists(select 1 from posts p where p.id=post_id and p.status='approved' and p.deleted_at is null));
   create policy post_media_manage on post_media for all using(exists(select 1 from posts p where p.id=post_id and p.author_id=auth.uid()));
   create policy comments_visible on post_comments for select using(is_admin() or (status='approved' and deleted_at is null and can_view_public_profile(author_id)));
   create policy comments_manage on post_comments for all using(author_id=auth.uid()) with check(author_id=auth.uid());
   create policy comments_parent_read_guard on post_comments as restrictive for select to anon,authenticated using(author_id=auth.uid() or is_admin() or exists(select 1 from posts p where p.id=post_id));
   create policy reaction_manage on post_reactions for all using(user_id=auth.uid()) with check(user_id=auth.uid());
   create policy comment_reaction_manage on post_comment_reactions for all using(user_id=auth.uid()) with check(user_id=auth.uid());
   create policy storage_existing on storage.objects for select using(true);
   grant usage on schema auth,storage to anon,authenticated,service_role;
   grant select on all tables in schema public,storage to anon,authenticated,service_role;
   grant insert,update,delete on posts,post_media,media_assets,post_comments,post_reactions,post_comment_reactions to authenticated;
  `);
  await db.query('insert into profiles(user_id) values($1),($2),($3)',[A,B,C]);
  await db.query(`insert into posts(id,author_id,visibility,body) values($1,$4,'private','Private caption'),($2,$4,'followers','Follower caption'),($3,$4,'public','Public caption')`,[PRIVATE,FOLLOWERS,PUBLIC,A]);
  const as=async(actor,work,{admin=false,role='authenticated'}={})=>{
   await db.query("select set_config('test.uid',$1,false),set_config('test.admin',$2,false)",[actor||'',String(admin)]);
   await db.exec('set role '+role);
   try{return await work();}finally{await db.exec('reset role');}
  };
  const rows=(table,actor,options)=>as(actor,async()=> (await db.query(`select * from ${table} order by 1`)).rows,options);
  const visible=(actor,post,options)=>as(actor,async()=> (await db.query('select id from posts where id=$1',[post])).rows.length,options);
  const follow=()=>db.query('insert into profile_follows values($1,$2,null) on conflict(follower_id,followed_id) do update set deleted_at=null',[B,A]);
  await follow();
  assert.equal(await visible(B,FOLLOWERS),0,'Established policy denies followers before this migration');
  await assert.rejects(()=>db.exec(fs.readFileSync(FILE,'utf8')),/private post-media bucket/);
  await db.exec("update storage.buckets set public=false where id='post-media'");
  const legacyPath = `${A}/legacy-private.jpg`;
  await db.query('insert into media_assets(id,owner_id,bucket,storage_path) values($1,$2,$3,$4)', [id(21),A,'post-media',legacyPath]);
  await db.query('insert into post_media(id,post_id,media_asset_id) values($1,$2,$3)', [id(44),PRIVATE,id(21)]);
  await db.query('insert into storage.objects values($1,$2,$3)',[id(33),'post-media',legacyPath]);
  await db.exec(fs.readFileSync(FILE,'utf8'));
  await db.exec(`create trigger post_reaction_guard before insert or update on post_reactions for each row execute function guard_post_reaction_visible_target();
   create trigger comment_reaction_guard before insert or update on post_comment_reactions for each row execute function guard_post_comment_reaction_visible_target();`);

  await t.test('Owner/admin/follower/other/anonymous audience matrix',async()=>{
   assert.equal(await visible(A,PRIVATE),1);assert.equal(await visible(B,PRIVATE),0);assert.equal(await visible(C,PRIVATE),0);
   assert.equal(await visible(C,PRIVATE,{admin:true}),1);
   assert.equal(await visible(null,PRIVATE,{role:'anon'}),0);
   assert.equal(await visible(B,FOLLOWERS),1);assert.equal(await visible(C,FOLLOWERS),0);assert.equal(await visible(null,FOLLOWERS,{role:'anon'}),0);
   assert.equal(await visible(C,PUBLIC),1);assert.equal(await visible(null,PUBLIC,{role:'anon'}),1);
  });
  await t.test('Unfollow, either block direction and inactive follower revoke reads',async()=>{
   await db.query('update profile_follows set deleted_at=now() where follower_id=$1',[B]);assert.equal(await visible(B,FOLLOWERS),0);await follow();
   for(const pair of [[A,B],[B,A]]){await db.query('insert into blocks values($1,$2)',pair);assert.equal(await visible(B,FOLLOWERS),0);assert.equal(await visible(B,PUBLIC),0);await db.exec('delete from blocks');}
   await db.query('update profiles set active=false where user_id=$1',[B]);assert.equal(await visible(B,FOLLOWERS),0);await db.query('update profiles set active=true where user_id=$1',[B]);
  });
  await t.test('Parent moderation and deletion remain in force',async()=>{
   await db.query("update posts set status='pending' where id=$1",[FOLLOWERS]);assert.equal(await visible(B,FOLLOWERS),0);
   await db.query("update posts set status='approved',deleted_at=now() where id=$1",[FOLLOWERS]);assert.equal(await visible(B,FOLLOWERS),0);
   await db.query('update posts set deleted_at=null where id=$1',[FOLLOWERS]);
  });
  const path=`${A}/restricted-posts/${FOLLOWERS}/${ASSET}.jpg`;
  await db.query('insert into media_assets(id,owner_id,bucket,storage_path) values($1,$2,$3,$4)',[ASSET,A,'post-media',path]);
  await db.query('insert into storage.objects values($1,$2,$3),($4,$2,$5),($6,$7,$8)',[id(30),'post-media',path,id(31),`${A}/public.jpg`,id(32),'story-media',`${A}/story.jpg`]);
  await t.test('No direct protected object read/signing before or after attachment, even by owner',async()=>{
   for(const actor of [A,B,C,null])assert.equal((await rows('storage.objects',actor,actor?{}:{role:'anon'})).some(x=>x.name===path),false);
   assert.equal((await rows('storage.objects',C)).length,2,'Unrelated/public objects unchanged');
   assert.equal((await rows('storage.objects',null,{role:'service_role'})).length,4,'Only internal service bypasses RLS');
   await as(A,()=>db.query('insert into post_media(id,post_id,media_asset_id) values($1,$2,$3)',[id(40),FOLLOWERS,ASSET]));
   assert.equal((await rows('storage.objects',B)).some(x=>x.name===path),false);
  });
  await t.test('Historical restricted attachments cannot use direct reads even without the reserved path', async()=>{
   for(const actor of [A,B,C,null]) assert.equal((await rows('storage.objects',actor,actor?{}:{role:'anon'})).some(x=>x.name===legacyPath),false);
   await db.query('update post_media set deleted_at=now() where id=$1',[id(44)]);
   assert.equal((await rows('storage.objects',A)).some(x=>x.name===legacyPath),false);
  });
  await t.test('Asset metadata and authenticated resolver use the current parent audience',async()=>{
   assert.equal((await rows('media_assets',B)).length,1);assert.equal((await rows('media_assets',C)).length,0);
   const resolve=actor=>as(actor,()=>db.query('select * from resolve_post_media_reference($1,$2)',[FOLLOWERS,ASSET]));
   assert.equal((await resolve(B)).rows[0].storage_path,path);assert.equal((await resolve(C)).rows.length,0);
   await db.query('update profile_follows set deleted_at=now()');assert.equal((await resolve(B)).rows.length,0);assert.equal((await rows('media_assets',B)).length,0);await follow();
   await assert.rejects(()=>as(null,()=>db.query('select * from resolve_post_media_reference($1,$2)',[FOLLOWERS,ASSET]),{role:'anon'}),/permission denied/);
  });
  await t.test('Profile hiding revokes follower access; owner and existing admin retain moderation access',async()=>{
   await db.query('update profiles set public_visible=false where user_id=$1',[A]);
   assert.equal(await visible(B,FOLLOWERS),0);assert.equal(await visible(A,FOLLOWERS),1);
   await db.query('update profiles set public_visible=true where user_id=$1',[A]);
   await db.query("update posts set status='pending' where id=$1",[FOLLOWERS]);
   const resolve=options=>as(C,()=>db.query('select * from resolve_post_media_reference($1,$2)',[FOLLOWERS,ASSET]),options);
   assert.equal((await resolve({})).rows.length,0);assert.equal((await resolve({admin:true})).rows.length,1);
   await db.query("update posts set status='approved' where id=$1",[FOLLOWERS]);
  });
  await t.test('Wrong-post, raw URL, public reuse and mutable protected identity fail closed',async()=>{
   await assert.rejects(()=>as(A,()=>db.query('insert into post_media(id,post_id,media_asset_id) values($1,$2,$3)',[id(41),PRIVATE,ASSET])),/protected upload/);
   await assert.rejects(()=>as(A,()=>db.query('insert into post_media(id,post_id,media_url) values($1,$2,$3)',[id(42),PRIVATE,'https://example.invalid/old.jpg'])),/protected upload/);
   await assert.rejects(()=>as(A,()=>db.query('insert into post_media(id,post_id,media_asset_id) values($1,$2,$3)',[id(43),PUBLIC,ASSET])),/published publicly/);
   await assert.rejects(()=>as(A,()=>db.query('update media_assets set storage_path=$1 where id=$2',[`${A}/public.jpg`,ASSET])),/identity cannot/);
   await assert.rejects(()=>as(A,()=>db.query("update posts set visibility='public' where id=$1",[FOLLOWERS])),/cannot be changed/);
   await assert.rejects(()=>as(A,()=>db.query("insert into posts(id,author_id,visibility) values($1,$2,'nonsense')",[id(90),A])),/Invalid post visibility/);
  });
  await t.test('Follower actions work; revoked edits/reactions fail; own removal remains possible',async()=>{
   const comment=id(50);
   await as(B,()=>db.query('insert into post_comments(id,post_id,author_id,body) values($1,$2,$3,$4)',[comment,FOLLOWERS,B,'My own comment']));
   await as(B,()=>db.query('insert into post_reactions(post_id,user_id) values($1,$2)',[FOLLOWERS,B]));
   await as(B,()=>db.query('insert into post_comment_reactions(comment_id,user_id) values($1,$2)',[comment,B]));
   await assert.rejects(()=>as(C,()=>db.query('insert into post_comments(id,post_id,author_id,body) values($1,$2,$3,$4)',[id(51),FOLLOWERS,C,'Denied'])),/not visible/);
   await db.query('update profile_follows set deleted_at=now()');
   await assert.rejects(()=>as(B,()=>db.query("update post_comments set body='Changed' where id=$1",[comment])),/not visible/);
   await assert.rejects(()=>as(B,()=>db.query("update post_reactions set reaction='love' where post_id=$1",[FOLLOWERS])),/not visible/);
   assert.equal((await as(B,()=>db.query('delete from post_reactions where post_id=$1 returning post_id',[FOLLOWERS]))).rows.length,1);
   assert.equal((await as(B,()=>db.query('update post_comments set deleted_at=now() where id=$1 returning id',[comment]))).rows.length,1);
   assert.equal((await rows('post_comments',C)).length,0);await follow();
  });
  await t.test('Access batch rejects anonymous, oversized and null entries',async()=>{
   const value=await as(B,()=>db.query('select * from read_post_access($1)',[[PRIVATE,FOLLOWERS,PUBLIC]]));
   assert.deepEqual(value.rows.map(x=>x.id).sort(),[FOLLOWERS,PUBLIC].sort());
   await assert.rejects(()=>as(null,()=>db.query('select * from read_post_access($1)',[[PUBLIC]]),{role:'anon'}),/permission denied/);
   await assert.rejects(()=>as(B,()=>db.query('select * from read_post_access($1)',[Array(101).fill(PUBLIC)])),/Invalid post IDs/);
   await assert.rejects(()=>as(B,()=>db.query('select * from read_post_access($1)',[[null]])),/Invalid post IDs/);
  });
  await t.test('Upload reconciliation is owner-bound and never returns paths or bytes',async()=>{
   const inspect=actor=>as(actor,()=>db.query('select * from inspect_restricted_post_upload($1,$2)',[FOLLOWERS,ASSET]));
   assert.deepEqual((await inspect(A)).rows,[{mime_type:'image/jpeg',byte_size:1}]);
   assert.deepEqual((await inspect(B)).rows,[]);
  });
  await t.test('Restricted shares resolve per viewer and persist only neutral references',async()=>{
   const share=async(actor,post)=>{await db.query("select set_config('test.uid',$1,false)",[actor]);return (await db.query("select resolve_beta_message_share('post',$1) value",[post])).rows[0].value;};
   const own=await share(A,PRIVATE);assert.equal(own.title,'Post');assert.equal(own.image,null);assert.equal(own.mediaAssetId,null);
   assert.equal((await share(B,FOLLOWERS)).title,'Post');assert.equal(await share(C,FOLLOWERS),null);
   await db.query("insert into messages(shared_entity_type,shared_entity_id,shared_entity_title) values('post',$1,'Post')",[FOLLOWERS]);
   await assert.rejects(()=>db.query("insert into messages(shared_entity_type,shared_entity_id,shared_entity_title) values('post',$1,'Private caption')",[FOLLOWERS]),/not available/);
   await assert.rejects(()=>db.query("insert into beta_synthetic_profile_messages(shared_entity_type,shared_entity_id,shared_entity_title,shared_entity_meta) values('post',$1,'Post','private preview')",[FOLLOWERS]),/not available/);
   await db.query('update profile_follows set deleted_at=now()');assert.equal(await share(B,FOLLOWERS),null);await follow();
  });
  await t.test('Restrictive rollback disables new publication while preserving existing privacy',async()=>{
   await db.exec(fs.readFileSync('supabase/candidates/n118-post-audience/rollback.sql','utf8'));
   await assert.rejects(()=>as(A,()=>db.query("insert into posts(id,author_id,visibility) values($1,$2,'private')",[id(91),A])),/unavailable/);
   assert.equal(await visible(C,PRIVATE),0);assert.equal(await visible(B,FOLLOWERS),1);assert.equal((await rows('storage.objects',B)).some(x=>x.name===path),false);
  });
 }finally{await db.close();}
});
