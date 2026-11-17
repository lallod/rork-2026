const assert = require('node:assert/strict');
const { createHash, createHmac, webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const sourcePath = 'supabase/functions/payment-webhook/index.ts';
const now = Date.parse('2026-10-18T15:00:00Z');
const authorization = 'synthetic-only-authorization-not-a-live-credential';
const signingSecret = 'synthetic-only-signing-secret-not-a-live-credential';
const userId = '11111111-1111-4111-8111-111111111111';
const checks = [];

class FixtureDate extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
}

function event(overrides = {}) {
  return {
    id: 'fixture-event-1', type: 'INITIAL_PURCHASE', app_id: 'fixture-ios',
    app_user_id: userId, original_app_user_id: userId, aliases: [userId],
    store: 'APP_STORE', product_id: 'fixture-premium-monthly',
    transaction_id: 'fixture-transaction-1', original_transaction_id: 'fixture-original-1',
    environment: 'SANDBOX', event_timestamp_ms: now - 1000,
    purchased_at_ms: now - 2000, expiration_at_ms: now + 86_400_000,
    price_in_purchased_currency: 9.99, currency: 'USD', entitlement_ids: ['premium'],
    ...overrides,
  };
}

function fixture(options = {}) {
  let handler;
  const calls = [];
  const logs = [];
  const env = {
    REVENUECAT_WEBHOOK_AUTHORIZATION: authorization,
    REVENUECAT_WEBHOOK_SIGNING_SECRET: signingSecret,
    REVENUECAT_ALLOWED_APP_IDS: 'fixture-ios,fixture-android',
    REVENUECAT_ALLOWED_ENVIRONMENTS: 'SANDBOX',
    ...options.env,
  };
  loadSource(sourcePath, {
    imports: {
      '../_shared/cors.ts': {
        jsonResponse: (body, init) => Response.json(body, init),
        optionsResponse: () => new Response(null, { status: 204 }),
      },
      '../_shared/supabase.ts': {
        createServiceClient() {
          return { async rpc(name, args) {
            calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
            if (options.rpc) return options.rpc(name, args);
            return options.rpcResult ?? { data: { paymentId: 'fixture-payment' }, error: null };
          } };
        },
      },
    },
    globals: {
      Deno: { env: { get: name => env[name] }, serve: callback => { handler = callback; } },
      Date: FixtureDate, crypto: webcrypto, TextEncoder,
      console: { error: (...args) => logs.push(args) },
    },
  });
  assert.equal(typeof handler, 'function');
  return {
    calls, logs,
    async send(options = {}) {
      const rawBody = options.rawBody ?? JSON.stringify({ api_version: '1.0', event: event(options.event) });
      const timestamp = options.timestamp ?? Math.floor(now / 1000);
      const digest = createHmac('sha256', options.secret ?? signingSecret)
        .update(`${timestamp}.${options.signedBody ?? rawBody}`).digest('hex');
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (options.authorization !== null) headers.set('Authorization', options.authorization ?? authorization);
      if (options.signature !== null) {
        headers.set('X-RevenueCat-Webhook-Signature', options.signature ?? `t=${timestamp},v1=${digest}`);
      }
      const method = options.method ?? 'POST';
      const response = await handler(new Request('https://payments.invalid/fixture', {
        method, headers, ...(method === 'POST' ? { body: rawBody } : {}),
      }));
      assert.ok(response instanceof Response);
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
  };
}

async function check(name, run) {
  try { await run(); checks.push({ name, status: 'PASS' }); }
  catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); }
}

async function rejected(options, expectedStatus = 400, fixtureOptions) {
  const f = fixture(fixtureOptions);
  const result = await f.send(options);
  assert.equal(result.status, expectedStatus);
  assert.equal(f.calls.length, 0, 'Rejected requests must not enter the service RPC');
  return result;
}

async function main() {
  await check('GET and OPTIONS never enter the billing ledger', async () => {
    await rejected({ method: 'GET' }, 405);
    await rejected({ method: 'OPTIONS' }, 204);
  });
  await check('All four security settings are required', async () => {
    for (const name of ['REVENUECAT_WEBHOOK_AUTHORIZATION', 'REVENUECAT_WEBHOOK_SIGNING_SECRET',
      'REVENUECAT_ALLOWED_APP_IDS', 'REVENUECAT_ALLOWED_ENVIRONMENTS']) {
      await rejected({}, 503, { env: { [name]: '' } });
    }
    for (const name of ['REVENUECAT_WEBHOOK_AUTHORIZATION', 'REVENUECAT_WEBHOOK_SIGNING_SECRET']) {
      await rejected({}, 503, { env: { [name]: 'short' } });
    }
  });
  await check('Unknown configured environments cannot become production transactions', async () => {
    await rejected({ event: { environment: 'SANDBOXX' } }, 503,
      { env: { REVENUECAT_ALLOWED_ENVIRONMENTS: 'SANDBOXX' } });
  });
  await check('Missing and incorrect authorization are rejected', async () => {
    await rejected({ authorization: null }, 401);
    await rejected({ authorization: 'wrong' }, 401);
  });
  await check('Missing, malformed and wrong-secret signatures are rejected', async () => {
    await rejected({ signature: null }, 401);
    await rejected({ signature: 'not-a-signature' }, 401);
    await rejected({ secret: 'different-synthetic-key' }, 401);
  });
  await check('Tampered raw JSON is rejected before parsing or persistence', async () => {
    await rejected({ signedBody: '{}' }, 401);
    await rejected({ rawBody: '{', signature: 'invalid' }, 401);
  });
  await check('Old and future signatures outside five minutes are rejected', async () => {
    for (const delta of [-301, 301]) await rejected({ timestamp: Math.floor(now / 1000) + delta }, 401);
  });
  await check('A newly signed retry may carry an older event timestamp', async () => {
    const f = fixture();
    const oldEvent = now - 80 * 60 * 1000;
    assert.equal((await f.send({ event: { event_timestamp_ms: oldEvent } })).status, 200);
    assert.equal(f.calls[0].args.provider_event_timestamp_ms, oldEvent);
  });
  await check('Invalid JSON and missing/non-object events are rejected', async () => {
    for (const rawBody of ['{', 'null', '{}', '{"event":null}', '{"event":[]}', '{"event":"x"}']) {
      await rejected({ rawBody });
    }
  });
  await check('A missing event type is not treated as a future supported event', async () => {
    await rejected({ event: { type: undefined } });
  });
  await check('TEST, PRODUCT_CHANGE and future types cannot unlock membership', async () => {
    for (const type of ['TEST', 'PRODUCT_CHANGE', 'FUTURE_EVENT']) {
      const f = fixture();
      const r = await f.send({ rawBody: JSON.stringify({ event: { id: 'fixture-event', type } }) });
      assert.equal(r.status, 200);
      assert.equal(r.body.data.ignored, true);
      assert.equal(f.calls.length, 0);
    }
  });
  await check('App, store and environment boundaries remain enforced', async () => {
    await rejected({ event: { app_id: 'unlisted-app' } }, 403);
    await rejected({ event: { environment: 'PRODUCTION' } }, 403);
    await rejected({ event: { store: 'TEST_STORE' } });
  });
  await check('Stable event, transaction and member identifiers are required', async () => {
    for (const field of ['id', 'product_id', 'transaction_id', 'original_transaction_id']) {
      await rejected({ event: { [field]: '' } });
    }
    await rejected({ event: { app_user_id: 'anonymous', original_app_user_id: 'anonymous', aliases: [] } });
  });
  await check('Nonpositive or noninteger event timestamps never reach SQL', async () => {
    for (const event_timestamp_ms of [0, -1, 1.5, '123', 1e30]) {
      await rejected({ event: { event_timestamp_ms } });
    }
  });
  await check('Invalid or missing purchase dates cannot throw or silently become now', async () => {
    for (const purchased_at_ms of [1e100, -1, '123', null, undefined, 1.5]) {
      await rejected({ event: { purchased_at_ms } });
    }
  });
  await check('Malformed expiration values cannot become an unlimited entitlement', async () => {
    for (const expiration_at_ms of [1e100, -1, '123', undefined, 1.5]) {
      await rejected({ event: { expiration_at_ms } });
    }
  });
  await check('Provider-supported null expiry for a non-renewing purchase is preserved', async () => {
    const f = fixture();
    assert.equal((await f.send({ event: { type: 'NON_RENEWING_PURCHASE', expiration_at_ms: null } })).status, 200);
    assert.equal(f.calls[0].args.transaction_expires_at, null);
    assert.equal(f.calls[0].args.transaction_auto_renews, false);
  });
  await check('Apple renewal may be charged before the next period starts', async () => {
    const f = fixture();
    const purchased_at_ms = now + 12 * 60 * 60 * 1000;
    assert.equal((await f.send({ event: { type: 'RENEWAL', purchased_at_ms } })).status, 200);
    assert.equal(f.calls[0].args.transaction_purchased_at, new Date(purchased_at_ms).toISOString());
  });
  await check('Negative provider refund amounts retain their nonzero magnitude', async () => {
    const f = fixture();
    assert.equal((await f.send({ event: {
      type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT', price_in_purchased_currency: -9.99,
    } })).status, 200);
    assert.equal(f.calls[0].args.transaction_status, 'refunded');
    assert.equal(f.calls[0].args.transaction_amount_cents, 999);
  });
  await check('Malformed and overflowing prices are rejected instead of coerced', async () => {
    for (const price_in_purchased_currency of ['9.99', 1e100, -9.99]) {
      await rejected({ event: { price_in_purchased_currency } });
    }
    await rejected({ rawBody: JSON.stringify({ event: event() }).replace('9.99', '1e400') });
  });
  await check('Unknown price remains unknown and a free trial remains zero', async () => {
    for (const price of [null, undefined, 0]) {
      const f = fixture();
      assert.equal((await f.send({ event: { price_in_purchased_currency: price } })).status, 200);
      assert.equal(f.calls[0].args.transaction_amount_cents, price == null ? null : 0);
    }
  });
  await check('Apple and Google purchases enter only the ordered server RPC', async () => {
    for (const [store, app_id, provider] of [['APP_STORE', 'fixture-ios', 'apple'], ['PLAY_STORE', 'fixture-android', 'google']]) {
      const f = fixture();
      assert.equal((await f.send({ event: { store, app_id } })).status, 200);
      assert.equal(f.calls.length, 1);
      assert.equal(f.calls[0].name, 'service_record_revenuecat_transaction');
      assert.equal(f.calls[0].args.target_user_id, userId);
      assert.equal(f.calls[0].args.store_provider, provider);
      assert.equal(f.calls[0].args.transaction_environment, 'sandbox');
      assert.equal(f.calls[0].args.transaction_amount_cents, 999);
    }
  });
  await check('Lifecycle status mapping preserves cancellation, pause and expiration', async () => {
    for (const [type, status, autoRenews] of [
      ['RENEWAL', 'succeeded', true], ['BILLING_ISSUE', 'billing_retry', true],
      ['CANCELLATION', 'cancelled', false], ['SUBSCRIPTION_PAUSED', 'cancelled', false],
      ['EXPIRATION', 'expired', false], ['REFUND_REVERSED', 'succeeded', true],
    ]) {
      const f = fixture();
      assert.equal((await f.send({ event: { type } })).status, 200);
      assert.equal(f.calls[0].args.transaction_status, status);
      assert.equal(f.calls[0].args.transaction_auto_renews, autoRenews);
    }
  });
  await check('Duplicate and stale RPC receipts are returned without client-side replay logic', async () => {
    for (const data of [{ duplicate: true }, { ignored: true, reason: 'stale_event' }]) {
      const f = fixture({ rpcResult: { data, error: null } });
      const r = await f.send();
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.data.result, data);
      assert.equal(f.calls.length, 1);
    }
  });
  await check('Database rejection cannot return a successful purchase acknowledgment', async () => {
    const f = fixture({ rpcResult: { data: null, error: { code: '22023', message: 'fixture rejection' } } });
    const r = await f.send();
    assert.equal(r.status, 500);
    assert.equal(JSON.stringify(r.body).includes('fixture rejection'), false);
  });

  const report = {
    taskId: 'H07', checkedAt: new Date().toISOString(),
    sourcePath, sourceSha256: createHash('sha256').update(fs.readFileSync(path.resolve(__dirname, '..', sourcePath))).digest('hex'),
    status: checks.every(c => c.status === 'PASS') ? 'LOCAL_HANDLER_PASS' : 'REPRODUCED_HANDLER_FINDINGS',
    passed: checks.filter(c => c.status === 'PASS').length, total: checks.length, checks,
    limits: ['Actual TypeScript handler with real HMAC and Request/Response; imports and RPC are isolated fixtures.',
      'No network, provider account, database writes, deployed functions, live credentials or charges.',
      'Not proof of SQL concurrency, RevenueCat delivery, store purchase/restore or physical-device acceptance.'],
  };
  console.log(JSON.stringify(report, null, 2));
  if (report.passed !== report.total) process.exitCode = 1;
}

module.exports = { fixture };

if (require.main === module) {
  main().catch(error => { console.error(error); process.exitCode = 1; });
}
