const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot, compare, save, read, OUT } = require('./c03-session-conflict-acceptance.cjs');

const source = 'supabase/candidates/c03-conflict-sqlstate/fix.sql';
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const definition = async db => (await db.query(`select pg_get_functiondef(p.oid) definition,
  p.proacl::text acl,p.proowner::regrole::text owner,p.prosecdef security_definer,p.proconfig config
  from pg_proc p where p.oid='public.admin_execute_moderation(uuid,text,jsonb,uuid,text)'::regprocedure`)).rows[0];
const policies = async db => (await db.query(`select * from pg_policies
  where schemaname in ('public','storage','c03_moderation') order by schemaname,tablename,policyname`)).rows;

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--approved-staging-only']);
  assert.equal(fs.existsSync(`${OUT}/installation-start.json`), false, 'Inspect prior installation evidence before retry');
  const candidate = fs.readFileSync(source, 'utf8');
  assert.equal(sha(candidate), 'a44cc92bd31ded7d22b1f890a3e0eec2ae191ece743a6c2458a1e1eb840d4a68');
  const before = await snapshot();
  compare(read('after-conflict'), before, 0, 'approved');
  assert.equal(before.receipts.some(row => row.request_id === 'db89cdd0-8f46-4b9a-9cd0-2bba121aef1a'), false);
  const db = connection();
  await db.connect();
  let original, patched, originalPolicies, installed = false;
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='3s'");
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    original = await definition(db);
    assert.equal(sha(original.definition), 'd41ee39572dfe39a8f56dcdda579c709bae3684fd14b470c9993aaec611d3ef1');
    originalPolicies = await policies(db);
    save('installation-start', { taskId: 'C03', at: new Date().toISOString(),
      approval: 'Owner fortsett/neste on 2026-10-20, responding to the specific two-SQLSTATE staging correction and QA cleanup request.',
      source, candidateSha256: sha(candidate), before, original, policies: originalPolicies });
    await db.query(candidate);
    patched = await definition(db);
    assert.equal((original.definition.match(/errcode = '40001'/g) || []).length, 2);
    assert.equal(patched.definition, original.definition.replaceAll("errcode = '40001'", "errcode = 'PT409'"));
    assert.deepEqual({ ...patched, definition: null }, { ...original, definition: null });
    assert.deepEqual(await policies(db), originalPolicies);
    await db.query('commit');
    installed = true;
    assert.deepEqual(await definition(db), patched);
  } finally {
    if (!installed) await db.query('rollback').catch(() => {});
    await db.end();
  }
  const after = await snapshot();
  compare(before, after, 0, 'approved');
  save('installation', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_INSTALLED_STAGING_ONLY',
    source, candidateSha256: sha(candidate), originalSha256: sha(original.definition),
    installedSha256: sha(patched.definition), original, patched, policiesUnchanged: true,
    before, after, unchangedTableFingerprints: Object.keys(before.tables).filter(key =>
      JSON.stringify(before.tables[key]) === JSON.stringify(after.tables[key])).length,
    productionChanged: false, frontendPublished: false, hostedAcceptance: 'Pending exact browser request retry and QA report restoration.' });
  console.log(JSON.stringify({ status: 'PASS_INSTALLED_STAGING_ONLY', installedSha256: sha(patched.definition),
    policiesUnchanged: true, audit: after.allAudit.length, receipts: after.receipts.length, adminAccounts: after.admins.length }));
}

main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_INSTALL_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
