const { createHost, observation } = require('./host.cjs');
const { evaluate, envelope } = require('./evaluate.cjs');

const MARKER = 'C05_HOSTED_CHAIN_SYNTHETIC_20261020';
const ORIGIN = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const INGEST = 'https://o4512229563105280.ingest.de.sentry.io/api/4512229587681360/envelope/';
const RPC = `${ORIGIN}/rest/v1/rpc/`;
const counts = () => ({ due: 0, failed: 0, staleProcessing: 0 });
const json = (status, value) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff' },
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function instant(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error('Invalid probe clock');
  return time;
}
async function limitedJson(response) {
  const reader = response.body?.getReader(), chunks = [];
  let bytes = 0;
  try {
    if (reader) for (;;) {
      const part = await reader.read(); if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 2048) throw new Error('Observation budget');
      chunks.push(Buffer.from(part.value));
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } finally {
    try { Promise.resolve(reader?.cancel()).catch(() => {}); } catch { /* No raw response retained. */ }
  }
}

// Temporary staging acceptance harness. It never writes a synthetic worker/heartbeat.
function createProbeHost({ env, send = fetch, clock = () => new Date().toISOString(),
  serviceKeySha256, dsn, notBefore, expiresAt }) {
  const start = instant(notBefore), end = instant(expiresAt);
  if (end <= start || end - start > 10 * 60_000) throw new Error('Bounded probe window required');
  const destination = new URL(dsn);
  if (destination.protocol !== 'https:' || destination.hostname !== 'o4512229563105280.ingest.de.sentry.io'
    || destination.pathname !== '/4512229587681360' || destination.port || destination.password
    || destination.search || destination.hash || !/^[a-f0-9]{32}$/.test(destination.username)) {
    throw new Error('Fixed public ingest destination required');
  }
  const open = () => { const time = instant(clock()); return time >= start && time < end; };
  let providerAttempted = false;
  const sendBounded = async (url, init) => {
    if (!open()) throw new Error('Probe window closed');
    if (url === `${RPC}service_observe_account_deletion`) {
      const result = await send(url, init);
      if (result.status !== 200) return result;
      const actual = observation(await limitedJson(result));
      if (evaluate(actual, clock()).code !== null || actual.scheduleExpected || !same(actual.queue, counts())) {
        throw new Error('Real operational state requires attention');
      }
      return json(200, { operation: actual.operation, observedAt: actual.observedAt,
        scheduleExpected: true, heartbeat: null, queue: counts() });
    }
    if (url === `${RPC}service_reserve_operation_alert`) {
      const input = JSON.parse(init.body);
      if (!same(input, { target_environment: 'staging', target_alert_code: 'heartbeat_missing',
        due_count: 0, failed_count: 0, stalled_count: 0 })) throw new Error('Unexpected probe reservation');
      return send(url, init);
    }
    if (url === `${RPC}service_resolve_operation_alert`) return send(url, init);
    if (url !== INGEST || providerAttempted) throw new Error('Unexpected probe destination or repeat');
    if (typeof init.body !== 'string' || Buffer.byteLength(init.body) > 4096) throw new Error('Envelope budget');
    const lines = init.body.split('\n');
    if (lines.length !== 4 || lines[3] !== '') throw new Error('Invalid envelope');
    const header = JSON.parse(lines[0]), item = JSON.parse(lines[1]), event = JSON.parse(lines[2]);
    if (!/^[a-f0-9]{32}$/.test(event.event_id || '')
      || !same(header, { event_id: event.event_id, dsn: destination.href, sent_at: event.timestamp })
      || !same(item, { type: 'event', length: Buffer.byteLength(lines[2]) })) throw new Error('Unexpected envelope');
    const expected = { ...envelope({ operation: 'account_deletion_worker', state: 'missing',
      code: 'heartbeat_missing', counts: counts() }, 'staging', event.timestamp), event_id: event.event_id };
    if (!same(event, expected) || instant(event.timestamp) < start || instant(event.timestamp) >= end) {
      throw new Error('Unexpected event fields');
    }
    const marked = { ...expected, message: `${MARKER}: synthetic fixture only; no real worker failure`,
      fingerprint: [...expected.fingerprint, MARKER], tags: { ...expected.tags, synthetic: 'true' } };
    const payload = JSON.stringify(marked);
    providerAttempted = true;
    return send(INGEST, { ...init, body: [lines[0],
      JSON.stringify({ type: 'event', length: Buffer.byteLength(payload) }), payload, ''].join('\n') });
  };
  const handler = createHost({ env, send: sendBounded, clock, serviceKeySha256, dsn, dispatchEnabled: true });
  return async request => {
    try {
      if (!open()) return json(410, { code: 'PROBE_CLOSED', synthetic: true, marker: MARKER });
    } catch { return json(410, { code: 'PROBE_CLOSED', synthetic: true, marker: MARKER }); }
    if (request.headers.get('x-c05-probe') !== MARKER) return json(409, { code: 'PROBE_HEADER_REQUIRED' });
    const result = await handler(request);
    if (result.status !== 200) return result;
    const body = await result.json();
    if (body.mode !== 'dispatch') return json(409, { code: 'PROBE_DISPATCH_ONLY' });
    return json(200, { ...body, synthetic: true, marker: MARKER, expiresAt });
  };
}

module.exports = { createProbeHost, MARKER, INGEST };
