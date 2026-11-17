const test=require('node:test'),assert=require('node:assert/strict');
const {validateRequest}=require('./a06-stage-content-reference-check.cjs');
const {PNG}=require('./a06-stage-content-file-access-check.cjs');
const id='11111111-1111-4111-8111-111111111111',runId='22222222-2222-4222-8222-222222222222',row='33333333-3333-4333-8333-333333333333';
const name=`${id}/a06-reference-${runId}/verification-media.png`;
function scope(){return {runId,anon:'anon',service:'service',fixtures:[{id,token:'member'}],rowIds:{media_assets:new Set([row])},operations:[],files:[{ownerId:id,name}],signed:new Set()};}
test('REST requires exact registered fixture row, operation and ordinary token',()=>{
 const s=scope(),route='/rest/v1/media_assets',o={method:'POST',token:'member',body:{id:row,owner_id:id}};
 assert.throws(()=>validateRequest(route,o,s));s.operations.push({route,...o});validateRequest(route,o,s);
 assert.throws(()=>validateRequest(route,{...o,body:{...o.body,id}},s));assert.throws(()=>validateRequest(route,{...o,token:'service'},s));
 assert.throws(()=>validateRequest('/rest/v1/profiles',o,s));assert.throws(()=>validateRequest('https://foreign.invalid'+route,o,s));
});
test('Reads and patches require registered ID filter; unbounded operations rejected',()=>{
 const s=scope(),route='/rest/v1/media_assets?id=eq.'+row,o={method:'GET',token:'member'};s.operations.push({route,...o});validateRequest(route,o,s);
 for(const r of ['/rest/v1/media_assets','/rest/v1/media_assets?id=eq.'+id,route+'&select=*'])assert.throws(()=>validateRequest(r,o,s));
});
test('Verification uploads require owner and exact harmless PNG',()=>{
 const s=scope(),route='/storage/v1/object/verification-media/'+name,o={method:'POST',token:'member',raw:PNG};validateRequest(route,o,s);
 assert.throws(()=>validateRequest(route,{...o,token:'anon'},s));assert.throws(()=>validateRequest(route,{...o,raw:Buffer.from('different')},s));
 assert.throws(()=>validateRequest(route.replace('verification-media/','reports-media/'),o,s));
});
test('Signing is exact fixture with short TTL; bearer URL must be issued this run',()=>{
 const s=scope(),route='/storage/v1/object/sign/verification-media/'+name,o={method:'POST',token:'member',body:{expiresIn:60}};validateRequest(route,o,s);
 assert.throws(()=>validateRequest(route,{...o,body:{expiresIn:3600}},s));assert.throws(()=>validateRequest(route,{...o,token:'service'},s));
 const signed=route+'?token=fixture';assert.throws(()=>validateRequest(signed,{method:'GET',token:'anon'},s));s.signed.add(signed);validateRequest(signed,{method:'GET',token:'anon'},s);
});
test('Fresh download key bound to this run',()=>{
 const s=scope(),route='/storage/v1/object/authenticated/verification-media/'+name,o={method:'GET',token:'member'};
 validateRequest(route+'?cacheNonce='+runId+'-1',o,s);assert.throws(()=>validateRequest(route+'?cacheNonce=other',o,s));
});
test('Service cleanup requires verified fixture owner and exact file list',()=>{
 const s=scope(),route='/storage/v1/object/verification-media',o={method:'DELETE',token:'service',body:{prefixes:[name]}};
 assert.throws(()=>validateRequest(route,o,s));s.fixtures[0].cleanupValidated=true;validateRequest(route,o,s);
 assert.throws(()=>validateRequest(route,{...o,body:{prefixes:[id]}},s));assert.throws(()=>validateRequest('/functions/v1/process-media-deletions',o,s));
});
