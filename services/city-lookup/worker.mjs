// One named Durable Object serializes ALL provider calls, including across isolates.
const STAGING_AUTH = 'https://jajzwkfwuoxkvisvznet.supabase.co';
const DAY = 86_400_000;
const answer = (body, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
const fail = (code, status = 503) => answer({ error: code }, status);
const clean = value => typeof value === 'string' ? value.normalize('NFC').trim() : '';
const placeName = value => value.length >= 2 && value.length <= 80 && /^[\p{L}\p{M} .'\u2019\u2010-\u2015-]+$/u.test(value);
const coordinates = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon)
  && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

export function parseLookup(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  if (Object.keys(body).sort().join(',') === 'city,country') {
    const city = clean(body.city), country = clean(body.country);
    return placeName(city) && placeName(country) ? { city, country } : null;
  }
  if (Object.keys(body).sort().join(',') === 'latitude,longitude'
    && coordinates(body.latitude, body.longitude)) {
    // Only city-level coordinates leave the app; no exact GPS position is cached.
    return { latitude: Number(body.latitude.toFixed(2)), longitude: Number(body.longitude.toFixed(2)) };
  }
  return null;
}

export function normalizePlace(row) {
  const address = row?.address;
  // Some city boundaries (for example Oslo) are county-ranked but linked to a city.
  const linkedSettlement = row?.category === 'boundary' && row?.type === 'administrative'
    && ['city', 'town', 'village'].includes(row?.extratags?.linked_place)
    && clean(address?.[row?.addresstype]) === clean(row?.name) ? clean(row?.name) : '';
  const city = clean(address?.city || address?.town || address?.village || address?.municipality || linkedSettlement);
  const country = clean(address?.country);
  const latitude = typeof row?.lat === 'string' && row.lat.trim() ? Number(row.lat) : NaN;
  const longitude = typeof row?.lon === 'string' && row.lon.trim() ? Number(row.lon) : NaN;
  if (!placeName(city) || !placeName(country) || !coordinates(latitude, longitude)) return null;
  return { city, country, latitude, longitude };
}

async function readBody(request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 512) { await reader.cancel(); return null; }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return parseLookup(JSON.parse(new TextDecoder().decode(bytes)));
  } catch { return null; }
}

async function fingerprint(value) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').filter(Boolean);
    if (origin && !allowed.includes(origin)) return fail('forbidden', 403);
    const cors = response => {
      if (!origin) return response;
      const result = new Response(response.body, response);
      result.headers.set('Access-Control-Allow-Origin', origin);
      result.headers.set('Vary', 'Origin');
      result.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      result.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      return result;
    };
    if (new URL(request.url).pathname !== '/v1/city') return cors(fail('not_found', 404));
    if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }));
    if (request.method !== 'POST') return cors(fail('method_not_allowed', 405));
    if (env.ENABLED !== 'true' || env.SUPABASE_URL !== STAGING_AUTH || !env.SUPABASE_ANON_KEY) {
      return cors(fail('unavailable'));
    }
    const authorization = request.headers.get('authorization') || '';
    if (!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(authorization)) return cors(fail('unauthorized', 401));
    const lookup = await readBody(request);
    if (!lookup) return cors(fail('invalid_request', 400));
    try {
      const auth = await fetch(`${STAGING_AUTH}/auth/v1/user`, {
        headers: { Authorization: authorization, apikey: env.SUPABASE_ANON_KEY },
        signal: AbortSignal.timeout(5_000), redirect: 'manual',
      });
      if (auth.status === 401 || auth.status === 403) return cors(fail('unauthorized', 401));
      // Manual mode works across Workers runtimes; non-2xx responses are never followed.
      if (!auth.ok) return cors(fail('unavailable'));
      const user = await auth.json();
      if (typeof user.id !== 'string' || !user.email_confirmed_at) return cors(fail('unauthorized', 401));
      // The provider never sees tokens or user identifiers. Daily hashes are only rate counters.
      const actor = await fingerprint(`${Math.floor(Date.now() / DAY)}:${user.id}`);
      const queue = env.CITY_QUEUE.get(env.CITY_QUEUE.idFromName('all-city-lookups'));
      return cors(await queue.fetch(new Request('https://city.internal/lookup', {
        method: 'POST', body: JSON.stringify({ lookup, actor }),
      })));
    } catch { return cors(fail('unavailable')); }
  },
};

export class CityQueue {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.tail = Promise.resolve();
    this.pending = 0;
  }

  async fetch(request) {
    if (this.pending >= 4) return fail('busy', 429);
    const queuedAt = Date.now();
    this.pending += 1;
    const operation = this.tail.then(async () => {
      if (Date.now() - queuedAt > 4_000) return fail('busy', 429);
      const { lookup, actor } = await request.json();
      if (!parseLookup(lookup) || !/^[a-f0-9]{64}$/.test(actor)) return fail('invalid_request', 400);
      return this.lookup(lookup, actor);
    });
    this.tail = operation.catch(() => undefined);
    try { return await operation; }
    catch { return fail('unavailable'); }
    finally { this.pending -= 1; }
  }

  async lookup(lookup, actor) {
    const now = Date.now();
    const day = Math.floor(now / DAY);
    const stored = await this.state.storage.get('quota');
    const quota = stored?.day === day ? stored : { day, total: 0, actors: {} };
    if (quota.total >= 500 || (quota.actors[actor] || 0) >= 20) return fail('busy', 429);
    quota.total += 1;
    quota.actors[actor] = (quota.actors[actor] || 0) + 1;
    await this.state.storage.put('quota', quota);
    await this.state.storage.setAlarm(now + DAY);

    let base;
    try {
      base = new URL(this.env.PROVIDER_BASE_URL);
      if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error();
      if (!this.env.PROVIDER_USER_AGENT?.startsWith('KurdLove/')) throw new Error();
    } catch { return fail('unavailable'); }
    const key = await fingerprint(`${base.href}:${JSON.stringify(lookup).toLowerCase()}`);
    const cache = (await this.state.storage.get('cache') || []).filter(entry => entry.expires > now);
    const hit = cache.find(entry => entry.key === key);
    if (hit) return answer({ result: hit.result, attribution: 'OpenStreetMap' });
    if ((await this.state.storage.get('blockedUntil') || 0) > now) return fail('unavailable');

    const wait = (await this.state.storage.get('nextAt') || 0) - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    // Persist before network I/O so a restart cannot bypass the application-wide limit.
    await this.state.storage.put('nextAt', Date.now() + 1_100);
    const url = new URL('city' in lookup ? 'search' : 'reverse', base.href.endsWith('/') ? base : `${base.href}/`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('extratags', '1');
    url.searchParams.set('accept-language', 'en');
    if ('city' in lookup) {
      url.searchParams.set('city', lookup.city);
      url.searchParams.set('country', lookup.country);
      url.searchParams.set('limit', '1');
    } else {
      url.searchParams.set('lat', String(lookup.latitude));
      url.searchParams.set('lon', String(lookup.longitude));
      url.searchParams.set('zoom', '10');
    }
    const upstream = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': this.env.PROVIDER_USER_AGENT },
      signal: AbortSignal.timeout(6_000), redirect: 'manual',
    });
    if (!upstream.ok) {
      if (upstream.status === 403 || upstream.status === 429) {
        await this.state.storage.put('blockedUntil', Date.now() + 900_000);
      }
      return fail('unavailable');
    }
    const data = await upstream.json();
    const row = 'city' in lookup ? (Array.isArray(data) ? data[0] : null) : data;
    const result = normalizePlace(row);
    // An empty search is a real not-found result; malformed provider data is not.
    if (!result && !('city' in lookup && Array.isArray(data) && data.length === 0)) return fail('unavailable');
    cache.push({ key, result, expires: Date.now() + (result ? DAY : 300_000) });
    await this.state.storage.put('cache', cache.slice(-128));
    return answer({ result, attribution: 'OpenStreetMap' });
  }

  async alarm() {
    const operation = this.tail.then(async () => {
      const now = Date.now();
      const cache = (await this.state.storage.get('cache') || []).filter(entry => entry.expires > now);
      await this.state.storage.put('cache', cache);
      const quota = await this.state.storage.get('quota');
      if (!quota || quota.day < Math.floor(now / DAY)) await this.state.storage.delete('quota');
      if ((await this.state.storage.get('blockedUntil') || 0) <= now) await this.state.storage.delete('blockedUntil');
      if (cache.length) await this.state.storage.setAlarm(now + DAY);
    });
    this.tail = operation.catch(() => undefined);
    return operation;
  }
}
