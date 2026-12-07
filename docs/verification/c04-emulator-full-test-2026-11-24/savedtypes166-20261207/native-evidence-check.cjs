const fs=require('fs'),assert=require('assert/strict');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/savedtypes166-20261207/';
const read=n=>JSON.parse(fs.readFileSync(dir+n+'.json','utf8').replace(/^\uFEFF/,''));
const xml=n=>fs.readFileSync(dir+n+'.xml','utf8');
const entities=[
 {type:'question',id:'ai:fa90f1e7-916f-4ccd-a95a-f58310f567b0',title:'Which Kurdish tradition feels most important in your family?',detail:'question-from-saved-ready',save:'question-save',savedLabel:'Remove saved question',unsavedLabel:'Save question'},
 {type:'event',id:'ai:eb302989-953a-4f9e-9405-7fb8f3bd073c',title:'Kurdish Culture Evening · AI test',detail:'event-from-saved-ready',save:'event-save',savedLabel:'Remove saved event',unsavedLabel:'Save event'},
 {type:'service',id:'ai:34684999-5a28-430d-b229-6ec8abe1fb81',title:'Kurdish Home Kitchen · AI test',detail:'service-from-saved',save:'service-profile-save',savedLabel:'Remove saved service',unsavedLabel:'Save service'},
 {type:'profile',id:'6b8a0b72-b990-4613-b022-a3ac3dd2356c',title:'Rojda · AI test',detail:'profile-from-saved-options',save:'user-profile-save',savedLabel:'Remove profile from saved',unsavedLabel:'Save profile'}
];
const rowId=e=>'profile-saved-item-'+e.type+'-'+e.id;
function rowIds(x){return [...x.matchAll(/resource-id="(profile-saved-item-[^"]+)"/g)].map(m=>m[1]).sort();}
function verify(){
 const all=entities.map(rowId).sort();
 for(const label of ['saved-four-visible','restart-saved',...entities.map(e=>e.type+'-return')]){
  const x=xml(label);assert.deepEqual(rowIds(x),all,label);assert(x.includes('text="lallo.d"'));assert(!x.includes('profile-saved-read-retry'));
 }
 for(const e of entities){
  const x=xml(e.detail);assert(x.includes('resource-id="'+e.save+'"'));assert(x.includes('content-desc="'+e.savedLabel+'"'));assert(x.includes(e.type==='profile'?'text="Rojda, 24"':e.title));
  assert(xml(e.type+'-saved').includes(e.type==='profile'?'Profile saved':e.savedLabel));
  assert(xml('cleanup-'+e.type+'-removed').includes(e.type==='profile'?'Profile removed from saved':e.unsavedLabel));
 }
 for(let i=0;i<entities.length;i++)assert.deepEqual(rowIds(xml(i===3?'cleanup-empty':'cleanup-'+entities[i].type+'-return')),entities.slice(i+1).map(rowId).sort());
 const final=read('final');assert.equal(final.result,'PASS');assert.deepEqual(final.mine,[]);assert.deepEqual(final.changedTables,[]);assert.deepEqual(final.changedAuthFields,[]);assert.equal(Object.keys(final.protected.tables).length,120);
 assert.deepEqual(read('restart-readback').mine,read('all-saved').mine);
 const restart=read('restart');assert.equal(restart.wifi,'1');assert.equal(restart.clearedAppData,false);assert(restart.beforeProcess&&restart.afterProcess&&restart.beforeProcess!==restart.afterProcess);
 assert.equal(read('source-binding').result,'PASS');assert(xml('cleanup-empty').includes('No saved items yet'));assert(xml('cleanup-empty').includes('text="lallo.d"'));
 return {result:'PASS_SCOPED',caseId:'N153',candidate:166,language:'en',theme:'light',savedTypes:entities.map(e=>e.type),persistedAfterOneOnlineRestart:true,correctDetailAndReturn:true,nativeRemovalConfirmed:true,protectedTablesUnchanged:120,authFieldsUnchanged:true,counting:'One composite case and one EN/light execution; four entity types, restart and cleanup are subphases.'};
}
if(require.main===module)console.log(JSON.stringify(verify()));
module.exports={dir,read,xml,entities,rowId,verify};
