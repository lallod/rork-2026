const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { FILE,VERSION,NAME,validateActivation,validateBefore,checkAfter,applyAtomic } = require('./a06-activate-stage-synthetic-media.cjs');
const sql = fs.readFileSync(FILE,'utf8');
const manifest = require('../docs/verification/a06-synthetic-media-2026-09-29/candidate-package.json');
const baseline = require('../docs/verification/a06-synthetic-media-2026-09-29/before.json');
const candidate = require('../docs/verification/a06-synthetic-media-2026-09-29/candidate-state.json');
const env = {SUPABASE_TARGET_PROJECT_REF:STAGING_REF,SUPABASE_TARGET_CONFIRM:STAGING_REF,
  SUPABASE_TARGET_DB_HOST:STAGING_HOST,SUPABASE_TARGET_DB_CA_FILE:__filename};
test('exact package, staging and explicit invocation required',()=>{
  assert.doesNotThrow(()=>validateActivation(env,['--apply-approved-package'],sql,manifest));
  for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},{SUPABASE_TARGET_DB_HOST:'localhost'}])
    assert.throws(()=>validateActivation({...env,...patch},['--apply-approved-package'],sql,manifest));
  assert.throws(()=>validateActivation(env,[],sql,manifest));
  assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql+'\n',manifest));
  for(const patch of [{files:[...manifest.files,manifest.files[0]]},{baselineFingerprint:'changed'}])
    assert.throws(()=>validateActivation(env,['--apply-approved-package'],sql,{...manifest,...patch}));
});
test('changed or already applied baseline cannot be reused',()=>{
  assert.doesNotThrow(()=>validateBefore({core:baseline,ledger:[]}));
  assert.throws(()=>validateBefore({core:baseline,ledger:[{}]}));
  assert.throws(()=>validateBefore({core:candidate,ledger:[]}));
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
test('one SQL and ledger commit follows evidence and a locked fresh preflight',async()=>{
  const h=harness();await h.run();
  assert.equal(h.calls.filter(c=>c.text===sql).length,1);assert.equal(h.calls.filter(c=>c.text==='commit').length,1);
  assert.deepEqual(h.calls.find(c=>c.text.startsWith('insert into supabase_migrations')).values,[VERSION,[sql],NAME]);
  assert.ok(h.calls.findIndex(c=>c.text==='SAVE')<h.calls.findIndex(c=>c.text==='commit'));
  assert.ok(h.calls.some(c=>c.text.includes('share row exclusive mode')));
});
test('drift, SQL, ledger, checks or evidence failures roll back before commit',async()=>{
  for(const failure of ['drift','sql','ledger','acceptance','save']){
    const h=harness(failure);await assert.rejects(h.run());assert.equal(h.calls.at(-1).text,'rollback');
    assert.ok(!h.calls.some(c=>c.text==='commit'));if(failure==='drift')assert.ok(!h.calls.some(c=>c.text===sql));
  }
});
test('uncertain commit is reported and never automatically retried',async()=>{
  const h=harness('commit');await assert.rejects(h.run(),/acknowledgement uncertain/);
  assert.equal(h.calls.filter(c=>c.text==='commit').length,1);
});
test('real rollback candidate validates while altered data, ACL, schema or ledger fails',()=>{
  const before={core:baseline,ledger:[],data:[{table:'auth.mfa_factors',fingerprint:'same'}]};
  const after={core:structuredClone(candidate),ledger:[{version:VERSION,name:NAME,statements:[sql]}],data:before.data};
  after.core.attachments.versions.push({version:VERSION});
  assert.doesNotThrow(()=>checkAfter(before,after,sql));
  for(const mutate of [s=>s.data=[],s=>s.core.functions[0].acl='changed',s=>s.core.functions[0].definition+=' changed',
    s=>s.core.attachments.flags=[],s=>s.core.attachments.versions.push({version:'extra'}),s=>s.core.privileges=[],
    s=>s.core.policies.push({policyname:'unexpected'}),s=>s.ledger[0].statements=['wrong'],
    s=>s.core.functions[2].acl='changed',s=>s.core.functions[2].definition+=' changed']){
    const changed=structuredClone(after);mutate(changed);assert.throws(()=>checkAfter(before,changed,sql));
  }
});
