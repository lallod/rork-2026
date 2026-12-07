const fs=require('fs'),assert=require('assert/strict');
const {connection}=require('../scripts/integration-assurance-stage.cjs'),{snapshot}=require('../scripts/c05-worker-rejection-acceptance.cjs');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedmutation169-20261207/';
const A='c2741ba3-9008-4a59-8e74-8c493faf8521',B='40684b8a-e94a-4bfc-94c1-9501d48b98c3';
const fixtures=Array.from({length:21},(_,i)=>({id:'16016900-0000-4000-8000-20261207'+String(i+1).padStart(4,'0'),body:'N160 MUTATION '+String(i+1).padStart(2,'0')+'. Fictional private staging content. Complete detail for item '+String(i+1).padStart(2,'0')+'.',status:'approved'})),ids=fixtures.map(x=>x.id);
const [mode,label=mode]=process.argv.slice(2);assert(['baseline','prepare','read','reject','restore','cleanup','final'].includes(mode));assert(/^[a-z0-9-]+$/.test(label));assert(!fs.existsSync(dir+label+'.json'));
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json')),write=(n,v)=>fs.writeFileSync(dir+n+'.json',JSON.stringify(v,null,2)+'\n',{flag:'wx'});
async function member(db,id){await db.query('set local role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',$2,true)",[id,JSON.stringify({sub:id,role:'authenticated',aal:'aal1'})]);}
async function authHashes(db){return(await db.query("select u.id,k.key column_name,encode(sha256(convert_to(k.value::text,'UTF8')),'hex') sha256 from auth.users u cross join lateral jsonb_each(to_jsonb(u)) k order by u.id,k.key")).rows;}
async function rows(db,table){return(await db.query('select to_jsonb(t) row from '+table+' t order by to_jsonb(t)::text')).rows.map(x=>x.row);}
(async()=>{const protectedState=['baseline','prepare','final'].includes(mode)?await snapshot():null;const db=connection();await db.connect();try{
 await db.query(['baseline','read','final'].includes(mode)?'begin read only':'begin');assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,[{project_ref:'jajzwkfwuoxkvisvznet',environment:'staging'}]);
 for(const [id,alias]of[[A,'A'],[B,'B']])assert.deepEqual((await db.query('select role,bio from profiles where user_id=$1',[id])).rows,[{role:'member',bio:`STAGING TEST ${alias}. Fictional adult profile for app testing only.`}]);
 let posts=(await db.query('select to_jsonb(t) row from posts t where id=any($1::uuid[]) order by created_at desc,id',[ids])).rows.map(x=>x.row);
 const allReactions=await rows(db,'post_reactions'),reactions=allReactions.filter(x=>ids.includes(x.post_id));
 const others={posts:(await rows(db,'posts')).filter(x=>!ids.includes(x.id)),reactions:allReactions.filter(x=>!ids.includes(x.post_id)),synthetic:await rows(db,'beta_synthetic_activity_interactions'),saves:await rows(db,'saved_items'),notifications:await rows(db,'notifications'),follows:await rows(db,'profile_follows')};
 let result={at:new Date().toISOString(),caseId:'N160',mode};
 if(mode==='baseline'){assert.equal(posts.length,0);assert.equal(reactions.length,0);assert(!allReactions.some(x=>x.user_id===A));assert(!others.synthetic.some(x=>x.user_id===A&&x.interaction_type==='like'));Object.assign(result,{result:'PASS',protected:protectedState,authColumns:await authHashes(db),others});}
 else {const base=read('baseline');assert.deepEqual(others,base.others);
  if(mode==='prepare'){
   assert.deepEqual(protectedState,base.protected);assert.equal(posts.length,0);assert.equal(reactions.length,0);await member(db,A);
   for(const [i,f]of fixtures.entries()){await db.query("insert into posts(id,author_id,body,visibility,post_type,status,created_at) values($1,$2,$3,'private','text','approved',transaction_timestamp()-$4*interval '1 second')",[f.id,A,f.body,i]);await db.query("insert into post_reactions(user_id,post_id,reaction,created_at) values($1,$2,'like',transaction_timestamp()-$3*interval '1 second')",[A,f.id,i]);}
   await db.query('reset role');
   posts=(await db.query('select to_jsonb(t) row from posts t where id=any($1::uuid[]) order by created_at desc,id',[ids])).rows.map(x=>x.row);assert.deepEqual(posts.map(x=>x.id),ids);assert.deepEqual(posts.map(x=>x.status),fixtures.map(x=>x.status));
   const preparedReactions=(await rows(db,'post_reactions')).filter(x=>ids.includes(x.post_id));assert.equal(preparedReactions.length,21);
   await member(db,A);const rawLikes=(await db.query('select post_id from post_reactions where user_id=$1 and post_id=any($2::uuid[]) order by created_at desc',[A,ids])).rows.map(x=>x.post_id);assert.deepEqual(rawLikes,ids);const visible=(await db.query("select id from posts where id=any($1::uuid[]) and status='approved' and deleted_at is null order by created_at desc",[ids])).rows.map(x=>x.id);assert.deepEqual(visible,ids);
   await member(db,B);assert.equal((await db.query('select count(*)::int n from posts where id=any($1::uuid[])',[ids])).rows[0].n,0);
   Object.assign(result,{result:'PRIVATE_21_APPROVED_LIKES_PREPARED',posts,reactions:preparedReactions,rawReactionIds:rawLikes,eligibleIds:visible,memberBVisibleRows:0,method:'Controlled private fixture setup; existing authenticated member inserts/likes, later exact first-post status transition using staging procedure. No moderator UI/publication acceptance.'});
  }else if(mode==='final'){
   assert.equal(posts.length,0);assert.equal(reactions.length,0);const changedTables=Object.keys(protectedState.tables).filter(k=>JSON.stringify(protectedState.tables[k])!==JSON.stringify(base.protected.tables[k]));assert(changedTables.every(k=>k==='auth.users'));
   for(const k of ['admins','sessions','schema','schedules'])assert.deepEqual(protectedState[k],base.protected[k]);const authColumns=await authHashes(db);assert.equal(authColumns.length,base.authColumns.length);
   const changedAuthFields=authColumns.filter((x,i)=>{assert.equal(x.id,base.authColumns[i].id);assert.equal(x.column_name,base.authColumns[i].column_name);return x.sha256!==base.authColumns[i].sha256}).map(({id,column_name})=>({id,column_name}));assert(changedAuthFields.every(x=>x.id===A&&x.column_name==='updated_at'));
   Object.assign(result,{result:'PASS_SCOPED_RESTORATION',remainingFixtureRows:0,protectedTablesCompared:Object.keys(protectedState.tables).length,changedTables,changedAuthFields,protected:protectedState,authColumns});
  }else{
   const prepared=read('prepare');const changed=posts.filter((row,i)=>JSON.stringify(row)!==JSON.stringify(prepared.posts[i]));
   assert.equal(posts.length,21);assert(changed.every(x=>x.id===ids[0]));
   for(let i=0;i<posts.length;i++){const {status,updated_at,...rest}=posts[i],{status:priorStatus,updated_at:priorTime,...priorRest}=prepared.posts[i];assert.deepEqual(rest,priorRest);assert(i===0?['approved','rejected'].includes(status):status===priorStatus);}
   const rejected=posts[0].status==='rejected';const expectedIds=rejected?ids.slice(1):ids;
   assert.deepEqual(reactions,prepared.reactions);
   for(const f of fixtures){const row=posts.find(x=>x.id===f.id);assert.equal(row.author_id,A);assert.equal(row.body,f.body);assert.equal(row.visibility,'private');assert.equal(row.status,f.id===ids[0]&&rejected?'rejected':'approved');assert.equal(row.deleted_at,null);}
   if(mode==='reject'||mode==='restore'){
    assert.equal(rejected,mode==='restore');const f=fixtures[0],target=mode==='reject'?'rejected':'approved';
    assert.equal((await db.query("update posts set status=$1 where id=$2 and author_id=$3 and body=$4 and visibility='private' and status=$5",[target,f.id,A,f.body,rejected?'rejected':'approved'])).rowCount,1);
    Object.assign(result,{result:'EXACT_FIRST_POST_'+target.toUpperCase(),changedPostId:f.id,changedStatus:target,remainingEligibleCount:target==='approved'?21:20});
   }else if(mode==='cleanup'){
    for(const table of ['post_comments','post_media','post_hides'])assert.equal((await db.query('select count(*)::int n from '+table+' where post_id=any($1::uuid[])',[ids])).rows[0].n,0);
    assert.equal((await db.query('delete from post_reactions where user_id=$1 and post_id=any($2::uuid[])',[A,ids])).rowCount,21);
    for(const f of fixtures)assert.equal((await db.query("delete from posts where id=$1 and author_id=$2 and body=$3 and visibility='private' and status=$4",[f.id,A,f.body,f.id===ids[0]&&rejected?'rejected':'approved'])).rowCount,1);
    Object.assign(result,{result:'EXACT_FIXTURES_REMOVED',removedPostIds:ids,removedLikeCount:21,remainingFixturePosts:0});
   }else{await member(db,A);const eligibleIds=(await db.query("select id from posts where id=any($1::uuid[]) and status='approved' and deleted_at is null order by created_at desc",[ids])).rows.map(x=>x.id);assert.deepEqual(eligibleIds,expectedIds);const rawCount=(await db.query('select count(*)::int n from post_reactions where user_id=$1 and post_id=any($2::uuid[])',[A,ids])).rows[0].n;assert.equal(rawCount,21);await member(db,B);assert.equal((await db.query('select count(*)::int n from posts where id=any($1::uuid[])',[ids])).rows[0].n,0);Object.assign(result,{result:'PASS_EXACT_ROWS_UNCHANGED',postCount:posts.length,reactionCount:reactions.length,memberBVisibleRows:0,eligibleIds,rawCount});}
  }
 }
 await db.query(['baseline','read','final'].includes(mode)?'rollback':'commit');result.finishedAt=new Date().toISOString();write(label,result);console.log(JSON.stringify({mode,result:result.result,postCount:result.postCount,eligibleCount:result.eligibleIds?.length,removedLikeCount:result.removedLikeCount,changedTables:result.changedTables,changedAuthFields:result.changedAuthFields}));
 }catch(e){await db.query('rollback').catch(()=>{});throw e;}finally{await db.end();}})().catch(e=>{console.error(e.message);process.exitCode=1});
