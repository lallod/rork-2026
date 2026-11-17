const test = require('node:test'), assert = require('node:assert/strict');
const { fixture } = require('./account-deletion-media-behavior-check.cjs');
const workers = [
  ['process-account-deletions', 'account_deletion_worker'],
  ['process-media-deletions', 'media_deletion_worker'],
];
const options = { cleanupEnabled: true, productionReady: true };
for (const [name, operation] of workers) {
  function stages(state) { return state.heartbeats.map(h => h.stage); }
  test(name + ': successful batch records numeric summary and matching operation', async () => {
    const { state, worker } = fixture(options);
    const response = await worker(name)();
    assert.equal(response.status, 200);
    assert.deepEqual(stages(state), ['started', 'succeeded']);
    assert.ok(state.heartbeats.every(h => h.target_operation_key === operation));
    assert.deepEqual(JSON.parse(JSON.stringify(state.heartbeats[1].summary)), response.body.data);
    assert.equal(state.heartbeats[1].error_code, null);
    assert.ok(Object.values(state.heartbeats[1].summary).every(v => typeof v === 'number'));
  });
  test(name + ': empty queue is a real successful run', async () => {
    const { state, worker } = fixture({ ...options, emptyQueue: true });
    await worker(name)();
    assert.deepEqual(stages(state), ['started', 'succeeded']);
    assert.equal(state.heartbeats[1].summary.claimed, 0);
    assert.equal(state.removed.length, 0);
  });
  test(name + ': failed item never records success', async () => {
    const { state, worker } = fixture({ ...options, storageError: true });
    const response = await worker(name)();
    assert.equal(response.body.data.failed, 1);
    assert.deepEqual(stages(state), ['started', 'failed']);
    assert.equal(state.heartbeats[1].error_code, 'batch_failed');
    assert.equal(state.heartbeats[1].summary.failed, 1);
  });
  test(name + ': returned claim error records failure before any deletion', async () => {
    const { state, worker } = fixture({ ...options, claimError: true });
    assert.equal((await worker(name)()).status, 400);
    assert.deepEqual(stages(state), ['started', 'failed']);
    assert.equal(state.heartbeats[1].error_code, 'claim_failed');
    assert.equal(state.removed.length, 0);
  });
  for (const failure of ['claimThrows', 'retryThrows']) {
    test(name + ': unexpected ' + failure + ' records failure without leaking details', async () => {
      const { state, worker } = fixture({ ...options, [failure]: true, storageError: failure === 'retryThrows' });
      const response = await worker(name)();
      assert.equal(response.status, 500);
      assert.deepEqual(stages(state), ['started', 'failed']);
      assert.equal(state.heartbeats[1].error_code, 'worker_failed');
      assert.doesNotMatch(JSON.stringify(response.body) + JSON.stringify(state.heartbeats), /Private|fixture-owner|fixture-request|fixture-queue/);
      assert.equal(state.removed.length, 0);
    });
  }
  for (const failure of ['heartbeatError', 'heartbeatThrows']) {
    test(name + ': ' + failure + ' warns safely without preventing processing', async () => {
      const { state, worker } = fixture({ ...options, [failure]: true });
      const response = await worker(name)();
      assert.equal(response.body.data.completed, 1);
      assert.equal(state.warnings.length, 2);
      assert.doesNotMatch(JSON.stringify(state.warnings), /Private|fixture-owner|fixture-request|fixture-queue/);
    });
  }
  for (const mode of ['denied', 'GET', 'OPTIONS']) {
    test(name + ': ' + mode + ' cannot produce heartbeat or deletion', async () => {
      const { state, worker } = fixture({ ...options, allowAdmin: mode !== 'denied' });
      const response = await worker(name)(mode === 'denied' ? 'POST' : mode);
      assert.equal(response.status, { denied: 403, GET: 405, OPTIONS: 204 }[mode]);
      assert.equal(state.heartbeats.length, 0);
      assert.equal(state.clients, 0);
    });
  }
}
for (const [enabled, ready] of [[false, false], [true, false], [false, true]]) {
  test(`media worker: disabled ${enabled}/${ready} is not a successful run`, async () => {
    const { state, worker } = fixture({ cleanupEnabled: enabled, productionReady: ready });
    assert.equal((await worker('process-media-deletions')()).status, 409);
    assert.equal(state.heartbeats.length, 0);
    assert.equal(state.removed.length, 0);
  });
}
