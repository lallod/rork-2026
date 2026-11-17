const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { FILE,VERSION,NAME,validateActivation,validateBefore,checkAfter,applyAtomic } = require('./a06-activate-stage-report-parent.cjs');
const sql = fs.readFileSync(FILE,'utf8');
const root = '../docs/verification/a06-report-visibility-2026-09-29/';
const manifest = require(root+'candidate-package.json'), baseline = require(root+'before.json'), candidate = require(root+'candidate.json');
const env = {SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,
  SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
test('exact approved package and staging invocation required',()=>{
  assert.doesNotThrow(()=>validateActivation(env,['--apply-approved-package'],sql,manifest));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},
    {SUPABASE_TARGET_DB_HOST:'localhost'},{SUPABASE_TARGET_DB_CA_FILE:''}])
    assert.throws(()=>validateActivation({...env,...patch},['--apply-approved-package'],sql,manifest));
  assert.throws(()=>validateActivation(env,[],sql,manifest));
  assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql+'\n',manifest));
  for(const patch of [{files:[...manifest.files,manifest.files[0]]},{baselineFingerprint:'changed'},
    {candidateFingerprint:'changed'},{projectRef:'other'},{status:'APPLIED'}])
    assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql,{...manifest,...patch}));
});
test('changed or already applied baseline is refused',()=>{
  assert.doesNotThrow(()=>validateBefore({core:baseline,helper:[],ledger:[]}));
  assert.throws(()=>validateBefore({core:baseline,helper:[],ledger:[{}]}));
  assert.throws(()=>validateBefore({core:candidate,helper:[],ledger:[]}));
});
function harness(failure){
  const calls=[],before={core:baseline},after={applied:true};let reads=0;
  const db={async query(text,values){calls.push({text,values});
    if(failure==='sql'&&text===sql||failure==='ledger'&&text.startsWith('insert into supabase_migrations')||failure==='commit'&&text==='commit')throw Error(failure);
  }};
  return {calls,run:()=>applyAtomic(db,{before,sql,read:async()=>++reads===1&&failure!=='drift'?before:after,
    validate:()=>{if(failure==='acceptance')throw Error(failure);return {pass:true};},
    persist:async()=>{calls.push({text:'SAVE'});if(failure==='save')throw Error(failure);}})};
}
test('single candidate and ledger entry follow locked preflight and evidence',async()=>{
  const h=harness();await h.run();
  assert.equal(h.calls.filter(c=>c.text===sql).length,1);assert.equal(h.calls.filter(c=>c.text==='commit').length,1);
  assert.deepEqual(h.calls.find(c=>c.text.startsWith('insert into supabase_migrations')).values,[VERSION,[sql],NAME]);
  assert.ok(h.calls.findIndex(c=>c.text==='SAVE')<h.calls.findIndex(c=>c.text==='commit'));
  assert.ok(h.calls.some(c=>c.text.includes('share row exclusive mode')));
});
test('precommit failures roll back without applying again',async()=>{
  for(const failure of ['drift','sql','ledger','acceptance','save']){
    const h=harness(failure);await assert.rejects(h.run());assert.equal(h.calls.at(-1).text,'rollback');
    assert.ok(!h.calls.some(c=>c.text==='commit'));if(failure==='drift')assert.ok(!h.calls.some(c=>c.text===sql));
  }
});
test('uncertain commit is reported and not retried',async()=>{
  const h=harness('commit');await assert.rejects(h.run(),/acknowledgement uncertain/);
  assert.equal(h.calls.filter(c=>c.text==='commit').length,1);
});
test('actual tested candidate passes; changed functions, grants, data, flags or ledger fail',()=>{
  const before={core:baseline,helper:[],ledger:[]};
  const after={core:structuredClone(candidate),helper:require(root+'results.json').helper,ledger:[{version:VERSION,name:NAME,statements:[sql]}]};
  after.core.core.core.core.previous.core.previous.core.sharing.media.attachments.versions.push({version:VERSION});
  assert.doesNotThrow(()=>checkAfter(before,after,sql));
  for(const mutate of [s=>s.core.core.core.core.previous.core.previous.data=[],s=>s.helper[0].acl='changed',s=>s.helper[0].definition+='changed',
    s=>s.core.core.core.core.previous.core.previous.core.sharing.media.attachments.flags=[],s=>s.core.core.core.core.previous.core.previous.core.sharing.media.attachments.versions.push({version:'extra'}),
    s=>s.core.core.core.core.previous.core.previous.core.sharing.dependencies[0].acl='changed',s=>s.core.core.core.core.previous.core.policies=[],s=>s.core.core.core.core.previous.core.triggers=[],s=>s.ledger[0].statements=['wrong']]){
    const changed=structuredClone(after);mutate(changed);assert.throws(()=>checkAfter(before,changed,sql));
  }
});
