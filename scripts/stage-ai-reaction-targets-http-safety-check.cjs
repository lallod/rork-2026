const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {validateRequest}=require('./a06-stage-ai-reaction-targets-check.cjs');
const id=crypto.randomUUID();
const ids=Object.fromEntries(['comment','post','story','realComment','wrongParent'].map(k=>[k,crypto.randomUUID()]));
const state={runId:crypto.randomUUID(),fixtures:[{id,token:'fixture-token'}],anon:'anon',service:'service',ids};
const ai='/rest/v1/rpc/set_beta_synthetic_activity_interaction',real='/rest/v1/rpc/set_beta_synthetic_post_comment_reaction';
const aiBody={activity_id_value:ids.comment,interaction_type_value:'like',enabled_value:true,reaction_value:'love'};
const realBody={comment_id_value:ids.realComment,post_activity_id_value:ids.post,liked_value:true};
const request=(url,body,token='fixture-token',method='POST',s=state)=>validateRequest(url,{method,body,token},s);
test('Only two fixture-scoped reaction RPCs are allowed',()=>{
  for(const target of [ids.comment,ids.post,ids.story])request(ai,{...aiBody,activity_id_value:target});
  request(ai,{...aiBody,enabled_value:false});request(real,realBody);request(real,{...realBody,liked_value:false});
  request(real,{...realBody,post_activity_id_value:ids.wrongParent});
  for(const url of ['/rest/v1/profiles','/rest/v1/beta_synthetic_activity_interactions','/rest/v1/rpc/report_content'])assert.throws(()=>request(url,aiBody));
});
test('Rejects other origins, target rewriting, unrelated operations and extra fields',()=>{
  for(const url of ['https://example.org'+ai,'//example.org'+ai,ai+'?x=1'])assert.throws(()=>request(url,aiBody));
  for(const body of [{...aiBody,activity_id_value:crypto.randomUUID()},{...aiBody,interaction_type_value:'rsvp'},{...aiBody,user_id:id},{...aiBody,enabled_value:'true'},{...aiBody,reaction_value:'invalid'}])assert.throws(()=>request(ai,body));
  for(const body of [{...realBody,comment_id_value:crypto.randomUUID()},{...realBody,post_activity_id_value:crypto.randomUUID()},{...realBody,user_id:id},{...realBody,liked_value:1}])assert.throws(()=>request(real,body));
  assert.throws(()=>request(ai,aiBody,'fixture-token','DELETE'));
});
test('Missing, service and unknown tokens cannot mutate reactions; Auth deletion requires fixture verification',()=>{
  for(const token of ['service','anon','unknown',''])assert.throws(()=>request(ai,aiBody,token));
  assert.throws(()=>validateRequest(ai,{method:'POST',body:aiBody},{...state,fixtures:[{id}]}));
  assert.throws(()=>request('/auth/v1/admin/users/'+id,undefined,'service','DELETE'));
  request('/auth/v1/admin/users/'+id,undefined,'service','DELETE',{...state,fixtures:[{id,cleanupValidated:true}]});
});
test('Aftercheck pins active candidate, uses app RPC and independently verifies cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-ai-reaction-targets-check.cjs'),'utf8');
  for(const value of ['validateApplied(before','validateApplied(after','validateFixture(rows[0]','result.afterFingerprint===result.beforeFingerprint','Object.values(residue).every(n=>n===0)',"redirect:'error'",'AbortSignal.timeout(20000)','actor.app.ai.setSyntheticActivityInteraction','where id=$1 and identity_key=$2',"['new','replace','remove']"])assert.ok(source.includes(value),value);
  assert.doesNotMatch(source,/update public\.feature_flags|alter table|create or replace function/i);
});
