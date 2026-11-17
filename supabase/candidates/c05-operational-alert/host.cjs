const { evaluate } = require('./evaluate.cjs');
const { createDispatcher } = require('./dispatch.cjs');

const REF = 'jajzwkfwuoxkvisvznet';
const ORIGIN = `https://${REF}.supabase.co`;
const encoder = new TextEncoder();
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: {
  'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
} });
const digest = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
async function matchesKey(key, verifier) {
  const a = await digest(key), b = Uint8Array.from(verifier.match(/../g), value => parseInt(value, 16));
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}
function serviceKey(key) {
  if (typeof key !== 'string' || key.length < 80 || key.length > 4096) return false;
  const parts = key.split('.');
  if (parts.length !== 3 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return false;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return claims.role === 'service_role' && claims.ref === REF
      && Number.isFinite(claims.exp) && claims.exp * 1000 > Date.now();
  } catch { return false; }
}

function iso(value) {
  if (value === null) return null;
  // Only PostgreSQL UTC timestamps are accepted, never locale-dependent date parsing.
  const match = typeof value === 'string'
    && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
  if (!match) throw new Error('Invalid observation');
  const normalized = `${match[1]}.${(match[2] || '').padEnd(3, '0').slice(0, 3)}Z`;
  if (new Date(normalized).toISOString() !== normalized) throw new Error('Invalid observation');
  return normalized;
}

function observation(value) {
  if (!exact(value, ['operation', 'observedAt', 'scheduleExpected', 'heartbeat', 'queue'])
    || value.operation !== 'account_deletion_worker' || typeof value.scheduleExpected !== 'boolean'
    || !exact(value.queue, ['due', 'failed', 'staleProcessing'])
    || !Object.values(value.queue).every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1000000)
    || (value.heartbeat !== null && !exact(value.heartbeat, ['lastStartedAt', 'lastSucceededAt', 'lastFailedAt']))) {
    throw new Error('Invalid observation');
  }
  return { operation: value.operation, observedAt: iso(value.observedAt), scheduleExpected: value.scheduleExpected,
    heartbeat: value.heartbeat === null ? null : {
      lastStartedAt: iso(value.heartbeat.lastStartedAt), lastSucceededAt: iso(value.heartbeat.lastSucceededAt),
      lastFailedAt: iso(value.heartbeat.lastFailedAt),
    }, queue: { ...value.queue } };
}

async function jsonLimited(stream, limit, signal) {
  const reader = stream?.getReader(); let text = '', size = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const cancel = () => { try { Promise.resolve(reader?.cancel()).catch(() => {}); } catch { /* No raw body logging. */ } };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) throw new Error('Aborted');
    if (reader) for (;;) {
      const part = await reader.read(); if (part.done) break;
      size += part.value.byteLength;
      if (size > limit) throw new Error('Body limit');
      text += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { signal?.removeEventListener('abort', cancel); cancel(); }
}

function createHost({ env, send = fetch, clock = () => new Date().toISOString(), dispatchEnabled = false,
  serviceKeySha256, dsn = null, rpcTimeoutMs = 5000, bodyTimeoutMs = 2000 }) {
  if (typeof dispatchEnabled !== 'boolean' || typeof env !== 'function' || typeof send !== 'function'
    || typeof clock !== 'function' || !Number.isInteger(rpcTimeoutMs) || rpcTimeoutMs < 1 || rpcTimeoutMs > 5000
    || !Number.isInteger(bodyTimeoutMs) || bodyTimeoutMs < 1 || bodyTimeoutMs > 2000) {
    throw new Error('Invalid host configuration');
  }
  async function deadline(task, timeout, controller) {
    let timer;
    try {
      return await Promise.race([Promise.resolve().then(task), new Promise((_, reject) => {
        timer = setTimeout(() => { controller?.abort(); reject(new Error('Deadline')); }, timeout);
      })]);
    } finally { clearTimeout(timer); }
  }
  return async request => {
    const url = new URL(request.url);
    if (request.method !== 'POST') return response(405, { code: 'POST_ONLY' });
    if (url.search || url.pathname !== '/c05-operation-alert' && url.pathname !== '/functions/v1/c05-operation-alert') {
      return response(400, { code: 'FIXED_ENDPOINT_ONLY' });
    }
    if (env('SUPABASE_URL') !== ORIGIN || !/^[a-f0-9]{64}$/.test(serviceKeySha256 || '')) {
      return response(503, { code: 'CONFIGURATION_UNAVAILABLE' });
    }
    const supplied = request.headers.get('authorization') || '';
    const key = supplied.slice(7);
    // The existing caller key is catalog-bound at packaging; never trust a runtime credential alias.
    if (supplied.length > 4103 || !supplied.startsWith('Bearer ')
      || !serviceKey(key) || !(await matchesKey(key, serviceKeySha256))) return response(401, { code: 'UNAUTHORIZED' });
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
      || request.headers.has('content-encoding')) return response(415, { code: 'JSON_ONLY' });
    const length = request.headers.get('content-length');
    if (length !== null && (!/^\d+$/.test(length) || Number(length) > 128)) return response(413, { code: 'BODY_TOO_LARGE' });
    let input;
    const bodyController = new AbortController();
    try { input = await deadline(() => jsonLimited(request.body, 128, bodyController.signal), bodyTimeoutMs, bodyController); }
    catch { return response(400, { code: 'INVALID_REQUEST' }); }
    finally { bodyController.abort(); }
    if (!exact(input, ['mode']) || !['observe', 'dispatch'].includes(input.mode)) return response(400, { code: 'INVALID_REQUEST' });
    if (input.mode === 'dispatch' && !dispatchEnabled) return response(409, { code: 'DISPATCH_DISABLED' });

    const rpc = async (name, args) => {
      const controller = new AbortController();
      try {
        return await deadline(async () => {
          const result = await send(`${ORIGIN}/rest/v1/rpc/${name}`, {
            method: 'POST', redirect: 'error', credentials: 'omit', signal: controller.signal,
            headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify(args),
          });
          if (result.status !== 200) {
            try { Promise.resolve(result.body?.cancel()).catch(() => {}); } catch { /* Fixed error only. */ }
            throw new Error('RPC failed');
          }
          return await jsonLimited(result.body, 2048, controller.signal);
        }, rpcTimeoutMs, controller);
      } finally { controller.abort(); }
    };
    let seen, result;
    try {
      seen = observation(await rpc('service_observe_account_deletion', {}));
      result = evaluate(seen, clock());
      if (result.code === 'observation_invalid') throw new Error('Invalid observation');
    } catch {
      // Unavailable observation cannot authorize a provider send in this host.
      return response(503, { code: 'OBSERVATION_UNAVAILABLE' });
    }
    if (input.mode === 'observe') return response(200, {
      taskId: 'C05', mode: 'observe', observation: seen, evaluation: result, providerAttempts: 0,
      dispatchEnabled, scheduledByThisEndpoint: false,
    });
    try {
      const dispatch = createDispatcher({ projectRef: REF, environment: 'staging', dsn, send, clock,
        ledgerTimeoutMs: rpcTimeoutMs, ledger: {
          reserve: ({ environment, code, counts }) => rpc('service_reserve_operation_alert', {
            target_environment: environment, target_alert_code: code, due_count: counts?.due ?? null,
            failed_count: counts?.failed ?? null, stalled_count: counts?.staleProcessing ?? null,
          }),
          resolve: ({ environment, code, eventId, outcome }) => rpc('service_resolve_operation_alert', {
            target_environment: environment, target_alert_code: code, target_event_id: eventId, outcome,
          }),
        } });
      const delivery = await dispatch(seen);
      return response(200, { taskId: 'C05', mode: 'dispatch', delivery, scheduledByThisEndpoint: false });
    } catch { return response(503, { code: 'DELIVERY_UNAVAILABLE' }); }
  };
}

module.exports = { createHost, observation };
