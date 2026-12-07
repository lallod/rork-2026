const assert = require('node:assert/strict');
const { createHash, createHmac, timingSafeEqual } = require('node:crypto');

const TARGET = 'https://jajzwkfwuoxkvisvznet.supabase.co/functions/v1/payment-webhook';
const APP_ID = 'appdaa2f89acd';
const MAX_BODY_BYTES = 64 * 1024;
const MAX_LIFETIME_MS = 20 * 60 * 1000;
const REPLAY_DELAY_MS = 306 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');

function equal(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

// This probe retains one provider-signed TEST packet in memory only. It never
// re-signs an outbound packet, accepts a purchase, or sends to a configurable target.
function createReplayProbe(config, dependencies = {}) {
  const now = dependencies.now ?? Date.now;
  const send = dependencies.fetch ?? globalThis.fetch;
  const startedAt = now();
  const expiresAt = config.expiresAt;
  let authorization = config.authorization;
  let signingSecret = config.signingSecret;
  assert.equal(typeof authorization, 'string');
  assert.equal(typeof signingSecret, 'string');
  assert.ok(authorization.length >= 32 && authorization.length <= 512);
  assert.ok(signingSecret.length >= 32 && signingSecret.length <= 512);
  assert.equal(authorization.trim(), authorization);
  assert.equal(signingSecret.trim(), signingSecret);
  assert.ok(!/[\r\n]/.test(authorization + signingSecret));
  assert.ok(Number.isSafeInteger(expiresAt));
  assert.ok(expiresAt > startedAt + REPLAY_DELAY_MS && expiresAt <= startedAt + MAX_LIFETIME_MS);

  let packet = null;
  let state = 'WAITING';
  let inFlight = null;
  let report = {
    target: TARGET, appId: APP_ID, state, startedAt, expiresAt,
    outboundRequests: 0, capture: null, initial: null, replay: null,
    actualProviderOriginVerified: false,
    acceptance: { signedTestAccepted: false, identicalStalePacketRejected: false },
  };

  function close(next = 'CLOSED') {
    if (['COMPLETE', 'FAILED', 'EXPIRED'].includes(state)) next = state;
    inFlight?.abort();
    inFlight = null;
    packet?.body.fill(0);
    packet = null;
    authorization = '';
    signingSecret = '';
    state = next;
    report.state = state;
    clearTimeout(expiryTimer);
  }

  const expiryTimer = setTimeout(() => close('EXPIRED'), expiresAt - startedAt);
  expiryTimer.unref();

  function available() {
    if (['CLOSED', 'EXPIRED', 'FAILED', 'COMPLETE'].includes(state)) return false;
    if (now() >= expiresAt) { close('EXPIRED'); return false; }
    return true;
  }

  function verifiedTimestamp(body, header) {
    if (typeof header !== 'string' || header.length > 2048) return null;
    const parts = header.split(',').map(part => part.trim());
    const timestamps = parts.filter(part => part.startsWith('t='));
    const signatures = parts.filter(part => part.startsWith('v1='));
    if (timestamps.length !== 1 || signatures.length < 1 || signatures.length > 4) return null;
    const text = timestamps[0].slice(2);
    if (!/^\d{10,11}$/.test(text)) return null;
    const timestamp = Number(text);
    if (Math.abs(Math.floor(now() / 1000) - timestamp) > 300) return null;
    const expected = createHmac('sha256', signingSecret).update(`${text}.`).update(body).digest('hex');
    return signatures.some(part => /^[a-fA-F0-9]{64}$/.test(part.slice(3))
      && equal(part.slice(3).toLowerCase(), expected)) ? timestamp : null;
  }

  async function forward() {
    const controller = new AbortController();
    inFlight = controller;
    const timeout = setTimeout(() => controller.abort(), Math.min(15_000, expiresAt - now()));
    report.outboundRequests += 1;
    try {
      const response = await send(TARGET, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: {
          'Content-Type': 'application/json', Authorization: authorization,
          'X-RevenueCat-Webhook-Signature': packet.signature,
        },
        body: Buffer.from(packet.body),
      });
      if (response.redirected || (response.url && response.url !== TARGET)) throw new Error('Unexpected target');
      const reader = response.body?.getReader();
      const chunks = [];
      let size = 0;
      if (reader) {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 4096) throw new Error('Oversized response');
            chunks.push(Buffer.from(value));
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      }
      if (controller.signal.aborted || !available()) throw new Error('Closed probe');
      return { status: response.status, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
    } finally {
      clearTimeout(timeout);
      if (inFlight === controller) inFlight = null;
    }
  }

  async function capture({ method, headers, body }) {
    if (!available()) return { status: 410 };
    if (method !== 'POST') return { status: 405 };
    if (state !== 'WAITING') return { status: 409 };
    if (!Buffer.isBuffer(body) || !body.length || body.length > MAX_BODY_BYTES) return { status: 413 };
    const inputHeaders = new Headers(headers);
    if (!equal(inputHeaders.get('Authorization') ?? '', authorization)) return { status: 401 };
    if (inputHeaders.get('Content-Encoding')) return { status: 415 };
    if (!/^application\/json(?:\s*;|$)/i.test(inputHeaders.get('Content-Type') ?? '')) return { status: 415 };
    const signature = inputHeaders.get('X-RevenueCat-Webhook-Signature');
    const timestamp = verifiedTimestamp(body, signature);
    if (timestamp === null) return { status: 401 };
    let event;
    try { event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)).event; }
    catch { return { status: 400 }; }
    if (!event || event.type !== 'TEST' || event.app_id !== APP_ID || event.environment !== 'SANDBOX'
      || typeof event.id !== 'string'
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(event.id)) return { status: 400 };
    const receivedAt = now();
    const replayNotBefore = Math.max(receivedAt + REPLAY_DELAY_MS, timestamp * 1000 + REPLAY_DELAY_MS);
    if (replayNotBefore + 15_000 >= expiresAt) return { status: 410 };
    state = 'INITIAL_PENDING';
    report.state = state;
    packet = { body: Buffer.from(body), signature, eventId: event.id, replayNotBefore };
    report.capture = {
      bodySha256: digest(body), signatureSha256: digest(signature), bytes: body.length,
      eventIdSha256: digest(event.id), signedTimestamp: timestamp, receivedAt, replayNotBefore,
      rawBodyAndSignatureRetainedInMemoryOnly: true,
    };
    try {
      const result = await forward();
      const data = result.body?.data;
      report.initial = { status: result.status, at: now() };
      if (result.status !== 200 || data?.accepted !== true || data?.ignored !== true
        || data?.eventType !== 'TEST' || data?.eventId !== packet.eventId) throw new Error('Unexpected initial result');
      report.acceptance.signedTestAccepted = true;
      state = 'WAITING_FOR_EXPIRY';
      report.state = state;
      return { status: 200 };
    } catch {
      if (available()) close('FAILED');
      return { status: 502 };
    }
  }

  async function replay() {
    if (!available()) return { status: 410 };
    if (state !== 'WAITING_FOR_EXPIRY') return { status: 409 };
    if (now() < packet.replayNotBefore) return { status: 425 };
    state = 'REPLAY_PENDING';
    report.state = state;
    report.replay = {
      at: now(), bodySha256: digest(packet.body), signatureSha256: digest(packet.signature),
      ageSeconds: Math.floor(now() / 1000) - report.capture.signedTimestamp,
    };
    try {
      const result = await forward();
      report.replay.status = result.status;
      const accepted = result.status === 401 && result.body?.message === 'Invalid webhook signature';
      report.acceptance.identicalStalePacketRejected = accepted;
      close(accepted ? 'COMPLETE' : 'FAILED');
      return { status: accepted ? 200 : 502 };
    } catch {
      if (available()) close('FAILED');
      return { status: 502 };
    }
  }

  return { capture, replay, close: () => close(), status: () => {
    available();
    return structuredClone(report);
  } };
}

module.exports = { createReplayProbe, TARGET, APP_ID, MAX_BODY_BYTES, MAX_LIFETIME_MS, REPLAY_DELAY_MS };
