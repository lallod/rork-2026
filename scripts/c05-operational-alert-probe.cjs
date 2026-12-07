// Explicit one-event C05 fixture, not an installed transport or scheduled job.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, envelope } = require('../supabase/candidates/c05-operational-alert/evaluate.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs/verification/c05-operational-alert-2026-10-20');
const HOST = 'o4512229563105280.ingest.de.sentry.io';
const PROJECT = '4512229587681360';
const MARKER = 'C05_OPERATIONS_SYNTHETIC_20261020';
const ENDPOINT = `https://${HOST}/api/${PROJECT}/envelope/`;

function destination(dsn) {
  const url = new URL(dsn);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.hostname, HOST);
  assert.equal(url.pathname, `/${PROJECT}`);
  assert.equal(url.port, '');
  assert.equal(url.password, '');
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  assert.match(url.username, /^[a-f0-9]{32}$/);
  return url.href;
}

function fixture(now, eventId) {
  assert.match(eventId, /^[a-f0-9]{32}$/);
  const result = evaluate({
    operation: 'account_deletion_worker',
    observedAt: now,
    scheduleExpected: true,
    queue: { due: 0, failed: 0, staleProcessing: 0 },
    heartbeat: null,
  }, now);
  assert.equal(result.code, 'heartbeat_missing');
  const event = envelope(result, 'staging', now);
  event.event_id = eventId;
  event.message = `${MARKER}: synthetic fixture only; no real worker failure`;
  event.fingerprint.push(MARKER);
  event.tags.synthetic = 'true';
  return event;
}

function wire(dsn, now, eventId) {
  const event = fixture(now, eventId);
  const payload = JSON.stringify(event);
  return {
    event,
    body: [
      JSON.stringify({ event_id: eventId, dsn: destination(dsn), sent_at: now }),
      JSON.stringify({ type: 'event', length: Buffer.byteLength(payload, 'utf8') }),
      payload, '',
    ].join('\n'),
  };
}

async function transmit(body, eventId, send) {
  try {
    const response = await send(ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      headers: { 'content-type': 'application/x-sentry-envelope' },
      body,
      signal: AbortSignal.timeout(15_000),
    });
    // Bound the receipt. Missing, malformed or mismatched success is uncertain.
    const reader = response.body?.getReader();
    let raw = '';
    let size = 0;
    if (reader) {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 2048) {
          await reader.cancel();
          return { status: 'uncertain', httpStatus: response.status, reason: 'receipt_too_large' };
        }
        raw += Buffer.from(chunk.value).toString('utf8');
      }
    }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { /* No raw provider text is retained. */ }
    if (response.status === 200 && parsed?.id === eventId) {
      return { status: 'provider_accepted', httpStatus: 200, matchingEventId: true };
    }
    if ([400, 401, 403, 404, 413, 429].includes(response.status)) {
      return { status: 'not_accepted', httpStatus: response.status };
    }
    return { status: 'uncertain', httpStatus: response.status, reason: 'unconfirmed_receipt' };
  } catch {
    // A timeout could happen after ingestion; never retry this fixture automatically.
    return { status: 'uncertain', reason: 'request_interrupted' };
  }
}

function writeExclusive(name, value) {
  fs.writeFileSync(path.join(DIR, name), `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' });
}

async function selfTest() {
  const now = '2026-10-20T12:00:00.000Z';
  const id = '1234567890abcdef1234567890abcdef';
  const dsn = `https://${'a'.repeat(32)}@${HOST}/${PROJECT}`;
  const { event, body } = wire(dsn, now, id);
  let checks = 0;
  const check = fn => { fn(); checks++; };
  check(() => assert.equal(event.level, 'warning'));
  check(() => assert.equal(event.environment, 'staging'));
  check(() => assert.equal(event.tags.scope, 'c05-operations'));
  check(() => assert.equal(event.tags.operation, 'account_deletion_worker'));
  check(() => assert.equal(event.tags.synthetic, 'true'));
  check(() => assert.equal(event.fingerprint.at(-1), MARKER));
  check(() => assert.ok(event.message.startsWith(MARKER)));
  check(() => assert.deepEqual(Object.keys(event).sort(),
    ['platform', 'logger', 'level', 'message', 'timestamp', 'environment',
      'fingerprint', 'tags', 'extra', 'event_id'].sort()));
  check(() => assert.deepEqual(event.extra, { due: 0, failed: 0, staleProcessing: 0 }));
  check(() => assert.equal(body.split('\n').length, 4));
  check(() => assert.equal(JSON.parse(body.split('\n')[1]).length,
    Buffer.byteLength(body.split('\n')[2], 'utf8')));
  for (const bad of [
    dsn.replace('https:', 'http:'), dsn.replace(HOST, 'example.com'),
    dsn.replace(PROJECT, '4512229567430736'), `${dsn}?next=elsewhere`,
    `${dsn}#fragment`, dsn.replace('@', ':private@'),
    dsn.replace(HOST, `${HOST}:8443`), dsn.replace('a'.repeat(32), 'invalid'),
  ]) check(() => assert.throws(() => destination(bad)));
  let calls = 0;
  const mock = (status, receipt) => async (url, options) => {
    calls++;
    assert.equal(url, ENDPOINT);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.deepEqual(Object.keys(options.headers), ['content-type']);
    return new Response(receipt, { status });
  };
  for (const [status, receipt, expected] of [
    [200, JSON.stringify({ id }), 'provider_accepted'],
    [200, JSON.stringify({ id: 'different' }), 'uncertain'],
    [200, 'not-json', 'uncertain'],
    [202, JSON.stringify({ id }), 'uncertain'],
    [429, '{}', 'not_accepted'],
    [403, '{}', 'not_accepted'],
    [503, '{}', 'uncertain'],
    [200, 'x'.repeat(2049), 'uncertain'],
  ]) {
    const before = calls;
    const result = await transmit(body, id, mock(status, receipt));
    check(() => assert.equal(result.status, expected));
    check(() => assert.equal(calls - before, 1));
  }
  let failedCalls = 0;
  check(() => assert.equal(typeof transmit, 'function'));
  const interrupted = await transmit(body, id, async () => { failedCalls++; throw new Error('private detail'); });
  check(() => assert.equal(interrupted.status, 'uncertain'));
  check(() => assert.equal(failedCalls, 1));
  check(() => assert.ok(!JSON.stringify(interrupted).includes('private detail')));
  writeExclusive('probe-local-checks.json', {
    taskId: 'C05', status: 'PASS', checks, networkRequests: 0,
    scriptSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
    limits: 'Mock transport only. No provider send, backend install or live durable-state acceptance.',
  });
  console.log(JSON.stringify({ status: 'PASS', checks, networkRequests: 0 }));
}

async function main() {
  if (process.argv[2] === '--self-test') return selfTest();
  assert.equal(process.argv[2], '--send-approved-once', 'Explicit one-event mode required');
  const test = JSON.parse(fs.readFileSync(path.join(DIR, 'probe-local-checks.json'), 'utf8'));
  assert.equal(test.status, 'PASS');
  assert.equal(test.scriptSha256, crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'));
  const dsn = destination(process.env.C05_ADMIN_PUBLIC_DSN || '');
  const now = new Date().toISOString();
  const eventId = crypto.randomUUID().replaceAll('-', '');
  const { event, body } = wire(dsn, now, eventId);
  assert.ok(!fs.existsSync(path.join(DIR, 'probe-result.json')), 'Prior probe result exists');
  // Atomic local reservation before the only outbound call; any prior attempt stops a rerun.
  writeExclusive('probe-attempt.json', {
    taskId: 'C05', at: now, status: 'reserved_no_retry', eventId,
    projectId: PROJECT, ingestHost: HOST, marker: MARKER, ruleId: '1395253',
    event, payloadSha256: crypto.createHash('sha256').update(JSON.stringify(event)).digest('hex'),
    syntheticOnly: true, databaseReads: 0, databaseWrites: 0, productionChanged: false,
  });
  const result = await transmit(body, eventId, fetch);
  writeExclusive('probe-result.json', {
    taskId: 'C05', at: new Date().toISOString(), eventId, result,
    networkAttempts: 1, automaticRetries: 0, emailReceiptConfirmed: false,
    limits: 'One local synthetic ingestion probe only; no installed worker transport or schedule.',
  });
  console.log(JSON.stringify({ eventId, ...result, networkAttempts: 1, emailReceiptConfirmed: false }));
}

if (require.main === module) main().catch(error => {
  console.error(`C05 probe stopped: ${error.code === 'EEXIST' ? 'evidence already exists; no repeat' : error.name}`);
  process.exitCode = 1;
});
