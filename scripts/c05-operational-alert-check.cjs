const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { evaluate, envelope, notificationDecision } = require('../supabase/candidates/c05-operational-alert/evaluate.cjs');
const OUT = 'docs/verification/c05-operational-alert-2026-10-20';
const NOW = '2026-10-20T09:00:00.000Z';
const base = () => ({
  operation: 'account_deletion_worker', observedAt: NOW, scheduleExpected: true,
  queue: { due: 0, failed: 0, staleProcessing: 0 },
  heartbeat: { lastStartedAt: '2026-10-20T08:00:00.000Z',
    lastSucceededAt: '2026-10-20T08:00:05.000Z', lastFailedAt: null },
});
const rows = [];
const test = (name, fn) => { fn(); rows.push({ name, status: 'PASS' }); };
const state = value => evaluate(value, NOW);
test('Recent scheduled success is healthy without an alert', () => {
  const result = state(base()); assert.equal(result.state, 'healthy');
  assert.equal(envelope(result, 'staging', NOW), null);
});
test('Intentional unscheduled mode with no runs is not a false failure or success', () => {
  const value = base(); value.scheduleExpected = false; value.heartbeat = null;
  assert.deepEqual([state(value).state, state(value).code], ['not_scheduled', null]);
});
test('Manual completed run is not scheduled production health', () => {
  const value = base(); value.scheduleExpected = false;
  assert.deepEqual([state(value).state, state(value).code], ['manual_success', null]);
});
test('Old manual run is only history, not a recurring-job incident', () => {
  const value = base(); value.scheduleExpected = false;
  value.heartbeat.lastStartedAt = null; value.heartbeat.lastSucceededAt = '2026-10-18T00:00:00.000Z';
  assert.deepEqual([state(value).state, state(value).code], ['manual_history', null]);
});
test('Scheduled missing success is an alert', () => {
  const value = base(); value.heartbeat = null; assert.equal(state(value).code, 'heartbeat_missing');
});
test('Scheduled success older than 36 hours is stale', () => {
  const value = base(); value.heartbeat.lastStartedAt = null;
  value.heartbeat.lastSucceededAt = '2026-10-18T20:59:59.999Z';
  assert.equal(state(value).code, 'heartbeat_stale');
  value.heartbeat.lastSucceededAt = '2026-10-18T21:00:00.000Z';
  assert.equal(state(value).state, 'healthy');
});
test('Running job is distinct from stale successful history', () => {
  const value = base(); value.heartbeat.lastStartedAt = '2026-10-20T08:45:00.000Z';
  assert.equal(state(value).state, 'running'); assert.equal(state(value).code, null);
});
test('Started job with no terminal result becomes stalled after 30 minutes', () => {
  const value = base(); value.heartbeat.lastStartedAt = '2026-10-20T08:29:59.999Z';
  assert.equal(state(value).code, 'job_stalled');
  value.heartbeat.lastStartedAt = '2026-10-20T08:30:00.000Z';
  assert.equal(state(value).state, 'running');
});
test('Newest failure alerts even with manual scheduling', () => {
  const value = base(); value.scheduleExpected = false;
  value.heartbeat.lastFailedAt = '2026-10-20T08:30:00.000Z';
  assert.equal(state(value).code, 'worker_failed');
});
test('Equal success/failure timestamps conservatively report failure', () => {
  const value = base(); value.heartbeat.lastFailedAt = value.heartbeat.lastSucceededAt;
  assert.equal(state(value).code, 'worker_failed');
});
test('Later success clears an older failed run', () => {
  const value = base(); value.heartbeat.lastFailedAt = '2026-10-19T23:00:00.000Z';
  assert.equal(state(value).code, null);
});
for (const [field, code] of [['failed', 'job_failed'], ['staleProcessing', 'job_stalled'], ['due', 'queue_due']]) {
  test(`Queue ${field} is classified without row content`, () => {
    const value = base(); value.queue[field] = 1; assert.equal(state(value).code, code);
  });
}
test('Due work with scheduling intentionally off is not called a scheduled failure', () => {
  const value = base(); value.scheduleExpected = false; value.queue.due = 1;
  assert.equal(state(value).code, null);
});
test('Malformed, missing and future timestamps fail closed', () => {
  for (const value of [undefined, '2026-02-30T00:00:00.000Z', '', 'not-a-date', '2026-10-20T09:00:00.001Z']) {
    const current = base(); current.heartbeat.lastSucceededAt = value;
    assert.equal(state(current).code, 'observation_invalid');
  }
});
test('Old/future observation and unknown scheduling cannot be accepted', () => {
  for (const patch of [{ observedAt: '2026-10-20T08:54:59.999Z' },
    { observedAt: '2026-10-20T09:00:05.001Z' }, { scheduleExpected: undefined },
    { scheduleExpected: 'false' }, { operation: 'other_worker' }]) {
    assert.equal(state({ ...base(), ...patch }).code, 'observation_invalid');
  }
});
test('Observed three-second server skew is bounded to five seconds', () => {
  for (const observedAt of ['2026-10-20T09:00:02.714Z', '2026-10-20T09:00:05.000Z']) {
    assert.equal(state({ ...base(), observedAt }).state, 'healthy');
  }
  assert.equal(state({ ...base(), observedAt: '2026-10-20T09:00:05.001Z' }).code, 'observation_invalid');
  const value = { ...base(), observedAt: '2026-10-20T09:00:02.714Z' };
  value.heartbeat.lastSucceededAt = '2026-10-20T09:00:02.715Z';
  assert.equal(state(value).code, 'observation_invalid');
});
test('Malformed counts and partial heartbeat objects cannot produce healthy status', () => {
  for (const value of [-1, 1.5, '0', Infinity, 1_000_001, undefined]) {
    const current = base(); current.queue.failed = value; assert.equal(state(current).code, 'observation_invalid');
  }
  assert.equal(state({ ...base(), heartbeat: {} }).code, 'observation_invalid');
});
test('Raw diagnostics, member data, error text and extra fields never enter payload', () => {
  const value = base(); value.queue.failed = 2; value.queue.email = 'private@example.invalid';
  value.heartbeat.lastErrorCode = 'RAW_TOKEN'; value.heartbeat.lastSummary = { path: 'private/member.jpg' };
  value.user = { id: 'member-private', email: 'private@example.invalid' };
  const result = state(value); result.message = 'RAW_TOKEN'; result.extra = value.user;
  result.counts.secret = 'RAW_TOKEN';
  const payload = envelope(result, 'staging', NOW);
  assert.deepEqual(payload.extra, { due: 0, failed: 2, staleProcessing: 0 });
  assert.doesNotMatch(JSON.stringify(payload), /RAW_TOKEN|private|member\.jpg|lastSummary|lastErrorCode/);
});
test('Production and arbitrary alert fields are rejected', () => {
  assert.throws(() => envelope(state(base()), 'production', NOW));
  assert.throws(() => envelope({ ...state(base()), code: 'untrusted' }, 'staging', NOW));
  assert.throws(() => envelope({ ...state(base()), operation: 'other' }, 'staging', NOW));
  assert.throws(() => envelope(state(base()), 'staging', 'bad-date'));
});
test('New incident is a proposal, not proof of delivery', () => {
  const value = base(); value.queue.failed = 1;
  assert.deepEqual(notificationDecision(state(value), null, NOW), {
    send: true, reason: 'new_condition',
    nextState: { key: 'account_deletion_worker:job_failed', sentAt: NOW },
  });
});
test('Same incident has a one-hour cooldown; changed condition is distinct', () => {
  const value = base(); value.queue.failed = 1;
  const previous = { key: 'account_deletion_worker:job_failed', sentAt: '2026-10-20T08:01:00.000Z' };
  assert.equal(notificationDecision(state(value), previous, NOW).send, false);
  previous.sentAt = '2026-10-20T08:00:00.000Z';
  assert.equal(notificationDecision(state(value), previous, NOW).reason, 'reminder');
  previous.key = 'account_deletion_worker:heartbeat_stale';
  assert.equal(notificationDecision(state(value), previous, NOW).reason, 'new_condition');
});
test('Healthy state does not notify; malformed delivery state does not cause a flood', () => {
  assert.equal(notificationDecision(state(base()), null, NOW).send, false);
  const value = base(); value.queue.failed = 1;
  for (const previous of [{}, { key: 'test', sentAt: 'bad' }, { key: 'test', sentAt: '2026-10-21T00:00:00.000Z' }]) {
    assert.equal(notificationDecision(state(value), previous, NOW).reason, 'invalid_delivery_state');
  }
});
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/local-checks-v2.json`, JSON.stringify({
  taskId: 'C05', at: new Date().toISOString(), status: 'PASS_LOCAL_ALERT_CANDIDATE',
  source: 'supabase/candidates/c05-operational-alert/evaluate.cjs',
  sourceSha256: crypto.createHash('sha256').update(fs.readFileSync('supabase/candidates/c05-operational-alert/evaluate.cjs')).digest('hex'),
  checks: rows,
  limits: ['No provider transport or external events; no deployment or schedule.',
    'Notification proposals require confirmed provider delivery and durable atomic state before they can prevent repeats across processes.',
    'At most five seconds of server/client clock skew is tolerated for observation freshness; heartbeat timestamps must still not exceed the database observation.',
    'No current alert receipt, provider free-plan entitlement or production/mobile readiness is claimed.'],
}, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ status: 'PASS_LOCAL_ALERT_CANDIDATE', checks: rows.length, externalRequests: 0 }));
