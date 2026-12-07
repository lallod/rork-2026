const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot, compare } = require('./c03-session-conflict-acceptance.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/c03-lost-response-2026-10-20');
const REPORT = '882ca52b-be6b-4324-9b24-1cfbadcf77b9';
const ADMIN = '2d0d51ec-3171-48d3-8369-300a721a48bc';
const OWNER = '2d3bf16310afdeb7b07bd83a39ba10c3123be62ec6293d521216727e1355246c';
const FUNCTION_HASH = '31798540300f174834d0165b59e36f2e9cdeaecb75369f108848738a32218aa5';
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, `${name}.json`), 'utf8'));
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function validateBaseline(state) {
  assert.equal(state.report.id, REPORT);
  assert.equal(state.report.status, 'rejected');
  assert.equal(state.allAudit.length, 31);
  assert.equal(state.receipts.length, 14);
  assert.equal(state.admins.length, 1);
  assert.deepEqual(state.sessions.map(row => row.idSha256), [OWNER]);
  assert.equal(state.post.visibility, 'private');
  assert.equal(state.post.status, 'hidden');
  assert.ok(state.post.deleted_at);
}

function verifyWrite(before, after) {
  validateBaseline(before);
  compare(before, after, 1, 'rejected');
  const receipt = after.receipts.filter(row => !before.receipts.some(old => old.request_id === row.request_id));
  assert.equal(receipt.length, 1);
  assert.equal(receipt[0].actor_id, ADMIN);
  assert.equal(receipt[0].receipt.operation, 'report');
  assert.equal(receipt[0].receipt.requestId, receipt[0].request_id);
  assert.deepEqual(receipt[0].receipt.result, { moderated: true, moderatedTarget: null });
  const audit = after.allAudit.filter(row => !before.allAudit.some(old => old.id === row.id));
  const event = after.allEvents.filter(row => !before.allEvents.some(old => old.id === row.id));
  assert.equal(audit[0].action, 'moderate_report');
  assert.equal(audit[0].metadata.status, 'rejected');
  assert.equal(audit[0].metadata.moderatedTarget, null);
  assert.equal(event[0].previous_status, 'rejected');
  assert.equal(event[0].next_status, 'rejected');
  assert.equal(event[0].actor_id, ADMIN);
  assert.equal(event[0].metadata.moderatedTarget, null);
  return receipt[0].request_id;
}

async function hold() {
  assert.equal(fs.existsSync(path.join(OUT, 'hold-start.json')), false, 'Reconcile the existing attempt before retrying');
  validateBaseline(read('before'));
  const db = connection(), observer = connection();
  await db.connect();
  await observer.connect();
  let finished = false;
  try {
    await db.query('begin');
    await db.query("set local lock_timeout='1s'");
    await db.query("set local statement_timeout='3s'");
    await db.query("set local idle_in_transaction_session_timeout='70s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const source = (await db.query("select pg_get_functiondef('public.admin_execute_moderation(uuid,text,jsonb,uuid,text)'::regprocedure) body")).rows[0].body;
    assert.equal(sha(source), FUNCTION_HASH, 'Installed moderation source changed');
    const row = (await db.query('select id,status,reason from public.reports where id=$1 for update', [REPORT])).rows;
    assert.deepEqual(row, [{ id: REPORT, status: 'rejected', reason: 'C03 private QA 2026-10-20 - post target test' }]);
    const pid = (await db.query('select pg_backend_pid() pid')).rows[0].pid;
    const start = Date.now();
    save('hold-start', { taskId: 'C03', at: new Date().toISOString(), reportId: REPORT, holderPid: pid,
      method: 'SELECT FOR UPDATE on the existing private QA report only; transaction always rolls back.',
      maximumHoldMs: 60000, releaseAfterObservedWaitMs: 4000, functionSha256: FUNCTION_HASH });
    console.log(JSON.stringify({ status: 'QA_ROW_LOCK_READY', maximumHoldMs: 60000 }));
    let blocked = null;
    while (Date.now() - start < 60000) {
      const rows = (await observer.query(`select pid,usename,application_name,state,wait_event_type,wait_event,
        encode(sha256(convert_to(query,'UTF8')),'hex') query_sha256
        from pg_stat_activity where $1=any(pg_blocking_pids(pid)) and pid<>$1`, [pid])).rows;
      if (rows.length) {
        assert.equal(rows.length, 1, 'Unexpected concurrent waiter; release the QA lock');
        const match = (await observer.query(`select query like '%admin_execute_moderation%' expected
          from pg_stat_activity where pid=$1`, [rows[0].pid])).rows;
        assert.deepEqual(match, [{ expected: true }]);
        blocked = { ...rows[0], observedAt: new Date().toISOString() };
        console.log(JSON.stringify({ status: 'MODERATION_REQUEST_OBSERVED_WAITING', releaseInMs: 4000 }));
        await sleep(4000);
        break;
      }
      await sleep(150);
    }
    await db.query('rollback'); finished = true;
    save('hold-result', { taskId: 'C03', at: new Date().toISOString(), blocked,
      status: blocked ? 'QA_LOCK_RELEASED_AFTER_OBSERVED_EXECUTE' : 'QA_LOCK_RELEASED_NO_REQUEST_OBSERVED',
      lockDurationMs: Date.now() - start, ownTransaction: 'ROLLED_BACK_NO_DATA_WRITES',
      limit: 'A waiting request does not establish commit or a lost response. Separate database and UI acceptance are required.' });
    console.log(JSON.stringify({ status: blocked ? 'QA_LOCK_RELEASED_AFTER_OBSERVED_EXECUTE' : 'NO_REQUEST_OBSERVED' }));
  } finally {
    if (!finished) await db.query('rollback').catch(() => {});
    await observer.end();
    await db.end();
  }
}

async function main() {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3);
  if (mode === 'finish') {
    assert.equal(fs.existsSync(path.join(OUT, 'completion.json')), false, 'Preserve acceptance evidence');
    const before = read('before'), committed = read('after-commit'), retried = read('after-retry');
    const observation = read('browser-observation');
    assert.equal(observation.requestId, committed.requestId);
    assert.equal(retried.requestId, committed.requestId);
    assert.equal(observation.pendingSurvivedReload, true);
    assert.equal(observation.finalMessage, 'Action confirmed.');
    assert.equal(observation.pendingVisibleAfterRetry, false);
    for (const image of observation.screenshots) assert.ok(fs.statSync(path.join(OUT, image)).size > 0);
    assert.equal(verifyWrite(before, committed.product), committed.requestId);
    compare(committed.product, retried.product, 0, 'rejected');
    const final = await snapshot();
    compare(retried.product, final, 0, 'rejected');
    const db = connection(); await db.connect();
    let binding, activeTestQueries;
    try {
      const command = { reportId: REPORT, status: 'rejected', resolutionNote: 'Admin set report status to rejected.' };
      binding = (await db.query(`select encode(request_hash,'hex') =
        encode(sha256(convert_to(jsonb_build_object('operation','report','command',$3::jsonb,
        'expectedVersion',receipt->>'expectedVersion')::text,'UTF8')),'hex') matches
        from c03_moderation.receipts where actor_id=$1 and request_id=$2`, [ADMIN, committed.requestId, JSON.stringify(command)])).rows;
      assert.deepEqual(binding, [{ matches: true }]);
      activeTestQueries = (await db.query(`select count(*)::int n from pg_stat_activity
        where pid<>pg_backend_pid() and state='active' and query like '%admin_execute_moderation%'`)).rows[0].n;
      assert.equal(activeTestQueries, 0);
      assert.equal((await db.query('select count(*)::int n from pg_stat_activity where pid=$1', [read('hold-start').holderPid])).rows[0].n, 0);
    } finally { await db.end(); }
    const page = await fetch('https://kurdlove-admin-staging.pages.dev/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(page.status, 200);
    const htmlSha256 = sha(Buffer.from(await page.arrayBuffer()));
    const deliveryEvidence = 'docs/verification/c03-safety-queue-2026-10-20/hosted/delivery.json';
    const delivery = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', deliveryEvidence), 'utf8'));
    assert.equal(htmlSha256, delivery.htmlSha256, 'Hosted HTML differs from the verified deployment evidence');
    const sourceFiles = ['apps/web/app/admin/moderationClient.ts', 'apps/web/app/admin/useModerationActions.tsx',
      'supabase/functions/_shared/moderation.ts'];
    save('completion', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_ACTUAL_COMMIT_LOST_REPLY_SAME_ID_RETRY',
      requestId: committed.requestId, reportId: REPORT, method: read('hold-result'), observation,
      initialAudit: before.allAudit.length, finalAudit: final.allAudit.length,
      initialReceipts: before.receipts.length, finalReceipts: final.receipts.length,
      confirmedCommitWrites: 1, additionalRetryWrites: 0, activeTestQueries,
      exactCommandReceiptBinding: true, finalProduct: final, hostedHtmlSha256: htmlSha256, deliveryEvidence,
      localSources: sourceFiles.map(file => ({ file, sha256: sha(fs.readFileSync(path.resolve(__dirname, '..', file))) })),
      limits: ['Actual hosted request was interrupted by a section change while waiting on the private QA row; server commit was independently observed before retry.',
        'Not a simulated database receipt, physical network outage, mobile test or proof of expired-role Auth.',
        'Only one existing private QA report was submitted with its unchanged rejected status; no production or frontend/backend deployment occurred.'] });
    console.log(JSON.stringify({ status: 'PASS_ACTUAL_COMMIT_LOST_REPLY_SAME_ID_RETRY',
      audit: final.allAudit.length, receipts: final.receipts.length, retryWrites: 0, activeTestQueries }));
    return;
  }
  if (mode === 'self-test') {
    const before = JSON.parse(fs.readFileSync(path.join(OUT, '../c03-revoked-session-2026-10-20/hosted-acceptance.json'), 'utf8')).product;
    validateBaseline(before);
    const after = structuredClone(before);
    after.allAudit.push({ ...structuredClone(before.allAudit.at(-1)), id: 'test-audit' });
    after.allEvents.push({ ...structuredClone(before.allEvents.at(-1)), id: 'test-event', previous_status: 'rejected' });
    const receipt = structuredClone(before.receipts.at(-1));
    receipt.request_id = receipt.receipt.requestId = '00000000-0000-4000-8000-000000000123';
    after.receipts.push(receipt);
    assert.equal(verifyWrite(before, after), receipt.request_id);
    const mutations = [
      s => { s.sessions = []; },
      s => { s.receipts.pop(); },
      s => { s.receipts.push(structuredClone(receipt)); },
      s => { s.receipts.at(-1).actor_id = 'other'; },
      s => { s.receipts.at(-1).receipt.requestId = 'other'; },
      s => { s.receipts.at(-1).receipt.operation = 'content'; },
      s => { s.allAudit.at(-1).target_id = 'other'; },
      s => { s.allEvents.at(-1).previous_status = 'approved'; },
      s => { s.post.visibility = 'public'; },
      s => { s.stableAuth.sha256 = 'changed'; },
      s => { s.tables['public.profiles'].sha256 = 'changed'; },
    ];
    for (const mutate of mutations) {
      const copy = structuredClone(after); mutate(copy); assert.throws(() => verifyWrite(before, copy));
    }
    console.log(JSON.stringify({ status: 'PASS', checks: mutations.length + 2, network: false }));
    return;
  }
  if (mode === 'hold') return hold();
  if (mode === 'before') {
    assert.equal(fs.existsSync(path.join(OUT, 'before.json')), false);
    const state = await snapshot();
    const previous = JSON.parse(fs.readFileSync(path.join(OUT, '../c03-revoked-session-2026-10-20/hosted-acceptance.json'), 'utf8')).product;
    compare(previous, state, 0, 'rejected');
    validateBaseline(state);
    save('before', state);
    console.log(JSON.stringify({ status: 'PASS_BASELINE', audit: 31, receipts: 14, sessions: 1 }));
    return;
  }
  assert.ok(['after-commit', 'after-retry'].includes(mode));
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Preserve prior acceptance evidence');
  const state = await snapshot();
  let requestId;
  if (mode === 'after-commit') {
    assert.equal(read('hold-result').status, 'QA_LOCK_RELEASED_AFTER_OBSERVED_EXECUTE');
    requestId = verifyWrite(read('before'), state);
  } else {
    const committed = read('after-commit');
    compare(committed.product, state, 0, 'rejected');
    requestId = committed.requestId;
    assert.ok(state.receipts.some(row => row.request_id === requestId));
  }
  save(mode, { taskId: 'C03', at: new Date().toISOString(), status: 'PASS_DATABASE_PRESERVATION',
    requestId, product: state, audit: state.allAudit.length, receipts: state.receipts.length,
    limits: ['Actual browser pending/same-ID retry observations are recorded separately, not inferred from SQL.'] });
  console.log(JSON.stringify({ status: 'PASS_DATABASE_PRESERVATION', mode, requestId,
    audit: state.allAudit.length, receipts: state.receipts.length }));
}

if (require.main === module) main().catch(error => {
  console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_LOST_RESPONSE_${error.code || 'FAILED'}`);
  process.exitCode = 1;
});
module.exports = { validateBaseline, verifyWrite };
