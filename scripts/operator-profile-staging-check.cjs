const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');
const root = path.resolve(__dirname,'..');
const out = path.join(root,'docs/verification/c01-operator-profile-2026-10-21');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fields = ['legal_entity_name','legal_country','organization_type','registration_number','address_line_1','address_line_2','postal_code','city','address_country','support_email','privacy_email','security_email','support_owner','privacy_owner','security_owner','moderation_owner','child_safety_owner','support_hours','launch_countries'];
async function fingerprint(db) {
  const state = {};
  for (const table of ['public.release_settings','public.admin_actions','public.profiles','public.feature_flags','public.release_provider_settings','auth.mfa_factors','c01_operator_profile.receipts']) {
    state[table]=(await db.query(`select count(*)::int count,md5(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),'')) digest from ${table} t`)).rows[0];
  }
  return state;
}
async function main() {
  assert.equal(TARGET.projectRef,'jajzwkfwuoxkvisvznet');
  const installed=JSON.parse(fs.readFileSync(path.join(out,'staging-installed.json')));
  assert.equal(installed.status,'PASS');
  assert.equal(installed.candidateHash,hash(fs.readFileSync(path.join(root,'supabase/candidates/c01-operator-profile/storage.sql'))));
  const destination=path.join(out,'staging-acceptance.json');assert.equal(fs.existsSync(destination),false);
  const db=connection(),checks=[];
  try {
    await db.connect();const before=await fingerprint(db);
    const admins=(await db.query("select user_id from public.profiles where role='super_admin' and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)")).rows;
    assert.equal(admins.length,1);
    const member=(await db.query("select user_id from public.profiles where role='member' and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false) limit 1")).rows[0];assert.ok(member);
    await db.query('begin read write');
    await db.query("set local lock_timeout='3s';set local statement_timeout='15s';set local idle_in_transaction_session_timeout='60s'");
    await db.query('set local role authenticated');
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:member.user_id,role:'authenticated',aal:'aal1'})]);
    assert.equal((await db.query('select * from public.release_settings')).rows.length,0);
    await db.query('savepoint denial');
    await assert.rejects(db.query("select public.admin_update_operator_profile('{}')"),error=>error.message==='OP_DENIED');
    await db.query('rollback to savepoint denial');checks.push('Existing member cannot read or write operator details');
    await db.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:admins[0].user_id,role:'authenticated',aal:'aal1'})]);
    const row=(await db.query("select *,updated_at::text exact_updated_at from public.release_settings where environment='production'")).rows[0];assert.ok(row);
    const values=Object.fromEntries(fields.map(key=>[key,key in row?String(row[key]??''):String(row.operator_details[key]??'')]));
    values.support_hours='C01 rolled-back staging acceptance';
    const command={operationId:crypto.randomUUID(),expectedUpdatedAt:row.exact_updated_at,expectedRevision:row.operator_revision,values};
    const receipt=(await db.query('select public.admin_update_operator_profile($1::jsonb) receipt',[JSON.stringify(command)])).rows[0].receipt;
    assert.equal(receipt.revision,row.operator_revision+1);
    const reread=(await db.query("select operator_details,operator_revision from public.release_settings where environment='production'")).rows[0];
    assert.equal(reread.operator_details.support_hours,values.support_hours);assert.equal(reread.operator_revision,receipt.revision);
    const replay=(await db.query('select public.admin_update_operator_profile($1::jsonb) receipt',[JSON.stringify(command)])).rows[0].receipt;assert.deepEqual(replay,receipt);
    checks.push('Existing superadmin AAL1 write/readback and idempotent replay pass under authenticated SQL role');
    await db.query('savepoint stale');
    await assert.rejects(db.query('select public.admin_update_operator_profile($1::jsonb)',[JSON.stringify({...command,operationId:crypto.randomUUID()})]),error=>error.message==='OP_CONFLICT');
    await db.query('rollback to savepoint stale');checks.push('Stale revision rejected');
    await db.query('reset role');
    const audit=(await db.query("select metadata from public.admin_actions where action='operator_profile_updated' and metadata->>'operation_id'=$1",[command.operationId])).rows;
    assert.equal(audit.length,1);assert.ok(!JSON.stringify(audit).includes(values.support_hours));
    assert.equal((await db.query('select count(*)::int n from c01_operator_profile.receipts where operation_id=$1',[command.operationId])).rows[0].n,1);
    checks.push('One receipt and audit, no draft values copied into audit');
    await db.query('rollback');assert.deepEqual(await fingerprint(db),before);
    checks.push('All acceptance writes rolled back; operator facts, audit history, roles, flags and MFA restored exactly');
    const env=parseEnv(fs.readFileSync(path.join(root,'apps/web/.env.local'),'utf8'));
    assert.equal(env.NEXT_PUBLIC_SUPABASE_URL,`https://${TARGET.projectRef}.supabase.co`);
    const response=await fetch(env.NEXT_PUBLIC_SUPABASE_URL+'/rest/v1/rpc/admin_update_operator_profile',{method:'POST',signal:AbortSignal.timeout(20000),headers:{apikey:env.NEXT_PUBLIC_SUPABASE_ANON_KEY,authorization:'Bearer '+env.NEXT_PUBLIC_SUPABASE_ANON_KEY,'content-type':'application/json'},body:'{"command":{}}'});
    assert.ok([401,403].includes(response.status));checks.push('Anonymous HTTP RPC denied');
    fs.writeFileSync(destination,JSON.stringify({status:'PASS',target:TARGET,at:new Date().toISOString(),checks,browserWriteAcceptance:false,sqlRoleAcceptance:true,allWritesRolledBack:true,protectedState:before},null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({status:'PASS',checks:checks.length,browserWriteAcceptance:false,allWritesRolledBack:true}));
  } finally {await db.query('rollback').catch(()=>{});await db.end();}
}
main().catch(error=>{console.error(JSON.stringify({code:error.code,location:error.stack?.split('\n').find(line=>line.includes('operator-profile-staging-check.cjs:'))}));process.exitCode=1;});
