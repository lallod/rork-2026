const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const root='rork-2026-main/expo/';
const file=root+'app/(tabs)/messages/chat.tsx';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const owner=uid(1),peer=uid(2);
const ended={id:uid(3),user_a_id:owner,user_b_id:peer,unmatched_at:'2026-10-16T13:07:18.718Z'};
const results=[];
async function test(name,run){try{await run();results.push({name,status:'PASS'});}catch(error){results.push({name,status:'FAIL',detail:error.stack});}}
function fixture(options={}) {
  const state={current:true,user:owner,calls:[],captures:[]};
  const client={from(table){
    const query={then(resolve,reject){return(async()=>{await options.read?.(state);return{data:options.data===undefined?[ended]:options.data,error:options.error};})().then(resolve,reject);}};
    state.calls.push(['from',table]);
    for(const method of ['select','or','not','limit'])query[method]=(...args)=>{state.calls.push([method,...args]);return query;};
    return query;
  }};
  const supabase={isSupabaseAuthEnabled:()=>!options.api};
  const account=loadSource(root+'lib/messages/messageAccount.ts',{imports:{'@/lib/supabase/client':supabase,'@/lib/api/client':{},'@/lib/api/publicationAccount':{async withPublicationAccount(id,run){
    state.captures.push(id);const assertCurrent=()=>{if(state.user!==id)throw Error('Not signed in');};assertCurrent();return run({userId:id,client,assertCurrent});
  }}}});
  const source=loadSource(root+'lib/messages/chatMatch.ts',{imports:{'@/lib/supabase/client':supabase,'./messageAccount':account}});
  return{state,run:(user=owner,recipient=peer)=>source.fetchEndedChatMatch(user,recipient,()=>state.current)};
}
function expression(name,globals){const {node,source}=variableInitializer(file,name);return evaluate('module.exports = '+node.getText(source),file,{globals});}
async function main(){
  await test('Reads only the exact ended pair with the current member session',async()=>{const f=fixture();assert.equal(await f.run(),true);assert.deepEqual(f.state.captures,[owner]);assert.deepEqual(f.state.calls,[['from','matches'],['select','id, user_a_id, user_b_id, unmatched_at'],['or',`and(user_a_id.eq.${owner},user_b_id.eq.${peer}),and(user_a_id.eq.${peer},user_b_id.eq.${owner})`],['not','unmatched_at','is',null],['limit',1]]);});
  await test('Reverse pair is also ended',async()=>assert.equal(await fixture({data:[{...ended,user_a_id:peer,user_b_id:owner}]}).run(),true));
  await test('No ended row preserves new requests and active matches',async()=>assert.equal(await fixture({data:[]}).run(),false));
  for(const [user,recipient] of [['',peer],[owner,''],[owner,owner],[owner,`${peer}),id.gt.0`],['u1','u2']])await test('Invalid pair performs no read: '+user+'/'+recipient,async()=>{const f=fixture();assert.equal(await f.run(user,recipient),false);assert.equal(f.state.calls.length,0);});
  await test('Other transports do not request a Supabase account',async()=>{const f=fixture({api:true});assert.equal(await f.run(),false);assert.equal(f.state.captures.length,0);});
  for(const data of [null,{},[ended,ended],[null],[{...ended,id:'wrong'}],[{...ended,unmatched_at:null}],[{...ended,unmatched_at:'bad-date'}],[{...ended,unmatched_at:123}],[{...ended,user_a_id:peer}],[{...ended,user_b_id:uid(8)}]])await test('Malformed ended match fails closed: '+JSON.stringify(data),async()=>await assert.rejects(fixture({data}).run(),/Invalid chat match response/));
  await test('Read failure does not reopen the composer',async()=>await assert.rejects(fixture({error:Error('Offline')}).run(),/Offline/));
  for(const phase of ['before','during'])for(const departure of ['current','user'])await test('Account/foreground departure: '+phase+'/'+departure,async()=>{const change=state=>{state[departure]=departure==='current'?false:uid(8);};const f=fixture({read:phase==='during'?change:undefined});if(phase==='before')change(f.state);await assert.rejects(f.run(),/Not signed in/);if(phase==='before')assert.equal(f.state.calls.length,0);});
  for(const [query,blocked] of [[{isSuccess:false},true],[{isSuccess:false,isError:true},true],[{isSuccess:true,data:true},true],[{isSuccess:true,data:false},false]])await test('Composer gate: '+JSON.stringify(query),()=>{const globals={endedChatMatchQuery:query,messageForeground:{active:true}};assert.equal(expression('endedChatBlocked',{...globals,needsEndedMatchCheck:true}),blocked);assert.equal(expression('endedChatBlocked',{...globals,needsEndedMatchCheck:false}),false);});
  await test('Background hides a previously allowed conversation immediately',()=>assert.equal(expression('endedChatBlocked',{needsEndedMatchCheck:true,endedChatMatchQuery:{isSuccess:true,data:false},messageForeground:{active:false}}),true));
  await test('Every foreground lifetime gets a fresh access query without cached permission',()=>{
    const options=(revision,active)=>expression('endedChatMatchQuery',{
      useQuery:value=>value,queryKeys:{messages:{chatMatch:(a,b)=>['messages','chat-match',a,b]}},
      liveCurrentUserId:owner,liveRecipientId:peer,needsEndedMatchCheck:true,isCurrentUserLoading:false,isFocused:true,
      messageForeground:{active,revision,isCurrent:()=>active},safetyAccount:{isCurrent:()=>true},attachmentScope:{isCurrent:()=>true},
      fetchEndedChatMatch:()=>false,
    });
    const before=options(1,true),background=options(2,false),returned=options(3,true);
    assert.notEqual(JSON.stringify(before.queryKey),JSON.stringify(returned.queryKey));
    assert.notEqual(JSON.stringify(background.queryKey),JSON.stringify(returned.queryKey));
    assert.equal(background.enabled,false);assert.equal(returned.enabled,true);
    assert.equal(returned.gcTime,0);assert.equal(returned.retry,false);
    assert.equal(returned.placeholderData,undefined);assert.equal(returned.initialData,undefined);
    assert.equal(returned.refetchInterval({state:{status:'error'}}),false);
  });
  const source=fs.readFileSync(file,'utf8');
  await test('In-flight send and picker guards observe the current ended state',()=>assert(source.includes('!unmatchPending.current && !endedChatBlockedRef.current')));
  await test('Ended-check does not depend on its own send guard',()=>{const start=source.indexOf('const endedChatMatchQuery');const end=source.indexOf('const endedChatBlocked',start);const query=source.slice(start,end);assert(query.includes('safetyAccount.isCurrent() && attachmentScope.isCurrent() && messageForeground.isCurrent()'));assert(!query.includes('isMessageCurrent()'));assert(query.includes('query.state.status !== "error"'));});
  await test('Unavailable state returns before history/composer/call controls',()=>{const start=source.indexOf('if (!hasRecipient || recipientLookupPending || !hasResolvedRecipient || endedChatBlocked)');const end=source.indexOf('\n  return (',start);const branch=source.slice(start,end);assert(start>0&&end>start);assert(branch.includes('chat-ended-match-state'));assert(branch.includes('This conversation is no longer available.'));assert(branch.includes('endedChatMatchQuery.refetch()'));assert(branch.includes('router.replace("/messages")'));assert(!branch.includes('chat-message-input'));assert(!branch.includes('chat-start-voice-call'));});
  await test('New visible strings have Sorani translations',()=>{const catalog=loadSource(root+'lib/i18n/soraniManual.ts');const values=Object.values(catalog);const translations=values.find(value=>value&&typeof value==='object'&&value['Match ended']);assert(translations);for(const text of ['Match ended','This conversation is no longer available.','Checking conversation access.','Could not check conversation access. Try again.'])assert(/[\u0600-\u06ff]/.test(translations[text]));});
  console.log(JSON.stringify({total:results.length,passed:results.filter(row=>row.status==='PASS').length,results},null,2));if(results.some(row=>row.status==='FAIL'))process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});
