const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const directory = 'docs/verification/b01-cloudflare-pilot-2026-10-16';
const liveFile = directory + '/api-v3-results-2026-10-18.json';
const previousLiveFile = directory + '/api-v2-results-2026-10-18.json';
const fixtureFile = directory + '/fixtures.json';
const sourceFile = 'supabase/candidates/b01-member-translation/pilotContract.ts';
const read = (file) => fs.readFileSync(path.join(root, file));
const hash = (file) => createHash('sha256').update(read(file)).digest('hex');
const live = JSON.parse(read(liveFile));
const fixtures = JSON.parse(read(fixtureFile));
const contract = loadSource(sourceFile);
const tests = [];
const test = (name, run) => { run(); tests.push({ name, status: 'PASS' }); };
const envelope = (content) => ({ success: true, result: { choices: [{
  finish_reason: 'stop', message: { role: 'assistant', content },
}] } });
const items = fixtures.toSorani.items.filter((item) => ['A', 'B'].includes(item.id)).map((item) => ({
  ...item, target: 'ckb', preserve: item.id === 'B' ? ['Dilan', '18:30', '50', 'NOK'] : [],
}));
const row = (id) => live.results.find((result) => result.id === id);
const inspect = (id) => contract.inspectTranslationPilotResponse(
  items.find((item) => item.id === row(id).fixtureId), 200, envelope(row(id).observation.finalAssistantContent),
);
const delivered = (id) => JSON.parse(row(id).observation.finalAssistantContent).translation;

test('The four recorded attempts and previous v2 evidence have not been edited', () => {
  assert.equal(hash(liveFile), '53141335447461186822cde6c2142299f29cfe1ffc67c6220cfca73b944ab838');
  assert.equal(hash(previousLiveFile), '8ca045c721f3a0cd404a9e4319b9847d77e1e03a84017a869e6f37a2c26a254f');
  assert.equal(live.approvedMaximumRequests, 4);
  assert.equal(live.reservedAttempts, 4);
  assert.equal(live.unusedApprovedAttempts, 0);
  assert.equal(live.automaticRetries, 0);
  assert.equal(live.contract, 'b01-pilot-v3');
  assert.deepEqual(live.results.map((result) => result.id), ['A1', 'B1', 'A2', 'B2']);
  assert.deepEqual(live.results.map((result) => result.fixtureId), ['A', 'B', 'A', 'B']);
});

test('Recorded requests match the pinned candidate and exact repeated A/B inputs', () => {
  for (const file of live.files) assert.equal(hash(file.file), file.sha256);
  for (const result of live.results) {
    const input = items.find((item) => item.id === result.fixtureId);
    const request = contract.buildTranslationPilotRequest(input);
    assert.equal(createHash('sha256').update(JSON.stringify(request)).digest('hex'), result.requestSha256);
    assert.equal(request.response_format.type, 'json_schema');
    assert.equal(request.response_format.json_schema.strict, true);
    assert.equal(request.response_format.json_schema.schema.additionalProperties, false);
  }
  assert.equal(row('A1').requestSha256, row('A2').requestSha256);
  assert.equal(row('B1').requestSha256, row('B2').requestSha256);
});

test('All four attempts completed within transport limits with no automatic retries', () => {
  for (const result of live.results) {
    assert.equal(result.result.requestAttempted, true);
    assert.equal(result.result.automaticRetry, false);
    assert.equal(result.observation.httpStatus, 200);
    assert.equal(result.observation.finishReason, 'stop');
    assert.ok(result.durationMs <= 30000);
    assert.ok(result.observation.responseBytes <= 65536);
  }
});

test('Recorded results replay exactly through the unchanged structural inspector', () => {
  for (const result of live.results) {
    const expected = { ...result.result };
    delete expected.requestAttempted;
    delete expected.automaticRetry;
    assert.deepEqual(JSON.parse(JSON.stringify(inspect(result.id))), expected);
  }
});

test('All four responses satisfy the outer one-key JSON shape, not semantic quality', () => {
  for (const result of live.results) {
    const parsed = JSON.parse(result.observation.finalAssistantContent);
    assert.deepEqual(Object.keys(parsed), ['translation']);
    assert.equal(typeof parsed.translation, 'string');
  }
});

test('Both B attempts are rejected and expose no translation despite valid outer JSON', () => {
  for (const id of ['B1', 'B2']) {
    assert.equal(inspect(id).reason, 'changed-numbers');
    assert.equal(inspect(id).translation, undefined);
  }
});

test('Both B strings contain leaked preserve metadata and localized digits', () => {
  for (const id of ['B1', 'B2']) {
    assert.match(delivered(id), /preserve/);
    assert.match(delivered(id), /[\u0660-\u0669]/u);
    assert.match(delivered(id), /Dilan/);
    assert.equal(items.find((item) => item.id === 'B').text.includes('preserve'), false);
  }
});

test('B2 contains added English meta-commentary, not just a translated source', () => {
  assert.match(delivered('B2'), /Note: The user requested a JSON object/);
  assert.match(delivered('B2'), /Let me re-format/);
  assert.equal(items.find((item) => item.id === 'B').text.includes('JSON object'), false);
});

test('Repeated A output remains unapproved; repeated wording is not semantic evidence', () => {
  assert.equal(delivered('A1'), delivered('A2'));
  for (const id of ['A1', 'A2']) {
    assert.equal(inspect(id).status, 'review-required');
    assert.equal(inspect(id).semanticAcceptance, false);
  }
});

test('The temporary OAuth profile was removed and its access now fails', () => {
  assert.equal(live.accountPreflight.accountMatched, true);
  assert.equal(live.cleanup.exitCode, 0);
  assert.equal(live.cleanup.cliReportedLoggedOut, true);
  assert.equal(live.cleanup.cliReportedProfileDeleted, true);
  assert.equal(live.cleanup.accessRevoked, true);
  assert.equal(live.cleanup.accessAfterDeletion.httpStatus, 403);
  assert.equal(live.cleanup.defaultProfileNotTargeted, true);
});

test('Both product switches and the member disclosure remain inactive', () => {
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
});

const assessment = {
  taskId: 'B01', checkedAt: new Date().toISOString(), status: 'LIVE_V3_REJECTED_FOR_MEMBER_USE',
  tests, liveRequestCount: 4, additionalProviderCalls: 0,
  outerJsonShapePasses: 4, structuralReviewRequired: 2, structuralRejected: 2, automaticSemanticApprovals: 0,
  humanSoraniApproval: false, memberActivation: false,
  observations: [
    { id: 'A1/A2', status: 'NOT_ACCEPTED_PENDING_COMPETENT_SORANI_REVIEW',
      note: 'Both outputs repeat the same malformed-looking opening and answer/share phrasing. Refusal/consent preservation is still not established. Matching repeated text is not language acceptance.' },
    { id: 'B1/B2', status: 'REJECTED',
      note: 'Outer JSON has only translation, but its string contains leaked preserve metadata and localized digits. B2 additionally contains English meta-commentary. Preserved Dilan exists in leaked metadata and does not establish correct name preservation in the sentence.' },
  ],
  boundaries: [
    'The separately approved four-request v3 allowance is exhausted. No further calls or replacement access are authorized by this assessment.',
    'No test failure is converted into member-visible fallback output.',
    'Observed one-key JSON is not general structured-output enforcement or a semantic guarantee. Do not strip metadata, normalize digits or repair the response to claim a pass.',
    'This exact model/prompt configuration is rejected for member use. Do not repeat unchanged probes or weaken validation; any alternate candidate requires evidence and bounded acceptance.',
    'Semantic quality, privacy/retention, hosted acceptance and native mobile acceptance remain separate open criteria.',
    'The previous account-owned test token has separate deletion evidence; this run removed only its own OAuth profile.',
  ],
  files: [liveFile, previousLiveFile, fixtureFile, sourceFile, 'scripts/member-translation-live-assessment.cjs']
    .map((file) => ({ file, sha256: hash(file) })),
};
if (process.argv[2]) {
  const output = path.resolve(process.argv[2]);
  fs.writeFileSync(output, JSON.stringify(assessment, null, 2) + '\n', { flag: 'wx' });
}
console.log(JSON.stringify(assessment, null, 2));
