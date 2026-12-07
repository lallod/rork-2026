export const STAGING_REF = 'jajzwkfwuoxkvisvznet';
export const PROBE_SLUG = 'b01-source-host-probe';
const origin = `https://${STAGING_REF}.supabase.co`;
const paths = new Set([`/${PROBE_SLUG}`, `/functions/v1/${PROBE_SLUG}`]);
const response = (status, body) => Response.json(body, { status, headers: {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
} });

function isStagingServiceKey(key) {
  if (typeof key !== 'string' || key.length < 80 || key.length > 4096) return false;
  const parts = key.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) return false;
  try {
    const claims = JSON.parse(atob(parts[1].replaceAll('-', '+').replaceAll('_', '/')));
    return claims.role === 'service_role' && claims.ref === STAGING_REF;
  } catch { return false; }
}

async function matchesVerifier(actual, expected) {
  if (typeof actual !== 'string' || actual.length > 4096) return false;
  const left = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(actual)));
  const right = Uint8Array.from(expected.match(/../g), byte => Number.parseInt(byte, 16));
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

export function createSourceProbe({ config, env, loadSource, runtime, memoryUsage,
  now = Date.now, clock = () => performance.now(), instance = crypto.randomUUID() }) {
  const start = Date.parse(config.notBefore), end = Date.parse(config.expiresAt);
  const configured = config.projectRef === STAGING_REF && config.slug === PROBE_SLUG
    && /^[a-f0-9]{64}$/.test(config.sourceSha256) && /^[a-f0-9]{64}$/.test(config.serviceKeySha256)
    && Number.isFinite(start) && Number.isFinite(end)
    && end > start && end - start <= 86400000
    && JSON.stringify(Object.keys(config.cases || {})) === '["en","nb","ckb"]'
    && Object.values(config.cases).every(text => typeof text === 'string' && text.length <= 1000);
  let invocations = 0, busy = false, failed = false, source;
  const inWindow = () => Number.isFinite(now()) && now() >= start && now() < end;
  const document = text => ({ id: '00000000-0000-4000-8000-000000000001', kind: 'post',
    field: 'body', text, fields: { body: text } });
  const sampleMemory = () => {
    try {
      const value = memoryUsage(), result = {};
      for (const key of ['rss', 'heapTotal', 'heapUsed', 'external']) {
        if (Number.isFinite(value[key]) && value[key] >= 0) result[key] = value[key];
      }
      return result;
    } catch { return null; }
  };

  return async request => {
    if (!configured || env('SUPABASE_URL') !== origin)
      return response(503, { code: 'PROBE_UNAVAILABLE' });
    const authorization = request.headers.get('authorization');
    const key = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
    // Bind only this disposable probe to the verified existing caller key, not a runtime-injected alias.
    if (!isStagingServiceKey(key) || !await matchesVerifier(key, config.serviceKeySha256))
      return response(401, { code: 'UNAUTHORIZED' });
    if (!inWindow()) return response(410, { code: 'PROBE_EXPIRED' });
    const url = new URL(request.url);
    if (!paths.has(url.pathname) || url.search || url.hash)
      return response(400, { code: 'FIXED_PROBE_ONLY' });
    if (request.method !== 'GET') return response(405, { code: 'GET_ONLY' });
    if (request.headers.has('origin') || request.body !== null
      || !['', '0'].includes(request.headers.get('content-length') || '')
      || request.headers.has('transfer-encoding')) return response(400, { code: 'NO_INPUT_ALLOWED' });
    if (request.signal.aborted) return response(408, { code: 'REQUEST_ABORTED' });
    if (busy || invocations >= 2 || failed) return response(429, { code: 'PROBE_CLOSED' });

    // This is an isolate-local limit, not a global quota or a CPU preemption mechanism.
    busy = true;
    const invocation = ++invocations, before = sampleMemory(), began = clock();
    try {
      source ??= await loadSource();
      if (request.signal.aborted || !inWindow()) throw new Error('PROBE_ENDED');
      const initializationStart = clock();
      if (!await source.initialize()) throw new Error('INITIALIZATION_FAILED');
      const initializationMs = clock() - initializationStart;
      const predictions = [];
      for (const [expected, text] of Object.entries(config.cases)) {
        if (request.signal.aborted || !inWindow()) throw new Error('PROBE_ENDED');
        const beganPrediction = clock(), result = source.resolve(document(text));
        if (result?.source !== expected) throw new Error('UNEXPECTED_LANGUAGE');
        predictions.push({ expected, actual: result.source, ms: clock() - beganPrediction });
      }
      if (request.signal.aborted || !inWindow() || clock() - began > 2000)
        throw new Error('PROBE_ENDED');
      return response(200, { ok: true, taskId: 'B01', instance, invocation,
        sourceSha256: config.sourceSha256, initializationMs, totalMs: clock() - began,
        predictions, memoryBefore: before, memoryAfter: sampleMemory(), runtime: runtime(),
        memberContentAccepted: false, providerCalls: 0, databaseCalls: 0 });
    } catch {
      failed = true;
      try { source?.dispose(); } catch { /* Do not expose runtime internals. */ }
      return response(503, { code: 'SOURCE_PROBE_FAILED' });
    } finally { busy = false; }
  };
}
