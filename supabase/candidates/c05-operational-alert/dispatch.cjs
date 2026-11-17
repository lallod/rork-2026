// Local, inactive candidate. The ledger adapter must commit before resolving reserve().
const { evaluate, envelope } = require('./evaluate.cjs');

const PROJECT_REF = 'jajzwkfwuoxkvisvznet';
const HOST = 'o4512229563105280.ingest.de.sentry.io';
const PROJECT = '4512229587681360';
const ENDPOINT = `https://${HOST}/api/${PROJECT}/envelope/`;
const COUNTS = ['due', 'failed', 'staleProcessing'];
const HOLD_REASONS = ['delivery_unconfirmed', 'clock_invalid', 'cooldown', 'rejection_backoff'];

function destination(dsn) {
  if (typeof dsn !== 'string') throw new Error('Invalid destination');
  const url = new URL(dsn);
  if (url.protocol !== 'https:' || url.hostname !== HOST || url.pathname !== `/${PROJECT}`
    || url.port || url.password || url.search || url.hash || !/^[a-f0-9]{32}$/.test(url.username)) {
    throw new Error('Invalid destination');
  }
  return url.href;
}

function timestamp(value) {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) throw new Error('Invalid clock');
  return time;
}

function reservationTimestamp(value) {
  // PostgreSQL JSON timestamps can include microseconds and a UTC offset.
  const match = typeof value === 'string'
    && /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/.exec(value);
  if (!match) throw new Error('Invalid reservation clock');
  return timestamp(`${match[1]}.${(match[2] || '').padEnd(3, '0').slice(0, 3)}Z`);
}

function exactKeys(value, expected) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...expected].sort().join(',');
}

function validReservation(value, evaluation, environment, now) {
  if (!exactKeys(value, ['send', 'reason', 'eventId', 'environment', 'operation', 'code',
    'reservedAt', 'counts']) || value.send !== true || value.reason !== 'reserved'
    || !/^[a-f0-9]{32}$/.test(value.eventId) || value.environment !== environment
    || value.operation !== evaluation.operation || value.code !== evaluation.code) return false;
  try {
    const age = timestamp(now) - reservationTimestamp(value.reservedAt);
    if (age < -5000 || age > 5 * 60_000) return false;
  } catch { return false; }
  if (evaluation.counts === null) return value.counts === null;
  return exactKeys(value.counts, COUNTS)
    && COUNTS.every(key => value.counts[key] === evaluation.counts[key]);
}

async function bounded(task, timeoutMs, abort) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(task),
      new Promise((_, reject) => {
        timer = setTimeout(() => { abort?.(); reject(new Error('Deadline exceeded')); }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

async function transmit(body, eventId, send, timeoutMs) {
  const controller = new AbortController();
  let reader;
  try {
    return await bounded(async () => {
      const response = await send(ENDPOINT, {
        method: 'POST', redirect: 'error', credentials: 'omit',
        headers: { 'content-type': 'application/x-sentry-envelope' },
        body, signal: controller.signal,
      });
      reader = response.body?.getReader();
      const chunks = [];
      let length = 0;
      if (reader) {
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          length += chunk.value.byteLength;
          if (length > 2048) return { outcome: 'uncertain', reason: 'receipt_too_large' };
          chunks.push(Buffer.from(chunk.value));
        }
      }
      let receipt;
      try { receipt = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* Never retain raw provider text. */ }
      if (response.status === 200 && receipt?.id === eventId) {
        return { outcome: 'accepted', reason: 'matching_provider_receipt' };
      }
      if ([400, 401, 403, 404, 413, 429].includes(response.status)) {
        return { outcome: 'not_accepted', reason: 'provider_rejected' };
      }
      return { outcome: 'uncertain', reason: 'unconfirmed_receipt' };
    }, timeoutMs, () => controller.abort());
  } catch {
    return { outcome: 'uncertain', reason: 'request_interrupted' };
  } finally {
    controller.abort();
    // Cleanup must not hang delivery acknowledgement if the peer stops responding.
    try { Promise.resolve(reader?.cancel()).catch(() => {}); } catch { /* No raw failure retained. */ }
  }
}

function createDispatcher({ projectRef, environment, dsn, ledger, send, clock,
  requestTimeoutMs = 15_000, ledgerTimeoutMs = 5000 }) {
  if (projectRef !== PROJECT_REF || !['staging', 'test'].includes(environment)
    || typeof ledger?.reserve !== 'function' || typeof ledger?.resolve !== 'function'
    || typeof send !== 'function' || typeof clock !== 'function'
    || !Number.isInteger(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 15_000
    || !Number.isInteger(ledgerTimeoutMs) || ledgerTimeoutMs < 1 || ledgerTimeoutMs > 5000) {
    throw new Error('Explicit bounded non-production dependencies required');
  }
  const publicDsn = destination(dsn);
  return async function dispatch(observation) {
    let evaluation, now;
    try {
      now = clock(); timestamp(now);
      evaluation = evaluate(observation, now);
    } catch { return { status: 'held', reason: 'clock_invalid', attempts: 0 }; }
    if (evaluation.code === null) return { status: 'skipped', reason: 'no_alert', attempts: 0 };
    let reservation;
    try {
      reservation = await bounded(() => ledger.reserve({
        environment, code: evaluation.code, counts: evaluation.counts,
      }), ledgerTimeoutMs);
    } catch {
      return { status: 'held', reason: 'reservation_unconfirmed', attempts: 0 };
    }
    if (exactKeys(reservation, ['send', 'reason']) && reservation.send === false
      && HOLD_REASONS.includes(reservation.reason)) {
      return { status: 'held', reason: reservation.reason, attempts: 0 };
    }
    try { now = clock(); timestamp(now); } catch {
      return { status: 'held', reason: 'clock_invalid', attempts: 0 };
    }
    if (!validReservation(reservation, evaluation, environment, now)) {
      return { status: 'held', reason: 'reservation_invalid', attempts: 0 };
    }
    // Rebuild the event from the evaluator's fixed fields, never from untrusted RPC extras.
    const event = { ...envelope(evaluation, environment, now), event_id: reservation.eventId };
    const payload = JSON.stringify(event);
    const body = [
      JSON.stringify({ event_id: event.event_id, dsn: publicDsn, sent_at: now }),
      JSON.stringify({ type: 'event', length: Buffer.byteLength(payload, 'utf8') }),
      payload, '',
    ].join('\n');
    const delivery = await transmit(body, event.event_id, send, requestTimeoutMs);
    let acknowledgement;
    try {
      acknowledgement = await bounded(() => ledger.resolve({
        environment, code: evaluation.code, eventId: event.event_id, outcome: delivery.outcome,
      }), ledgerTimeoutMs);
    } catch { /* The committed reservation continues to block an automatic resend. */ }
    const recorded = exactKeys(acknowledgement, ['recorded', 'reason'])
      && acknowledgement.recorded === true && ['recorded', 'already_recorded'].includes(acknowledgement.reason);
    return {
      status: recorded ? delivery.outcome : 'ledger_unconfirmed',
      providerOutcome: delivery.outcome, reason: recorded ? delivery.reason : 'resolution_unconfirmed',
      eventId: event.event_id, attempts: 1, emailReceiptConfirmed: false,
    };
  };
}

module.exports = { createDispatcher };
