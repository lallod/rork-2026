const fs=require('node:fs');
const assert=require('node:assert/strict');
const test=require('node:test');
const {FILE,SOURCE_SHA,BASELINE,validateRun,validateBefore,outsideCandidate,rollbackReference}=require('./a06-ordinary-sharing-rollback-check.cjs');
const {hash,packageConnectionOptions}=require('./supabase-stage-chat-package.cjs');
const sql=fs.readFileSync(FILE,'utf8');
const env={SUPABASE_TARGET_PROJECT_REF:'jajzwkfwuoxkvisvznet',SUPABASE_TARGET_CONFIRM:'jajzwkfwuoxkvisvznet',
  SUPABASE_TARGET_DB_HOST:'aws-0-eu-central-1.pooler.supabase.com',SUPABASE_TARGET_DB_CA_FILE:'tmp/certificates/supabase-prod-ca-2021.crt'};
test('Exact rollback-only staging candidate accepted',()=>{validateRun(env,['--rollback-only'],sql);assert.equal(hash(sql),SOURCE_SHA);});
for(const patch of [{SUPABASE_TARGET_PROJECT_REF:'eauapgyhgzzasibwfxpp'},{SUPABASE_TARGET_CONFIRM:''},
  {SUPABASE_TARGET_DB_HOST:'other.pooler.supabase.com'},{SUPABASE_TARGET_DB_CA_FILE:''}])
  test(`Reject unsafe target ${Object.keys(patch)[0]}`,()=>assert.throws(()=>validateRun({...env,...patch},['--rollback-only'],sql)));
for(const args of [[],['--apply-approved-package'],['--rollback-only','--force']])
  test(`Reject arguments ${JSON.stringify(args)}`,()=>assert.throws(()=>validateRun(env,args,sql)));
test('Reject modified SQL',()=>assert.throws(()=>validateRun(env,['--rollback-only'],sql+'\n')));
test('TLS remains verified and default session read-only',()=>{
  const options=packageConnectionOptions(env);assert.equal(options.ssl.rejectUnauthorized,true);assert.ok(options.ssl.ca);assert.match(options.options,/read_only=on/);
});
const old=fs.readFileSync('supabase/migrations/202607100022_message_shared_entity_visibility_guard.sql','utf8').split('$$')[1];
const saved=JSON.parse(fs.readFileSync('docs/verification/a06-synthetic-sharing-2026-09-29/activation/after.json','utf8'));
const sharing=saved.core || saved;
const fixture=()=>({sharing:structuredClone(sharing),guard:[{definition:`create function f() returns trigger as $function$${old}$function$ language plpgsql;`,
  owner:'postgres',grants:[{grantee:'PUBLIC',grantable:false}]}],triggers:[{tgname:'messages_shared_entity_visible_guard',definition:'CREATE TRIGGER original',function_definition:old}],policies:[],privileges:[]});
test('Saved activated sharing fingerprint matches required baseline',()=>assert.equal(hash(JSON.stringify(sharing)),BASELINE));
test('Accept exact previous state and original guard body',()=>validateBefore(fixture()));
test('Reject baseline drift',()=>{const s=fixture();s.sharing.helpers=[];assert.throws(()=>validateBefore(s));});
test('Reject altered guard body',()=>{const s=fixture();s.guard[0].definition=s.guard[0].definition.replace('begin','begin perform 1;');assert.throws(()=>validateBefore(s));});
test('Reject external trigger side effects',()=>{const s=fixture();s.triggers[0].function_definition='perform net.http_post();';assert.throws(()=>validateBefore(s));});
test('Scope comparison ignores only intended guard and trigger',()=>{
  const a=fixture(),b=structuredClone(a);b.guard=[];b.triggers[0].definition='candidate';
  b.sharing.media.attachments.triggers.find(t=>t.tgname==='messages_shared_entity_visible_guard').definition='candidate';
  assert.deepEqual(outsideCandidate(a),outsideCandidate(b));b.privileges.push({role:'anon',insert:true});assert.notDeepEqual(outsideCandidate(a),outsideCandidate(b));
});
test('Rollback reference restores original guard/trigger without rewriting messages',()=>{
  const text=rollbackReference(fixture());assert.match(text,/CREATE TRIGGER original/);assert.match(text,/grant execute.*PUBLIC/);
  assert.doesNotMatch(text,/(?:delete from|update) public\.messages/i);assert.match(text,/Separate approval/);
});
