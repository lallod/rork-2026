const assert = require('node:assert/strict');
const fs = require('node:fs');
const { authFixture, deletionReceipt } = require('./remaining-work-audit-probes.cjs');
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function rejectsReceipt(live, data) {
  const f = authFixture({ live });
  const pending = f.api.deleteLiveAccount('fixture-a', () => true);
  const rejected = assert.rejects(pending, /cannot be deleted|Invalid account deletion response/);
  await tick();
  f.response.resolve(live ? { data: { data }, error: null } : { data });
  await rejected;
  assert.ok(!f.calls.some(call => ['logout', 'clear', 'purchases'].includes(call[0])));
  assert.equal(f.listeners.size, 0);
  assert.equal(f.recoveryCalls.length, 0);
  assert.equal(f.storyRecoveryCalls.length, 0);
  assert.equal(f.verificationRecoveryCalls.length, 0);
  assert.equal(f.chatDraftCalls.length, 0);
  assert.equal(f.messageOutboxCalls.length, 0);
}
async function main() {
  for (const live of [true, false]) {
    for (const value of [undefined, null, {}, [], { deleted: true }]) {
      await test(`${live ? 'Supabase' : 'API'} rejects incomplete ${JSON.stringify(value)}`, () => rejectsReceipt(live, value));
    }
    for (const deleted of [false, 'true', 'false', 1, {}, []]) {
      await test(`${live ? 'Supabase' : 'API'} rejects non-boolean acknowledgement ${JSON.stringify(deleted)}`, () => rejectsReceipt(live, { ...deletionReceipt(), userId: 'fixture-a', deleted }));
    }
  }
  for (const patch of [
    { requestId: '' }, { requestId: 123 }, { requestId: 'not-a-request-id' },
    { status: 'pending' }, { status: 'failed' }, { status: 'processing' }, { status: null },
    { requestedAt: null }, { requestedAt: 'invalid' }, { requestedAt: 123 },
    { scheduledFor: null }, { scheduledFor: 'invalid' }, { scheduledFor: '2026-09-01T12:00:00Z' },
    { authSessionRevoked: undefined }, { authSessionRevoked: 'true' },
  ]) await test(`Supabase rejects malformed receipt ${JSON.stringify(patch)}`, () => rejectsReceipt(true, { ...deletionReceipt(), ...patch }));
  for (const userId of [undefined, null, '', 'fixture-b', 123]) {
    await test(`API rejects wrong/missing owner ${userId}`, () => rejectsReceipt(false, { deleted: true, userId }));
  }
  for (const status of ['requested', 'completed']) for (const authSessionRevoked of [true, false]) {
    await test(`Accepted ${status}, session revocation ${authSessionRevoked}: current account signs out`, async () => {
      const f = authFixture();
      const pending = f.api.deleteLiveAccount('fixture-a', () => true);
      await tick(); f.response.resolve({ data: { data: { ...deletionReceipt(), status, authSessionRevoked } } });
      assert.equal(await pending, true);
      assert.deepEqual(f.calls.map(call => call[0]), ['invoke', 'purchases', 'logout', 'clear']);
      assert.equal(f.listeners.size, 0);
    });
  }
  await test('Valid API receipt clears only the initiating token', async () => {
    const f = authFixture({ live: false });
    const pending = f.api.deleteLiveAccount('fixture-a', () => true);
    await tick(); f.response.resolve({ data: { deleted: true, userId: 'fixture-a' } });
    assert.equal(await pending, true);
    assert.deepEqual(f.calls.at(-1), ['clear', 'fixture-a']);
  });
  for (const live of [true, false]) await test(`${live ? 'Supabase' : 'API'} screen departure blocks cleanup after valid receipt`, async () => {
    let current = true;
    const f = authFixture({ live });
    const pending = f.api.deleteLiveAccount('fixture-a', () => current);
    await tick(); current = false;
    f.response.resolve(live ? { data: { data: deletionReceipt() } } : { data: { deleted: true, userId: 'fixture-a' } });
    assert.equal(await pending, false);
    assert.ok(!f.calls.some(call => ['logout', 'clear', 'purchases'].includes(call[0])));
    assert.equal(f.listeners.size, 0);
  });
  await test('Existing SQL/edge receipt contract includes queued status and revocation outcome', () => {
    const sql = fs.readFileSync('supabase/migrations/202607300003_account_deletion_digest_schema.sql', 'utf8');
    for (const field of ['deleted', 'requestId', 'status', 'requestedAt', 'scheduledFor']) assert.ok(sql.includes(`'${field}'`));
    assert.ok(sql.includes("interval '30 days'"));
    assert.ok(fs.readFileSync('supabase/functions/delete-account-soft/index.ts', 'utf8').includes('authSessionRevoked: !signOutError'));
  });
  console.log(JSON.stringify({ status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(row => row.status === 'PASS').length, failures: results.filter(row => row.status !== 'PASS') }, null, 2));
  if (results.some(row => row.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
