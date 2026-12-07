const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { candidate, objects, state, roleChecks, validateObjects } = require('./c05-operational-alert-stage.cjs');

const OUT = 'docs/verification/c05-operational-alert-2026-10-20/ledger-installer-local-checks.json';
const checks = [];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const check = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); };

async function main() {
  assert.equal(process.argv.length, 2);
  assert.ok(!fs.existsSync(OUT), 'PRESERVE_EXISTING_EVIDENCE');
  const pg = new PGlite();
  // PGlite's extended-query API accepts one statement; the staging client also supports batches.
  const db = { query: async (sql, args) => args === undefined
    ? (await pg.exec(sql)).at(-1) : pg.query(sql, args) };
  try {
    await pg.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create schema storage;create schema c01_integration_assurance;
      create function auth.role() returns text language sql as
        $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
      create table c01_integration_assurance.target(project_ref text,environment text);
      insert into c01_integration_assurance.target values ('jajzwkfwuoxkvisvznet','staging');
      create table public.profiles(user_id uuid,role text,status text);
      insert into public.profiles values ('2d0d51ec-3171-48d3-8369-300a721a48bc','super_admin','active');
      create table auth.users(id uuid);create table auth.mfa_factors(id uuid);
      create table auth.sessions(user_id uuid);
      create table storage.objects(id uuid);create table storage.buckets(id text);`);
    const sql = candidate();
    const before = await state(db);
    const absent = { relation: [], functions: [], columns: [], grants: [], ledger: [] };
    await check('Preflight detects absent ledger and functions', async () => assert.deepEqual(await objects(db), absent));
    await pg.exec('begin');
    await pg.exec(sql);
    const installed = await objects(db);
    await check('Exact candidate metadata, signatures and grants validate', () => validateObjects(installed, sql));
    await check('Additive ledger leaves existing table and catalog fingerprints intact', async () => assert.deepEqual(await state(db), before));
    await check('Anonymous/member execution and production environment are rejected', async () => {
      assert.deepEqual(await roleChecks(db), [
        { role: 'anon', permissionDenied: true }, { role: 'authenticated', permissionDenied: true },
        { environment: 'production', rejected: true },
      ]);
      assert.deepEqual(await objects(db), installed);
    });
    await pg.exec('rollback');
    await check('Rehearsal rollback removes every candidate object and preserves all baseline fingerprints', async () => {
      assert.deepEqual(await objects(db), absent); assert.deepEqual(await state(db), before);
    });
    await pg.exec(sql);
    await check('Installation after rollback validates again', async () => validateObjects(await objects(db), sql));
    for (const [name, mutate] of [
      ['RLS disabled', x => { x.relation[0].rls = false; }],
      ['Unexpected trigger', x => { x.relation[0].triggers++; }],
      ['Missing constraint', x => { x.relation[0].constraints--; }],
      ['Changed column type', x => { x.columns[0].type = 'jsonb'; }],
      ['Extra column', x => { x.columns.push({ name: 'private_text', type: 'text', required: false, has_default: false }); }],
      ['Unexpected default', x => { x.columns[0].has_default = true; }],
      ['Function body mutation', x => { x.functions[0].body += ' '; }],
      ['Function signature mutation', x => { x.functions[0].arguments = 'extra text'; }],
      ['Function search path mutation', x => { x.functions[0].config = ['search_path=public']; }],
      ['Unexpected function overload', x => { x.functions.push({ ...x.functions[0] }); }],
      ['Direct service table access', x => { x.grants.push({ kind: 'table', role: 'service_role', privilege: 'SELECT' }); }],
      ['Member function access', x => { x.grants.push({ kind: 'service_reserve_operation_alert', role: 'authenticated', privilege: 'EXECUTE' }); }],
      ['Nonempty baseline ledger', x => { x.ledger.push({ environment: 'test' }); }],
    ]) {
      await check(`Installer rejects: ${name}`, () => {
        const changed = structuredClone(installed); mutate(changed);
        assert.throws(() => validateObjects(changed, sql), assert.AssertionError);
      });
    }
    await check('Real column ACL grant is detected even without table grants', async () => {
      await pg.exec('grant select(environment) on public.operation_alert_deliveries to authenticated');
      const changed = await objects(db);
      assert.ok(changed.grants.some(row => row.kind === 'column:environment' && row.role === 'authenticated'));
      assert.throws(() => validateObjects(changed, sql), assert.AssertionError);
      await pg.exec('revoke select(environment) on public.operation_alert_deliveries from authenticated');
      validateObjects(await objects(db), sql);
    });
    await check('Wrong project identity stops preservation reads', async () => {
      await pg.exec("update c01_integration_assurance.target set project_ref='not-the-approved-project'");
      await assert.rejects(() => state(db), /WRONG_TARGET/);
    });
  } finally { await pg.close(); }
  fs.writeFileSync(OUT, JSON.stringify({ taskId: 'C05', at: new Date().toISOString(),
    status: 'PASS_LOCAL_INSTALLER', scriptSha256: hash('scripts/c05-operational-alert-stage.cjs'),
    candidateSha256: hash('supabase/candidates/c05-operational-alert/delivery.sql'),
    checks, networkCalls: 0, limits: ['Isolated embedded PostgreSQL fixture; not live staging acceptance.'] }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_INSTALLER', checks: checks.length, networkCalls: 0 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
