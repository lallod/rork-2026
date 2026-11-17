const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');
const { connection } = require('./integration-assurance-stage.cjs');
const stage = require('./admin-data-edit-stage.cjs');

const root = path.resolve(__dirname, '..');
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fileHash = file => hash(fs.readFileSync(path.join(root, file)));

async function complete() {
  const first = read(stage.base + '/preflight.json');
  const verified = read(stage.base + '/preflight-verified.json');
  const rehearsal = read(stage.base + '/rehearsal.json');
  assert.equal(first.issues.length, 1);
  assert.equal(first.issues[0].field, 'region_preferences');
  assert.equal(verified.status, 'READ_ONLY_SCHEMA_PREFLIGHT_PASS');
  assert.equal(verified.columnChecks.length, 243);
  assert.equal(verified.explainChecks.length, 42);
  assert.ok(verified.columnChecks.every(row => row.compatible));
  assert.ok(verified.explainChecks.every(row => row.passed));
  assert.equal(rehearsal.status, 'STAGING_ROLLBACK_REHEARSAL_PASS');
  assert.equal(rehearsal.checks.length, 45);
  assert.ok(rehearsal.checks.every(row => row.passed));
  assert.equal(new Set(rehearsal.checks.map(row => row.name)).size, 45);
  assert.equal(rehearsal.cleanupVerified, true);
  assert.equal(rehearsal.rollbackAcknowledged, true);
  assert.equal(rehearsal.committed, false);
  assert.deepEqual(rehearsal.after, rehearsal.before);
  assert.deepEqual(rehearsal.sequencesAfter, rehearsal.sequencesBefore);
  assert.equal(Object.keys(rehearsal.after.data).length, 124);
  assert.equal(rehearsal.after.admins.count, 1);
  assert.deepEqual(stage.sources(), rehearsal.packageSources);
  for (const row of rehearsal.testSources) assert.equal(fileHash(row.file), row.sha256);
  const db = connection(), accountState = {};
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await stage.identify(db);
    const selected = Object.keys(rehearsal.after.data).filter(name => name === 'public.profiles' || name.startsWith('auth.'));
    assert.equal(selected.length, 8);
    for (const name of selected) {
      accountState[name] = (await db.query(`select count(*)::int count,
        encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256
        from ${name.split('.').map(stage.q).join('.')} t`)).rows[0];
      assert.deepEqual(accountState[name], rehearsal.after.data[name], 'Account state differs after the rejected login');
    }
  } finally { await db.query('rollback').catch(() => {}); await db.end().catch(() => {}); }
  stage.save('completion', {
    schemaVersion: 1, taskId: 'C03', recordedAt: new Date().toISOString(),
    status: 'ACTUAL_STAGING_SCHEMA_AND_ROLLBACK_REHEARSAL_DELIVERED_NOT_ACTIVATED',
    evidence: ['preflight.json','preflight-verified.json','rehearsal.json'].map(name => ({ file: stage.base + '/' + name,
      sha256: fileHash(stage.base + '/' + name) })),
    unchangedProductSources: stage.sourceEvidence.finalSources,
    schemaReview: { configurations: 28, tables: 29, compatibleColumns: 243, explainedStatements: 42,
      firstObservationPreserved: true, checkerCorrectionOnly: 'Enum-array metadata was missing from the checker. Actual four-region values and rejection of an invalid value pass against the existing database type. No product change.' },
    rehearsal: { passed: 45, failed: 0, actualStagingDatabase: true,
      coverage: ['Three representative master/profile/content writes with exact actor-bound audit and receipts.',
        'Same request replay, receipt-only recovery and changed-command rejection.',
        'Pending receipt fences delayed original writes for all three operations.',
        'Audit and receipt failures roll back each of the three operations.',
        'Ordinary actor denial, unlisted field denial, anon/authenticated RPC denial and private receipt-table denial.',
        'Existing category guard retained; actual enum-array conversion validates the earlier checker gap.'],
      independentCleanup: { schemaAndTablesPreserved: 124, adminAccounts: 1, sequencesPreserved: true,
        candidateNamespaceAbsent: true, candidateRpcAbsent: true, committed: false },
      limits: rehearsal.limits },
    browserObservation: { origin: 'https://kurdlove-admin-staging.pages.dev/admin/',
      visibleInitialState: 'Admin login form, no existing authenticated session.', attempts: 1,
      visibleResult: 'Invalid login credentials', successfulLogin: false,
      passwordFieldCleared: true, agentCreatedTabClosed: true, originalUserTabsPreserved: true,
      noPasswordRecoveryOrCredentialChange: true, accountStatePreservedAfterAttempt: accountState,
      boundary: 'No retry with other credentials, no new administrator, no security relaxation. Hosted authenticated acceptance remains unavailable until a valid existing-admin session is available.' },
    remainingWithinC03: [
      'Prepare and deliver the matched additive SQL, three Edge handlers and admin candidate with recovery of the previous artifacts, then perform bounded hosted edit/audit/receipt acceptance. Do not activate only part of the package.',
      'The hosted authenticated acceptance needs a valid session for the one existing administrator; a failed login is not a reason to repeat password attempts or weaken access.',
      'Separate real Auth role-transition evidence still requires the previously documented isolated surface or owner decision; this SQL-role rehearsal does not close it.',
    ],
    priorAcceptedTestsReusedNotRerun: ['298 isolated database/client checks','9 isolated browser checks',
      '52 moderation regressions','10 operator regressions','Previously accepted moderation/operator flows'],
    unchanged: ['Member application and Android 35/web candidate 65f88812e333','Only administrator, account roles and MFA',
      'Deployed SQL, Edge handlers and frontend','Dependencies and lockfiles','Locked plan scope and 32 stable task IDs'],
    noDeploymentCommitPushPurchase: true, milestoneM1Achieved: false,
    authority: 'PLAN.md current remainder only. This file is verification evidence, not a separate plan.',
  });
  console.log('C03 actual schema, 45 rollback checks and eight unchanged account-state hashes recorded. No activation.');
}

function inventoryReview(accept) {
  const acceptancePath = path.join(root, 'docs/i18n/current-inventory-acceptance.json');
  const previous = JSON.parse(fs.readFileSync(acceptancePath, 'utf8'));
  assert.equal(previous.evidence, 'docs/verification/rea-admin-edit-2026-10-22/inventory-review.json');
  const oldBase = 'docs/verification/rea-admin-edit-2026-10-22/inventory';
  const newBase = stage.base + '/inventory';
  const inspection = read(newBase + '/inspection.json');
  const normalizedHash = value => hash(value.replaceAll('\r\n', '\n'));
  const unzip = (directory, name) => zlib.gunzipSync(fs.readFileSync(path.join(root, directory, name + '.gz'))).toString('utf8');
  for (const old of previous.files) {
    const current = inspection.files.find(row => row.name === old.name);
    assert.equal(normalizedHash(unzip(oldBase, old.name)), old.currentSha256);
    assert.equal(current.previousAcceptedSha256, old.currentSha256);
    assert.equal(current.historicalSha256, old.historicalSha256);
    assert.equal(normalizedHash(unzip(newBase, old.name)), current.currentSha256);
    assert.equal(normalizedHash(fs.readFileSync(path.join(root, 'docs/i18n', old.name), 'utf8')), old.historicalSha256);
  }
  const counts = directory => {
    const result = new Map();
    for (const row of parse(unzip(directory, 'translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })) {
      const key = JSON.stringify([row.file,row.source_text,row.kind,row.disposition,row.reason]);
      result.set(key, (result.get(key) || 0) + 1);
    }
    return result;
  };
  const before = counts(oldBase), after = counts(newBase);
  const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const delta = (after.get(key) || 0) - (before.get(key) || 0);
    if (!delta) return [];
    const [file, sourceText, kind, disposition, reason] = JSON.parse(key);
    return [{ file, sourceText, kind, disposition, reason, delta }];
  });
  assert.ok(changes.length > 0);
  assert.ok(changes.every(row => row.file === 'apps/web/app/admin/launch-status.generated.json'), 'Unexpected product text change');
  const app = inspection.files.find(row => row.name === 'translation-worklist-user-app.csv');
  assert.equal(app.currentSha256, app.previousAcceptedSha256);
  if (!accept) {
    stage.save('inventory-review', { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02','C02','C03'],
      previousEvidence: previous.evidence, previousSnapshot: oldBase + '/', currentSnapshot: newBase + '/',
      changes, approved: false, historicalCsvsPreserved: true,
      purpose: 'Only the generated administrative plan status changed. Member application and its translation worklist are unchanged; this is not new translation-quality or language activation acceptance.' });
  } else {
    const report = read(stage.base + '/inventory-review.json');
    assert.equal(report.approved, true);
    assert.deepEqual(report.changes, changes);
    const next = { ...previous, date: '2026-10-22', evidence: stage.base + '/inventory-review.json',
      files: inspection.files.map(({ name,historicalSha256,currentSha256 }) => ({ name,historicalSha256,currentSha256 })) };
    const temporary = acceptancePath + '.c03-stage.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next,null,2) + '\n', { flag: 'wx' });
      fs.renameSync(temporary, acceptancePath);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, differenceRows: changes.length, files: [...new Set(changes.map(row => row.file))] }));
}

const action = process.argv[2];
(action === 'complete' ? complete() : action === 'inventory' ? Promise.resolve().then(() => inventoryReview(false))
  : action === 'accept-inventory' ? Promise.resolve().then(() => inventoryReview(true)) : Promise.reject(new Error('Unknown action')))
  .catch(error => { console.error(error instanceof assert.AssertionError ? 'C03_REVIEW_ASSERTION_FAILED' : error.code || 'C03_REVIEW_FAILED'); process.exitCode = 1; });
