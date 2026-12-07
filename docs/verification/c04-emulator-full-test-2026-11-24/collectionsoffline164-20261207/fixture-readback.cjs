const fs=require('fs'),assert=require('assert/strict');const {connection}=require('../scripts/integration-assurance-stage.cjs');const {snapshot}=require('../scripts/c05-worker-rejection-acceptance.cjs');
const dir='docs/verification/c04-emulator-full-test-2026-11-24/collectionsoffline164-20261207/',A='c2741ba3-9008-4a59-8e74-8c493faf8521',POST='9f6e3530-c4b3-44d1-bc82-8efff79c587b';
const [mode,label=mode]=process.argv.slice(2);assert(['baseline','saved','both','liked','final'].includes(mode));assert(/^[a-z0-9-]+$/.test(label));
const write=(n,v)=>fs.writeFileSync(dir+n+'.json',JSON.stringify(v,null,2)+'\n',{flag:'wx'}),read=n=>JSON.parse(fs.readFileSync(dir+n+'.json'));
async function authFingerprints(db){return(await db.query("select u.id,k.key column_name,encode(sha256(convert_to(k.value::text,'UTF8')),'hex') sha256 from auth.users u cross join lateral jsonb_each(to_jsonb(u)) k order by u.id,k.key")).rows;}
(async()=>{const protectedState=['baseline','final'].includes(mode)?await snapshot():null;const db=connection();await db.connect();try{await db.query('begin read only');
assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,[{project_ref:'jajzwkfwuoxkvisvznet',environment:'staging'}]);
assert.deepEqual((await db.query('select role,bio from profiles where user_id=$1',[A])).rows,[{role:'member',bio:'STAGING TEST A. Fictional adult profile for app testing only.'}]);
const target=(await db.query('select to_jsonb(t) row from beta_synthetic_activities t where id=$1',[POST])).rows[0]?.row;assert.equal(target?.seed_key,'bashur50-post-001');assert.equal(target.actor_profile_id,'6b8a0b72-b990-4613-b022-a3ac3dd2356c');assert.equal(target.status,'available');
const all=(await db.query('select to_jsonb(t) row from beta_synthetic_activity_interactions t order by activity_id,user_id,interaction_type')).rows.map(x=>x.row),mine=all.filter(x=>x.activity_id===POST&&x.user_id===A),others=all.filter(x=>x.activity_id!==POST||x.user_id!==A);
assert.deepEqual(mine.map(x=>x.interaction_type).sort(),{baseline:[],saved:['save'],both:['like','save'],liked:['like'],final:[]}[mode]);if(mine.some(x=>x.interaction_type==='like'))assert.equal(mine.find(x=>x.interaction_type==='like').reaction,'like');
if(mode==='both'&&label!=='prepared')assert.deepEqual(mine,read('prepared').mine);
const authColumns=protectedState?await authFingerprints(db):null;let changedTables=[],changedAuthFields=[];
if(mode!=='baseline'){const baseline=read('baseline');assert.deepEqual(target,baseline.target);assert.deepEqual(others,baseline.otherInteractions);if(mode==='final'){
changedTables=Object.keys(protectedState.tables).filter(k=>JSON.stringify(protectedState.tables[k])!==JSON.stringify(baseline.protected.tables[k]));assert(changedTables.every(k=>k==='auth.users'));
for(const key of ['admins','sessions','schema','schedules'])assert.deepEqual(protectedState[key],baseline.protected[key]);assert.equal(authColumns.length,baseline.authColumns.length);
changedAuthFields=authColumns.filter((x,i)=>{assert.equal(x.id,baseline.authColumns[i].id);assert.equal(x.column_name,baseline.authColumns[i].column_name);return x.sha256!==baseline.authColumns[i].sha256;}).map(({id,column_name})=>({id,column_name}));assert(changedAuthFields.every(x=>x.id===A&&x.column_name==='updated_at'));
}}
write(label,{at:new Date().toISOString(),caseId:'N151',mode,result:'PASS',accountAlias:'A',target,mine,otherInteractions:others,protected:protectedState,authColumns,changedTables,changedAuthFields,unrelatedInteractionsUnchanged:mode!=='baseline',unchangedProtectedTableCount:protectedState?Object.keys(protectedState.tables).length-changedTables.length:null});
console.log(JSON.stringify({mode,result:'PASS',storedInteractions:mine.map(x=>x.interaction_type),protectedTables:protectedState?Object.keys(protectedState.tables).length:null,changedTables,changedAuthFields}));
}finally{await db.query('rollback');await db.end();}})().catch(e=>{console.error(e.message);process.exitCode=1;});
