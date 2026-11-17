const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'docs/verification/rea-admin-2026-10-22/contracts.json');
const inventory = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/rea-admin-2026-10-22/source.json'), 'utf8'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const profileNames = ['guard_profile_self_lifecycle', 'prevent_profile_synthetic_metadata_escalation',
  'guard_premium_profile_visibility', 'enforce_synthetic_profile_public_gate', 'is_active_admin_profile'];
const names = [...new Set([...inventory.calls.filter(row => row.method === 'rpc').map(row => row.target),
  'admin_read_integration_assurance', 'admin_record_integration_assurance', ...profileNames])].sort();
const sql = inventory.sqlSources.map(row => {
  const bytes = fs.readFileSync(path.join(root, row.file)); assert.equal(hash(bytes), row.sha256, row.file);
  return { ...row, source: bytes.toString('utf8').replace(/\r\n/g, '\n') };
});

async function main() {
  assert.deepEqual(TARGET, { projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging' });
  assert.equal(fs.existsSync(out), false, 'Preserve previous observation');
  const db = connection();
  try {
    await db.connect(); await db.query('begin isolation level repeatable read read only');
    assert.equal((await db.query('show transaction_read_only')).rows[0].transaction_read_only, 'on');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET.projectRef, environment: 'staging' }]);
    const rows = (await db.query(`select n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) arguments,
      p.prosrc body,p.prosecdef definer,p.proconfig config,pg_get_userbyid(p.proowner) owner,
      has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
      has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute,
      has_function_privilege('service_role',p.oid,'EXECUTE') service_execute
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and p.proname=any($1::text[])
      order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)`, [names])).rows;
    const functions = rows.map(({ body, ...row }) => ({ ...row, bodySha256: hash(body),
      exactSourceMatches: sql.filter(file => file.source.includes(body.replace(/\r\n/g, '\n'))).map(file => file.file),
      guardReferences: [...new Set((body.match(/\b(?:is_admin|is_active_admin_profile|current_user_role|auth\.uid|auth\.role|require_[a-z_]+|assert_[a-z_]+)\b/g) || []))].sort(),
    }));
    const adminPolicies = (await db.query(`select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
      from pg_policies where schemaname='public' and tablename=any($1::text[]) order by tablename,policyname`,
    [['admin_actions','admin_role_permissions','admin_launch_tasks','release_settings','reports','payment_transactions',
      'membership_plans','master_profile_option_groups','master_profile_options','profile_option_groups','profile_options']])).rows;
    const privateSchemas = (await db.query(`select n.nspname name,has_schema_privilege('anon',n.oid,'USAGE') anon_usage,
      has_schema_privilege('authenticated',n.oid,'USAGE') authenticated_usage
      from pg_namespace n where n.nspname in ('c01_integration_assurance','c01_operator_profile','c02_language_drafts','c02_language_release') order by 1`)).rows;
    await db.query('rollback');
    const missing = names.filter(name => !functions.some(row => row.name === name));
    const result = { schemaVersion: 1, taskIds: ['A06','C01','C02','C03'], target: TARGET,
      observedAt: new Date().toISOString(), readOnly: true, sourceFingerprint: inventory.sourceFingerprint,
      requestedFunctionNames: names, functions, missing, adminPolicies, privateSchemas,
      limits: ['Only definitions/privileges/policies were selected. No member or operational table rows.',
        'Exact SQL body matches are evidence of that body only, not parameter, entire schema, HTTP or Edge deployment parity.',
        'Source candidates may be intentionally inactive. A missing RPC is triage, not automatically a product bug.',
        'No function was invoked, no Auth claim/session used and no database object changed.'],
    };
    fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ requestedNames: names.length, installedFunctions: functions.length, missing,
      unmatched: functions.filter(fn => !fn.exactSourceMatches.length).map(fn => fn.schema + '.' + fn.name),
      profileContracts: functions.filter(fn => profileNames.includes(fn.name)), privateSchemas }));
  } finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
}
main().catch(error => { console.error(JSON.stringify({ code: error.code || 'CONTRACT_PREFLIGHT_FAILED', message: error.message })); process.exitCode = 1; });
