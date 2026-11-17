const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const directory = 'docs/verification/b01-cloudflare-pilot-2026-10-16';
const liveFile = `${directory}/api-qwen-results-2026-10-18.json`;
const previousFile = `${directory}/api-v3-results-2026-10-18.json`;
const accessFile = `${directory}/live-access-qwen-2026-10-18.json`;
const fixtureFile = `${directory}/fixtures.json`;
const contractFile = 'supabase/candidates/b01-member-translation/pilotContract.ts';
const read = (file) => fs.readFileSync(path.join(root, file));
const digest = (value) => createHash('sha256').update(value).digest('hex');
const hash = (file) => digest(read(file));
const live = JSON.parse(read(liveFile));
const previous = JSON.parse(read(previousFile));
const access = JSON.parse(read(accessFile));
const fixtures = JSON.parse(read(fixtureFile));
const contract = loadSource(contractFile);
const tests = [];
const test = (name, run) => { run(); tests.push({ name, status: 'PASS' }); };
const input = (id) => ({
  ...fixtures.toSorani.items.find((item) => item.id === id), target: 'ckb',
  preserve: id === 'B' ? ['Dilan', '18:30', '50', 'NOK'] : [],
});

test('The stopped raw run, earlier v3 evidence and unchanged candidate pins are intact', () => {
  assert.equal(hash(liveFile), '7c52071a286e5ed5de74b85ee57a9b6316f16ddbf1ff3947fb28b2c6ef88cba0');
  assert.equal(hash(previousFile), '53141335447461186822cde6c2142299f29cfe1ffc67c6220cfca73b944ab838');
  for (const file of live.files) assert.equal(hash(file.file), file.sha256);
  assert.equal(live.contract, 'b01-pilot-v3');
  assert.equal(live.transport, 'b01-transport-v1');
});

test('The approved four-attempt maximum stopped after A1 without retry or resumed allowance', () => {
  assert.equal(live.approvedMaximumRequests, 4);
  assert.equal(live.reservedAttempts, 1);
  assert.equal(live.unusedApprovedAttempts, 3);
  assert.equal(live.automaticRetries, 0);
  assert.equal(live.status, 'stopped');
  assert.equal(live.stopReason, 'timeout');
  assert.deepEqual(live.results.map((row) => row.id), ['A1']);
  assert.equal(access.execution.unusedAllowanceAutomaticallyResumable, false);
});

test('The fixed Cloudflare Qwen route does not change either approved A/B request', () => {
  const base = `https://api.cloudflare.com/client/v4/accounts/${live.accountId}/ai/run/`;
  assert.equal(live.model, '@cf/qwen/qwen3.8-27b');
  assert.deepEqual(live.endpointOverride, {
    from: `${base}@cf/google/gemma-4-26b-a4b-it`, to: `${base}${live.model}`,
    requestBytesUnchanged: true, candidateFilesUnchanged: true,
  });
  for (const id of ['A', 'B']) {
    const request = contract.buildTranslationPilotRequest(input(id));
    const prior = previous.results.find((row) => row.fixtureId === id);
    assert.equal(digest(JSON.stringify(request)), prior.requestSha256);
    assert.equal(request.response_format.json_schema.strict, true);
    assert.equal(request.max_completion_tokens, 1024);
    assert.equal(request.chat_template_kwargs.enable_thinking, false);
    assert.equal(request.store, false);
    assert.equal(request.stream, false);
  }
  assert.equal(live.results[0].requestSha256, previous.results[0].requestSha256);
});

test('The 15-second deadline produced no HTTP result, text or semantic acceptance', () => {
  const row = live.results[0];
  assert.equal(live.timeoutMs, 15000);
  assert.ok(row.durationMs >= 15000 && row.durationMs < 16000);
  assert.deepEqual(row.result, {
    status: 'rejected', reason: 'timeout', requestAttempted: true, automaticRetry: false,
  });
  assert.deepEqual(row.observation, {});
  assert.equal(live.humanSoraniApproval, false);
});

test('The current Free plan was freshly observed and no paid plan or card was used', () => {
  assert.equal(live.freePlan.label, 'Free');
  assert.equal(live.freePlan.monthlyPriceUsd, 0);
  assert.equal(live.freePlan.neuronsPerDay, 10000);
  assert.equal(live.freePlan.subscriptionPageFreshlyRendered, true);
  assert.equal(live.freePlan.currentBrowserUsage.neuronsUsedToday, 35.95);
  assert.equal(live.paidPlanOrCardUsed, false);
});

test('The separately authorized profile was revoked and the previously valid token is rejected', () => {
  assert.equal(live.accountPreflight.httpStatus, 200);
  assert.equal(live.accountPreflight.accountMatched, true);
  assert.equal(live.cleanup.exitCode, 0);
  assert.equal(live.cleanup.cliReportedLoggedOut, true);
  assert.equal(live.cleanup.cliReportedProfileDeleted, true);
  assert.equal(live.cleanup.accessRevoked, true);
  assert.equal(live.cleanup.accessAfterDeletion.httpStatus, 403);
  assert.equal(live.cleanup.defaultProfileNotTargeted, true);
});

test('The official profile inventory contains only the preserved default without AI write', () => {
  assert.deepEqual(access.cleanup.remainingNamedProfiles, ['default']);
  assert.equal(access.cleanup.fourNamedB01TestCredentialsCleanedUp, true);
  assert.equal(access.defaultBuildAccessBeforeAndAfter.authenticated, true);
  assert.equal(access.defaultBuildAccessBeforeAndAfter.sameAccount, true);
  assert.deepEqual(access.defaultBuildAccessBeforeAndAfter.scopes,
    ['user:read', 'offline_access', 'account:read', 'workers_scripts:write']);
  assert.equal(access.defaultBuildAccessBeforeAndAfter.aiWritePresent, false);
});

test('The prior Gemma failures remain rejected by the unchanged inspector', () => {
  for (const id of ['B1', 'B2']) {
    const row = previous.results.find((entry) => entry.id === id);
    const result = contract.inspectTranslationPilotResponse(input('B'), 200, {
      success: true, result: { choices: [{ finish_reason: 'stop', message: {
        role: 'assistant', content: row.observation.finalAssistantContent,
      } }] },
    });
    assert.equal(result.reason, 'changed-numbers');
    assert.equal(result.translation, undefined);
  }
});

test('The product switches and member disclosure remain inactive', () => {
  for (const [file, name] of [
    ['rork-2026-main/expo/app/settings-detail.tsx', 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE'],
    ['rork-2026-main/expo/contexts/MemberTranslationContext.tsx', 'MEMBER_TRANSLATION_RUNTIME_ENABLED'],
  ]) {
    const { node, source } = variableInitializer(file, name);
    assert.equal(node.getText(source), 'false');
  }
  assert.match(read('rork-2026-main/expo/components/translation/MemberTranslationField.tsx').toString(), /disclosure=\{null\}/);
  assert.equal(live.memberDataSent, false);
  assert.equal(live.applicationActivated, false);
  assert.equal(live.productionChanged, false);
  for (const value of Object.values(access.boundaries)) assert.equal(value, false);
});

const assessment = {
  taskId: 'B01', checkedAt: new Date().toISOString(),
  status: 'QWEN_TRIAL_STOPPED_AT_DEADLINE_NO_LANGUAGE_RESULT',
  tests, liveRequestCount: 1, additionalProviderCalls: 0,
  approvedMaximumRequests: 4, unusedAllowance: 3, automaticRetries: 0,
  completedTranslationResponses: 0, structuralReviewRequired: 0,
  transportRejected: 1, automaticSemanticApprovals: 0,
  humanSoraniApproval: false, memberActivation: false,
  observations: [
    'The sole A1 attempt hit the fixed 15-second deadline (15003 ms) before a response was observed. B1/A2/B2 were not sent.',
    'No response means Sorani quality, structured-output runtime enforcement and provider-side completion are unknown; this is not evidence of bad translation quality or universal model failure.',
    'The local stop and credential cleanup worked. Cancellation does not prove that provider compute stopped immediately or that quota was refunded.',
    'The earlier Gemma v3 rejection and all unchanged local candidate work remain valid historical evidence.',
  ],
  boundaries: [
    'This bounded run is closed. No automatic retry, longer timeout, weaker schema, different model or re-created credential is authorized by this assessment.',
    'Do not repair nonexistent output, infer a language pass, or activate member translation.',
    'A documented viable provider execution path remains required before semantic review, representative acceptance, hosted staging and native acceptance can be completed.',
    'No purchase, card, real member content, deployment, production change or MFA change occurred.',
  ],
  files: [liveFile, previousFile, accessFile, fixtureFile, contractFile, 'scripts/member-translation-qwen-assessment.cjs']
    .map((file) => ({ file, sha256: hash(file) })),
};
if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), `${JSON.stringify(assessment, null, 2)}\n`, { flag: 'wx' });
console.log(JSON.stringify(assessment, null, 2));
