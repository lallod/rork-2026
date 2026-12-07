const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { createProbeHost, MARKER, INGEST } = require('../supabase/candidates/c05-operational-alert/probe-host.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const REF = 'jajzwkfwuoxkvisvznet', BASE = `https://${REF}.supabase.co`;
const NOW = new Date().toISOString();
const START = new Date(Date.parse(NOW) - 1000).toISOString();
const END = new Date(Date.parse(NOW) + 60000).toISOString();
const key = [Buffer.from('{"alg":"HS256"}').toString('base64url'),
  Buffer.from(JSON.stringify({ role: 'service_role', ref: REF, exp: 2100000000 })).toString('base64url'),
  'synthetic'.repeat(8)].join('.');
const ID = 'c0500000000000000000000000000000';
const DSN = 'https://00000000000000000000000000000000@o4512229563105280.ingest.de.sentry.io/4512229587681360';
const out = 'docs/verification/c05-operational-alert-2026-10-20/host-probe-local-checks.json';
const results = [];
async function test(name, run) { await run(); results.push({ name, status: 'PASS' }); }
function fixture(overrides = {}, options = {}) {
  const calls = [], events = [], state = { reserved: false, resolved: false };
  const actual = { operation: 'account_deletion_worker', observedAt: NOW, scheduleExpected: false,
    heartbeat: null, queue: { due: 0, failed: 0, staleProcessing: 0 } };
  const send = async (url, init) => {
    calls.push(url);
    if (url === `${BASE}/rest/v1/rpc/service_observe_account_deletion`) {
      return new Response(JSON.stringify(options.actual ?? actual), { status: options.observeStatus ?? 200 });
    }
    if (url === `${BASE}/rest/v1/rpc/service_reserve_operation_alert`) {
      if (options.reserveThrows) throw new Error('synthetic-private-error');
      if (state.reserved || options.held) return Response.json({ send: false, reason: 'delivery_unconfirmed' });
      state.reserved = true;
      return Response.json({ send: true, reason: 'reserved', eventId: ID, environment: 'staging',
        operation: 'account_deletion_worker', code: 'heartbeat_missing', reservedAt: NOW,
        counts: { due: 0, failed: 0, staleProcessing: 0 } });
    }
    if (url === INGEST) {
      assert.equal(state.reserved, true);
      assert.deepEqual(Object.keys(init.headers), ['content-type']);
      assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit');
      const lines = init.body.split('\n'), event = JSON.parse(lines[2]);
      assert.equal(JSON.parse(lines[1]).length, Buffer.byteLength(lines[2]));
      events.push(event);
      if (options.sendThrows) throw new Error('synthetic-private-error');
      return Response.json({ id: options.wrongReceipt ? 'different' : ID }, { status: options.providerStatus ?? 200 });
    }
    if (url === `${BASE}/rest/v1/rpc/service_resolve_operation_alert`) {
      if (options.resolveThrows) throw new Error('synthetic-private-error');
      state.resolved = JSON.parse(init.body); return Response.json({ recorded: true, reason: 'recorded' });
    }
    throw new Error('Unrecognized destination');
  };
  const handler = createProbeHost({ env: name => name === 'SUPABASE_URL' ? BASE : null, send,
    clock: () => NOW, serviceKeySha256: hash(key), dsn: DSN, notBefore: START, expiresAt: END, ...overrides });
  const request = (body = { mode: 'dispatch' }, headers = {}) => handler(new Request(`${BASE}/functions/v1/c05-operation-alert`, {
    method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json',
      'x-c05-probe': MARKER, ...headers }, body: JSON.stringify(body),
  }));
  return { calls, events, state, request, actual };
}
async function main() {
  await test('exact evaluator, dispatcher and normal host source preserved', () => {
    const old = JSON.parse(fs.readFileSync('docs/verification/c05-operational-alert-2026-10-20/host-v2-local-checks.json'));
    for (const name of ['host', 'evaluate', 'dispatch']) {
      const file = `supabase/candidates/c05-operational-alert/${name}.cjs`;
      assert.equal(hash(fs.readFileSync(file)), old.sourceHashes[file]);
    }
  });
  for (const [label, value] of [['before', '2000-01-01T00:00:00.000Z'], ['after', END], ['invalid', 'invalid']]) {
    await test(`window ${label} rejects without network`, async () => {
      const f = fixture({ clock: () => value }); assert.equal((await f.request()).status, 410); assert.equal(f.calls.length, 0);
    });
  }
  for (const overrides of [{ expiresAt: new Date(Date.parse(START) + 600001).toISOString() },
    { expiresAt: START }, { dsn: DSN.replace('ingest.de.sentry.io', 'example.com') },
    { dsn: `${DSN}?secret=blocked` }, { dsn: DSN.replace('https:', 'http:') }]) {
    await test('invalid fixed configuration rejected', () => assert.throws(() => fixture(overrides)));
  }
  for (const [label, headers, status] of [['missing probe header', { 'x-c05-probe': '' }, 409],
    ['wrong key', { authorization: `Bearer ${key}x` }, 401], ['no auth', { authorization: '' }, 401]]) {
    await test(label, async () => { const f = fixture(); assert.equal((await f.request(undefined, headers)).status, status); assert.equal(f.calls.length, 0); });
  }
  await test('arbitrary observation input rejected', async () => {
    const f = fixture(); assert.equal((await f.request({ mode: 'dispatch', queue: { failed: 1 } })).status, 400);
    assert.equal(f.calls.length, 0);
  });
  await test('observe cannot be mistaken for real status', async () => {
    const f = fixture(); assert.equal((await f.request({ mode: 'observe' })).status, 409);
    assert.equal(f.calls.length, 1); assert.equal(f.events.length, 0);
  });
  for (const change of [{ queue: { due: 1, failed: 0, staleProcessing: 0 } }, { scheduleExpected: true },
    { queue: { due: 0, failed: 1, staleProcessing: 0 } }, { private: 'must not forward' }]) {
    await test('unexpected real observation cannot authorize synthetic send', async () => {
      const base = fixture().actual, f = fixture({}, { actual: { ...base, ...change } });
      assert.equal((await f.request()).status, 503); assert.equal(f.events.length, 0); assert.equal(f.state.reserved, false);
    });
  }
  await test('failed actual reader stops before reservation', async () => {
    const f = fixture({}, { observeStatus: 503 }); assert.equal((await f.request()).status, 503);
    assert.equal(f.state.reserved, false);
  });
  await test('whole chain sends one marked event with matching reservation and receipt', async () => {
    const f = fixture(), body = await (await f.request()).json();
    assert.equal(body.synthetic, true); assert.equal(body.marker, MARKER); assert.equal(body.expiresAt, END);
    assert.equal(body.delivery.status, 'accepted'); assert.equal(body.delivery.emailReceiptConfirmed, false);
    assert.equal(f.events.length, 1); const event = f.events[0];
    assert.equal(event.message, `${MARKER}: synthetic fixture only; no real worker failure`);
    assert.equal(event.tags.synthetic, 'true'); assert.equal(event.tags.scope, 'c05-operations');
    assert.equal(event.environment, 'staging'); assert.equal(event.fingerprint.at(-1), MARKER);
    assert.deepEqual(event.extra, { due: 0, failed: 0, staleProcessing: 0 });
    assert.equal(f.state.resolved.target_event_id, ID); assert.equal(f.state.resolved.outcome, 'accepted');
    assert.equal((await (await f.request()).json()).delivery.status, 'held'); assert.equal(f.events.length, 1);
  });
  for (const options of [{ held: true }, { reserveThrows: true }]) {
    await test('uncertain or existing reservation prevents delivery', async () => {
      const f = fixture({}, options); assert.equal((await (await f.request()).json()).delivery.status, 'held');
      assert.equal(f.events.length, 0);
    });
  }
  for (const options of [{ sendThrows: true }, { wrongReceipt: true }, { providerStatus: 503 }]) {
    await test('uncertain provider outcome is recorded and never retried', async () => {
      const f = fixture({}, options), result = await (await f.request()).json();
      assert.equal(result.delivery.status, 'uncertain'); assert.equal(f.events.length, 1);
      await f.request(); assert.equal(f.events.length, 1); assert.equal(f.state.resolved.outcome, 'uncertain');
      assert.ok(!JSON.stringify(result).includes('synthetic-private-error'));
    });
  }
  await test('lost resolution remains unconfirmed without resend', async () => {
    const f = fixture({}, { resolveThrows: true });
    assert.equal((await (await f.request()).json()).delivery.status, 'ledger_unconfirmed');
    await f.request(); assert.equal(f.events.length, 1);
  });
  await test('window closing after observation prevents reservation', async () => {
    let n = 0; const f = fixture({ clock: () => ++n > 4 ? END : NOW });
    await f.request(); assert.equal(f.events.length, 0);
  });
  const sources = ['supabase/candidates/c05-operational-alert/probe-host.cjs', __filename];
  fs.writeFileSync(out, JSON.stringify({ taskId: 'C05', status: 'PASS_LOCAL_HOSTED_CHAIN_PROBE',
    checks: results.length, results, networkCalls: 0, liveStateChanged: false,
    sourceHashes: Object.fromEntries(sources.map(file => [file, hash(fs.readFileSync(file))])),
    limits: ['Mock responses only; no new hosted deployment or external event yet.',
      'At most one hosted send additionally requires an empty staging/heartbeat_missing ledger slot at deployment and a ten-minute window.',
      'Final exact package typecheck, hosted acceptance, restoration and provider readback remain required.'] }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'PASS_LOCAL_HOSTED_CHAIN_PROBE', checks: results.length, networkCalls: 0 }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
