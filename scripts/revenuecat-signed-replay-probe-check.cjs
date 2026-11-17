const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash, createHmac, webcrypto } = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { createReplayProbe, TARGET, APP_ID, MAX_BODY_BYTES, MAX_LIFETIME_MS, REPLAY_DELAY_MS } = require('./lib/revenuecat-signed-replay-probe.cjs');
const { startReceiver } = require('./revenuecat-signed-replay-receiver.cjs');

const authorization = 'synthetic-replay-authorization-not-a-live-secret';
const signingSecret = 'synthetic-replay-hmac-secret-not-a-live-secret';
const sourcePath = 'supabase/functions/payment-webhook/index.ts';
const sourceSha256 = createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex');
assert.equal(sourceSha256, '9f1380acfeb0ffe5b3f8ea026af0a1e357790c0cfaac8ab197d4dd479e7f4706');
const checks = [];

function fixture(options = {}) {
  let time = Date.parse('2026-10-19T10:00:00Z');
  let handler;
  let databaseClients = 0;
  const sends = [];
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [time])); }
    static now() { return time; }
  }
  loadSource(sourcePath, {
    imports: {
      '../_shared/cors.ts': {
        jsonResponse: (value, init) => Response.json(value, init),
        optionsResponse: () => new Response(null, { status: 204 }),
      },
      '../_shared/supabase.ts': { createServiceClient() {
        databaseClients += 1; throw new Error('Database access forbidden');
      } },
    },
    globals: {
      Date: TestDate, crypto: webcrypto, TextEncoder,
      Deno: { env: { get: key => ({
        REVENUECAT_WEBHOOK_AUTHORIZATION: authorization,
        REVENUECAT_WEBHOOK_SIGNING_SECRET: signingSecret,
        REVENUECAT_ALLOWED_APP_IDS: APP_ID,
        REVENUECAT_ALLOWED_ENVIRONMENTS: 'SANDBOX',
      })[key] }, serve: callback => { handler = callback; } },
      console: { error() { throw new Error('Unexpected handler error'); } },
    },
  });
  const config = { authorization, signingSecret, expiresAt: time + MAX_LIFETIME_MS, ...options.config };
  const probe = createReplayProbe(config, {
    now: () => time,
    fetch: async (url, init) => {
      assert.equal(url, TARGET);
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      sends.push({ url, body: Buffer.from(init.body), headers: { ...init.headers } });
      return options.fetch ? options.fetch(url, init) : handler(new Request(url, init));
    },
  });
  function packet(overrides = {}) {
    const timestamp = overrides.timestamp ?? Math.floor(time / 1000);
    const body = overrides.body ?? Buffer.from(JSON.stringify({ event: {
      id: '11111111-1111-4111-8111-111111111111', type: 'TEST',
      app_id: APP_ID, environment: 'SANDBOX', note: 'Synthetic only',
      ...overrides.event,
    } }, null, 2));
    const hmac = createHmac('sha256', signingSecret).update(`${timestamp}.`).update(body).digest('hex');
    return { method: 'POST', body, headers: {
      Authorization: authorization, 'Content-Type': 'application/json',
      'X-RevenueCat-Webhook-Signature': `t=${timestamp},v1=${hmac}`,
      ...overrides.headers,
    }, ...overrides.request };
  }
  return { probe, packet, sends, advance: ms => { time += ms; }, databaseClients: () => databaseClients };
}

async function check(name, run) {
  await run();
  checks.push({ name, status: 'PASS' });
}

async function rejected(overrides, expected) {
  const f = fixture();
  try {
    assert.equal((await f.probe.capture(f.packet(overrides))).status, expected);
    assert.equal(f.sends.length, 0);
    assert.equal(f.databaseClients(), 0);
  } finally { f.probe.close(); }
}

async function main() {
  await check('Unchanged real handler accepts fresh TEST and rejects identical stale signature before database', async () => {
    const f = fixture();
    const input = f.packet();
    const original = Buffer.from(input.body);
    assert.equal((await f.probe.capture(input)).status, 200);
    input.body.fill(0);
    assert.equal((await f.probe.replay()).status, 425);
    f.advance(REPLAY_DELAY_MS);
    assert.equal((await f.probe.replay()).status, 200);
    assert.equal(f.sends.length, 2);
    assert.deepEqual(f.sends[0], f.sends[1]);
    assert.deepEqual(f.sends[1].body, original);
    assert.equal(f.databaseClients(), 0);
    const report = f.probe.status();
    assert.equal(report.state, 'COMPLETE');
    assert.equal(report.replay.status, 401);
    assert.equal(report.replay.ageSeconds, 306);
    assert.equal(report.acceptance.identicalStalePacketRejected, true);
    assert.equal(report.actualProviderOriginVerified, false);
    const serialized = JSON.stringify(report);
    for (const secret of [authorization, signingSecret, f.sends[0].headers['X-RevenueCat-Webhook-Signature'], 'Synthetic only']) {
      assert.ok(!serialized.includes(secret));
    }
    assert.equal((await f.probe.replay()).status, 410);
    f.advance(MAX_LIFETIME_MS);
    assert.equal(f.probe.status().state, 'COMPLETE');
  });
  await check('Authentication, signature and tamper rejection never forward', async () => {
    await rejected({ headers: { Authorization: 'incorrect' } }, 401);
    await rejected({ headers: { 'X-RevenueCat-Webhook-Signature': 'bad' } }, 401);
    const f = fixture();
    try {
      const input = f.packet(); input.body[0] = 32;
      assert.equal((await f.probe.capture(input)).status, 401);
      assert.equal(f.sends.length, 0);
    } finally { f.probe.close(); }
  });
  await check('Old and future signatures and duplicate timestamp fields are rejected', async () => {
    const seconds = Date.parse('2026-10-19T10:00:00Z') / 1000;
    await rejected({ timestamp: seconds - 301 }, 401);
    await rejected({ timestamp: seconds + 301 }, 401);
    await rejected({ headers: { 'X-RevenueCat-Webhook-Signature': `t=${seconds},t=${seconds},v1=${'0'.repeat(64)}` } }, 401);
  });
  await check('Only exact TEST, staging app and SANDBOX can be captured', async () => {
    for (const event of [{ type: 'INITIAL_PURCHASE' }, { type: 'TEST ' }, { app_id: 'other' },
      { environment: 'PRODUCTION' }, { id: '' }]) await rejected({ event }, 400);
  });
  await check('Method, body size, JSON and content encoding are bounded', async () => {
    await rejected({ request: { method: 'GET' } }, 405);
    await rejected({ body: Buffer.alloc(MAX_BODY_BYTES + 1) }, 413);
    await rejected({ body: Buffer.from('{') }, 400);
    await rejected({ body: Buffer.from([0xff, 0xfe]) }, 400);
    await rejected({ headers: { 'Content-Encoding': 'gzip' } }, 415);
    await rejected({ headers: { 'Content-Type': 'text/plain' } }, 415);
  });
  await check('Only one capture may forward even with concurrent delivery', async () => {
    const f = fixture();
    try {
      const first = f.probe.capture(f.packet());
      assert.equal((await f.probe.capture(f.packet())).status, 409);
      assert.equal((await first).status, 200);
      assert.equal((await f.probe.capture(f.packet())).status, 409);
      assert.equal(f.sends.length, 1);
    } finally { f.probe.close(); }
  });
  await check('Only one stale replay may forward even when requested concurrently', async () => {
    const f = fixture();
    await f.probe.capture(f.packet()); f.advance(REPLAY_DELAY_MS);
    const first = f.probe.replay();
    assert.equal((await f.probe.replay()).status, 409);
    assert.equal((await first).status, 200);
    assert.equal(f.sends.length, 2);
    assert.equal(f.databaseClients(), 0);
  });
  await check('Expiry and explicit closure discard the packet without replay', async () => {
    for (const expiry of [false, true]) {
      const f = fixture(); await f.probe.capture(f.packet());
      if (expiry) f.advance(MAX_LIFETIME_MS); else f.probe.close();
      assert.equal((await f.probe.replay()).status, 410);
      assert.equal(f.sends.length, 1);
    }
  });
  await check('A future accepted signing timestamp is not replayed before its full age', async () => {
    const f = fixture();
    await f.probe.capture(f.packet({ timestamp: Date.parse('2026-10-19T10:00:00Z') / 1000 + 299 }));
    f.advance(REPLAY_DELAY_MS);
    assert.equal((await f.probe.replay()).status, 425);
    f.advance(299000);
    assert.equal((await f.probe.replay()).status, 200);
  });
  await check('Insufficient remaining lifetime refuses capture before any network request', async () => {
    const f = fixture();
    try {
      f.advance(MAX_LIFETIME_MS - REPLAY_DELAY_MS);
      assert.equal((await f.probe.capture(f.packet())).status, 410);
      assert.equal(f.sends.length, 0);
    } finally { f.probe.close(); }
  });
  await check('Unexpected first response, redirect, malformed or oversized reply terminates without retry', async () => {
    const replies = [() => Response.json({ message: 'Unauthorized' }, { status: 401 }),
      () => Response.json({ data: { accepted: true, ignored: false } }),
      () => new Response('<html>error</html>'), () => new Response('a'.repeat(4097)),
      () => { throw new Error('redirect or network failure'); }];
    for (const response of replies) {
      const f = fixture({ fetch: response });
      assert.equal((await f.probe.capture(f.packet())).status, 502);
      f.advance(REPLAY_DELAY_MS);
      assert.equal((await f.probe.replay()).status, 410);
      assert.equal(f.probe.status().state, 'FAILED');
      assert.equal(f.sends.length, 1);
    }
  });
  await check('Wrong authorization rejection on replay is not counted as signature replay success', async () => {
    let calls = 0;
    const f = fixture({ fetch: (_url, init) => {
      calls += 1;
      return calls === 1 ? Response.json({ data: { accepted: true, ignored: true,
        eventType: 'TEST', eventId: JSON.parse(init.body).event.id } })
        : Response.json({ message: 'Unauthorized' }, { status: 401 });
    } });
    await f.probe.capture(f.packet()); f.advance(REPLAY_DELAY_MS);
    assert.equal((await f.probe.replay()).status, 502);
    assert.equal(f.probe.status().acceptance.identicalStalePacketRejected, false);
    assert.equal(f.probe.status().state, 'FAILED');
  });
  await check('Closing an in-flight capture prevents a delayed success from reviving the probe', async () => {
    let resolve;
    const f = fixture({ fetch: () => new Promise(done => { resolve = done; }) });
    const pending = f.probe.capture(f.packet());
    f.probe.close();
    resolve(Response.json({ data: { accepted: true, ignored: true, eventType: 'TEST', eventId: '11111111-1111-4111-8111-111111111111' } }));
    assert.equal((await pending).status, 502);
    assert.equal(f.probe.status().state, 'CLOSED');
    assert.equal(f.probe.status().acceptance.signedTestAccepted, false);
  });
  await check('Short secrets and unbounded lifetime cannot start a probe', async () => {
    for (const config of [{ authorization: 'short' }, { signingSecret: 'short' },
      { expiresAt: Date.parse('2026-10-20T10:00:00Z') }, { expiresAt: 0 }]) {
      assert.throws(() => fixture({ config }));
    }
  });
  await check('Loopback receiver is closed before configuration and rejects routes, methods and foreign hosts', async () => {
    const receiver = await startReceiver({ fetch() { throw new Error('External network forbidden'); } });
    try {
      assert.equal((await fetch(receiver.url, { method: 'POST', body: '{}' })).status, 503);
      assert.equal((await fetch(receiver.url)).status, 405);
      assert.equal((await fetch(`${receiver.url}?extra=1`, { method: 'POST' })).status, 404);
      const foreignHostStatus = await new Promise((resolve, reject) => {
        const request = require('node:http').request(receiver.url, { method: 'POST', headers: { Host: 'example.com' } }, response => {
          response.resume(); response.on('end', () => resolve(response.statusCode));
        });
        request.once('error', reject); request.end();
      });
      assert.equal(foreignHostStatus, 404);
    } finally { await receiver.close(); }
  });
  await check('HTTP receiver bounds request bytes and accepts no unsigned or purchase packet', async () => {
    let externalCalls = 0;
    const receiver = await startReceiver({ fetch() { externalCalls += 1; throw new Error('External network forbidden'); } });
    try {
      receiver.configure({ authorization, signingSecret, expiresAt: Date.now() + 19 * 60 * 1000 });
      assert.throws(() => receiver.configure({}));
      assert.equal((await fetch(receiver.url, { method: 'POST', body: 'a'.repeat(MAX_BODY_BYTES + 1) })).status, 413);
      assert.equal((await fetch(receiver.url, { method: 'POST', body: '{}' })).status, 401);
      const body = JSON.stringify({ event: { id: '11111111-1111-4111-8111-111111111111',
        type: 'INITIAL_PURCHASE', app_id: APP_ID, environment: 'SANDBOX' } });
      const t = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', signingSecret).update(`${t}.${body}`).digest('hex');
      assert.equal((await fetch(receiver.url, { method: 'POST', body, headers: {
        Authorization: authorization, 'Content-Type': 'application/json',
        'X-RevenueCat-Webhook-Signature': `t=${t},v1=${signature}`,
      } })).status, 400);
      assert.equal(externalCalls, 0);
    } finally { await receiver.close(); }
  });
  await check('HTTP TEST capture preserves raw bytes, reports no secrets and closes without automatic retry', async () => {
    const sent = [];
    const reports = [];
    const receiver = await startReceiver({
      fetch: async (url, init) => {
        sent.push({ url, body: Buffer.from(init.body), signature: init.headers['X-RevenueCat-Webhook-Signature'] });
        return Response.json({ data: { accepted: true, ignored: true, eventType: 'TEST', eventId: JSON.parse(init.body).event.id } });
      }, onReport: report => reports.push(report),
    });
    const body = JSON.stringify({ event: { id: '11111111-1111-4111-8111-111111111111',
      type: 'TEST', app_id: APP_ID, environment: 'SANDBOX' } }, null, 2);
    const t = Math.floor(Date.now() / 1000);
    const signature = `t=${t},v1=${createHmac('sha256', signingSecret).update(`${t}.${body}`).digest('hex')}`;
    try {
      receiver.configure({ authorization, signingSecret, expiresAt: Date.now() + 19 * 60 * 1000 });
      const response = await fetch(receiver.url, { method: 'POST', body, headers: {
        Authorization: authorization, 'Content-Type': 'application/json', 'X-RevenueCat-Webhook-Signature': signature,
      } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('access-control-allow-origin'), null);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].body.toString(), body);
      assert.equal(sent[0].signature, signature);
      assert.equal(sent[0].url, TARGET);
      for (const secret of [authorization, signingSecret, signature, body]) assert.ok(!JSON.stringify(reports).includes(secret));
    } finally { await receiver.close(); }
    assert.equal(receiver.status().state, 'CLOSED');
    await assert.rejects(() => fetch(receiver.url));
    assert.equal(sent.length, 1);
  });
  console.log(JSON.stringify({
    status: 'PASS', checks, sourcePath, sourceSha256,
    externalNetworkRequests: 0, loopbackHttpTests: 3, providerPacketCaptured: false,
    actualElapsedFiveMinuteTest: false, productSourcesChanged: false,
    limitation: 'Local preparation only, using a controlled clock and synthetic signatures. Not actual provider or staging replay acceptance.',
  }, null, 2));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
