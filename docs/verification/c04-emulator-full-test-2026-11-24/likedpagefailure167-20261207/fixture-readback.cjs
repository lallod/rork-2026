const fs=require('fs'),assert=require('assert/strict');
const {connection}=require('../scripts/integration-assurance-stage.cjs'),{snapshot}=require('../scripts/c05-worker-rejection-acceptance.cjs');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/likedpagefailure167-20261207/';
const A='c2741ba3-9008-4a59-8e74-8c493faf8521',B='40684b8a-e94a-4bfc-94c1-9501d48b98c3';
const fixtures=Array.from({length:20},(_,i)=>({id:'15816700-0000-4000-8000-20261207'+String(i+1).padStart(4,'0'),body:'N158 LIKED PAGE '+String(i+1).padStart(2,'0')+'. Fictional private staging content. Complete detail for item '+String(i+1).padStart(2,'0')+'.'}));
const AI='9f6e3530-c4b3-44d1-bc82-8efff79c587b';
const ids=fixtures.map(x=>x.id),[mode,label=mode]=process.argv.slice(2);assert(['baseline','prepare','read','trim','cleanup','final'].includes(mode));assert(/^[a-z0-9-]+$/.test(label));assert(!fs.existsSync(dir+label+'.json'));
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json')),write=(n,v)=>fs.writeFileSync(dir+n+'.json',JSON.stringify(v,null,2)+'\n',{flag:'wx'});
async function member(db,id){await db.query('set local role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claims',$2,true)",[id,JSON.stringify({sub:id,role:'authenticated',aal:'aal1'})]);}
async function authHashes(db){return(await db.query("select u.id,k.key column_name,encode(sha256(convert_to(k.value::text,'UTF8')),'hex') sha256 from auth.users u cross join lateral jsonb_each(to_jsonb(u)) k order by u.id,k.key")).rows;}
async function rows(db,table){return(await db.query('select to_jsonb(t) row from '+table+' t order by to_jsonb(t)::text')).rows.map(x=>x.row);}
(async()=>{const protectedState=['baseline','prepare','final'].includes(mode)?await snapshot():null;const db=connection();await db.connect();try{
 await db.query(['baseline','read','final'].includes(mode)?'begin read only':'begin');assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,[{project_ref:'jajzwkfwuoxkvisvznet',environment:'staging'}]);
 for(const [id,alias]of[[A,'A'],[B,'B']])assert.deepEqual((await db.query('select role,bio from profiles where user_id=$1',[id])).rows,[{role:'member',bio:`STAGING TEST ${alias}. Fictional adult profile for app testing only.`}]);
 let posts=(await db.query('select to_jsonb(t) row from posts t where id=any($1::uuid[]) order by created_at desc,id',[ids])).rows.map(x=>x.row);
 const allReactions=await rows(db,'post_reactions'),reactions=allReactions.filter(x=>ids.includes(x.post_id));
 const aiPost=(await db.query('select to_jsonb(t) row from beta_synthetic_activities t where id=$1',[AI])).rows[0]?.row;assert.equal(aiPost?.seed_key,'bashur50-post-001');assert.equal(aiPost.status,'available');
 const allSynthetic=await rows(db,'beta_synthetic_activity_interactions'),mineSynthetic=allSynthetic.filter(x=>x.user_id===A&&x.activity_id===AI&&x.interaction_type==='like');
 const others={aiPost,synthetic:allSynthetic.filter(x=>!mineSynthetic.includes(x)),posts:(await rows(db,'posts')).filter(x=>!ids.includes(x.id)),reactions:allReactions.filter(x=>!ids.includes(x.post_id)),saves:await rows(db,'saved_items'),notifications:await rows(db,'notifications'),follows:await rows(db,'profile_follows')};
 let result={at:new Date().toISOString(),caseId:'N158',mode};
 if(mode==='baseline'){assert.equal(mineSynthetic.length,0);assert.equal(posts.length,0);assert.equal(reactions.length,0);assert(!allReactions.some(x=>x.user_id===A));Object.assign(result,{result:'PASS',protected:protectedState,authColumns:await authHashes(db),others});}
 else {const base=read('baseline');assert.deepEqual(others,base.others);
  if(mode==='prepare'){
   assert.deepEqual(protectedState,base.protected);assert.equal(mineSynthetic.length,0);assert.equal(posts.length,0);assert.equal(reactions.length,0);await member(db,A);
   for(const [i,f]of fixtures.entries()){await db.query("insert into posts(id,author_id,body,visibility,post_type,status,created_at) values($1,$2,$3,'private','text','approved',transaction_timestamp()-$4*interval '1 second')",[f.id,A,f.body,i]);await db.query("insert into post_reactions(user_id,post_id,reaction,created_at) values($1,$2,'like',transaction_timestamp()-$3*interval '1 second')",[A,f.id,i]);}
   const aiReceipt=(await db.query("select public.set_beta_synthetic_activity_interaction($1,'like',true,'like') value",[AI])).rows[0].value;assert.equal(aiReceipt.enabled,true);
   await db.query('reset role');
   const preparedSynthetic=(await rows(db,'beta_synthetic_activity_interactions')).filter(x=>x.user_id===A&&x.activity_id===AI&&x.interaction_type==='like');assert.equal(preparedSynthetic.length,1);
   posts=(await db.query('select to_jsonb(t) row from posts t where id=any($1::uuid[]) order by created_at desc,id',[ids])).rows.map(x=>x.row);assert.deepEqual(posts.map(x=>x.id),ids);
   const preparedReactions=(await rows(db,'post_reactions')).filter(x=>ids.includes(x.post_id));assert.equal(preparedReactions.length,20);await member(db,B);assert.equal((await db.query('select count(*)::int n from posts where id=any($1::uuid[])',[ids])).rows[0].n,0);
   Object.assign(result,{result:'PRIVATE_20_POSTS_AND_21_MIXED_LIKES_PREPARED',posts,reactions:preparedReactions,syntheticLike:preparedSynthetic,memberBVisibleRows:0,method:'Existing authenticated-member-role fixture procedure, not native author/like acceptance.'});
  }else if(mode==='final'){assert.equal(mineSynthetic.length,0);
   assert.equal(posts.length,0);assert.equal(reactions.length,0);const changedTables=Object.keys(protectedState.tables).filter(k=>JSON.stringify(protectedState.tables[k])!==JSON.stringify(base.protected.tables[k]));assert(changedTables.every(k=>k==='auth.users'));
   for(const k of ['admins','sessions','schema','schedules'])assert.deepEqual(protectedState[k],base.protected[k]);const authColumns=await authHashes(db);assert.equal(authColumns.length,base.authColumns.length);
   const changedAuthFields=authColumns.filter((x,i)=>{assert.equal(x.id,base.authColumns[i].id);assert.equal(x.column_name,base.authColumns[i].column_name);return x.sha256!==base.authColumns[i].sha256}).map(({id,column_name})=>({id,column_name}));assert(changedAuthFields.every(x=>x.id===A&&x.column_name==='updated_at'));
   Object.assign(result,{result:'PASS_SCOPED_RESTORATION',remainingFixtureRows:0,protectedTablesCompared:Object.keys(protectedState.tables).length,changedTables,changedAuthFields,protected:protectedState,authColumns});
  }else{
   const prepared=read('prepare');assert.deepEqual(mineSynthetic,prepared.syntheticLike);const trimmed=fs.existsSync(dir+'trim.json'),expectedIds=trimmed?ids.slice(0,20):ids;
   assert.deepEqual(posts,prepared.posts.filter(x=>expectedIds.includes(x.id)));assert.deepEqual(reactions,prepared.reactions.filter(x=>expectedIds.includes(x.post_id)));
   for(const f of fixtures.filter(x=>expectedIds.includes(x.id))){const row=posts.find(x=>x.id===f.id);assert.equal(row.author_id,A);assert.equal(row.body,f.body);assert.equal(row.visibility,'private');assert.equal(row.deleted_at,null);}
   if(mode==='trim'||mode==='cleanup'){assert.equal(mode,'cleanup');assert.equal((await db.query("delete from beta_synthetic_activity_interactions where user_id=$1 and activity_id=$2 and interaction_type='like'",[A,AI])).rowCount,1);
    if(mode==='trim')assert(!trimmed);const removeIds=mode==='trim'?ids.slice(20):expectedIds;
    for(const table of ['post_comments','post_media','post_hides'])assert.equal((await db.query('select count(*)::int n from '+table+' where post_id=any($1::uuid[])',[removeIds])).rows[0].n,0);
    assert.equal((await db.query('delete from post_reactions where user_id=$1 and post_id=any($2::uuid[])',[A,removeIds])).rowCount,removeIds.length);
    for(const f of fixtures.filter(x=>removeIds.includes(x.id)))assert.equal((await db.query("delete from posts where id=$1 and author_id=$2 and body=$3 and visibility='private'",[f.id,A,f.body])).rowCount,1);
    Object.assign(result,{result:mode==='trim'?'EXACT_OLDEST_21_FIXTURES_REMOVED':'EXACT_REMAINING_FIXTURES_REMOVED',removedPostIds:removeIds,removedLikeCount:removeIds.length,remainingFixturePosts:expectedIds.length-removeIds.length});
   }else{await member(db,A);assert.equal((await db.query('select count(*)::int n from posts where id=any($1::uuid[])',[ids])).rows[0].n,expectedIds.length);await member(db,B);assert.equal((await db.query('select count(*)::int n from posts where id=any($1::uuid[])',[ids])).rows[0].n,0);Object.assign(result,{result:'PASS_EXACT_ROWS_UNCHANGED',postCount:posts.length,reactionCount:reactions.length,memberBVisibleRows:0,ids:expectedIds});}
  }
 }
 await db.query(['baseline','read','final'].includes(mode)?'rollback':'commit');result.finishedAt=new Date().toISOString();write(label,result);console.log(JSON.stringify({mode,result:result.result,postCount:result.postCount,removedLikeCount:result.removedLikeCount,changedTables:result.changedTables,changedAuthFields:result.changedAuthFields}));
 }catch(e){await db.query('rollback').catch(()=>{});throw e;}finally{await db.end();}})().catch(e=>{console.error(e.message);process.exitCode=1});
