const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');

const SOURCE = 'supabase/candidates/c05-operational-alert/delivery.sql';
const OUT = 'docs/verification/c05-operational-alert-2026-10-20/delivery-local-checks.json';
const checks = [];
const record = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); };
const id = '00000000-0000-4000-8000-000000000999';

async function main() {
  assert.equal(process.argv.length, 2, 'Local fixture test accepts no target/connection arguments');
  assert.ok(!fs.existsSync(OUT), 'Preserve existing evidence');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kurdlove-c05-alert-fixture-'));
  let db = new PGlite(directory);
  const query = async (sql, values = []) => (await db.query(sql, values)).rows;
  const reserve = async (code = 'job_failed', environment = 'test', counts = [0, 1, 0]) =>
    (await query('select service_reserve_operation_alert($1,$2,$3,$4,$5) value', [environment, code, ...counts]))[0].value;
  const resolve = async (eventId, outcome, code = 'job_failed', environment = 'test') =>
    (await query('select service_resolve_operation_alert($1,$2,$3,$4) value', [environment, code, eventId, outcome]))[0].value;
  const owner = () => db.exec("reset role; select set_config('request.jwt.claim.role','service_role',false)");
  const service = () => db.exec("set role service_role; select set_config('request.jwt.claim.role','service_role',false)");
  const rows = () => query('select * from public.operation_alert_deliveries order by environment,alert_code');
  const age = async minutes => {
    await owner();
    await db.query(`update public.operation_alert_deliveries set
      reserved_at=reserved_at-($1::int*interval '1 minute'),
      resolved_at=resolved_at-($1::int*interval '1 minute')`, [minutes]);
    await service();
  };
  const reset = async () => { await owner(); await db.exec('truncate public.operation_alert_deliveries'); await service(); };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create function auth.role() returns text language sql as
        $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;
      create schema c01_integration_assurance;
      create table c01_integration_assurance.target(project_ref text,environment text);
      insert into c01_integration_assurance.target values ('jajzwkfwuoxkvisvznet','staging');`);
    const sql = fs.readFileSync(SOURCE, 'utf8');
    await record('Candidate DDL can be fully rolled back in the isolated database', async () => {
      await db.exec('begin');
      await db.exec(sql);
      await db.exec('rollback');
      assert.equal((await query("select to_regclass('public.operation_alert_deliveries') object"))[0].object, null);
    });
    await db.exec(sql);
    await record('Member, anonymous and service roles have no direct ledger access', async () => {
      for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
          assert.equal((await query("select has_table_privilege($1,'public.operation_alert_deliveries',$2) allowed",
            [role, privilege]))[0].allowed, false);
        }
      }
      assert.equal((await query("select relrowsecurity enabled from pg_class where oid='public.operation_alert_deliveries'::regclass"))[0].enabled, true);
    });
    await record('Only service_role can execute both entry points; helper is not public', async () => {
      for (const signature of ['service_reserve_operation_alert(text,text,integer,integer,integer)',
        'service_resolve_operation_alert(text,text,uuid,text)']) {
        for (const role of ['anon', 'authenticated', 'service_role']) {
          assert.equal((await query("select has_function_privilege($1,$2,'EXECUTE') allowed",
            [role, signature]))[0].allowed, role === 'service_role');
        }
      }
      for (const role of ['anon', 'authenticated', 'service_role']) {
        assert.equal((await query("select has_function_privilege($1,'c05_assert_alert_candidate_target()','EXECUTE') allowed", [role]))[0].allowed, false);
      }
    });
    await record('Actual authenticated execution cannot reserve an event even with a forged service claim', async () => {
      await db.exec("set role authenticated; select set_config('request.jwt.claim.role','service_role',false)");
      await assert.rejects(reserve, /permission denied/);
      await owner();
      assert.equal((await rows()).length, 0);
    });
    await record('Missing role and a member role fail closed inside the function', async () => {
      for (const claim of ['', 'authenticated']) {
        await db.query("select set_config('request.jwt.claim.role',$1,false)", [claim]);
        await assert.rejects(reserve, /Service role required/);
        await assert.rejects(() => resolve(id, 'accepted'), /Service role required/);
      }
      await service();
    });
    await record('Production, unknown environment, categories and invalid counts are rejected', async () => {
      for (const env of ['production', '', null]) await assert.rejects(() => reserve('job_failed', env), /Invalid alert/);
      for (const code of ['raw-member-error', '', null]) await assert.rejects(() => reserve(code), /Invalid alert/);
      for (const counts of [[null, 1, 0], [-1, 1, 0], [0, 1000001, 0]]) {
        await assert.rejects(() => reserve('job_failed', 'test', counts), /Invalid alert counts/);
      }
      await assert.rejects(() => reserve('observation_invalid'), /must not include counts/);
    });
    await record('Wrong or ambiguous project identity blocks reservations and completions', async () => {
      await owner();
      await db.exec("update c01_integration_assurance.target set environment='production'");
      await service();
      await assert.rejects(reserve, /Explicit staging target/);
      await assert.rejects(() => resolve(id, 'accepted'), /Explicit staging target/);
      await owner();
      await db.exec("update c01_integration_assurance.target set environment='staging'; insert into c01_integration_assurance.target select * from c01_integration_assurance.target");
      await service();
      await assert.rejects(reserve, /Explicit staging target/);
      await owner();
      await db.exec("truncate c01_integration_assurance.target; insert into c01_integration_assurance.target values ('jajzwkfwuoxkvisvznet','staging')");
      await service();
    });
    let first;
    await record('First reservation stores only fixed categories, time, event id and bounded counts', async () => {
      first = await reserve();
      assert.equal(first.send, true);
      assert.match(first.eventId, /^[a-f0-9]{32}$/);
      assert.deepEqual(first.counts, { due: 0, failed: 1, staleProcessing: 0 });
      assert.deepEqual(Object.keys(first).sort(), ['send', 'reason', 'eventId', 'environment', 'operation', 'code', 'reservedAt', 'counts'].sort());
    });
    await record('Sixteen overlapping calls on the embedded engine cannot claim a reserved event', async () => {
      const attempts = await Promise.all(Array.from({ length: 16 }, () => reserve()));
      assert.ok(attempts.every(value => !value.send && value.reason === 'delivery_unconfirmed'));
    });
    await record('A reserved event survives database close/reopen without being resent', async () => {
      await db.close();
      db = new PGlite(directory);
      await service();
      assert.deepEqual(await reserve(), { send: false, reason: 'delivery_unconfirmed' });
    });
    await record('Missing and wrong event IDs cannot acknowledge another attempt', async () => {
      assert.deepEqual(await resolve(id, 'accepted'), { recorded: false, reason: 'stale_or_missing_event' });
      assert.deepEqual(await resolve(id, 'accepted', 'job_stalled'), { recorded: false, reason: 'stale_or_missing_event' });
      assert.deepEqual(await reserve(), { send: false, reason: 'delivery_unconfirmed' });
    });
    await record('A provider-accepted result is recorded once; duplicate acknowledgement preserves time', async () => {
      assert.equal((await resolve(first.eventId, 'accepted')).reason, 'recorded');
      await owner();
      const before = await rows();
      await service();
      assert.equal((await resolve(first.eventId, 'accepted')).reason, 'already_recorded');
      await owner();
      assert.deepEqual(await rows(), before);
      await service();
    });
    await record('Accepted means provider acceptance only; it cannot be downgraded or resent during cooldown', async () => {
      await assert.rejects(() => resolve(first.eventId, 'not_accepted'), /Terminal outcome/);
      assert.deepEqual(await reserve(), { send: false, reason: 'cooldown' });
      await age(59);
      assert.deepEqual(await reserve(), { send: false, reason: 'cooldown' });
    });
    await record('A new condition is distinct but cannot reset the prior condition cooldown', async () => {
      assert.equal((await reserve('worker_failed')).send, true);
      assert.deepEqual(await reserve(), { send: false, reason: 'cooldown' });
      assert.equal((await reserve('job_failed', 'staging')).send, true);
    });
    let second;
    await record('After the cooldown, one new event id is reserved and stale completion is ignored', async () => {
      await age(2);
      second = await reserve('job_failed', 'test', [1, 2, 0]);
      assert.equal(second.send, true);
      assert.notEqual(second.eventId, first.eventId);
      assert.deepEqual(second.counts, { due: 1, failed: 2, staleProcessing: 0 });
      assert.equal((await resolve(first.eventId, 'accepted')).recorded, false);
    });
    await record('An unknown transport result is never treated as success or automatically retried', async () => {
      assert.equal((await resolve(second.eventId, 'uncertain')).recorded, true);
      await age(24 * 60);
      assert.deepEqual(await reserve(), { send: false, reason: 'delivery_unconfirmed' });
    });
    await record('A matching later provider receipt can settle an uncertain event', async () => {
      assert.equal((await resolve(second.eventId, 'accepted')).recorded, true);
      assert.deepEqual(await reserve(), { send: false, reason: 'cooldown' });
    });
    await record('Known provider rejection has a five-minute backoff, not a success cooldown', async () => {
      await reset();
      const attempt = await reserve();
      assert.equal((await resolve(attempt.eventId, 'not_accepted')).recorded, true);
      assert.deepEqual(await reserve(), { send: false, reason: 'rejection_backoff' });
      await age(4);
      assert.deepEqual(await reserve(), { send: false, reason: 'rejection_backoff' });
      await age(2);
      assert.equal((await reserve()).send, true);
    });
    await record('An interrupted reservation has no automatic lease takeover, even after a day', async () => {
      await age(24 * 60);
      assert.deepEqual(await reserve(), { send: false, reason: 'delivery_unconfirmed' });
    });
    await record('Observation-invalid has no counts and all seven fixed codes are accepted', async () => {
      await reset();
      for (const code of ['observation_invalid', 'job_failed', 'job_stalled', 'worker_failed',
        'heartbeat_missing', 'heartbeat_stale', 'queue_due']) {
        const result = await reserve(code, 'test', code === 'observation_invalid' ? [null, null, null] : [0, 1, 0]);
        assert.equal(result.send, true);
        if (code === 'observation_invalid') assert.equal(result.counts, null);
      }
    });
    await record('Null, unknown and production resolutions cannot change state', async () => {
      for (const outcome of [null, '', 'email_received', 'raw-error']) await assert.rejects(() => resolve(id, outcome), /Invalid resolution/);
      await assert.rejects(() => resolve(null, 'accepted'), /Invalid resolution/);
      await assert.rejects(() => resolve(id, 'accepted', 'job_failed', 'production'), /Invalid resolution/);
    });
    await record('Candidate transaction rollback removes a reservation completely', async () => {
      await reset();
      await db.exec('begin');
      await reserve();
      await db.exec('rollback');
      assert.equal((await reserve()).send, true);
    });
    await record('Future stored times block new dispatch instead of bypassing the cooldown', async () => {
      await reset();
      const attempt = await reserve();
      await resolve(attempt.eventId, 'accepted');
      await owner();
      await db.exec("update public.operation_alert_deliveries set reserved_at=reserved_at+interval '1 hour',resolved_at=resolved_at+interval '1 hour'");
      await service();
      assert.deepEqual(await reserve(), { send: false, reason: 'clock_invalid' });
    });
    await record('Future reservation cannot be marked accepted with an earlier database time', async () => {
      await reset();
      const attempt = await reserve();
      await owner();
      await db.exec("update public.operation_alert_deliveries set reserved_at=reserved_at+interval '1 hour'");
      await service();
      await assert.rejects(() => resolve(attempt.eventId, 'accepted'), /Invalid resolution clock/);
    });
  } finally {
    await db.close();
  }
  fs.writeFileSync(OUT, JSON.stringify({
    taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_DURABLE_ALERT_CANDIDATE',
    source: SOURCE, sourceSha256: crypto.createHash('sha256').update(fs.readFileSync(SOURCE)).digest('hex'),
    checks, fixture: { engine: 'PGlite', syntheticOnly: true, databaseReopened: true, networkRequests: 0 },
    limits: [
      'Candidate only; not installed in staging, production, a worker or the app.',
      'PGlite serializes its clients. Overlapping embedded calls are not a live multi-session PostgreSQL contention test.',
      'Unique-key insert and row locking are present; live transaction and independent-session checks remain prerequisites to installation.',
      'Provider transport must reserve and commit before sending, validate the provider response against eventId, and only then resolve.',
      'Uncertain/crashed sends stay held for explicit provider reconciliation; no exactly-once external-delivery guarantee.',
      'Accepted is only provider acceptance, not proof of email receipt. Real alert rules, free allowance and receipt remain unverified.',
      'No raw errors, member content, contact addresses, tokens or provider credentials enter the ledger.',
    ],
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_DURABLE_ALERT_CANDIDATE', checks: checks.length, networkRequests: 0 }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
