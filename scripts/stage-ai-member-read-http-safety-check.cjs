const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const {validateRequest,validateReadDefinitions,appReads,TYPES,RPCS}=require('./a06-stage-ai-member-read-check.cjs');
const ids=Object.fromEntries(['answer','review','question','service'].map(k=>[k,crypto.randomUUID()]));
const f={id:crypto.randomUUID(),token:'fixture'},state={runId:crypto.randomUUID(),fixtures:[f],anon:'anon',service:'service',ids};
const request=(route,body,token=f.token,method='POST',s=state)=>validateRequest(route,{body,token,method},s),prefix='/rest/v1/rpc/';
test('Four read projections and parent engagement are fixture-bounded',()=>{
  for(const t of TYPES){
    request(prefix+t.list,{[t.field+'_value']:ids[t.parent],result_limit:100});
    request(prefix+t.count,{[t.field+'s']:[ids[t.parent]]});
    request(prefix+'beta_synthetic_activity_engagement',{activity_ids:[ids[t.parent]]});
    request('/rest/v1/'+t.table+'?id=eq.'+ids[t.key]+'&select=id',undefined,'anon','GET');
    assert.throws(()=>request(prefix+t.list,{[t.field+'_value']:crypto.randomUUID(),result_limit:100}));
    for(const values of [[],[crypto.randomUUID()],[ids[t.parent],ids[t.parent]]])assert.throws(()=>request(prefix+t.count,{[t.field+'s']:values}));
    for(const patch of [{result_limit:500},{user_id:f.id}])assert.throws(()=>request(prefix+t.list,{[t.field+'_value']:ids[t.parent],result_limit:100,...patch}));
  }
  for(const route of [prefix+'create_beta_synthetic_question_answer','/rest/v1/profiles',prefix+'report_content'])assert.throws(()=>request(route,{}));
});
test('No privileged reads, unknown origins or broad table queries',()=>{
  const t=TYPES[0],body={[t.field+'_value']:ids[t.parent],result_limit:100},route=prefix+t.list;
  for(const token of ['service','unknown',''])assert.throws(()=>request(route,body,token));
  assert.throws(()=>validateRequest(route,{method:'POST',body},{...state,fixtures:[{id:f.id}]}));
  for(const url of ['https://example.org'+route,'//example.org'+route,route+'?x=1'])assert.throws(()=>request(url,body));
  for(const suffix of ['', '?select=id', '?id=eq.'+crypto.randomUUID()+'&select=id','?id=eq.'+ids.answer+'&select=*','?id=eq.'+ids.answer+'&select=id&limit=1'])
    assert.throws(()=>request('/rest/v1/'+t.table+suffix,undefined,f.token,'GET'));
  assert.throws(()=>request('/rest/v1/'+t.table+'?id=eq.'+ids.answer+'&select=id',undefined,f.token,'DELETE'));
});
test('Auth cleanup requires verified disposable identity',()=>{
  const route='/auth/v1/admin/users/'+f.id;
  assert.throws(()=>request(route,undefined,'service','DELETE'));
  request(route,undefined,'service','DELETE',{...state,fixtures:[{...f,cleanupValidated:true}]});
});
test('Deployed bodies must match inspected four-function source',()=>{
  const source=fs.readFileSync('supabase/migrations/202608290006_keep_member_ai_responses_visible_to_author.sql','utf8');
  const functions=RPCS.map(proname=>{
    const part=source.slice(source.indexOf('create or replace function public.'+proname+'('));
    const body=part.slice(part.indexOf('as $$')+5,part.indexOf('$$;',part.indexOf('as $$')+5));
    return {proname,definition:'AS $function$'+body+'$function$'};
  });
  validateReadDefinitions({functions});
  functions[0].definition='AS $function$ select true $function$';assert.throws(()=>validateReadDefinitions({functions}));
});
test('Actual parser and aggregate source executes with correct counts/weighted rating',async()=>{
  const client={async rpc(name,body){
    request(prefix+name,body);
    if(name==='beta_synthetic_activity_engagement')return {data:[],error:null};
    if(name===TYPES[0].count)return {data:[{question_activity_id:ids.question,answer_count:1}],error:null};
    if(name===TYPES[1].count)return {data:[{service_activity_id:ids.service,review_count:1,rating_average:5}],error:null};
    throw Error(name);
  }};
  const app=appReads(client,f),actor={id:crypto.randomUUID(),name:'AI fixture'};
  const answer={id:ids.answer,questionId:'ai:'+ids.question,authorId:f.id,body:'text',createdAt:new Date().toISOString()};
  const review={id:ids.review,serviceId:'ai:'+ids.service,authorId:f.id,rating:5,body:'text',createdAt:answer.createdAt};
  assert.equal(app.answer.syntheticMemberAnswerRows([{answer}])[0].id,ids.answer);
  assert.equal(app.review.syntheticMemberServiceReviewRows([{review}])[0].rating,5);
  const questions=await app.answer.mapSyntheticQuestionsWithMemberState([{id:'ai:'+ids.question,actor,answersCount:2}]);
  assert.equal(questions[0].answersCount,3);
  const services=await app.review.mapSyntheticServicesWithMemberState([{id:'ai:'+ids.service,actor,reviews:2,rating:4}]);
  assert.equal(services[0].reviews,3);assert.equal(services[0].rating,4.3);
});
test('Probe preserves schema/flags, captures both new tables and independently checks cleanup',()=>{
  const source=fs.readFileSync(require.resolve('./a06-stage-ai-member-read-check.cjs'),'utf8');
  for(const text of ['validateApplied(before.active','validateReadDefinitions(before)','validateApplied(after.active','validateFixture(rows[0]',
    'result.afterFingerprint===result.beforeFingerprint','Object.values(residue).every(n=>n===0)','as ai_answers','as ai_reviews',
    'where id=$1 and identity_key=$2',"redirect:'error'",'AbortSignal.timeout(20000)'])assert.ok(source.includes(text),text);
  assert.doesNotMatch(source,/update public\.feature_flags|alter table|db\.query\(sql\)|insert into supabase_migrations/i);
});

