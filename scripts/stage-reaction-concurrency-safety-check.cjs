const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {statement,TABLES,supportsSelection,requiresContention}=require('./lib/reaction-concurrency-probe.cjs');
const {validateRequest}=require('./a06-stage-reaction-concurrency-check.cjs');
const id=crypto.randomUUID(),user=crypto.randomUUID(),parent=crypto.randomUUID();
test('Boolean repeat is a no-op, not a row-locking replacement',()=>{
  const real={table:'beta_synthetic_post_comment_reactions'};
  assert.equal(requiresContention(real,'replace'),false);assert.equal(requiresContention(real,'replace-remove'),false);
  assert.equal(requiresContention(real,'duplicate-commit'),true);assert.equal(requiresContention(real,'duplicate-rollback'),true);
  assert.equal(requiresContention({table:'post_reactions'},'replace'),true);
});
test('Replacement scenarios respect existing like-only controls',()=>{
  for(const table of Object.keys(TABLES))assert.equal(supportsSelection({table}),['post_reactions','beta_synthetic_activity_interactions'].includes(table));
});
test('Reaction statements allow only six known tables and exact columns',()=>{
  for(const [table,column]of Object.entries(TABLES))for(const enabled of [true,false]){
    const q=statement({table,column,id,parent},user,enabled,'love');assert.ok(q.text);assert.ok(q.values.includes(id));
  }
  for(const table of ['profiles','posts','post_reactions;delete from auth.users'])assert.throws(()=>statement({table,column:'post_id',id},user,true));
  assert.throws(()=>statement({table:'post_reactions',column:'user_id',id},user,true));
});
test('Values remain bound and invalid actors, states and reactions are refused',()=>{
  const target={table:'post_reactions',column:'post_id',id};
  assert.throws(()=>statement(target,'invalid',true));assert.throws(()=>statement(target,user,'yes'));assert.throws(()=>statement(target,user,true,'invalid'));
  const q=statement(target,user,true,'love');assert.ok(!q.text.includes(id)&&!q.text.includes(user));assert.deepEqual(q.values,[id,user,'love']);
});
const s={runId:crypto.randomUUID(),fixtures:[{id:user,token:'member'}],anon:'anon',service:'service',ids:{post:id,comment:crypto.randomUUID(),story:crypto.randomUUID(),realComment:crypto.randomUUID(),wrongParent:parent},targets:{post_reactions:id,posts:id}};
const req=(route,method,body,token='member')=>validateRequest(route,{method,body,token},s);
test('HTTP permits exact fixture reactions and bounded engagement read',()=>{
  req('/rest/v1/post_reactions?on_conflict=post_id,user_id','POST',{post_id:id,user_id:user,reaction:'like'});
  req('/rest/v1/post_reactions?post_id=eq.'+id+'&user_id=eq.'+user,'DELETE');
  req('/rest/v1/rpc/beta_synthetic_activity_engagement','POST',{activity_ids:[id,s.ids.story,s.ids.comment]});
  assert.throws(()=>req('/rest/v1/rpc/beta_synthetic_activity_engagement','POST',{activity_ids:[parent]}));
  assert.throws(()=>req('/rest/v1/post_reactions','DELETE'));
  assert.throws(()=>req('/rest/v1/profiles','DELETE'));
});
test('HTTP denies service/unknown credentials and foreign origins',()=>{
  const route='/rest/v1/post_reactions?post_id=eq.'+id+'&user_id=eq.'+user;
  for(const token of ['service','anon','unknown',''])assert.throws(()=>req(route,'DELETE',undefined,token));
  for(const route of ['https://example.org/rest/v1/profiles','//example.org/rest/v1/profiles'])assert.throws(()=>req(route,'DELETE'));
});
test('Probe uses actual blocking evidence and always releases both transactions',()=>{
  const code=fs.readFileSync(require.resolve('./lib/reaction-concurrency-probe.cjs'),'utf8');
  for(const part of ['pg_blocking_pids','ordinary(a,first)','ordinary(b,','if(pending)await pending',"a.query('rollback')","b.query('rollback')",'new Set(actual.map(r=>r.user_id))'])assert.ok(code.includes(part),part);
});
test('Aftercheck validates active package, non-admin fixtures and unchanged cleanup snapshot',()=>{
  const code=fs.readFileSync(require.resolve('./a06-stage-reaction-concurrency-check.cjs'),'utf8');
  for(const part of ['validateApplied(before','validateApplied(after','validateFixture(rows[0]','result.afterFingerprint===result.beforeFingerprint','Object.values(residue).every(n=>n===0)','actor.app.post','actor.app.ai.fetchSyntheticActivityEngagement'])assert.ok(code.includes(part),part);
  assert.doesNotMatch(code,/alter table|create or replace function|update public\.feature_flags/i);
});
