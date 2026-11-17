const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'docs/verification/rea-admin-2026-10-22/audit-reproduction.json');
const fixtureId = '00000000-0000-4000-8000-000000000004';
const cases = [
  { endpoint: 'admin-upsert-master-data', table: 'event_categories',
    body: { table: 'event_categories', id: fixtureId, values: { label: 'REA fixture' } } },
  { endpoint: 'admin-update-profile-data', table: 'user_locations',
    body: { userId: fixtureId, section: 'location', values: { city: 'REA fixture' } } },
  { endpoint: 'admin-update-content-data', table: 'events',
    body: { targetId: fixtureId, targetType: 'event', values: { title: 'REA fixture' } } },
];

async function probe(item, mode) {
  const file = `supabase/functions/${item.endpoint}/index.ts`;
  const observed = { writes: [], audits: 0, reads: 0 };
  const response = (table, operation) => {
    if (!operation) {
      observed.reads += 1;
      return { data: { id: fixtureId, user_id: fixtureId, organizer_id: fixtureId,
        status: 'active', deleted_at: null, is_synthetic_user: false }, error: null };
    }
    if (table === 'admin_actions') {
      observed.audits += 1;
      return { data: null, error: mode === 'audit-failure' ? { code: 'XX000', message: 'Synthetic audit failure' } : null };
    }
    assert.equal(table, item.table);
    observed.writes.push({ table, operation });
    return { data: { id: fixtureId, user_id: fixtureId }, error: null };
  };
  const client = {
    from(table) {
      let operation;
      const query = {
        select() { return query; }, eq() { return query; },
        update() { operation = 'update'; return query; },
        upsert() { operation = 'upsert'; return query; },
        insert() { operation = 'insert'; return query; },
        single() { return query; }, maybeSingle() { return query; },
        then(resolve, reject) { return Promise.resolve(response(table, operation)).then(resolve, reject); },
      };
      return query;
    },
  };
  let handler;
  loadSource(file, {
    globals: { Deno: { serve(value) { handler = value; } } },
    imports: {
      '../_shared/cors.ts': {
        jsonResponse: (body, init = {}) => ({ status: init.status || 200, body }),
        optionsResponse: () => ({ status: 204 }),
      },
      '../_shared/supabase.ts': {
        requireActiveAdmin: async () => mode === 'denied'
          ? { error: { message: 'Synthetic denial', status: 403 } }
          : { user: { id: fixtureId }, adminProfile: { role: 'super_admin' }, supabase: client },
      },
    },
  });
  assert.equal(typeof handler, 'function');
  const result = await handler({ method: 'POST', json: async () => item.body });
  if (mode === 'denied') {
    assert.equal(result.status, 403); assert.equal(observed.writes.length, 0); assert.equal(observed.audits, 0);
  } else {
    assert.equal(result.status, 200); assert.equal(observed.writes.length, 1); assert.equal(observed.audits, 1);
    assert.ok(result.body.data.saved === true || result.body.data.updated === true);
  }
  return { file, sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex'),
    mode, httpStatus: result.status, successReported: Boolean(result.body?.data?.saved || result.body?.data?.updated), ...observed };
}

async function main() {
  assert.equal(fs.existsSync(out), false, 'Preserve the original reproduction');
  const results = [];
  for (const item of cases) for (const mode of ['success', 'audit-failure', 'denied']) results.push(await probe(item, mode));
  const report = { schemaVersion: 1, taskId: 'C03', observedAt: new Date().toISOString(),
    status: 'REPRODUCED_LOCAL_ONLY', severity: 'P2',
    finding: 'Three legacy edit handlers report success after a committed edit even when the separate audit insert returns an error.',
    results, limits: [
      'The real handlers are transpiled and executed with an in-memory Supabase adapter. No network, database or Auth call is allowed.',
      'This proves response handling and non-atomic client calls, not a failure observed in hosted Edge Functions.',
      'The already accepted transactional moderation commands and the operator form are different code paths; their evidence is preserved.',
      'No role bypass is demonstrated. All three denied fixtures stop before any read or write.',
    ],
    remediationCriteria: [
      'Persist each edit and its actor-bound audit atomically, retaining field and role whitelists.',
      'An audit failure must roll back the edit and never report confirmed success.',
      'Retries must not duplicate either edits or audit records. Preserve confirmed moderation/operator flows.',
    ], changedRuntime: false, staged: false };
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, probes: results.length, affectedEndpoints: cases.length,
    falseSuccessResponses: results.filter(row => row.mode === 'audit-failure' && row.successReported).length }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
