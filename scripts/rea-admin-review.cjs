const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');

const root = path.resolve(__dirname, '..');
const base = 'docs/verification/rea-admin-2026-10-22/';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const json = name => JSON.parse(read(base + name + '.json'));
const source = json('source');
const contracts = json('contracts');

const notes = {
  'apps/web/app/admin/integrationAssuranceClient.ts': {
    status: 'closed-wrapper-set',
    finding: 'Two fixed wrappers select the integration read/record RPC. Replies are actor/project-bound, with a timeout and same-command retry. Private schema access is denied to ordinary roles.',
  },
  'apps/web/app/admin/moderationClient.ts': {
    status: 'closed-endpoint-map',
    finding: 'Content/report/safety operations select three fixed endpoints. Actor verification, project/actor pending journal and command-bound receipts remain in the accepted transaction path.',
  },
  'apps/web/app/admin/page.tsx': {
    status: 'source-traced-not-runtime-acceptance',
    finding: 'countRows callers use literal table names. Master-data reads use the local configuration array. Admin media previews use database bucket/path metadata with signed URLs; Storage authorization remains the server boundary. Counts and previews do not prove edit or immediate-revocation semantics.',
  },
  'supabase/candidates/c02-language-release/auth.ts': {
    status: 'false-positive-not-database-call',
    finding: 'Uint8Array.from decodes JWT bytes. It is not Supabase.from. Candidate presence does not imply deployment.',
  },
  'supabase/functions/admin-synthetic-user-preflight/index.ts': {
    status: 'admin-only-dynamic-storage-read',
    finding: 'requireActiveAdmin precedes request processing. Bucket/path originate in an admin candidate. Validation flags non-profile buckets but the storage existence lookup still uses the submitted bucket; it is not a literal bucket allowlist. No anonymous/member write or account creation is performed by this preflight.',
  },
  'supabase/functions/admin-update-content-data/index.ts': {
    status: 'fixed-table-map-with-confirmed-audit-gap',
    finding: 'Real active-owner checks and target-type branches select fixed tables; edited fields are whitelisted. The separate audit insert ignores its result: reproduced locally, tracked in C03.',
  },
  'supabase/functions/admin-update-profile-data/index.ts': {
    status: 'fixed-section-map-with-confirmed-audit-gap',
    finding: 'requireActiveAdmin plus an active non-synthetic target check precede fixed section table/update/upsert selection. Fields are whitelisted. The separate audit insert ignores its result: reproduced locally, tracked in C03.',
  },
  'supabase/functions/admin-upsert-master-data/index.ts': {
    status: 'fixed-table-map-with-confirmed-audit-gap',
    finding: 'requireActiveAdmin precedes a fixed field/table whitelist; membership plans and feature flags require super_admin. Inherited configuration keys fail during payload validation, not an arbitrary table selection. The separate audit insert ignores its result: reproduced locally, tracked in C03.',
  },
  'supabase/functions/process-account-deletions/index.ts': {
    status: 'server-claimed-storage-targets',
    finding: 'Worker-secret or real superadmin gate, parsed request scope and claimed-ID assertion precede removal. Bucket/path values come from assets and variants for the claimed account. No deletion worker is invoked by this review.',
  },
  'supabase/functions/process-media-deletions/index.ts': {
    status: 'server-claimed-storage-targets',
    finding: 'Worker-secret or real superadmin gate, enabled/production-ready flag and claimed-ID assertion precede removal. Bucket/path values come from the claimed media queue and variants. No flag is enabled and no deletion worker invoked.',
  },
  'supabase/functions/resolve-profile-media/index.ts': {
    status: 'authenticated-rpc-derived-storage-targets',
    finding: 'Validated user and bounded photo IDs feed resolve_profile_photo_media using the caller token. Only returned bucket/path rows reach signing; request-supplied arbitrary paths are not accepted. Profile image TTL is 300 seconds; this is distinct from the 3600-second private-chat attachment evidence.',
  },
};

function main() {
  assert.equal(fs.existsSync(path.join(root, base, 'completion.json')), false, 'Preserve completed evidence');
  for (const row of [...source.sources, ...source.sqlSources]) assert.equal(hash(fs.readFileSync(path.join(root, row.file))), row.sha256, row.file);
  assert.equal(source.unresolvedCalls.length, 18);
  const dynamicCalls = source.unresolvedCalls.map(row => {
    assert.ok(Object.hasOwn(notes, row.file), `Unreviewed call: ${row.file}:${row.line}`);
    return { ...row, ...notes[row.file] };
  });
  assert.equal(dynamicCalls.filter(row => row.status === 'false-positive-not-database-call').length, 1);
  assert.equal(contracts.functions.length, 57); assert.equal(contracts.missing.length, 0);
  const unmatched = contracts.functions.filter(row => !row.exactSourceMatches.length);
  assert.equal(unmatched.length, 1);
  assert.equal(unmatched[0].name, 'service_record_revenuecat_transaction');
  const original = 'supabase/migrations/202608020016_revenuecat_event_log_ownership.sql';
  const patch = 'supabase/migrations/202608020017_revenuecat_event_constraint_target.sql';
  const body = read(original).replace(/\r\n/g, '\n').match(/\bas \$\$([\s\S]*?)\$\$;/)?.[1];
  assert.ok(body);
  const patchSource = read(patch);
  const oldTarget = patchSource.match(/old_conflict_target constant text := '([^']+)'/)?.[1];
  const newTarget = patchSource.match(/new_conflict_target constant text := '([^']+)'/)?.[1];
  assert.ok(oldTarget && newTarget);
  assert.equal(body.split(oldTarget).length - 1, 2);
  const migratedBodyHash = hash(body.replaceAll(oldTarget, newTarget));
  assert.equal(migratedBodyHash, unmatched[0].bodySha256, 'Installed body must match the ordered migrations exactly');
  const install = json('profile-installed'), verify = json('profile-post-install'), rehearsal = json('profile-rehearsal');
  assert.equal(install.status, 'INSTALLED_AND_READBACK_PASS');
  assert.equal(verify.status, 'INDEPENDENT_CONNECTION_PASS');
  assert.equal(rehearsal.status, 'ROLLED_BACK_PASS');
  for (const report of [install, verify, rehearsal]) {
    assert.equal(report.checks.length, 7); assert.ok(report.checks.every(check => check.passed));
    assert.equal(report.protectedStatePreserved, true);
  }
  assert.equal(install.candidateSha256, verify.candidateSha256);
  const audit = json('audit-reproduction');
  assert.equal(audit.status, 'REPRODUCED_LOCAL_ONLY'); assert.equal(audit.results.length, 9);
  for (const row of audit.results) assert.equal(row.sourceSha256, source.sources.find(file => file.file === row.file).sha256);
  const report = {
    schemaVersion: 1, completedAt: new Date().toISOString(), taskIds: ['A06', 'C01', 'C02', 'C03'],
    status: 'BOUNDED_REVIEW_COMPLETE_WITH_ONE_LOCAL_FINDING_OPEN',
    sourceFingerprint: source.sourceFingerprint,
    sources: { selected: source.sources.length, parsedCode: source.sources.filter(row => row.parsedCode).length,
      sqlFingerprints: source.sqlSources.length, staticCallSites: source.calls.length, dynamicCallSites: dynamicCalls.length,
      handlerAttributes: source.handlerFiles.reduce((sum, row) => sum + row.handlers, 0), secretPatternHits: source.secretPatternFindings.length },
    rea: { evidence: base + 'analysis.json', semanticStatus: 'partial', completeDataFlowProven: false },
    databaseContractRead: {
      evidence: base + 'contracts.json', target: contracts.target, requested: 57, installed: 57, literalBodyMatches: 56,
      composedMigrationMatch: { name: unmatched[0].name, sources: [original, patch], installedAndComposedBodySha256: migratedBodyHash },
      allInspectedAdminFunctionsDenyAnon: contracts.functions.filter(row => row.name.startsWith('admin_')).every(row => !row.anon_execute),
      limits: contracts.limits,
    },
    dynamicCalls,
    reviewedBoundaries: [
      { taskId: 'C01', surface: 'Launch Center/operator/integration metadata',
        result: 'Plan evidence remains separate from operational verification. Operator saves require real superadmin, expected revision, command binding and audit. Existing 19-field hosted acceptance retained. Integration exports use public identifiers; secret-like values rejected. Legacy environment=production row label does not override the explicitly bound Supabase project.',
        evidence: ['apps/web/app/admin/ProviderIntegrations.tsx', 'apps/web/app/admin/providerMetadata.ts',
          'apps/web/app/admin/LaunchCenter.tsx', 'supabase/candidates/c01-integration-assurance/storage.sql',
          'docs/verification/c01-operator-profile-2026-10-21/browser/completion.json'] },
      { taskId: 'C02', surface: 'Excel and language draft/release',
        result: 'ZIP/workbook limits, external relationship/macro/formula rejection and source/receipt bindings reviewed. Exports use source catalog text, not member records or provider secrets. Dedicated language access is intentionally separate from public RPC grants. Local candidate presence is not hosted activation. Existing Excel download/import and end-to-end hosted release remainders remain open.',
        evidence: ['apps/web/app/admin/languageImport.ts', 'apps/web/app/admin/languageWorkbook.ts',
          'supabase/candidates/c02-language-drafts/gateway.ts', 'supabase/candidates/c02-language-drafts/handler.ts'] },
      { taskId: 'C03', surface: 'Moderation and legacy editing',
        result: 'Accepted moderation transaction, receipt, conflict and same-ID retry paths preserved. Three separate legacy editor handlers have a locally reproduced audit-failure false-success defect. No actual admin role transition performed; that existing remainder remains open.',
        evidence: ['apps/web/app/admin/moderationClient.ts', base + 'audit-reproduction.json'] },
    ],
    corrected: [{ taskId: 'A06', issue: 'Conditional profile INSERT role gap',
      result: 'One restrictive policy installed in staging. Seven SQL-role probes passed during rehearsal, installation and a separate post-install connection. All attempted rows were rejected; no Auth account was created. Existing profile/Auth/session/MFA data, other policies and grants preserved.',
      evidence: [base + 'profile-preflight.json', base + 'profile-rehearsal.json', base + 'profile-installed.json', base + 'profile-post-install.json'],
      limits: verify.limits, rollback: install.rollback }],
    openFinding: { taskId: 'C03', severity: 'P2', evidence: base + 'audit-reproduction.json',
      affected: ['admin-upsert-master-data', 'admin-update-profile-data', 'admin-update-content-data'],
      consequence: 'A saved change can be acknowledged without its required audit record. A client retry can also repeat the already saved change.',
      next: 'Use bolk 6 within C03 for atomic edit/audit and retry-safe acknowledgement; retain all completed moderation/operator evidence.',
      hostedFailureReproduced: false },
    browser: { observation: 'Hosted staging admin opened to the login screen. No login attempted; no provider production page selected or changed.',
      authenticatedAcceptance: false },
    changes: { stagingPolicyInstalled: true, runtimeCodeEdited: false, productionChanged: false,
      frontendPublished: false, newAccounts: false, credentialsChanged: false, providerSettingsChanged: false },
    retainedLimits: ['REA graph is partial and capacity-limited, not a complete control-to-server proof or security certification.',
      'SQL body matching is not full schema, argument, Edge deployment or browser runtime parity.',
      'The source secret-pattern check is not proof that every possible secret is absent.',
      'No new native/physical, network-interruption or cold-cache acceptance. Existing B01/C02/C03/C04/H task remainders stay open.',
      'Profile policy activation is recorded as a staging candidate, not a production migration or a publication.'],
    nextBolk: 5,
  };
  assert.equal(report.databaseContractRead.allInspectedAdminFunctionsDenyAnon, true);
  for (const boundary of report.reviewedBoundaries) for (const file of boundary.evidence) assert.ok(fs.existsSync(path.join(root, file)), file);
  fs.writeFileSync(path.join(root, base, 'completion.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, selectedFiles: report.sources.selected, functionsMatched: 57,
    dynamicCallsReviewed: dynamicCalls.length, newLocalFindingsOpen: 1, stagingRoleGuard: 'verified', nextBolk: 5 }));
}
function inventoryReview(accept) {
  const acceptanceFile = 'docs/i18n/current-inventory-acceptance.json';
  const previous = JSON.parse(read(acceptanceFile));
  assert.equal(previous.evidence, 'docs/verification/rea-security-2026-10-22/inventory-review-final.json');
  const oldDir = 'docs/verification/rea-security-2026-10-22/inventory-final/';
  const newDir = base + 'inventory/';
  const inspection = JSON.parse(read(newDir + 'inspection.json'));
  const normalizedHash = value => hash(value.replace(/\r\n/g, '\n'));
  const unzip = file => zlib.gunzipSync(fs.readFileSync(path.join(root, file))).toString('utf8');
  for (const entry of previous.files) {
    const current = inspection.files.find(row => row.name === entry.name);
    assert.equal(normalizedHash(unzip(oldDir + entry.name + '.gz')), entry.currentSha256);
    assert.equal(current.previousAcceptedSha256, entry.currentSha256);
    assert.equal(current.historicalSha256, entry.historicalSha256);
    assert.equal(normalizedHash(unzip(newDir + entry.name + '.gz')), current.currentSha256);
    assert.equal(normalizedHash(read('docs/i18n/' + entry.name)), entry.historicalSha256);
  }
  const counts = directory => {
    const result = new Map();
    for (const row of parse(unzip(directory + 'translation-source-occurrences.csv.gz'), { columns: true, skip_empty_lines: true })) {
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
  assert.ok(changes.length > 0);
  assert.ok(changes.every(row => row.file === 'apps/web/app/admin/launch-status.generated.json'),
    'Only reviewed plan-snapshot text may change in this acceptance');
  const reviewFile = base + 'inventory-review.json';
  if (!accept) {
    const report = { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02', 'C02'],
      previousEvidence: previous.evidence, previousSnapshot: oldDir, currentSnapshot: newDir,
      purpose: 'Plan snapshot text reconciliation only, not translation quality, app runtime or release acceptance.',
      changes, approved: false, historicalCsvsPreserved: true };
    fs.writeFileSync(path.join(root, reviewFile), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  } else {
    const report = JSON.parse(read(reviewFile));
    assert.equal(report.approved, true); assert.deepEqual(report.changes, changes);
    const next = { ...previous, date: '2026-10-22', evidence: reviewFile,
      files: inspection.files.map(({ name, historicalSha256, currentSha256 }) => ({ name, historicalSha256, currentSha256 })) };
    const destination = path.join(root, acceptanceFile), temporary = destination + '.rea-admin.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      fs.renameSync(temporary, destination);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, differenceRows: changes.length,
    files: [...new Set(changes.map(row => row.file))] }));
}

if (process.argv[2] === 'inventory') inventoryReview(false);
else if (process.argv[2] === 'accept-inventory') inventoryReview(true);
else { assert.equal(process.argv.length, 2); main(); }
