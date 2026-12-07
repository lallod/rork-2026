function resolveProbeTarget(value, projectRef) {
  if (!/^[a-z0-9]{20}$/u.test(projectRef || '')) throw new Error('A valid target project is required');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== `${projectRef}.supabase.co`
    || url.port || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Service probe URL must match the configured HTTPS Supabase target');
  }
  return url.origin;
}

function anonymousHeaders(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/u.test(key)) return { apikey: key };
  try {
    const parts = key.split('.');
    if (parts.length !== 3 || JSON.parse(Buffer.from(parts[1], 'base64url').toString()).role !== 'anon') throw new Error();
    return { apikey: key, authorization: `Bearer ${key}` };
  } catch {
    throw new Error('Service probes require a public anon/publishable key, never a service-role or user token');
  }
}

function assessProbe(kind, status, body) {
  let data;
  try { data = JSON.parse(body); } catch { data = undefined; }
  const code = typeof data?.code === 'string' ? data.code : '';
  const errorText = typeof data?.message === 'string' ? data.message.toLowerCase() : '';
  const restricted = status === 402 || (status >= 400 && (
    code === 'exceed_storage_size_quota' || errorText.includes('service for this project is restricted')
  ));
  let outcome = 'unexpected-response';
  if (restricted) outcome = 'provider-restricted';
  else if (status === 0) outcome = 'unreachable';
  else if (status === 429) outcome = 'rate-limited';
  else if (kind === 'storage' && ([401, 403].includes(status)
    || (status === 400 && data?.statusCode === '403'
      && data?.error === 'Unauthorized' && code === 'AccessDenied'))) outcome = 'anonymous-access-denied';
  else if (status === 200) {
    if (kind === 'auth' && data && typeof data === 'object' && !Array.isArray(data)
      && data.external && typeof data.external === 'object' && !Array.isArray(data.external)) outcome = 'expected-response';
    if (kind === 'storage' && Array.isArray(data)) outcome = data.length === 0 ? 'expected-response' : 'unexpected-anonymous-listing';
    if (kind === 'invite' && data === false) outcome = 'expected-response';
  }
  return { kind, status, outcome, ok: ['expected-response', 'anonymous-access-denied'].includes(outcome), restricted };
}

module.exports = { resolveProbeTarget, anonymousHeaders, assessProbe };
