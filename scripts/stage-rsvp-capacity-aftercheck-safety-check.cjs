const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {validateRequest}=require('./a06-stage-rsvp-capacity-aftercheck.cjs');
const {PURPOSE}=require('./a06-stage-rsvp-capacity-check.cjs');
const runId=crypto.randomUUID(),id=crypto.randomUUID(),aiEvent=crypto.randomUUID();
const fixture={id,email:`a06-rsvp-first-${runId}@qa.invalid`,token:'fixture-token'};
const state={runId,fixtures:[fixture],aiEvent,anon:'anon',service:'service'};
const rpc='/rest/v1/rpc/set_beta_synthetic_activity_interaction';
const body={activity_id_value:aiEvent,interaction_type_value:'rsvp',enabled_value:true};
const request=(route,method='POST',value=body,token=fixture.token,s=state)=>validateRequest(route,{method,body:value,token},s);
test('Aftercheck restricts HTTP to Auth and fixture AI capacity RPCs',()=>{
  request(rpc);request('/rest/v1/rpc/beta_synthetic_activity_engagement','POST',{activity_ids:[aiEvent]});
  for(const route of ['/rest/v1/event_rsvps','/rest/v1/profiles','/rest/v1/rpc/get_event_rsvp_summaries','/rest/v1/rpc/other'])assert.throws(()=>request(route));
});
test('Other origins, fixture targets, actors and extra RPC parameters refused',()=>{
  for(const route of ['https://other.example'+rpc,'//other.example'+rpc,rpc+'?extra=1'])assert.throws(()=>request(route));
  for(const patch of [{activity_id_value:crypto.randomUUID()},{interaction_type_value:'like'},{user_id:id},{enabled_value:'true'}])assert.throws(()=>request(rpc,'POST',{...body,...patch}));
  assert.throws(()=>request(rpc,'POST',body,'unknown'));
  assert.throws(()=>request('/rest/v1/rpc/beta_synthetic_activity_engagement','POST',{activity_ids:[aiEvent,crypto.randomUUID()]}));
});
test('Service credential cannot mutate content or unvalidated accounts',()=>{
  assert.throws(()=>request(rpc,'POST',body,state.service));
  assert.throws(()=>request(`/auth/v1/admin/users/${id}`,'DELETE',undefined,state.service));
  request(`/auth/v1/admin/users/${id}`,'DELETE',undefined,state.service,{...state,fixtures:[{...fixture,cleanupValidated:true}]});
  const create={email:fixture.email,password:'test-only',email_confirm:true,user_metadata:{purpose:PURPOSE,run_id:runId,display_name:'RSVP fixture'}};
  request('/auth/v1/admin/users','POST',create,state.service);
  assert.throws(()=>request('/auth/v1/admin/users','POST',{...create,app_metadata:{role:'admin'}},state.service));
});
test('Controlled race requires actual blocking and bounded rollback cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-rsvp-capacity-aftercheck.cjs'),'utf8');
  for(const part of ['pg_blocking_pids($1)','blockers.includes(pidA)','i<60','await a.query(mode===','if(pending)await pending','await b.query(\'rollback\').catch','result.beforeFingerprint===result.afterFingerprint','validateApplied(after','Object.values(residue).every(n=>n===0)'])assert.ok(source.includes(part),part);
  assert.ok(source.indexOf("check(mode+': second request is blocked")<source.indexOf("await a.query(mode==='winner-rollback'"));
});
