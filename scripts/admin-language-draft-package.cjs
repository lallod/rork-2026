const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions, readMigrations, historyComparison } = require('./supabase-stage-chat-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const CANDIDATE = 'supabase/candidates/c02-language-drafts/';
const SQL_FILE = 'scripts/sql/c02-language-draft-preflight.sql';
const FILES = ['schema.sql','read.sql','handler.ts','gateway.ts','readHandler.ts','readGateway.ts','deno.json','deno.lock'].map(f => CANDIDATE+f)
  .concat(['supabase/functions/_shared/supabase.ts','packages/shared/src/languageDraftContract.ts','packages/shared/src/languageDraftReadContract.ts']);
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

function sourceManifest() {
  return FILES.map(file => { const bytes = fs.readFileSync(path.join(ROOT,file)); return { file,bytes:bytes.length,sha256:hash(bytes) }; });
}
function evaluate(snapshot, comparison) {
  const checks=[];
  const check=(name,ok)=>checks.push({name,ok:ok===true});
  check('read_only_postgres_snapshot',snapshot.identity.readOnly==='on' && snapshot.identity.database==='postgres' && snapshot.identity.role==='postgres');
  check('project_matches_when_exposed',!snapshot.identity.projectRef || snapshot.identity.projectRef===STAGING_REF);
  check('no_pending_or_unknown_migrations',comparison.pending.length===0 && comparison.remoteOnly.length===0);
  check('recorded_migration_sources_match',comparison.differentRecordedSource.length===0 && comparison.unavailableRecordedSource.length===0);
  check('new_names_are_absent',!snapshot.collisions.privateSchema && snapshot.collisions.rpcNames.length===0);
  check('required_crypto_builtins',snapshot.builtins.uuid && snapshot.builtins.sha256);
  check('required_database_roles_present',['anon','authenticated','service_role','authenticator'].every(name=>snapshot.roles.some(role=>role.name===name)));
  check('client_roles_cannot_bypass_rls',snapshot.roles.filter(role=>['anon','authenticated'].includes(role.name)).every(role=>!role.superuser && !role.bypassRls));
  for(const table of ['profiles','admin_actions'])check(`rls_${table}`,snapshot.tables.some(row=>row.name===table && row.rls));
  for(const [table,columns] of Object.entries({profiles:{user_id:'uuid',role:'user_role',status:'profile_status',deleted_at:'timestamp with time zone',is_synthetic_user:'boolean'},
    admin_actions:{admin_id:'uuid',action:'text',target_type:'text',target_id:'uuid',metadata:'jsonb'}})) {
    check(`required_columns_${table}`,Object.entries(columns).every(([name,type])=>snapshot.columns.some(row=>row.table===table && row.name===name && row.type===type)));
  }
  check('extra_audit_required_columns_have_defaults',snapshot.columns.filter(row=>row.table==='admin_actions'
    && !['admin_id','action','target_type','target_id','metadata'].includes(row.name)).every(row=>row.nullable || row.default!==null));
  check('admin_enum_values_available',snapshot.enums.some(row=>row.type==='user_role' && row.value==='super_admin')
    && snapshot.enums.some(row=>row.type==='profile_status' && row.value==='active'));
  check('auth_functions_available',['auth.uid()','auth.jwt()'].every(name=>snapshot.functions.some(row=>row.signature===name)));
  check('active_admin_audit_guard_enabled',snapshot.triggers.some(row=>row.relation==='admin_actions' && row.enabled==='O'
    && row.definition.includes('guard_admin_action_active_admin()')));
  return checks;
}
function buildPackage(snapshot,migrations) {
  const comparison=historyComparison(migrations,snapshot.history);
  const checks=evaluate(snapshot,comparison);
  const sources=sourceManifest();
  const metadata={...snapshot,history:snapshot.history.map(row=>({version:row.version,name:row.name,sourceSha256:hash(JSON.stringify(row.statements))}))};
  return { metadata, manifest:{format:'kurdlove.c02-language-draft-package.v1',task:'C02',preparedAt:new Date().toISOString(),
    mode:'read-only staging preparation; no installation',projectRef:STAGING_REF,host:STAGING_HOST,
    sources,bundleSha256:hash(JSON.stringify(sources)),metadataSha256:hash(JSON.stringify(metadata)),
    checks,prerequisitesPassed:checks.every(row=>row.ok),comparison,adminReadiness:snapshot.adminReadiness,
    activationApproved:false,fullSchemaAcceptance:false,realAuthMfaHttpAcceptance:false,
    installationOrder:['schema.sql','read.sql'],
    acceptanceRequired:['Review captured constraints, triggers, event triggers and default grants against the exact candidate.',
      'Rollback-only installation rehearsal against the full staging schema before any committed installation.',
      'Verify exact function definitions/ACLs, private tables/RLS and no other object/data changes.',
      'Verify real existing-admin Auth/MFA and PostgREST/Edge runtime, request deadlines and schema cache.',
      'Do not enable drafts or connect admin UI until the exact staging package is accepted.'],
    rollbackBoundary:['No rollback was executed or approved by this preparation.',
      'Before committed activation: rollback the whole rehearsal transaction.',
      'After committed activation: first revoke both RPC execution grants and disconnect candidate endpoints; preserve all draft/history/audit data.',
      'Do not DROP SCHEMA CASCADE or delete draft revisions to disable this feature. Re-read the applied-state fingerprint before a separate rollback.'],
    restrictions:['No user content, email, token or MFA secret is included; admin/MFA readiness is aggregate counts only.',
      'Matching migration history is historical evidence, not proof that deployed objects match it.',
      'This module exposes no activation or write mode. The source remains outside deployment roots.'] }};
}
async function prepare(client,migrations) {
  await client.query('begin isolation level repeatable read read only');
  try {
    const result=await client.query({text:fs.readFileSync(path.join(ROOT,SQL_FILE),'utf8'),queryMode:'extended'});
    const prepared=buildPackage(result.rows[0].snapshot,migrations);
    await client.query('rollback');
    return prepared;
  } catch(error) {await client.query('rollback');throw error;}
}
function outputPath(argv) {
  assert.equal(argv.length,2,'Only --out <new workspace directory> is supported');assert.equal(argv[0],'--out');
  assert.equal(typeof argv[1],'string');assert.ok(!/^[a-z]+:\/\//i.test(argv[1]) && !argv[1].includes('\0'));
  const out=path.resolve(ROOT,argv[1]);assert.ok(out.startsWith(ROOT+path.sep));assert.ok(!fs.existsSync(out),'Evidence output must be new');
  let parent=path.dirname(out);
  while(!fs.existsSync(parent))parent=path.dirname(parent);
  assert.equal(fs.realpathSync(parent),parent,'Linked evidence directories are not allowed');
  return out;
}
async function main() {
  const out=outputPath(process.argv.slice(2));
  loadLocalTargetContext({allowedKeys:['SUPABASE_TARGET_PROJECT_REF','SUPABASE_TARGET_DB_HOST','SUPABASE_TARGET_DB_CA_FILE']});
  const options=packageConnectionOptions({...process.env,SUPABASE_TARGET_DB_CA_FILE:process.env.SUPABASE_TARGET_DB_CA_FILE || path.join(ROOT,'tmp/certificates/supabase-prod-ca-2021.crt')});
  const { Entry }=require('@napi-rs/keyring');const { Client }=require('pg');
  const password=new Entry('kurdlove-supabase',STAGING_REF).getPassword();
  if(!password)throw new Error('Existing staging database credential is unavailable');
  const client=new Client({...options,password,application_name:'kurdlove-c02-language-read-only'});
  try {
    await client.connect();const prepared=await prepare(client,readMigrations(path.join(ROOT,'supabase/migrations')));
    fs.mkdirSync(out,{recursive:true});
    for(const [name,value] of Object.entries(prepared))fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value,null,2)+'\n');
    console.log(JSON.stringify({ok:prepared.manifest.prerequisitesPassed,checks:prepared.manifest.checks.length,
      failed:prepared.manifest.checks.filter(row=>!row.ok).map(row=>row.name),adminReadiness:prepared.manifest.adminReadiness,
      mode:prepared.manifest.mode,out:path.relative(ROOT,out)}));
    if(!prepared.manifest.prerequisitesPassed)process.exitCode=1;
  }finally{await client.end();}
}
module.exports={sourceManifest,evaluate,buildPackage,prepare,outputPath,SQL_FILE,FILES};
if(require.main===module)main().catch(()=>{console.error('C02 read-only preparation failed; no activation attempted. Check target configuration and existing database access.');process.exitCode=2;});
