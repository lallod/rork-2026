'use strict';

// Reconcile existing C04 evidence, without rerunning app/CI/native/hosted tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const candidate = '8072c9e2bebadc14652feae7eac475df9fbb8830';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const references = new Map();
function read(file) {
  const bytes = fs.readFileSync(path.join(root, file));
  references.set(file, {file, sha256: hash(bytes)});
  return JSON.parse(bytes);
}
const files = {
  source: 'docs/verification/c04-final-entrances-2026-11-19/source-candidate.json',
  ci: 'docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json',
  android: 'docs/verification/c04-final-entrances-2026-11-19/android-completion.json',
  androidContents: 'docs/verification/c04-final-entrances-2026-11-19/android/artifact-check.json',
  web: 'docs/verification/c04-final-entrances-2026-11-19/completion.json',
  webEnvironment: 'docs/verification/c04-final-entrances-2026-11-19/web/preflight.json',
  priorBindings: 'docs/verification/c04-candidate-binding-2026-11-18/completion.json',
  dependencies: 'docs/verification/c04-candidate146-github-2026-11-17/known-dependencies-review.json',
  dependencyArtifact: 'docs/verification/c04-candidate146-github-2026-11-17/known-dependencies-artifact.json',
  keyResolution: 'docs/verification/c04-staging-key-proof-2026-11-18/resolution.json',
  localWebEntrance: 'docs/verification/c04-web-entry-2026-11-18/completion.json',
  hostedPreparation: 'docs/verification/c04-hosted-preparation-2026-11-23/completion.json',
  hostedTests: 'docs/verification/c04-hosted-preparation-2026-11-23/verification.json',
  screen: 'docs/verification/c04-final-entrances-2026-11-19/control-diagnosis-2026-11-20.json',
};
const e = Object.fromEntries(Object.entries(files).map(([key, file]) => [key, read(file)]));
const manifest = read(e.source.candidate.manifest.file);
assert.equal(references.get(e.source.candidate.manifest.file).sha256, e.source.candidate.manifest.sha256);
assert.equal(manifest.commit, candidate);
for (const key of ['ci', 'android', 'web', 'webEnvironment', 'hostedPreparation', 'hostedTests']) assert.equal(e[key].candidate, candidate, key);
assert.equal(e.ci.conclusion, 'success');
assert.equal(e.ci.steps.length, 22);
assert(e.ci.steps.every(step => step.status === 'completed' && step.conclusion === 'success'));
assert.deepEqual(e.ci.checks.memberFixtureInteractions, {passed: 154, failed: 0, skipped: 0});
assert.equal(e.android.versionCode, 149);
assert.equal(e.android.boundaries.installed, false);
assert.equal(e.android.otherApplicationAndDependencyModuleSourcesUnchanged, true);
assert.equal(e.androidContents.onlyDeclaredSoraniModuleChanged, true);
assert.equal(e.web.packagedFiles, 51);
assert.equal(e.hostedTests.caseCount, 11);
assert(e.hostedTests.cases.every(c => c.result === 'PASS'));
assert.equal(e.keyResolution.result, 'RESOLVED_INVALID_PREFLIGHT_ENDPOINT_PUBLIC_KEY_BOUNDARY_PASSED');
assert.equal(e.webEnvironment.previewEnvironment.EXPO_PUBLIC_REQUIRE_AUTH, 'true');
assert.equal(e.webEnvironment.previewEnvironment.EXPO_PUBLIC_ENABLE_E2E_AUTH, 'false');

const sourceMap = new Map(manifest.files.map(f => [f.file, f]));
const sourceRoot = path.resolve(root, e.source.candidate.directory);
const sourceBinding = [];
function verifySource(file) {
  const entry = sourceMap.get(file);
  if (!entry) return null;
  const fullPath = path.resolve(sourceRoot, file);
  assert(fullPath.startsWith(sourceRoot + path.sep));
  assert.equal(hash(fs.readFileSync(fullPath)), entry.sha256, 'Frozen source changed: ' + file);
  return entry.sha256;
}
function visit(value, field = []) {
  if (!value || typeof value !== 'object') return;
  if (typeof value.file === 'string' && typeof value.sha256 === 'string') {
    const currentSha256 = verifySource(value.file);
    sourceBinding.push({field: field.join('.'), file: value.file, priorSha256: value.sha256, currentSha256,
      disposition: currentSha256 === null ? 'HISTORICAL_ARTIFACT_NOT_SOURCE' : currentSha256 === value.sha256 ? 'UNCHANGED_NAMED_SOURCE' : 'DECLARED_SOURCE_DELTA'});
  }
  for (const [key, item] of Object.entries(value)) if (key !== 'references') visit(item, [...field, key]);
}
visit(e.priorBindings);
const changed = sourceBinding.filter(x => x.disposition === 'DECLARED_SOURCE_DELTA');
assert.deepEqual(changed.map(x => x.file), ['rork-2026-main/expo/lib/i18n/soraniManual.ts']);
assert.deepEqual(e.source.runtimeChanges, changed.map(x => x.file));
assert.equal(sourceBinding.filter(x => x.disposition === 'UNCHANGED_NAMED_SOURCE').length, 114);
assert.deepEqual(sourceBinding.filter(x => x.disposition === 'HISTORICAL_ARTIFACT_NOT_SOURCE').map(x => x.field), ['google.apkBoundBundle']);
const dependencyControls = e.dependencies.packages.flatMap(pkg => pkg.preservedControls.map(control => {
  assert.equal(verifySource(control.file), control.sha256, 'Dependency guard changed');
  return {package: pkg.name, file: control.file, sha256: control.sha256, result: 'PASS'};
}));
assert.equal(dependencyControls.length, 6);

const plan = fs.readFileSync(path.join(root, 'PLAN.md'), 'utf8');
const taskRows = [...plan.matchAll(/^\| ([A-Z]\d{2}) \| ([^|]+) \| ([^|]*) \| ([^|]*) \|$/gm)];
assert.equal(taskRows.length, 32);
assert.equal(taskRows.find(r => r[1] === 'C04')[2], 'DELLEVERT');
const locked = plan.match(/<!-- LOCKED-SCOPE:START -->[\s\S]*?<!-- LOCKED-SCOPE:END -->/);
assert(locked);
const historyStart = plan.indexOf('| Allerede levert | Bevis og avgrensning som beholdes |');
const historyEnd = plan.indexOf('Leveransene gjelder', historyStart);
assert(historyStart >= 0 && historyEnd > historyStart);
const preservedEvidence = plan.slice(historyStart, historyEnd).split(/\r?\n/).slice(2).filter(line => line.startsWith('| ')).map(line => {
  const columns = line.split('|');
  const evidence = [...line.matchAll(/\[([^\]]+)\]\((docs\/[^)]+\.json)\)/g)].map(match => {
    const prior = read(match[2]);
    return {label: match[1], ...references.get(match[2]), recordedResult: prior.result ?? prior.status ?? null};
  });
  assert(evidence.length, 'Retained scope must have evidence');
  return {scope: columns[1].trim(), retainedBoundary: columns[2].trim(), evidence};
});
assert.equal(preservedEvidence.length, 11);

const check = (criterion, result, basis, evidence, limit = null) => ({criterion, result, basis, evidence, ...(limit ? {limit} : {})});
const rounds = [
  {round: 'A', candidate, result: 'BLOCKED', deliveredPart: 'Automated source/CI controls passed; existing human/language/rights gates remain.', checks: [
    check('Exact source and inventory', 'PASS', 'Frozen manifest identifies 3192 files at the CI commit. Only the 115 named binding inputs and six named dependency controls were byte-checked again for this bridge.', [files.source]),
    check('Selected private CI steps', 'PASS', 'All 22 registered job steps completed successfully; no step skipped in this recorded job.', [files.ci]),
    check('Types, lint and active application contracts', 'PASS', 'The successful app:check includes rork:check, TypeScript and Expo lint, plus the named app contracts.', [files.ci], 'Recorded CI result, not a new run or blanket product acceptance.'),
    check('Automated language, secrets, network and route controls', 'PASS', 'Retain successful CI language/secret/network/route guards and fixture coverage.', [files.ci], 'No competent Sorani proofreading or fresh full security audit is implied.'),
    check('Three named dependency controls', 'PASS', 'Six recorded guard/patch files match the frozen candidate; rork:check passed in CI.', [files.dependencies, files.ci], 'The dated dependency review is retained. No advisory refresh, upgrade, full scan or risk waiver.'),
    check('Plan scope and stable task identities', 'PASS', '32 stable task rows and the same locked scope; final plan:check is required after this evidence update.', ['PLAN.md']),
    check('Remaining language, font and distribution-right requirements', 'BLOCKED', 'Competent language/rights acceptance and the named B06/H05/provider obligations remain in the active plan.', ['PLAN.md'], 'Technical notice packaging does not settle rights.'),
  ]},
  {round: 'B', candidate, result: 'BLOCKED', deliveredPart: 'Retain bounded historical member/native/admin evidence; only the unresolved real-user limits remain.', checks: [
    check('Previously delivered bounded flows', 'PASS', 'The eleven retained scope entries below preserve their original dates, candidates and limits. Code-only adapter evidence remains code-only.', preservedEvidence.flatMap(x => x.evidence.map(y => y.file)), 'This does not claim new execution on Android149 or full S01-S22 coverage.'),
    check('Remaining S01-S22 and admin staging chains', 'BLOCKED', 'Required uncovered positive/negative API, data and visible-user chains remain. Existing C01/C03 delivery is retained; the report does not reopen every screen group.', ['PLAN.md', files.priorBindings]),
    check('Required two-client, session and provider-return limits', 'BLOCKED', 'The remaining chains need ordinary approved member sessions, actual client/provider return and supported observation.', ['PLAN.md', files.screen]),
    check('Remaining live runtime/backend/language identity', 'BLOCKED', 'The 114 unchanged source bindings and declared translation delta close the named local source bridge, not unobserved current server/runtime parity.', [files.priorBindings, files.source]),
  ], excludedSubstitutes: ['154 CI fixture actions do not replace actual member/API/data/visual acceptance.', 'Source equality does not make historical tests fresh or prove current provider state.']},
  {round: 'C', candidate, result: 'BLOCKED', deliveredPart: 'Signed Android149 and the retained web package are bound to the successful CI candidate; actual final entrances remain.', checks: [
    check('Signed Android artifact', 'PASS', 'Android149 package, signing certificate, 38 permissions, backup guards and 58 native libraries retain their delivered evidence.', [files.android, files.androidContents], 'The APK is not installed or accepted through a new user journey.'),
    check('Web artifact, resources and notices', 'PASS', 'The preserved 51-file package, 40 asset references and notice bytes are bound to the same candidate.', [files.web, files.hostedPreparation]),
    check('Recorded build environment and auth bypass', 'PASS', 'Web preflight binds the staging environment with REQUIRE_AUTH=true and ENABLE_E2E_AUTH=false. The CI environment guard passed.', [files.webEnvironment, files.ci], 'No fresh provider/account state observation; real OAuth return remains open.'),
    check('Declared Sorani source change', 'PASS', 'Only soraniManual.ts differs among the 115 named source inputs; the new translation is already covered by current CI and compiled Android/web evidence.', [files.source, files.android, files.web], 'No new human proofreading or visual-language acceptance.'),
    check('Existing local signed-out entrances', 'PASS', 'Retain the three observed local entrances on baseline 66a8fe6 and the source-delta boundary; no duplicate test.', [files.localWebEntrance, files.source], 'This is historical local evidence, not a new hosted or Android149 entrance.'),
    check('Local preparation for exact hosted binding', 'PASS', 'The new verifier passed eleven loopback cases and the unchanged package is ready for a separately authorized preview.', [files.hostedPreparation, files.hostedTests], 'No deployment, external request or application execution occurred.'),
    check('Actual hosted and signed-in final entrances', 'BLOCKED', 'No separately authorized candidate-bound preview has been deployed and accepted through the required real user flow.', ['PLAN.md', files.hostedPreparation]),
    check('Native final entrance', 'BLOCKED', 'Supported visual control remains unavailable. The owner set the screen/Paint track aside on 23 November; it is not the current work queue.', ['PLAN.md', files.screen]),
    check('Required iOS and physical platform gates', 'BLOCKED', 'Mac/Xcode or another documented supported build path, allowed signing and required actual device evidence remain.', ['PLAN.md']),
  ]},
];
const supersededNotes = [
  {olderEvidence: files.web, only: 'The remaining note that the current candidate still lacks an Android artifact.', newerEvidence: files.android, disposition: 'Android149 is built from 8072c9e; installation and final entrances are still open.'},
  {olderEvidence: 'docs/verification/c04-interaction-remainder-2026-11-19/completion.json', only: 'fullCiAfterFix=PENDING and the eleven earlier CI scenario failures.', newerEvidence: files.ci, disposition: 'The later exact-candidate job completed all required steps and 154/154 fixture actions.'},
  {olderEvidence: files.priorBindings, only: 'The stale key acceptance blocker and pending private CI in the old limits.', newerEvidence: [files.keyResolution, files.ci], disposition: 'The corrected key/signature boundary and later private CI are delivered. Do not repeat them without relevant changed evidence.'},
  {olderEvidence: files.screen, only: 'The pending Paint/user-opening request.', newerEvidence: 'PLAN.md', disposition: 'Set aside at the owner request of 23 November; no further Paint prompts or unchanged screen attempts.'},
];
for (const item of supersededNotes) if (!references.has(item.olderEvidence)) read(item.olderEvidence);
const statuses = ['PASS', 'FAIL', 'BLOCKED', 'NOT_APPLICABLE'];
for (const round of rounds) {
  assert(round.checks.every(c => statuses.includes(c.result)));
  round.counts = Object.fromEntries(statuses.map(status => [status, round.checks.filter(c => c.result === status).length]));
  for (const c of round.checks) for (const file of c.evidence) assert(file === 'PLAN.md' || references.has(file), 'Unbound evidence: ' + file);
}
const report = {
  format: 'kurdlove.c04-three-rounds-reconciliation.v1', taskIds: ['C04'], at: new Date().toISOString(),
  result: 'LOCAL_EVIDENCE_RECONCILIATION_COMPLETE_C04_ACCEPTANCE_OPEN', candidate,
  purpose: 'Existing C04 step 6 evidence reconciliation. PLAN.md remains the only work queue; this report creates no tasks or test reruns.',
  candidateIdentity: {commit: candidate, ciRun: e.ci.runId, androidVersionCode: 149, apk: e.android.apk,
    webPackage: e.web.package, frozenSourceFiles: manifest.files.length, sourceManifest: references.get(e.source.candidate.manifest.file)},
  sourceBridge: {previousEvidence: files.priorBindings, namedSourceInputsChecked: 115, unchanged: 114,
    declaredChanged: changed, historicalArtifactExcludedFromSourceComparison: 'google.apkBoundBundle', records: sourceBinding,
    limit: 'Named local source equality only. Old APK bytes remain historical; new Android149 identity comes from its own signed-artifact evidence.'},
  dependencyControls: {count: dependencyControls.length, records: dependencyControls, advisoryRefresh: false},
  ci: {runId: e.ci.runId, conclusion: e.ci.conclusion, steps: e.ci.steps, checks: e.ci.checks, notRunRegisteredSteps: [], rerun: false},
  rounds, preservedEvidence, supersededNotes,
  governance: {planVersion: '1.2', taskCount: 32, lockedScopeSha256: hash(Buffer.from(locked[0])), statusesChanged: false,
    completedEvidenceReopened: false, otherTaskRemaindersChanged: false, requiredPostUpdateCheck: 'pnpm plan:check'},
  acceptance: {C04: 'DELLEVERT', M1Achieved: false, roundsFullyAccepted: [], newUserJourneysApproved: []},
  boundaries: {networkRequests: 0, screenshots: 0, paintRequests: 0, appTestsRepeated: 0, sourceChanges: 0,
    builds: 0, installs: 0, ciRunsStarted: 0, credentialsRead: 0, providerChanges: 0, accountChanges: 0,
    email: false, payment: false, publication: false, dataDeletion: false},
  references: [...references.values()],
};
fs.writeFileSync(path.join(__dirname, 'completion.json'), JSON.stringify(report, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result:report.result,candidate,sourceInputs:115,unchanged:114,declaredChanged:1,
  dependencyControls:6,preservedScopes:preservedEvidence.length,evidenceFiles:references.size,
  rounds:rounds.map(r=>({round:r.round,result:r.result,counts:r.counts}))},null,2));
