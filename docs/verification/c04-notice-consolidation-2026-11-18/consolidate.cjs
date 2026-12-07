'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const target = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const frozen = `tmp/c04-web-notices-source-20261118/source/${target}`;
const baselineHash = '001e1af08131ba760ccf75cf8593f24f3e7521a081c905963d0994f8119fe149';
const bindingsFile = 'docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json';
const supplementFile = 'docs/verification/c04-source-license-archives-2026-11-18/inspection.json';
const acceptedStatuses = new Set([
  'CANONICAL_TEXT_BOUND_TO_DECLARED_LICENSE',
  'SAME_VERSION_REACT_NATIVE_ROOT_LICENSE_REUSED',
  'EXACT_NPM_OWNER_LICENSE_REUSED',
  'PREVIOUS_ARTIFACT_LICENSE_TEXT_REUSED',
]);
const pendingStatuses = new Set(['UNRESOLVED', 'NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION']);
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const read = (file) => fs.readFileSync(path.join(root, file));
const json = (file) => JSON.parse(read(file).toString('utf8'));
const serialize = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');

function consolidate(baseline, bindings, supplement, readText) {
  assert.equal(baseline.format, 'kurdlove.third-party-notices.v1');
  const payload = structuredClone(baseline);
  const documents = new Map();
  for (const doc of payload.documents) {
    assert.equal(hash(Buffer.from(doc.text)), doc.id, 'Existing document hash');
    assert.ok(!documents.has(doc.id), 'Duplicate existing document');
    documents.set(doc.id, doc);
  }
  const components = new Map(payload.components.filter((c) => c.ecosystem === 'maven').map((c) => [`${c.name}:${c.version}`, c]));
  assert.equal(components.size, 276);
  const changes = new Map();
  const accepted = [];
  const pending = [];
  const occurrences = [];
  const seen = new Set();
  function addText(record) {
    if (record.existingPayloadDocumentId) {
      assert.equal(record.existingPayloadDocumentId, record.sha256);
      assert.ok(documents.has(record.sha256), 'Missing reused document');
      return record.sha256;
    }
    const expectedHash = record.textSha256 || record.sha256;
    assert.match(expectedHash, /^[a-f0-9]{64}$/);
    assert.ok(typeof record.file === 'string');
    const content = readText(record.file);
    assert.equal(hash(content), expectedHash, 'Source text hash');
    if (record.bytes != null) assert.equal(content.length, record.bytes, 'Source text size');
    const text = content.toString('utf8');
    assert.deepEqual(Buffer.from(text), content, 'UTF-8 must preserve original text');
    if (documents.has(expectedHash)) assert.equal(documents.get(expectedHash).text, text);
    else documents.set(expectedHash, { id: expectedHash, text });
    return expectedHash;
  }
  function bind(coordinate, id) {
    const component = components.get(coordinate);
    assert.ok(component, `Unknown component: ${coordinate}`);
    if (component.notices.includes(id)) return;
    component.notices.push(id);
    if (!changes.has(coordinate)) changes.set(coordinate, []);
    changes.get(coordinate).push(id);
  }
  for (const row of bindings.resolutions) {
    assert.ok(!seen.has(row.coordinate), 'Duplicate component resolution');
    seen.add(row.coordinate);
    const component = components.get(row.coordinate);
    assert.ok(component, `Unknown component: ${row.coordinate}`);
    assert.deepEqual(component.declarations, row.declared.map(({ name, url }) => ({ name, url })), 'Declaration unchanged');
    if (acceptedStatuses.has(row.status)) {
      assert.ok(row.licenseTexts.length, 'Accepted binding needs actual text');
      const ids = row.licenseTexts.map(addText);
      for (const id of ids) bind(row.coordinate, id);
      accepted.push({ coordinate: row.coordinate, status: row.status, documentIds: ids });
    } else {
      assert.ok(pendingStatuses.has(row.status), 'Unknown resolution status');
      assert.equal(row.licenseTexts.length, 0, 'Do not promote unresolved/provider terms to accepted full text');
      pending.push({ coordinate: row.coordinate, status: row.status });
    }
  }
  assert.equal(seen.size, 276);
  for (const row of supplement.archives) {
    assert.ok(components.has(row.coordinate), 'Unknown supplement owner');
    for (const text of row.candidates) {
      const id = addText(text);
      bind(row.coordinate, id);
      occurrences.push({ coordinate: row.coordinate, sourceEntry: text.entry, documentId: id, scope: 'EMBEDDED_FILE_NOTICE_NOT_COMPONENT_ROOT_LICENSE' });
    }
  }
  for (const component of payload.components) {
    assert.equal(component.notices.length, new Set(component.notices).size, 'No duplicate component notices');
    for (const id of component.notices) assert.ok(documents.has(id), 'No dangling document reference');
  }
  payload.documents = [...documents.values()].sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(payload.components.map(({ notices, ...rest }) => rest), baseline.components.map(({ notices, ...rest }) => rest), 'No component identity, declaration or platform changes');
  for (const before of baseline.components) {
    const after = payload.components.find((c) => c.ecosystem === before.ecosystem && c.name === before.name && c.version === before.version);
    assert.ok(before.notices.every((id) => after.notices.includes(id)), 'Preserve every previous binding');
  }
  const output = serialize(payload);
  assert.ok(!output.includes(Buffer.from('C:\\Users\\')) && !output.includes(Buffer.from('docs/verification/')) && !output.includes(Buffer.from('tmp/c04-')), 'No private evidence paths in product payload');
  return { payload, output, accepted, pending, occurrences, changedComponents: [...changes].map(([coordinate, documentIds]) => ({ coordinate, documentIds })) };
}

function inputs() {
  const original = read(frozen);
  assert.equal(hash(original), baselineHash, 'Frozen candidate must be preserved');
  return { baseline: JSON.parse(original), bindings: json(bindingsFile), supplement: json(supplementFile) };
}

function main() {
  const testReport = 'docs/verification/c04-notice-consolidation-2026-11-18/tests-local.tap';
  const tap = read(testReport).toString('utf8');
  assert.match(tap, /^# tests 8\r?$/m);
  assert.match(tap, /^# pass 8\r?$/m);
  assert.match(tap, /^# fail 0\r?$/m);
  const source = inputs();
  const result = consolidate(source.baseline, source.bindings, source.supplement, read);
  assert.equal(result.accepted.length, 208);
  assert.equal(result.pending.filter((x) => x.status === 'UNRESOLVED').length, 48);
  assert.equal(result.pending.filter((x) => x.status.startsWith('NON_OSS')).length, 20);
  assert.equal(result.occurrences.length, 8);
  const current = read(target);
  const digest = hash(result.output);
  assert.ok(hash(current) === baselineHash || hash(current) === digest, 'Refuse to overwrite unrelated payload changes');
  if (process.argv.includes('--apply')) fs.writeFileSync(path.join(root, target), result.output);
  else assert.deepEqual(current, result.output, 'Consolidated payload is not current');
  assert.equal(hash(read(frozen)), baselineHash);
  const originalDocIds = new Set(source.baseline.documents.map((x) => x.id));
  const receipt = {
    format: 'kurdlove-notice-consolidation-v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'LOCAL_NOTICE_DATA_CONSOLIDATED_NOT_REPACKAGED',
    changedProductFiles: [target],
    artifact: { file: target, sha256: digest, bytes: result.output.length },
    baseline: { file: frozen, sha256: baselineHash, candidate: '8cf7e6ece363b97a7e207c7980c89b1877bc4240', preserved: true },
    summary: {
      components: result.payload.components.length, previousDocuments: source.baseline.documents.length,
      documents: result.payload.documents.length, addedDocuments: result.payload.documents.filter((x) => !originalDocIds.has(x.id)).length,
      acceptedMappingsReused: result.accepted.length, changedComponents: result.changedComponents.length,
      addedReferences: result.changedComponents.reduce((n, x) => n + x.documentIds.length, 0),
      embeddedNoticeOccurrences: result.occurrences.length, unresolvedRootBindings: 48, providerContractReferences: 20,
    },
    mappings: result.accepted, supplementalMappings: result.occurrences,
    changedComponents: result.changedComponents, unchangedOpenDispositions: result.pending,
    inputs: [bindingsFile, supplementFile].map((file) => ({ file, sha256: hash(read(file)) })),
    boundaries: {
      declarationsChanged: false, originalTextsChanged: false, originalBindingsRemoved: false,
      supplementaryCommentsPromotedToRootLicenses: false, replayAdditionalClausePreserved: true,
      newContractAcceptance: false, packageUpdates: false, runtimeCodeChanged: false,
      android147Changed: false, frozenCandidateChanged: false, rebuilt: false, published: false,
      newUserFlowAcceptance: false, legalAcceptance: false,
    },
    remaining: 'This local one-file delta must be included in the eventual consolidated candidate and distributable artifacts. Android 147 and the previous web package still contain the preserved 75-document baseline. Missing root licenses, provider rights, font rights and other-platform acceptance remain open. Do not rebuild the app for each documentation increment.',
    verificationReport: { file: testReport, sha256: hash(read(testReport)), passed: 8, failed: 0, mode: 'In-process node:test; no app, network or native runtime' },
    testRunnerBoundary: 'Default child-process isolation was blocked by spawn EPERM before any tests. The preserved tests.tap records that launcher failure. The same eight tests passed with Node in-process isolation; no sandbox or security setting was changed.',
  };
  fs.writeFileSync(path.join(__dirname, 'completion.json'), serialize(receipt));
  console.log(JSON.stringify({ result: receipt.result, ...receipt.summary, sha256: digest }));
}

if (require.main === module) main();
module.exports = { consolidate, inputs, read, hash };
