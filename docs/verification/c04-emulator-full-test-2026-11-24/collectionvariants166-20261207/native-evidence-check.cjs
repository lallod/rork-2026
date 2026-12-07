const fs=require('fs'),assert=require('assert/strict');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionvariants166-20261207/';
const post='ai:9f6e3530-c4b3-44d1-bc82-8efff79c587b';
const caption='AI test · A calm coffee near the old city before the day begins. AI test post.';
const xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json'));
function bounds(n,id){
 const tag=xml(n).match(new RegExp('<node[^>]*resource-id="'+id+'"[^>]*>'))?.[0];
 assert(tag,n+': missing '+id);
 const b=tag.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number);
 assert(b[0]>=0&&b[2]<=1080&&b[1]>=299&&b[3]<=2143&&b[2]>b[0]&&b[3]>b[1],n+': fully reachable bounds');
 return b;
}
function verifyVariant(key){
 assert(['en-dark','ckb-dark','ckb-light'].includes(key));
 const off=read(key+'-network-off'),on=read(key+'-network-on');
 assert(off.after.network.includes('none')); assert(!on.after.network.includes('none'));
 for(const p of ['wifi','mobile','airplane','appPid'])assert.equal(on.after[p],off.before[p]);
 const tabs=[];
 for(const tab of ['saved','liked']){
  const retry='profile-'+tab+'-read-retry';
  const errorName=key+'-'+tab+'-offline',x=xml(errorName);
  const error=key.startsWith('en')?(tab==='saved'?'Could not load':'Could not load posts'):(tab==='saved'?'بارکردن سەرکەوتوو نەبوو':'نەتوانرا بابەتەکان بار بکرێن');
  assert(x.includes('text="'+error+'"')); assert(!x.includes('profile-empty-explore'));
  const row='profile-'+(tab==='saved'?'saved-item-post-':'liked-post-')+post;
  assert(!x.includes('resource-id="'+row+'"'));
  const retryBounds=bounds(errorName,retry); assert(x.includes(key.startsWith('en')?'text="Try again"':'text="دووبارە هەوڵ بدەرەوە"'));
  const rowBounds=bounds(key+'-'+tab+'-recovered',row); assert(xml(key+'-'+tab+'-return').includes('resource-id="'+row+'"'));
  const detail=key+'-'+tab+'-detail'+(tab==='liked'?'-ready':'');
  assert(xml(detail).includes('text="'+caption+'"'));
  assert(xml(detail).includes('resource-id="post-open-'+post+'"'));
  tabs.push({tab,result:'PASS_SCOPED',retryBounds,rowBounds,correctDetailAndReturn:true,evidence:[errorName,key+'-'+tab+'-retry',key+'-'+tab+'-recovered',detail,key+'-'+tab+'-return'].map(n=>dir+n+'.xml'),visualEvidence:[errorName,key+'-'+tab+'-recovered',detail].map(n=>dir+n+'.png')});
 }
 return {language:key.split('-')[0],theme:key.split('-')[1],candidate:166,result:'PASS_SCOPED',tabs,networkRestoredWithinSameAppProcess:true};
}
if(require.main===module){for(const key of process.argv.slice(2))console.log(JSON.stringify(verifyVariant(key)));}
module.exports={dir,post,caption,xml,read,verifyVariant};
