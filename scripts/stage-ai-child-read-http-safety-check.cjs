const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {validateRequest,appReads,ACTIVITIES}=require('./a06-stage-ai-child-read-check.cjs');
const ids=Object.fromEntries([...ACTIVITIES.map(([key])=>key),'realComment'].map(key=>[key,crypto.randomUUID()]));
const f={id:crypto.randomUUID(),token:'fixture'},s={runId:crypto.randomUUID(),fixtures:[f],anon:'anon',service:'service',ids};
const prefix='/rest/v1/rpc/';
const bodies={
  beta_synthetic_public_activities:{activity_type_value:'post_comment',parent_activity_id_value:null,activity_id_value:ids.comment,result_limit:100},
  beta_synthetic_activity_engagement:{activity_ids:[ids.comment]},
  beta_synthetic_user_activity_ids:{interaction_type_value:'like',activity_type_value:'post_comment'},
  beta_synthetic_post_comments:{post_activity_id_value:ids.post,result_limit:100},
  beta_synthetic_post_comment_counts:{post_activity_ids:[ids.post]},
};
const request=(route,body,token=f.token,method='POST')=>validateRequest(route,{method,body,token},s);
test('Only five bounded read RPCs and fixture targets',()=>{
  for(const[name,body]of Object.entries(bodies)){
    request(prefix+name,body);request(prefix+name,body,'anon');
    assert.throws(()=>request(prefix+name,{...body,user_id:f.id}));
    assert.throws(()=>request(prefix+name+'?x=1',body));
    assert.throws(()=>request(prefix+name,body,f.token,'DELETE'));
  }
  request(prefix+'beta_synthetic_public_activities',{...bodies.beta_synthetic_public_activities,activity_id_value:null,parent_activity_id_value:ids.post});
  for(const route of ['/rest/v1/profiles',prefix+'set_beta_synthetic_activity_interaction',prefix+'report_content'])assert.throws(()=>request(route,{}));
});
test('Rejects unbounded, foreign, oversized and wrongly typed targets',()=>{
  const pub=bodies.beta_synthetic_public_activities;
  for(const patch of [{activity_id_value:null},{activity_id_value:crypto.randomUUID()},{activity_type_value:'answer'},{result_limit:500},{parent_activity_id_value:ids.post}]){
    assert.throws(()=>request(prefix+'beta_synthetic_public_activities',{...pub,...patch}));
  }
  for(const activity_ids of [[],[crypto.randomUUID()],[ids.post,ids.comment]])assert.throws(()=>request(prefix+'beta_synthetic_activity_engagement',{activity_ids}));
  for(const post_activity_ids of [[],[crypto.randomUUID()],[ids.post,ids.post]])assert.throws(()=>request(prefix+'beta_synthetic_post_comment_counts',{post_activity_ids}));
  assert.throws(()=>request(prefix+'beta_synthetic_post_comments',{post_activity_id_value:crypto.randomUUID(),result_limit:100}));
  assert.throws(()=>request(prefix+'beta_synthetic_user_activity_ids',{interaction_type_value:'save',activity_type_value:'post_comment'}));
});
test('Origin/token restrictions and validated Auth cleanup',()=>{
  for(const[name,body]of Object.entries(bodies)){
    for(const token of ['service','unknown',''])assert.throws(()=>request(prefix+name,body,token));
    for(const origin of ['https://example.org','//example.org'])assert.throws(()=>request(origin+prefix+name,body));
    assert.throws(()=>validateRequest(prefix+name,{method:'POST',body},{...s,fixtures:[{id:f.id}]}));
  }
  const route='/auth/v1/admin/users/'+f.id;
  assert.throws(()=>request(route,undefined,'service','DELETE'));
  validateRequest(route,{method:'DELETE',token:'service'},{...s,fixtures:[{...f,cleanupValidated:true}]});
});
test('Actual app read sources load and enforce fixture account scope',async()=>{
  const seen=[],client={async rpc(name,body){seen.push(name);request(prefix+name,body);return {data:[],error:null};}};
  const app=appReads(client,f);
  assert.equal((await app.activities.fetchSyntheticActivities('post_comment',{activityId:'ai:'+ids.comment},app.account)).length,0);
  assert.equal((await app.interactions.fetchSyntheticActivityEngagement(['ai:'+ids.comment],f.id)).size,0);
  assert.equal((await app.interactions.fetchSyntheticUserActivityIds('like',f.id,'post_comment')).length,0);
  assert.equal((await app.counts.addRealCommentCountsToSyntheticPosts([{id:'ai:'+ids.post,comments:2}]))[0].comments,2);
  await assert.rejects(()=>app.interactions.fetchSyntheticUserActivityIds('like',crypto.randomUUID(),'post_comment'));
  assert.deepEqual(seen,['beta_synthetic_public_activities','beta_synthetic_activity_engagement','beta_synthetic_user_activity_ids','beta_synthetic_post_comment_counts']);
});
test('Exact candidate and independent cleanup remain mandatory',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-ai-child-read-check.cjs'),'utf8');
  for(const value of ['validateApplied(before','validateApplied(after','validateFixture(rows[0]','result.afterFingerprint===result.beforeFingerprint',
    'Object.values(residue).every(n=>n===0)',"redirect:'error'",'AbortSignal.timeout(20000)','where id=$1 and identity_key=$2',
    "readChild(key,type,parent,1","readChild(key,type,parent,0","memberReads(1","memberReads(0"])assert.ok(source.includes(value),value);
  assert.doesNotMatch(source,/update public\.feature_flags|alter table|create or replace function/i);
});

