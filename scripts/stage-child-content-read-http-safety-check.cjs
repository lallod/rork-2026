const test=require('node:test'),assert=require('node:assert/strict');
const {validateRequest,appReads}=require('./a06-stage-child-content-read-check.cjs');
const s={anon:'anon',service:'secret',fixtures:[{id:'owner',token:'owner-token'},{id:'actor',token:'actor-token'}],ids:{post:'post',comment:'comment',question:'question',answer:'answer'}};
const req=(route,options={})=>validateRequest(route,{method:'GET',token:'actor-token',...options},s);
test('Only exact fixture-bounded child reads are allowed',()=>{
  for(const [table,key,parent,pkey]of [['post_comments','comment','post_id','post'],['answers','answer','question_id','question']]){
    req(`/rest/v1/${table}?select=id,body&id=eq.${key}`);
    req(`/rest/v1/${table}?select=${parent}&${parent}=eq.${pkey}&status=eq.approved&deleted_at=is.null`);
    for(const tail of ['',`&id=eq.foreign`,`&or=(id.eq.foreign)`,`&limit=1000`,`&select=*`])assert.throws(()=>req(`/rest/v1/${table}?select=id${tail}`));
    assert.throws(()=>req(`/rest/v1/${table}?select=id&id=eq.${key}&id=eq.foreign`));
  }
  for(const route of ['https://example.com/rest/v1/answers?select=id&id=eq.answer','//example.com','/rest/v1/profiles?select=id','/rest/v1/rpc/admin'])assert.throws(()=>req(route));
});
test('Service role, unknown identity and unapproved writes cannot reach content',()=>{
  const route='/rest/v1/post_comments?select=id,body&id=eq.comment';
  for(const token of ['secret','unknown',''])assert.throws(()=>req(route,{token}));
  for(const method of ['POST','DELETE','PUT'])assert.throws(()=>req(route,{method}));
  req(route,{method:'PATCH',body:{body:'A06 edited own child'}});
  req(route,{method:'PATCH',body:{deleted_at:'2026-09-29T00:00:00.000Z'}});
  for(const body of [{status:'approved'},{author_id:'owner'},{body:'wrong'},{body:'A06 edited own child',status:'approved'},{deleted_at:'invalid'}])assert.throws(()=>req(route,{method:'PATCH',body}));
  assert.throws(()=>req(route,{method:'PATCH',token:'anon',body:{body:'A06 edited own child'}}));
  assert.throws(()=>req(route,{body:{anything:true}}));
});
test('App projections and empty comment reactions remain tightly scoped',()=>{
  req('/rest/v1/answers?select=id,question_id,author_id,body,status,is_best_answer,created_at&question_id=eq.question&author_id=eq.actor&deleted_at=is.null&status=eq.pending&order=created_at.asc&limit=100');
  const route='/rest/v1/post_comment_reactions?select=comment_id,user_id&comment_id=in.(comment)&order=comment_id.asc,user_id.asc&offset=0&limit=500';
  req(route);
  for(const changed of [route.replace('in.(comment)','in.(comment,foreign)'),route.replace('offset=0','offset=500'),route.replace('user_id&','user_id,reaction&')])assert.throws(()=>req(changed));
  assert.throws(()=>req(route,{method:'POST'}));
});
test('Actual app query functions load and use only supplied account/client',async()=>{
  const f={id:'actor'},calls=[];
  const client={from(table){calls.push(table);const builder={data:[],error:null,count:0};for(const name of ['select','eq','is','order','limit','in','range'])builder[name]=()=>builder;return builder;}};
  const app=appReads(client,f,[f]);
  assert.equal((await app.comments('aadb53ba-4c55-4bcb-a5da-7a209b5b3625')).length,0);
  assert.equal((await app.answers('question')).length,0);
  assert.deepEqual(calls,['post_comments','answers','answers']);
});
