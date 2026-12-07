// Local C05 candidate. No provider transport, credentials, scheduling or live activation.
const OPERATION = 'account_deletion_worker';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MAX_CLOCK_SKEW = 5_000;
const CODES = Object.freeze({
  observation_invalid: ['warning', 'Worker monitoring observation is unavailable or invalid'],
  job_failed: ['error', 'Account deletion worker has a failed job'],
  job_stalled: ['error', 'Account deletion worker has stalled processing'],
  worker_failed: ['error', 'Account deletion worker reported a failed run'],
  heartbeat_missing: ['warning', 'Scheduled account deletion worker has no successful run'],
  heartbeat_stale: ['warning', 'Scheduled account deletion worker heartbeat is overdue'],
  queue_due: ['warning', 'Scheduled account deletion worker has due work'],
});

function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return null;
  const number = Date.parse(value);
  return Number.isFinite(number) && new Date(number).toISOString() === value ? number : null;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
}

function evaluate(observation, now) {
  const invalid = { operation: OPERATION, state: 'unknown', code: 'observation_invalid', counts: null };
  if (!observation || typeof observation !== 'object' || Array.isArray(observation)) return invalid;
  const time = instant(now);
  const observed = instant(observation.observedAt);
  if (time === null || observed === null || observed > time + MAX_CLOCK_SKEW || time - observed > 5 * MINUTE
    || observation.operation !== OPERATION || typeof observation.scheduleExpected !== 'boolean') return invalid;
  const queue = observation.queue;
  if (!queue || !['due', 'failed', 'staleProcessing'].every(key => count(queue[key]))) return invalid;
  const counts = { due: queue.due, failed: queue.failed, staleProcessing: queue.staleProcessing };
  const heartbeat = observation.heartbeat;
  if (heartbeat !== null && (!heartbeat || typeof heartbeat !== 'object' || Array.isArray(heartbeat))) return invalid;
  const times = {};
  for (const key of ['lastStartedAt', 'lastSucceededAt', 'lastFailedAt']) {
    const value = heartbeat === null ? null : heartbeat[key];
    const parsed = value === null ? null : instant(value);
    if ((value !== null && parsed === null) || (parsed !== null && parsed > observed)) return invalid;
    times[key] = parsed;
  }
  const result = (state, code = null) => ({ operation: OPERATION, state, code, counts });
  if (counts.failed > 0) return result('failed', 'job_failed');
  if (counts.staleProcessing > 0) return result('stalled', 'job_stalled');
  const terminal = Math.max(times.lastSucceededAt ?? -Infinity, times.lastFailedAt ?? -Infinity);
  if (times.lastStartedAt !== null && times.lastStartedAt > terminal) {
    return observed - times.lastStartedAt > 30 * MINUTE
      ? result('stalled', 'job_stalled') : result('running');
  }
  if (times.lastFailedAt !== null && (times.lastSucceededAt === null || times.lastFailedAt >= times.lastSucceededAt)) {
    return result('failed', 'worker_failed');
  }
  if (times.lastSucceededAt === null) {
    return observation.scheduleExpected ? result('missing', 'heartbeat_missing') : result('not_scheduled');
  }
  if (observed - times.lastSucceededAt > 36 * HOUR) {
    return observation.scheduleExpected ? result('stale', 'heartbeat_stale') : result('manual_history');
  }
  if (observation.scheduleExpected && counts.due > 0) return result('attention', 'queue_due');
  return result(observation.scheduleExpected ? 'healthy' : 'manual_success');
}

function envelope(evaluation, environment, now) {
  if (!['staging', 'test'].includes(environment) || instant(now) === null) {
    throw new Error('Explicit non-production environment and timestamp required');
  }
  if (!evaluation || evaluation.operation !== OPERATION) throw new Error('Unknown operation');
  if (evaluation.code === null) return null;
  if (!Object.prototype.hasOwnProperty.call(CODES, evaluation.code)) throw new Error('Unknown alert code');
  const [level, message] = CODES[evaluation.code];
  const extra = {};
  if (evaluation.counts !== null) {
    for (const key of ['due', 'failed', 'staleProcessing']) {
      if (!count(evaluation.counts?.[key])) throw new Error('Invalid alert counts');
      extra[key] = evaluation.counts[key];
    }
  }
  return {
    platform: 'node', logger: 'kurdlove.operations', level, message, timestamp: now,
    environment, fingerprint: ['kurdlove.operations', OPERATION, evaluation.code],
    tags: { operation: OPERATION, alert_code: evaluation.code, scope: 'c05-operations' },
    extra,
  };
}

function notificationDecision(evaluation, previous, now) {
  const time = instant(now);
  if (time === null || !evaluation || evaluation.operation !== OPERATION
    || (evaluation.code !== null && !Object.prototype.hasOwnProperty.call(CODES, evaluation.code))) {
    throw new Error('Invalid notification decision input');
  }
  if (evaluation.code === null) return { send: false, reason: 'no_alert', nextState: null };
  const key = `${OPERATION}:${evaluation.code}`;
  if (previous !== null) {
    if (!previous || typeof previous !== 'object' || instant(previous.sentAt) === null
      || typeof previous.key !== 'string' || instant(previous.sentAt) > time) {
      return { send: false, reason: 'invalid_delivery_state', nextState: null };
    }
    if (previous.key === key && time - instant(previous.sentAt) < HOUR) {
      return { send: false, reason: 'cooldown', nextState: null };
    }
  }
  return { send: true, reason: previous?.key === key ? 'reminder' : 'new_condition',
    nextState: { key, sentAt: now } };
}

module.exports = { evaluate, envelope, notificationDecision };
