const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
test('Saved posts require current parent access without removing ownership or cleanup rights',async t=>{
 const db=new PGlite();try{
 await db.exec(`create role authenticated;create schema auth;
 create function auth.uid() returns text language sql stable as $$select current_setting('test.uid')$$;
 create table posts(id text primary key,author_id text,visibility text,status text default 'approved',deleted_at timestamptz);
 create table follows(viewer text,author text);create table blocks(viewer text,author text);
 create table saved_items(user_id text,item_type text,item_id text,primary key(user_id,item_type,item_id));
 alter table posts enable row level security;alter table saved_items enable row level security;
 create policy visible on posts for select using(author_id=auth.uid() or (not exists(select 1 from blocks where viewer=auth.uid() and author=author_id) and (visibility='public' or visibility='followers' and exists(select 1 from follows where viewer=auth.uid() and author=author_id))));
 create policy saved_items_manage_own on saved_items for all using(user_id=auth.uid()) with check(user_id=auth.uid());
 grant usage on schema public,auth to authenticated;grant select on posts,follows,blocks to authenticated;grant all on saved_items to authenticated;
 insert into posts(id,author_id,visibility) values('private','A','private'),('followers','A','followers'),('public','A','public'),('deleted','A','public');update posts set deleted_at=now() where id='deleted';`);
 await db.exec(fs.readFileSync('supabase/migrations/202611300001_saved_post_audience_guard.sql','utf8'));
 const as=async(actor,fn)=>{await db.query("select set_config('test.uid',$1,false)",[actor]);await db.exec('set role authenticated');try{return await fn();}finally{await db.exec('reset role');}};
 const save=(actor,item,type='post',owner=actor)=>as(actor,()=>db.query('insert into saved_items values($1,$2,$3)',[owner,type,item]));
 const deny=run=>assert.rejects(run,e=>e.code==='42501');
 await t.test('Private, nonfollowed, deleted and unknown posts cannot be saved',async()=>{for(const id of ['private','followers','deleted','missing'])await deny(()=>save('B',id));});
 await t.test('Owner private and ordinary public saves still succeed',async()=>{await save('A','private');await save('B','public');});
 await t.test('Changing an existing saved ID cannot bypass the guard',async()=>{await deny(()=>as('B',()=>db.query("update saved_items set item_id='private' where user_id='B' and item_id='public'")));});
 await t.test('Follow grants save; revoke blocks new save but retains delete cleanup',async()=>{await db.exec("insert into follows values('B','A')");await save('B','followers');await db.exec('delete from follows');assert.equal((await as('B',()=>db.query("delete from saved_items where item_id='followers' returning item_id"))).rows.length,1);await deny(()=>save('B','followers'));});
 await t.test('A block overrides followers/public and never permits foreign ownership',async()=>{await db.exec("insert into follows values('C','A');insert into blocks values('C','A')");await deny(()=>save('C','followers'));await deny(()=>save('C','public'));await deny(()=>save('B','private','post','A'));});
 await t.test('Non-post saves retain existing behavior and ownership policy',async()=>{await save('B','profile-reference','profile');await deny(()=>save('B','other-reference','profile','A'));});
 await db.exec(fs.readFileSync('supabase/candidates/n118-post-audience/saved-post-rollback.sql','utf8'));
 await t.test('Scoped rollback restores only the two added guards',async()=>{await save('B','private');assert.deepEqual((await db.query("select policyname from pg_policies where tablename='saved_items'")).rows,[{policyname:'saved_items_manage_own'}]);});
 }finally{await db.close();}
});
