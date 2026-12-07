const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');

const root = path.resolve(__dirname, '..');
const base = 'docs/verification/rea-admin-edit-2026-10-22';
const output = path.join(root, base);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const fileHash = file => hash(fs.readFileSync(path.join(root, file)));
const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
const write = (name, value) => fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

function complete() {
  const native = read(base + '/native-verified.json');
  const browser = read(base + '/browser/result.json');
  const cleanup = read(base + '/native-verified.json.cleanup.json');
  assert.equal(native.passed, 298); assert.equal(native.failed, 0);
  assert.equal(browser.passed, 9); assert.equal(browser.failed, 0);
  assert.equal(cleanup.stopped, true); assert.equal(cleanup.removed, true);
  for (const evidence of [native, browser]) {
    for (const row of evidence.sources) assert.equal(fileHash(row.file), row.sha256, row.file);
  }
  const prior = read('docs/verification/rea-cleanup-2026-10-22/inventory.json');
  const removed = read('docs/verification/rea-cleanup-2026-10-22/removal-preflight.json').files.map(row => row.file);
  const appFiles = prior.files.filter(row => row.file.startsWith('rork-2026-main/expo/') && !removed.includes(row.file));
  for (const row of appFiles) assert.equal(fileHash(row.file), row.sha256, row.file);
  const accepted = [
    'apps/web/app/admin/moderationClient.ts',
    'apps/web/app/admin/ModerationConfirmation.tsx',
    'apps/web/app/admin/ModerationConfirmation.module.css',
    'apps/web/app/admin/OperatorProfile.tsx',
    'apps/web/app/admin/OperatorProfile.module.css',
    'apps/web/app/admin/operatorProfileModel.ts',
    'apps/web/app/admin/operatorProfileEditor.ts',
    'supabase/functions/_shared/moderation.ts',
    'supabase/candidates/c03-moderation-transactions/operations.sql',
    'supabase/candidates/c03-moderation-transactions/replay.sql',
    'supabase/candidates/c01-operator-profile/storage.sql',
  ].map(file => {
    const before = prior.files.find(row => row.file === file);
    assert.ok(before, file); assert.equal(fileHash(file), before.sha256, file);
    return { file, sha256: before.sha256 };
  });
  const checks = [];
  for (const args of [
    ['scripts/admin-data-edit-catalog.cjs'],
    ['scripts/implementation-integrity-check.cjs'],
    ['scripts/admin-moderation-confirmation-check.cjs'],
    ['scripts/operator-profile-check.cjs'],
    ['node_modules/typescript/bin/tsc', '--project', 'apps/web/tsconfig.json', '--noEmit', '--incremental', 'false'],
  ]) {
    const started = Date.now();
    const stdout = execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 300_000, maxBuffer: 4 * 1024 * 1024 });
    checks.push({ command: ['node', ...args].join(' '), passed: true, durationMs: Date.now() - started, output: stdout.trim() });
    console.log(`PASS ${args[0]}`);
  }
  const priorEvidence = [
    'docs/verification/rea-local-2026-10-22/installation.json',
    'docs/verification/rea-mobile-2026-10-22/completion.json',
    'docs/verification/rea-security-2026-10-22/review.json',
    'docs/verification/rea-admin-2026-10-22/completion.json',
    'docs/verification/rea-cleanup-2026-10-22/completion.json',
  ].map(file => ({ file, sha256: fileHash(file), reusedNotRerun: true }));
  write('completion.json', {
    schemaVersion: 1, observedAt: new Date().toISOString(), taskIds: ['C03', 'C04', 'C06'], bolk: 6,
    result: 'local-atomic-editor-repair-and-bounded-rea-review-delivered-hosted-acceptance-pending',
    reproducedDefect: {
      evidence: 'docs/verification/rea-admin-2026-10-22/audit-reproduction.json',
      sha256: fileHash('docs/verification/rea-admin-2026-10-22/audit-reproduction.json'),
      affected: ['admin-upsert-master-data', 'admin-update-profile-data', 'admin-update-content-data'],
      severity: 'Audit integrity and ambiguous retry: changes could succeed without a recorded administrator action. No hosted incident or authorization bypass demonstrated.',
    },
    delivered: [
      'Three handlers use one service-only transaction for the edit, actor-bound audit and opaque result receipt; audit/receipt failure rolls back the edit.',
      'The existing 28 editor configurations generate the SQL allowlist. Role, field, owner, lifecycle and parent checks remain enforced; active administrator status is rechecked and locked in the database.',
      'Same actor/request/command replay does not duplicate writes. Receipt-only recovery locks and records not-applied when needed, fencing out a late original request.',
      'Browser persistence contains only operation/request IDs, not edited values or tokens. Pending results survive reload and cannot be silently resubmitted.',
      'The pending result is reachable inside all nine detail drawers as well as the main workspace. Confirmed-save refresh failure is distinguished from an unconfirmed save.',
    ],
    evidence: {
      native: { file: base + '/native-verified.json', passed: native.passed, failed: 0, scope: native.scope },
      cleanup: { file: base + '/native-verified.json.cleanup.json', ...cleanup },
      browser: { file: base + '/browser/result.json', passed: browser.passed, failed: 0, scope: browser.scope, screenshots: browser.screens },
      portable: { file: base + '/local-check.json', passed: 275, supersededForFinalSourceIdentityBy: 'native-verified.json' },
      earlierNativeAttempt: { file: base + '/native-isolated.json', reason: 'One fixture comparison interpreted an SQL date through the local JavaScript timezone. The row read now uses to_jsonb; the final native run passes all 298 tests. Earlier result retained, not relabeled.' },
    },
    finalSources: [...new Map([...native.sources, ...browser.sources].map(row => [row.file, row])).values()],
    checks, acceptedPathsUnchanged: accepted,
    appBoundary: { byteIdenticalRemainingFilesFromBolk5: appFiles.length, baseline: 'docs/verification/rea-cleanup-2026-10-22/inventory.json',
      candidate: '65f88812e333', androidBuild: 35, newBuildOrDeployment: false,
      limit: 'This turn did not change the member app. Earlier EN/Sorani recovery wording remains newer than these existing builds.' },
    reaOverall: {
      status: 'Six bounded review portions delivered; not full application or launch acceptance.', priorEvidence,
      findings: [
        { taskId: 'B01', result: 'Missing incoming-likes test inventory entry fixed; two recovery strings corrected in English/Sorani and the local admin export. No new hosted app release.' },
        { taskId: 'A06', result: 'Missing-profile INSERT role guard reproduced, installed and independently checked in staging during bolk 4; earlier evidence is preserved.' },
        { taskId: 'C03', result: 'The three legacy audit failures are locally repaired and tested here. Actual hosted schema/Edge/browser deployment acceptance remains pending.' },
        { taskId: 'B06', result: 'Four proven-unused source/resource files removed with byte-identical recovery during bolk 5. All 14 duplicate groups and the 11 suspected-unused packages were retained with reasons.' },
      ],
      coverageLimits: ['REA deep data/call-flow analysis was capacity-limited and partial; a parsed source or control count is not runtime acceptance.',
        'No physical iPhone/Android proof, actual network interruption, cleared image-cache acceptance or new provider/legal acceptance is implied.',
        'No arbitrary member data, backup, migration history or private account content was removed.'],
    },
    remainingWithinExistingPlan: [
      { taskId: 'C03', work: 'Check all three SQL candidate files against the actual staging schema/constraints, grant definitions and rollback boundary. Then install them in one transaction before matched Edge/frontend delivery and perform controlled hosted edit/audit/replay acceptance. No deployment occurred here.' },
      { taskId: 'C03', work: 'Separate actual Auth role-transition evidence still needs a suitable isolated Auth surface or the documented owner decision; do not modify the only administrator or create a privileged test account.' },
      { taskId: 'B01', work: 'Existing controlled network/upload interruption, cleared image-cache and native/device acceptance remain open.' },
      { taskId: 'B06', work: 'The three known dependency advisories require suitable upstream correction or documented handling. Existing local patches remain unchanged.' },
      { taskId: 'C04', work: 'Final candidate-specific artifact/security/license acceptance remains at the existing release boundary.' },
      { taskId: 'C06', work: 'Use PLAN.md current remainder columns for provider, owner and physical-device requirements; this report is evidence, not another task queue.' },
    ],
    unchanged: ['One existing administrator and provider MFA', 'Staging/production data, settings and deployed functions', 'Accepted moderation/operator source paths listed above', 'Dependencies and lockfiles'],
    noCommitPushDeploymentPurchase: true, milestoneM1Achieved: false, noNewPlanOrScope: true,
  });
  console.log('REA bolk 6 local repair and consolidated evidence recorded. Hosted C03 acceptance and existing M1 remainders stay open.');
}

function inventoryReview(accept) {
  const acceptanceFile = path.join(root, 'docs/i18n/current-inventory-acceptance.json');
  const previous = JSON.parse(fs.readFileSync(acceptanceFile, 'utf8'));
  assert.equal(previous.evidence, 'docs/verification/rea-cleanup-2026-10-22/inventory-review.json');
  const oldDir = path.join(root, 'docs/verification/rea-cleanup-2026-10-22/inventory');
  const newDir = path.join(output, 'inventory');
  const inspection = read(base + '/inventory/inspection.json');
  const normalizedHash = value => hash(value.replaceAll('\r\n', '\n'));
  const unzip = (directory, name) => zlib.gunzipSync(fs.readFileSync(path.join(directory, name + '.gz'))).toString('utf8');
  for (const entry of previous.files) {
    const current = inspection.files.find(row => row.name === entry.name);
    assert.equal(normalizedHash(unzip(oldDir, entry.name)), entry.currentSha256);
    assert.equal(current.previousAcceptedSha256, entry.currentSha256);
    assert.equal(current.historicalSha256, entry.historicalSha256);
    assert.equal(normalizedHash(unzip(newDir, entry.name)), current.currentSha256);
    assert.equal(normalizedHash(fs.readFileSync(path.join(root, 'docs/i18n', entry.name), 'utf8')), entry.historicalSha256);
  }
  const counts = directory => {
    const result = new Map();
    for (const row of parse(unzip(directory, 'translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })) {
      const key = JSON.stringify([row.file, row.source_text, row.kind, row.disposition, row.reason]);
      result.set(key, (result.get(key) || 0) + 1);
    }
    return result;
  };
  const before = counts(oldDir), after = counts(newDir);
  const changes = [...new Set([...before.keys(), ...after.keys()])].flatMap(key => {
    const delta = (after.get(key) || 0) - (before.get(key) || 0);
    if (!delta) return [];
    const [file, sourceText, kind, disposition, reason] = JSON.parse(key);
    return [{ file, sourceText, kind, disposition, reason, delta }];
  });
  const allowed = new Set([
    'apps/web/app/admin/launch-status.generated.json', 'apps/web/app/admin/page.tsx',
    'apps/web/app/admin/dataEditClient.ts', 'apps/web/app/admin/useDataEdits.tsx',
    'supabase/functions/_shared/admin-data-edit.ts',
    'supabase/functions/admin-upsert-master-data/index.ts',
    'supabase/functions/admin-update-profile-data/index.ts',
    'supabase/functions/admin-update-content-data/index.ts',
  ]);
  assert.ok(changes.length > 0);
  assert.ok(changes.every(row => allowed.has(row.file)), 'Text changes outside the bounded C03 edit');
  const appWorklist = inspection.files.find(row => row.name === 'translation-worklist-user-app.csv');
  assert.ok(appWorklist);
  assert.equal(appWorklist.currentSha256, appWorklist.previousAcceptedSha256);
  const reportFile = path.join(output, 'inventory-review.json');
  if (!accept) {
    write('inventory-review.json', { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02', 'C02', 'C03'],
      previousEvidence: previous.evidence, previousSnapshot: 'docs/verification/rea-cleanup-2026-10-22/inventory/',
      currentSnapshot: base + '/inventory/', changes, approved: false, historicalCsvsPreserved: true,
      purpose: 'Review new admin-only save/recovery labels, replaced private editor errors and the plan snapshot. No member-app text changed; this is not Sorani translation quality or hosted language activation acceptance.',
    });
  } else {
    const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
    assert.equal(report.approved, true); assert.deepEqual(report.changes, changes);
    const next = { ...previous, date: '2026-10-22', evidence: base + '/inventory-review.json',
      files: inspection.files.map(({ name, historicalSha256, currentSha256 }) => ({ name, historicalSha256, currentSha256 })) };
    const temporary = acceptanceFile + '.rea-admin-edit.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      fs.renameSync(temporary, acceptanceFile);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, differenceRows: changes.length, files: [...new Set(changes.map(row => row.file))] }));
}

const action = process.argv[2];
if (action === 'complete') complete();
else if (action === 'inventory') inventoryReview(false);
else if (action === 'accept-inventory') inventoryReview(true);
else throw new Error('Expected complete, inventory or accept-inventory.');
