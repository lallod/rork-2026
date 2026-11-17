const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { connection, readState, existingSchemaSql, TARGET } = require('./integration-assurance-stage.cjs');
const root = path.resolve(__dirname, '..');
const file = 'supabase/candidates/c03-admin-profile-search/read.sql';
const expectedHash = 'ca595ce8c8cc50d5879bedb431fbd9eb8ae9fb4304b264cddc3651e9266cfec2';
const hash = value => createHash('sha256').update(value).digest('hex');
const out = path.join(root, 'docs/verification/c03-admin-search-2026-10-09');
const identity = 'public.admin_search_profiles(text,text,text,integer,integer)';
function write(name, data) {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
}
async function protectedState(db) {
  const state = await readState(db);
  const marker = 'from pg_proc p where pronamespace in (select oid from namespaces)';
  const query = existingSchemaSql(); assert.equal(query.split(marker).length, 2);
  state.existingSchema = (await db.query(query.replace(marker, marker + " and not (pronamespace='public'::regnamespace and proname='admin_search_profiles')"))).rows;
  return JSON.parse(JSON.stringify(state));
}
async function definition(db) {
  return (await db.query(`select p.prosrc body,p.prosecdef definer,p.provolatile volatility,p.proconfig config,
    pg_get_userbyid(p.proowner) owner,
    (select jsonb_agg(jsonb_build_object('role',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
      'privilege',a.privilege_type,'grantable',a.is_grantable) order by a.grantee,a.privilege_type)
      from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee<>p.proowner) grants
    from pg_proc p where p.oid=to_regprocedure($1)`, [identity])).rows;
}
async function main() {
  const mode = process.argv[2]; assert.ok(['--rehearse', '--apply-approved-staging', '--verify', '--verify-after-ui'].includes(mode));
  const verify = mode.startsWith('--verify');
  const sql = fs.readFileSync(path.join(root, file), 'utf8'); assert.equal(hash(sql), expectedHash);
  const match = sql.match(/^--[^\n]*\nbegin;\n([\s\S]*)\ncommit;\s*$/); assert.ok(match);
  const body = sql.match(/as \$\$([\s\S]*?)\$\$;/)[1];
  const expected = [{ body, definer:true, volatility:'s', config:['search_path=pg_catalog','statement_timeout=10s'],
    owner:'postgres', grants:[{role:'authenticated',privilege:'EXECUTE',grantable:false}] }];
  if (mode === '--apply-approved-staging') {
    assert.equal(process.env.SUPABASE_TARGET_CONFIRM, TARGET.projectRef);
    assert.equal(process.env.C03_SEARCH_APPROVED, expectedHash);
    assert.equal(fs.existsSync(path.join(out,'before-install.json')),false,'Reconcile an existing attempt before retrying');
    const rehearsal=JSON.parse(fs.readFileSync(path.join(out,'rehearsal.json'),'utf8'));
    assert.equal(rehearsal.candidateHash,expectedHash); assert.equal(rehearsal.rolledBack,true);
  }
  const db=connection(); let committed=false;
  try {
    await db.connect();
    await db.query(verify?'begin read only':'begin');
    await db.query("set local lock_timeout='3s';set local statement_timeout='30s'");
    const before=await protectedState(db);
    assert.deepEqual(before.target,[{project_ref:TARGET.projectRef,environment:'staging'}]);
    assert.equal(before.activeAdmins,1);
    if(verify) {
      assert.deepEqual(await definition(db),expected);
      const installed=JSON.parse(fs.readFileSync(path.join(out,'before-install.json'),'utf8'));
      assert.deepEqual(before,installed.state);
      write(mode==='--verify-after-ui'?'after-browser':'verified',{task:'C03',observedAt:new Date().toISOString(),target:TARGET,candidateHash:expectedHash,
        protectedStateUnchanged:true,existingAuthorizationUnchanged:true,onlyNewReadFunctionInstalled:true,readOnly:true});
      await db.query('rollback'); console.log('C03 search installation and protected-state readback PASS'); return;
    }
    assert.deepEqual(await definition(db),[],'Search function already exists');
    if(mode==='--apply-approved-staging') write('before-install',{task:'C03',target:TARGET,candidateHash:expectedHash,state:before});
    await db.query(match[1]);
    assert.deepEqual(await definition(db),expected,'C03_FUNCTION_SHAPE');
    assert.deepEqual(await protectedState(db),before,'An existing object or row changed');
    if(mode==='--rehearse') {
      await db.query('rollback'); await db.query('begin read only');
      assert.deepEqual(await definition(db),[]); assert.deepEqual(await protectedState(db),before);
      await db.query('rollback');
      write('rehearsal',{task:'C03',observedAt:new Date().toISOString(),target:TARGET,candidateHash:expectedHash,
        rolledBack:true,protectedStateUnchanged:true,existingAuthorizationUnchanged:true,installed:false});
      console.log('C03 search staging rehearsal PASS; rolled back'); return;
    }
    await db.query("notify pgrst,'reload schema'");
    assert.equal((await db.query('commit')).command,'COMMIT'); committed=true;
    write('receipt',{task:'C03',observedAt:new Date().toISOString(),target:TARGET,candidateHash:expectedHash,
      committed:true,existingObjectsUnchanged:true,accountChanges:false,productionChanges:false,frontendDeployed:false});
    console.log('C03 read-only search installed in staging; independent readback still required');
  } catch(error) {
    await db.query('rollback').catch(()=>{});
    console.error(JSON.stringify({code:error.code||'C03_CHECK_FAILED',check:error instanceof assert.AssertionError?error.message.split('\n')[0]:undefined,
      functionShape:error instanceof assert.AssertionError && error.message.startsWith('C03_FUNCTION_SHAPE') ? error.actual.map(({body,...shape})=>({...shape,bodyHash:hash(body)})) : undefined,
      commitAcknowledged:committed,automaticRetry:false})); process.exitCode=1;
  } finally { await db.end(); }
}
main().catch(error=>{console.error(error.code||error.message);process.exitCode=1;});
