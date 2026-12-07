const fs=require('fs'),assert=require('assert/strict');
const {connection}=require('../scripts/integration-assurance-stage.cjs');const {snapshot}=require('../scripts/c05-worker-rejection-acceptance.cjs');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionlease167-20261207/';
const A='c2741ba3-9008-4a59-8e74-8c493faf8521',B='40684b8a-e94a-4bfc-94c1-9501d48b98c3',POST='15616700-0000-4000-8000-202612070001';
const BODY='N156 CACHED COLLECTION TEST. Fictional staging text. Hide this preview when its access check cannot be renewed.';
const [mode,label=mode]=process.argv.slice(2);assert(['baseline','prepare','inspect','revoke','restore','cleanup','final'].includes(mode));assert(/^[a-z0-9-]+$/.test(label));
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json')),write=(n,v)=>fs.writeFileSync(dir+n+'.json',JSON.stringify(v,null,2)+'\n',{flag:'wx'});
async function member(db,id){await db.query('set local role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',$2,true)",[id,JSON.stringify({sub:id,role:'authenticated',aal:'aal1'})]);}
async function authHashes(db){return(await db.query("select u.id,k.key column_name,encode(sha256(convert_to(k.value::text,'UTF8')),'hex') sha256 from auth.users u cross join lateral jsonb_each(to_jsonb(u)) k order by u.id,k.key")).rows;}
async function rows(db,table){return(await db.query('select to_jsonb(t) row from '+table+' t order by to_jsonb(t)::text')).rows.map(x=>x.row);}
(async()=>{const protectedState=['baseline','final'].includes(mode)?await snapshot():null;const db=connection();await db.connect();try{
 await db.query(['baseline','inspect','final'].includes(mode)?'begin read only':'begin');assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,[{project_ref:'jajzwkfwuoxkvisvznet',environment:'staging'}]);
 for(const [id,alias]of[[A,'A'],[B,'B']])assert.deepEqual((await db.query('select role,bio from profiles where user_id=$1',[id])).rows,[{role:'member',bio:`STAGING TEST ${alias}. Fictional adult profile for app testing only.`}]);
 const post=(await db.query('select to_jsonb(t) row from posts t where id=$1',[POST])).rows[0]?.row??null;
 const follows=await rows(db,'profile_follows'),saves=await rows(db,'saved_items'),reactions=await rows(db,'post_reactions'),notifications=await rows(db,'notifications');
 const mineFollow=follows.filter(x=>x.follower_id===A&&x.followed_id===B),mineSaves=saves.filter(x=>x.item_type==='post'&&x.item_id===POST),mineReactions=reactions.filter(x=>x.post_id===POST);
 const others={follows:follows.filter(x=>!mineFollow.includes(x)),saves:saves.filter(x=>!mineSaves.includes(x)),reactions:reactions.filter(x=>!mineReactions.includes(x))};
 const authColumns=protectedState?await authHashes(db):null;let result={at:new Date().toISOString(),caseId:'N156',mode,post,mineFollow,mineSaves,mineReactions};
 if(mode==='baseline'){assert.equal(post,null);assert.deepEqual([mineFollow,mineSaves,mineReactions],[[],[],[]]);Object.assign(result,{result:'PASS',protected:protectedState,authColumns,others,notifications});}
 else {const base=read('baseline');assert.deepEqual(others,base.others);
  const extraNotifications=notifications.filter(x=>!base.notifications.some(y=>y.id===x.id));
  for(const n of extraNotifications)assert(n.user_id===B&&Date.parse(n.created_at)>=Date.parse(base.at)&&((n.type==='follow'&&n.data.entityId===A)||(JSON.stringify(n.data).includes(POST))),'Unexpected notification; preserve it');
  if(mode==='prepare'){
   assert.equal(post,null);assert.deepEqual([mineFollow,mineSaves,mineReactions],[[],[],[]]);assert.deepEqual(notifications,base.notifications);
   await member(db,B);await db.query("insert into posts(id,author_id,body,visibility,post_type,status) values($1,$2,$3,'followers','text','approved')",[POST,B,BODY]);
   await member(db,A);await db.query('insert into profile_follows(follower_id,followed_id) values($1,$2)',[A,B]);await db.query("insert into saved_items(user_id,item_type,item_id) values($1,'post',$2)",[A,POST]);await db.query("insert into post_reactions(user_id,post_id,reaction) values($1,$2,'like')",[A,POST]);
   assert.equal((await db.query('select count(*)::int n from posts where id=$1',[POST])).rows[0].n,1);result.result='CONTROLLED_FIXTURE_PREPARED';result.fixture={postId:POST,author:B,viewer:A,body:BODY,visibility:'followers',method:'Authenticated member-role fixture setup; not app session injection or native action acceptance.'};
  }else if(mode==='final'){
   assert.equal(post,null);assert.deepEqual([mineFollow,mineSaves,mineReactions],[[],[],[]]);assert.deepEqual(notifications,base.notifications);
   const changedTables=Object.keys(protectedState.tables).filter(k=>JSON.stringify(protectedState.tables[k])!==JSON.stringify(base.protected.tables[k]));assert(changedTables.every(k=>k==='auth.users'));
   for(const k of ['admins','sessions','schema','schedules'])assert.deepEqual(protectedState[k],base.protected[k]);assert.equal(authColumns.length,base.authColumns.length);
   const changedAuthFields=authColumns.filter((x,i)=>{assert.equal(x.id,base.authColumns[i].id);assert.equal(x.column_name,base.authColumns[i].column_name);return x.sha256!==base.authColumns[i].sha256}).map(({id,column_name})=>({id,column_name}));assert(changedAuthFields.every(x=>x.id===A&&x.column_name==='updated_at'));
   Object.assign(result,{result:'PASS_SCOPED_RESTORATION',remainingFixtureRows:0,protectedTablesCompared:Object.keys(protectedState.tables).length,changedTables,changedAuthFields,protected:protectedState,authColumns});
  }else{
   assert(post);assert.equal(post.body,BODY);assert.equal(post.author_id,B);assert.equal(post.status,'approved');assert.equal(post.deleted_at,null);assert(['followers','private'].includes(post.visibility));
   assert.equal(post.visibility,'followers');assert.equal(mineFollow.length,1);assert(Date.parse(mineFollow[0].created_at)>=Date.parse(base.at));assert.equal(mineSaves.length,1);assert.equal(mineSaves[0].user_id,A);assert.equal(mineReactions.length,1);assert.equal(mineReactions[0].user_id,A);
   if(mode==='revoke'||mode==='restore'){assert.equal(mineFollow[0].deleted_at===null,mode==='revoke');result.mutationStartedAt=new Date().toISOString();assert.equal((await db.query('update profile_follows set deleted_at='+ (mode==='revoke'?'clock_timestamp()':'null') +' where follower_id=$1 and followed_id=$2',[A,B])).rowCount,1);result.result=mode==='revoke'?'ACCESS_REVOKED':'ACCESS_RESTORED';}
   if(mode==='cleanup'){for(const table of ['post_comments','post_media','post_hides'])assert.equal((await db.query('select count(*)::int n from '+table+' where post_id=$1',[POST])).rows[0].n,0);assert.equal((await db.query('delete from notifications where id=any($1::uuid[])',[extraNotifications.map(x=>x.id)])).rowCount,extraNotifications.length);assert.equal((await db.query("delete from saved_items where user_id=$1 and item_type='post' and item_id=$2",[A,POST])).rowCount,1);assert.equal((await db.query('delete from post_reactions where user_id=$1 and post_id=$2',[A,POST])).rowCount,1);assert.equal((await db.query('delete from posts where id=$1 and author_id=$2 and body=$3',[POST,B,BODY])).rowCount,1);assert.equal((await db.query('delete from profile_follows where follower_id=$1 and followed_id=$2',[A,B])).rowCount,1);result.result='EXACT_FIXTURE_REMOVED';result.removedNotificationCount=extraNotifications.length;}
   if(mode==='inspect'){await member(db,A);result.viewerVisibleRows=(await db.query('select count(*)::int n from posts where id=$1',[POST])).rows[0].n;assert.equal(result.viewerVisibleRows,mineFollow[0].deleted_at===null?1:0);result.result='PASS';}
  }
 }
 await db.query(['baseline','inspect','final'].includes(mode)?'rollback':'commit');result.finishedAt=new Date().toISOString();write(label,result);console.log(JSON.stringify({mode,result:result.result,viewerVisibleRows:result.viewerVisibleRows,changedTables:result.changedTables,changedAuthFields:result.changedAuthFields}));
 }catch(e){await db.query('rollback').catch(()=>{});throw e;}finally{await db.end();}})().catch(e=>{console.error(e.message);process.exitCode=1});
