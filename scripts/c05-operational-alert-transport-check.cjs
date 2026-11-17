const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { createDispatcher } = require('../supabase/candidates/c05-operational-alert/dispatch.cjs');

const SOURCE = 'supabase/candidates/c05-operational-alert/dispatch.cjs';
const OUT = 'docs/verification/c05-operational-alert-2026-10-20/transport-local-checks.json';
const NOW = '2026-10-20T12:00:00.000Z';
const ID = '1234567890abcdef1234567890abcdef';
const DSN = `https://${'a'.repeat(32)}@o4512229563105280.ingest.de.sentry.io/4512229587681360`;
const clone = value => structuredClone(value);
const checks = [];
const observation = () => ({
  operation: 'account_deletion_worker', observedAt: NOW, scheduleExpected: true, heartbeat: null,
  queue: { due: 0, failed: 1, staleProcessing: 0 },
  memberEmail: 'private@example.invalid', rawError: 'PRIVATE_RAW_ERROR', storagePath: 'private/image.jpg',
});
const reservation = () => ({
  send: true, reason: 'reserved', eventId: ID, environment: 'staging',
  operation: 'account_deletion_worker', code: 'job_failed', reservedAt: NOW,
  counts: { due: 0, failed: 1, staleProcessing: 0 },
});

function fixture(options = {}) {
  const calls = { reserve: [], resolve: [], send: [], order: [] };
  const deps = {
    projectRef: 'jajzwkfwuoxkvisvznet', environment: 'staging', dsn: DSN, clock: () => NOW,
    requestTimeoutMs: 80, ledgerTimeoutMs: 80,
    ledger: {
      reserve: async args => { calls.reserve.push(args); calls.order.push('committed'); return reservation(); },
      resolve: async args => { calls.resolve.push(args); calls.order.push('resolved'); return { recorded: true, reason: 'recorded' }; },
    },
    send: async (url, args) => {
      calls.send.push({ url, args }); calls.order.push('sent');
      return new Response(JSON.stringify({ id: ID }), { status: 200 });
    },
    ...options,
  };
  return { deps, calls, run: value => createDispatcher(deps)(value ?? observation()) };
}

async function main() {
  assert.equal(process.argv.length, 2);
  assert.ok(!fs.existsSync(OUT), 'Preserve earlier evidence');
  const check = async (name, fn) => { await fn(); checks.push({ name, status: 'PASS' }); };
  await check('Committed reservation precedes exactly one send and one matching acknowledgement', async () => {
    const f = fixture(), result = await f.run();
    assert.deepEqual(f.calls.order, ['committed', 'sent', 'resolved']);
    assert.equal(result.status, 'accepted'); assert.equal(result.attempts, 1);
    assert.equal(result.emailReceiptConfirmed, false);
    assert.deepEqual(f.calls.resolve, [{ environment: 'staging', code: 'job_failed', eventId: ID, outcome: 'accepted' }]);
  });
  await check('Only fixed operational categories and bounded counts enter the wire payload', async () => {
    const f = fixture(); await f.run();
    const request = f.calls.send[0], lines = request.args.body.split('\n');
    const header = JSON.parse(lines[0]), item = JSON.parse(lines[1]), event = JSON.parse(lines[2]);
    assert.equal(lines.length, 4); assert.equal(item.length, Buffer.byteLength(lines[2]));
    assert.equal(header.event_id, event.event_id); assert.equal(event.event_id, ID);
    assert.deepEqual(event.fingerprint, ['kurdlove.operations', 'account_deletion_worker', 'job_failed']);
    assert.deepEqual(event.tags, { operation: 'account_deletion_worker', alert_code: 'job_failed', scope: 'c05-operations' });
    assert.deepEqual(event.extra, { due: 0, failed: 1, staleProcessing: 0 });
    assert.ok(!/private@example|PRIVATE_RAW_ERROR|private\/image/.test(request.args.body));
    assert.equal(request.url, 'https://o4512229563105280.ingest.de.sentry.io/api/4512229587681360/envelope/');
    assert.equal(request.args.redirect, 'error'); assert.equal(request.args.credentials, 'omit');
    assert.deepEqual(request.args.headers, { 'content-type': 'application/x-sentry-envelope' });
  });
  for (const overrides of [
    { projectRef: 'production-project' }, { environment: 'production' },
    { dsn: DSN.replace('https:', 'http:') }, { dsn: DSN.replace('ingest.de', 'ingest.us') },
    { dsn: DSN.replace('4512229587681360', '999999') }, { dsn: DSN + '?token=secret' },
    { dsn: DSN + '#fragment' }, { dsn: DSN.replace('@', ':private@') },
    { dsn: DSN.replace('.io/', '.io:8443/') }, { requestTimeoutMs: 15001 },
    { ledgerTimeoutMs: 5001 }, { send: null },
  ]) await check('Invalid target or dependency refused: ' + Object.keys(overrides)[0] + ':' + checks.length, async () => {
    const f = fixture(overrides); assert.throws(() => createDispatcher(f.deps));
    assert.equal(f.calls.reserve.length, 0); assert.equal(f.calls.send.length, 0);
  });
  await check('Healthy or unscheduled observation neither reserves nor sends', async () => {
    const f = fixture(), input = observation(); input.scheduleExpected = false; input.queue.failed = 0;
    assert.equal((await f.run(input)).status, 'skipped');
    assert.equal(f.calls.reserve.length, 0); assert.equal(f.calls.send.length, 0);
  });
  await check('Invalid observation is a fixed warning with no counts or member data', async () => {
    const f = fixture(); f.deps.ledger.reserve = async args => {
      assert.deepEqual(args, { environment: 'staging', code: 'observation_invalid', counts: null });
      return { ...reservation(), code: 'observation_invalid', counts: null };
    };
    assert.equal((await f.run({ private: 'secret' })).status, 'accepted');
    const event = JSON.parse(f.calls.send[0].args.body.split('\n')[2]);
    assert.equal(event.level, 'warning'); assert.deepEqual(event.extra, {});
  });
  for (const reason of ['delivery_unconfirmed', 'clock_invalid', 'cooldown', 'rejection_backoff']) {
    await check('Ledger suppression is preserved: ' + reason, async () => {
      const f = fixture(); f.deps.ledger.reserve = async () => ({ send: false, reason });
      assert.equal((await f.run()).reason, reason);
      assert.equal(f.calls.send.length, 0); assert.equal(f.calls.resolve.length, 0);
    });
  }
  for (const mutation of [
    v => { v.eventId = 'bad'; }, v => { v.environment = 'production'; },
    v => { v.code = 'worker_failed'; }, v => { v.operation = 'other'; },
    v => { v.counts.failed = 2; }, v => { v.counts.member = 'private'; },
    v => { v.reservedAt = '2026-10-20T12:00:06.000Z'; },
    v => { v.reservedAt = '2026-10-20T11:54:00.000Z'; },
    v => { v.reason = 'arbitrary'; }, v => { v.extra = 'private'; },
  ]) await check('Mismatched reservation held without send: ' + checks.length, async () => {
    const value = reservation(); mutation(value);
    const f = fixture(); f.deps.ledger.reserve = async () => value;
    assert.equal((await f.run()).reason, 'reservation_invalid'); assert.equal(f.calls.send.length, 0);
  });
  await check('PostgreSQL microsecond UTC reservation timestamp is accepted', async () => {
    const f = fixture(); f.deps.ledger.reserve = async () => ({ ...reservation(), reservedAt: '2026-10-20T12:00:00.000123+00:00' });
    assert.equal((await f.run()).status, 'accepted');
  });
  await check('Reservation error exposes no raw detail and never sends', async () => {
    const f = fixture(); f.deps.ledger.reserve = async () => { throw new Error('PRIVATE_DATABASE_DETAIL'); };
    const result = await f.run(); assert.equal(result.reason, 'reservation_unconfirmed');
    assert.equal(f.calls.send.length, 0); assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  });
  await check('Unfinished reservation has a deadline and never sends', async () => {
    const f = fixture({ ledgerTimeoutMs: 15 }); f.deps.ledger.reserve = () => new Promise(() => {});
    assert.equal((await f.run()).reason, 'reservation_unconfirmed'); assert.equal(f.calls.send.length, 0);
  });
  for (const [status, body, outcome] of [
    [200, JSON.stringify({ id: ID }), 'accepted'], [200, '{"id":"different"}', 'uncertain'],
    [200, 'invalid', 'uncertain'], [200, '', 'uncertain'], [202, JSON.stringify({ id: ID }), 'uncertain'],
    [302, '{}', 'uncertain'], [400, '{}', 'not_accepted'], [401, '{}', 'not_accepted'],
    [403, '{}', 'not_accepted'], [404, '{}', 'not_accepted'], [413, '{}', 'not_accepted'],
    [429, '{}', 'not_accepted'], [503, '{}', 'uncertain'], [200, 'x'.repeat(2049), 'uncertain'],
  ]) await check('Receipt classification without retry: ' + status + ':' + checks.length, async () => {
    let sends = 0;
    const f = fixture({ send: async () => { sends++; return new Response(body, { status }); } });
    assert.equal((await f.run()).status, outcome); assert.equal(sends, 1);
    assert.equal(f.calls.resolve[0].outcome, outcome);
  });
  await check('Transport error is held uncertain without raw response or retry', async () => {
    let sends = 0;
    const f = fixture({ send: async () => { sends++; throw new Error('PRIVATE_TRANSPORT_DETAIL'); } });
    const result = await f.run(); assert.equal(result.status, 'uncertain'); assert.equal(sends, 1);
    assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  });
  for (const stalledBody of [false, true]) await check('Deadline covers ' + (stalledBody ? 'response body' : 'non-cooperative fetch'), async () => {
    let signal, sends = 0;
    const f = fixture({ requestTimeoutMs: 15, send: async (url, args) => {
      sends++; signal = args.signal;
      if (!stalledBody) return new Promise(() => {});
      return new Response(new ReadableStream({ start() {} }), { status: 200 });
    } });
    assert.equal((await f.run()).status, 'uncertain'); assert.equal(signal.aborted, true); assert.equal(sends, 1);
  });
  for (const mode of ['throw', 'timeout', 'stale', 'extra']) await check('Unconfirmed ledger resolution remains explicit: ' + mode, async () => {
    const f = fixture({ ledgerTimeoutMs: 15 }); f.deps.ledger.resolve = async () => {
      if (mode === 'throw') throw new Error('PRIVATE');
      if (mode === 'timeout') return new Promise(() => {});
      if (mode === 'stale') return { recorded: false, reason: 'stale_or_missing_event' };
      return { recorded: true, reason: 'recorded', extra: 'private' };
    };
    const result = await f.run(); assert.equal(result.status, 'ledger_unconfirmed');
    assert.equal(result.providerOutcome, 'accepted'); assert.equal(result.emailReceiptConfirmed, false);
    assert.equal(f.calls.send.length, 1);
  });
  await check('Invalid clocks fail closed before sending', async () => {
    const f = fixture({ clock: () => 'invalid' }); assert.equal((await f.run()).reason, 'clock_invalid');
    assert.equal(f.calls.reserve.length, 0);
  });
  const sourceHashes = Object.fromEntries([SOURCE, 'supabase/candidates/c05-operational-alert/evaluate.cjs'].map(file =>
    [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
  fs.writeFileSync(OUT, JSON.stringify({
    taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_TRANSPORT',
    checks, sourceHashes, networkRequests: 0, backendInstalled: false, scheduleCreated: false,
    limits: 'Injected transport/ledger only. Does not prove hosted delivery or email receipt.',
  }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_TRANSPORT', checks: checks.length, networkRequests: 0 }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
