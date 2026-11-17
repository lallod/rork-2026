const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { candidateBody, existingSchemaSql, validateBefore, validateAfter, OUT, TARGET, CANDIDATE_HASH } = require('./integration-assurance-stage.cjs');
const { writeEvidence } = require('./admin-language-draft-stage-install.cjs');

const before = JSON.parse(fs.readFileSync(path.join(OUT, 'preflight.json'))).state;
const body = candidateBody();
const functions = [...body.matchAll(/create function ([a-z0-9_.]+)\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g)]
  .map(([, name, source]) => ({ name, body: source, definer: name.startsWith('public.'), config: ['search_path=""'], owner: 'postgres',
    grants: name.startsWith('public.') ? [{ role: 'authenticated', privilege: 'EXECUTE', grantable: false }] : [] }));
const after = { ...structuredClone(before), namespace: [{ owner: 'postgres', foreign_grants: false }], functions,
  tables: ['events', 'integrations', 'target'].map(name => ({ name, rls: true, owner: 'postgres', foreign_grants: false, column_grants: false })),
  target: [{ project_ref: TARGET.projectRef, environment: 'staging' }],
  integrations: ['apple', 'builds', 'email', 'google', 'hosting', 'monitoring', 'payments', 'push', 'supabase']
    .map(integration_id => ({ integration_id, revision: 0, updated_at: null, details: { ownerName: null, expiryState: 'unknown', expiresOn: null } })), events: 0 };
const checks = [];
function test(name, run) { run(); checks.push({ name, status: 'PASS' }); console.log('PASS ' + name); }
function rejectAfter(change) { const copy = structuredClone(after); change(copy); assert.throws(() => validateAfter(before, copy, body)); }

test('Exact previously tested SQL bytes only', () => {
  assert.throws(() => candidateBody(Buffer.from(body)));
  assert.throws(() => candidateBody(Buffer.from(fs.readFileSync('supabase/candidates/c01-integration-assurance/storage.sql', 'utf8') + '\n')));
});
test('Only new C01 schema and two RPCs excluded from preservation fingerprint', () => {
  const sql = existingSchemaSql(); assert.match(sql, /nspname <> 'c01_integration_assurance'/);
  assert.match(sql, /admin_read_integration_assurance','admin_record_integration_assurance/);
  assert.match(sql, /'role_membership'/); assert.match(sql, /'event_trigger'/);
});
test('Existing single admin and reviewed security guards required', () => {
  validateBefore(before);
  assert.throws(() => validateBefore({ ...before, activeAdmins: 2 }));
  const copy = structuredClone(before); copy.guards[0].body += '--changed'; assert.throws(() => validateBefore(copy));
});
test('Existing installation never overwritten', () => assert.throws(() => validateBefore({ ...before, namespace: [{}] })));
test('Expected additive bound state accepted', () => validateAfter(before, after, body));
test('Prior schema, accounts and settings changes rejected', () => {
  rejectAfter(s => { s.existingSchema[0].sha256 = 'changed'; });
  for (const name of Object.keys(before.protectedData)) rejectAfter(s => { s.protectedData[name].sha256 = 'changed'; });
});
test('RLS, private schema/table/column grants and exact RPC access checked', () => {
  rejectAfter(s => { s.tables[0].rls = false; }); rejectAfter(s => { s.tables[0].column_grants = true; });
  rejectAfter(s => { s.namespace[0].foreign_grants = true; });
  rejectAfter(s => { s.functions.find(f => f.definer).grants.push({ role: 'anon', privilege: 'EXECUTE', grantable: false }); });
});
test('Wrong project, provider facts or fabricated test rows rejected', () => {
  rejectAfter(s => { s.target[0].environment = 'production'; });
  rejectAfter(s => { s.target[0].project_ref = 'x'.repeat(20); });
  rejectAfter(s => { s.integrations[0].details.ownerName = 'Invented'; });
  rejectAfter(s => { s.events = 1; });
});
writeEvidence(OUT, 'installer-check.json', { task: 'C01', candidateSha256: CANDIDATE_HASH, observedAt: new Date().toISOString(), checks,
  limitations: ['These are installer acceptance-guard checks; the separate rolled-back staging rehearsal tests actual DDL.', 'No hosted admin session or provider flow is tested here.'] });
