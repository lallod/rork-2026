const assert = require('node:assert/strict');
const { fixture } = require('./payment-webhook-contract-check.cjs');

async function run({ connect, observer, state, send, actor, now, rpcFor, report, check }) {
  const first = await connect(), second = await connect(), gate = await connect();
  const firstPid = (await first.query('select pg_backend_pid() pid')).rows[0].pid;
  const secondPid = (await second.query('select pg_backend_pid() pid')).rows[0].pid;
  const gatePid = (await gate.query('select pg_backend_pid() pid')).rows[0].pid;
  assert.equal(new Set([firstPid, secondPid, gatePid]).size, 3);
  report.overlapEvidence = [];
  const otherActor = '22222222-2222-4222-8222-222222222222';
  await observer.query(`insert into public.profiles values($1,'active',null,now(),100,false,false)`, [otherActor]);

  async function waitForLock(pid) {
    const deadline = Date.now() + 5000;
    do {
      const row = (await observer.query(`select a.pid,a.wait_event_type,a.wait_event,
        pg_blocking_pids(a.pid) blockers from pg_stat_activity a
        where a.pid=$1 and exists(select 1 from pg_locks l
          where l.pid=a.pid and l.locktype='advisory' and not l.granted)`, [pid])).rows[0];
      if (row) {
        assert.equal(row.wait_event_type, 'Lock');
        assert.ok(row.blockers.includes(gatePid) || row.blockers.includes(firstPid));
        return row;
      }
      await new Promise(resolve => setTimeout(resolve, 20));
    } while (Date.now() < deadline);
    throw new Error('Expected independent database session to wait on the subscription lock');
  }

  // A held real advisory lock makes overlap observable, rather than relying on timing.
  async function overlap(name, firstEvent = {}, secondEvent = {}, beforeCommit) {
    const pending = [], waits = [];
    const a = fixture({ rpc: rpcFor(first, beforeCommit) });
    const b = fixture({ rpc: rpcFor(second) });
    await gate.query('begin');
    await gate.query("select pg_advisory_xact_lock(hashtextextended('apple:fixture-original-1',0))");
    const before = await state();
    try {
      pending.push(send(a, firstEvent));
      pending[0].catch(() => {});
      waits.push(await waitForLock(firstPid));
      pending.push(send(b, secondEvent));
      pending[1].catch(() => {});
      waits.push(await waitForLock(secondPid));
      assert.deepEqual(await state(), before, 'Blocked calls must not leave partial billing rows');
    } finally {
      await gate.query('rollback');
      await Promise.allSettled(pending);
    }
    const responses = await Promise.all(pending);
    assert.equal(responses.length, 2);
    report.overlapEvidence.push({ name, firstPid, secondPid, gatePid, waits,
      blockedStateUnchanged: true, statuses: responses.map(reply => reply.status) });
    return { responses, a, b, stored: await state() };
  }

  function ownedBy(rows, id) {
    for (const row of rows) assert.equal(row.user_id, id);
  }

  await check('Concurrent duplicate delivery commits one payment and one receipt', async () => {
    const result = await overlap('duplicate');
    assert.deepEqual(result.responses.map(r => r.status), [200, 200]);
    assert.equal(result.responses.filter(r => r.body.data.result.duplicate === true).length, 1);
    for (const rows of Object.values(result.stored)) assert.equal(rows.length, 1);
    assert.equal(result.stored.memberships[0].status, 'active');
    assert.equal(result.stored.payment_receipts[0].amount_cents, 999);
  });

  const refund = { id: 'fixture-overlap-refund', type: 'CANCELLATION', cancel_reason: 'CUSTOMER_SUPPORT',
    price_in_purchased_currency: -9.99, event_timestamp_ms: now + 2000 };
  await check('Queued purchase then newer refund leaves no active paid access', async () => {
    const result = await overlap('purchase-then-refund', {}, refund);
    assert.deepEqual(result.responses.map(r => r.status), [200, 200]);
    assert.equal(result.stored.payment_transactions.length, 1);
    assert.equal(result.stored.payment_transactions[0].status, 'refunded');
    assert.equal(result.stored.subscription_entitlements[0].status, 'refunded');
    assert.equal(result.stored.memberships[0].status, 'inactive');
    assert.deepEqual(result.stored.payment_receipts.map(r => r.document_type).sort(), ['payment_record', 'refund_record']);
    assert.equal(result.stored.payment_events.length, 2);
  });

  await check('Queued newer refund rejects a delayed purchase after the lock clears', async () => {
    const result = await overlap('refund-then-stale-purchase', refund, {});
    assert.deepEqual(result.responses.map(r => r.status), [200, 200]);
    assert.equal(result.responses[1].body.data.result.reason, 'stale_event');
    assert.equal(result.stored.memberships[0].status, 'inactive');
    assert.equal(result.stored.payment_transactions[0].status, 'refunded');
    assert.equal(result.stored.payment_receipts.length, 1);
    assert.equal(result.stored.payment_receipts[0].document_type, 'refund_record');
    assert.equal(result.stored.payment_events.length, 2);
    assert.equal(result.stored.payment_events.filter(r => r.payload.ignored_reason === 'stale_event').length, 1);
  });

  await check('Concurrent same-transaction claim cannot change the recorded account owner', async () => {
    const result = await overlap('account-owner-conflict', {}, {
      id: 'fixture-other-owner', app_user_id: otherActor, original_app_user_id: otherActor,
      aliases: [otherActor], event_timestamp_ms: now + 1000,
    });
    assert.deepEqual(result.responses.map(r => r.status), [200, 500]);
    assert.equal(result.b.logs[0][1].code, '23505');
    for (const [table, rows] of Object.entries(result.stored)) {
      assert.equal(rows.length, 1);
      if (table !== 'payment_events') ownedBy(rows, actor);
    }
  });

  await check('Rollback before commit lets a waiting retry apply once without partial rows', async () => {
    let rollbackInjected = false;
    const result = await overlap('rollback-and-waiting-retry', {}, {}, async () => {
      const invisible = await state();
      for (const rows of Object.values(invisible)) assert.equal(rows.length, 0);
      rollbackInjected = true;
      throw Object.assign(new Error('Synthetic pre-commit connection failure'), { code: '08006' });
    });
    assert.equal(rollbackInjected, true);
    assert.deepEqual(result.responses.map(r => r.status), [500, 200]);
    assert.equal(result.a.logs[0][1].code, '08006');
    assert.equal(result.responses[1].body.data.result.duplicate, false);
    for (const rows of Object.values(result.stored)) assert.equal(rows.length, 1);
    assert.equal(result.stored.memberships[0].status, 'active');
  });

  await check('An unrelated subscription can commit while another chain is locked', async () => {
    const a = fixture({ rpc: rpcFor(first) }), b = fixture({ rpc: rpcFor(second) });
    await gate.query('begin');
    await gate.query("select pg_advisory_xact_lock(hashtextextended('apple:fixture-original-1',0))");
    let pending, wait;
    try {
      pending = send(a);
      pending.catch(() => {});
      wait = await waitForLock(firstPid);
      const independent = await send(b, {
        id: 'fixture-independent-event', app_user_id: otherActor, original_app_user_id: otherActor,
        aliases: [otherActor], original_transaction_id: 'fixture-independent-original',
        transaction_id: 'fixture-independent-transaction',
      });
      assert.equal(independent.status, 200);
      const during = await state();
      for (const [table, rows] of Object.entries(during)) {
        assert.equal(rows.length, 1);
        if (table !== 'payment_events') ownedBy(rows, otherActor);
      }
      await waitForLock(firstPid);
    } finally {
      await gate.query('rollback');
      if (pending) await Promise.allSettled([pending]);
    }
    assert.equal((await pending).status, 200);
    for (const rows of Object.values(await state())) assert.equal(rows.length, 2);
    report.overlapEvidence.push({ name: 'independent-subscription-progress', firstPid, secondPid, gatePid,
      waits: [wait], independentCommitWhileOtherBlocked: true });
  });
}

module.exports = { run };
