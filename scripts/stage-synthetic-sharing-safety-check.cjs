const assert = require('node:assert/strict');
const fs = require('node:fs');
const { FILE, SOURCE_SHA, validateRun, validateBefore, unchangedOutsideCandidate } = require('./a06-synthetic-sharing-rollback-check.cjs');
const { hash, STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com', SUPABASE_TARGET_DB_CA_FILE: __filename };
const sql = fs.readFileSync(FILE,'utf8'), source = fs.readFileSync('scripts/a06-synthetic-sharing-rollback-check.cjs','utf8');
const results = [];
function test(name, run) { try {run();results.push({name,status:'PASS'});} catch(error){results.push({name,status:'FAIL',message:error.message});} }
test('exact candidate and staging rollback mode accepted',()=>{assert.equal(hash(sql),SOURCE_SHA);validateRun(env,['--rollback-only'],sql);});
for (const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},
  {SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}]) test('wrong target, missing confirmation or missing CA rejected',()=>assert.throws(()=>validateRun({...env,...patch},['--rollback-only'],sql)));
for (const args of [[],['--activate'],['--rollback-only','--activate']]) test('only exact rollback mode allowed',()=>assert.throws(()=>validateRun(env,args,sql)));
test('changed candidate is refused before a connection',()=>assert.throws(()=>validateRun(env,['--rollback-only'],sql+'\n')));
test('unknown live baseline refused',()=>assert.throws(()=>validateBefore({media:{},helpers:[]})));
test('only expected functions excluded from unchanged comparison',()=>{
  const base={media:{functions:[{name:'send_beta_synthetic_profile_message',definition:'old'},{name:'page',definition:'same'}],flags:[false]},helpers:[],dependencies:['a']};
  const allowed={...base,media:{...base.media,functions:[{name:'send_beta_synthetic_profile_message',definition:'new'},base.media.functions[1]]},helpers:[{name:'reader'}]};
  assert.deepEqual(unchangedOutsideCandidate(base),unchangedOutsideCandidate(allowed));
  assert.notDeepEqual(unchangedOutsideCandidate(base),unchangedOutsideCandidate({...allowed,dependencies:['b']}));
});
test('actual probe has mandatory rollback and independent observer',()=>{
  assert.match(source,/finally\s*\{\s*if \(inTransaction\)/);
  assert.match(source,/await db\.query\('rollback'\)/);
  assert.match(source,/observer\.query\('begin isolation level repeatable read read only'\)/);
  assert.match(source,/await snapshot\(observer\)/); assert.match(source,/await dataSnapshot\(observer\)/);
  assert.doesNotMatch(source,/\.query\(['"`]commit/i);
});
test('probe cannot run a migration writer or worker',()=>{
  assert.doesNotMatch(source,/(?:db|observer)\.query\([^\n]*(?:insert into|update|delete from) (?:supabase_migrations|public\.feature_flags|cron\.)/i);
  assert.doesNotMatch(source,/\.functions\.invoke|fetch\s*\(/);
  assert.match(source,/validateRun\(process\.env, process\.argv\.slice\(2\), sql\)/);
});
const failures=results.filter(row=>row.status==='FAIL');
console.log(JSON.stringify({checks:results.length,passed:results.length-failures.length,failures,results},null,2));
if(failures.length)process.exitCode=1;
