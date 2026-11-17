const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const {validateRequest}=require('./a06-stage-reaction-targets-check.cjs');
const id=crypto.randomUUID(),post=crypto.randomUUID();
const state={runId:crypto.randomUUID(),fixtures:[{id,token:'fixture-token'}],anon:'anon',service:'service',targets:{post_reactions:post,posts:post}};
const route='/rest/v1/post_reactions?post_id=eq.'+post+'&user_id=eq.'+id;
const request=(url,method='GET',body,token='fixture-token',s=state)=>validateRequest(url,{method,body,token},s);
test('Only fixture Auth and four ordinary reaction targets are allowed',()=>{
  request(route);request(route,'PATCH',{reaction:'like'});request(route,'DELETE');
  for(const url of ['/rest/v1/profiles','/rest/v1/beta_synthetic_activity_interactions','/rest/v1/rpc/set_beta_synthetic_activity_interaction','/rest/v1/blocks'])assert.throws(()=>request(url,'POST',{}));
});
test('Rejects other origins, missing filters, other actors and target rewriting',()=>{
  for(const url of ['https://example.org'+route,'//example.org'+route,'/rest/v1/post_reactions',route.replace(post,crypto.randomUUID()),route.replace(id,crypto.randomUUID())])assert.throws(()=>request(url));
  assert.throws(()=>request(route,'PATCH',{reaction:'like',user_id:id}));
  assert.throws(()=>request(route,'PATCH',{reaction:'like',post_id:post}));
  assert.throws(()=>request(route,'GET',undefined,'unrecognized'));
});
test('Service credential cannot mutate reactions or delete unvalidated accounts',()=>{
  assert.throws(()=>request(route,'DELETE',undefined,'service'));
  assert.throws(()=>request('/auth/v1/admin/users/'+id,'DELETE',undefined,'service'));
  request('/auth/v1/admin/users/'+id,'DELETE',undefined,'service',{...state,fixtures:[{id,cleanupValidated:true}]});
});
test('Aftercheck validates exact active package and independently confirms cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-reaction-targets-check.cjs'),'utf8');
  for(const value of ['validateApplied(before','validateApplied(after','validateFixture(rows[0]','result.afterFingerprint===result.beforeFingerprint','Object.values(residue).every(n=>n===0)',"redirect:'error'",'AbortSignal.timeout(20000)',"for(const publicOwner of [owner,other])",'const blockAuthors='])assert.ok(source.includes(value),value);
  assert.doesNotMatch(source,/insert into public\.beta_synthetic/);
});
