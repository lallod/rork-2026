'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const prior = 'docs/verification/c04-candidate146-github-2026-11-17/';
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: relative(path.resolve(root, file)), sha256: hash(read(file))});
const payloadFile = 'rork-2026-main/expo/assets/legal/third_party_notices.json';
const payload = json(payloadFile);
const metadata = json(prior + 'native-license-metadata.json');
const completion = json(prior + 'native-license-completion.json');
const inventory = json(prior + 'native-license-inventory.json');
const sourceBinding = json('docs/verification/c04-notices147-2026-11-18/source-candidate.json');
const records = payload.components.filter(item => item.ecosystem === 'maven');
const documents = new Map(payload.documents.map(item => [item.id, item.text]));
const localBodies = new Map();
const requests = [], sources = [], failures = [], resolutions = [];
const memo = new Map(), hostFailures = new Map();
const output = path.join(__dirname, 'fulltext-reconciliation.json');
const texts = path.join(__dirname, 'texts');
assert(!fs.existsSync(output), 'Preserve completed evidence');
assert.equal(records.length, 276);
assert.equal(hash(read(payloadFile)), sourceBinding.candidate.changes.find(item => item.file === payloadFile).sha256);
for (const item of completion.evidence) assert.equal(hash(read(item.file)), item.sha256, item.file);
for (const [id, text] of documents) assert.equal(hash(Buffer.from(text)), id);
fs.mkdirSync(texts, {recursive: true});

function saveText(bytes, origin) {
  const id = hash(bytes), file = path.join(texts, id + '.txt');
  assert(bytes.length > 100 && bytes.length < 256000);
  const text = bytes.toString('utf8');
  assert(!/<(?:!doctype|html|body)\b/i.test(text), 'Expected license/notice text, not an HTML page');
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, {flag: 'wx'});
  else assert.equal(hash(read(file)), id);
  const normalize = value => value.replace(/\r\n/g, '\n').trim();
  const existing = payload.documents.filter(item => normalize(item.text) === normalize(text)).map(item => item.id);
  const result = {sha256: id, file: relative(file), bytes: bytes.length, ...origin,
    existingPayloadDocumentIds: existing, sameTextComparison: 'Normalize CRLF and outer whitespace only; no word or copyright changes'};
  sources.push(result); localBodies.set(id, text);
  return result;
}
async function get(url, type = 'json') {
  if (memo.has(url)) return memo.get(url);
  const parsed = new URL(url);
  assert(parsed.protocol === 'https:' && ['api.github.com', 'www.apache.org'].includes(parsed.hostname));
  if ((hostFailures.get(parsed.hostname) || 0) >= 2) {
    const stopped = {ok: false, reason: 'STOPPED_REPEATED_HOST_ACCESS_FAILURE'}; memo.set(url, stopped); return stopped;
  }
  let result;
  try {
    const response = await fetch(url, {headers: {'User-Agent': 'KurdLove-local-license-evidence', Accept: type === 'json' ? 'application/vnd.github+json' : 'text/plain'},
      redirect: 'error', signal: AbortSignal.timeout(12000)});
    requests.push({url, status: response.status});
    if (!response.ok) {
      if (response.status !== 404) hostFailures.set(parsed.hostname, (hostFailures.get(parsed.hostname) || 0) + 1);
      result = {ok: false, reason: 'HTTP_' + response.status};
    } else {
      hostFailures.set(parsed.hostname, 0);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert(bytes.length <= 3e6, 'Bounded public metadata read');
      result = {ok: true, data: type === 'json' ? JSON.parse(bytes) : bytes};
    }
  } catch (error) {
    hostFailures.set(parsed.hostname, (hostFailures.get(parsed.hostname) || 0) + 1);
    requests.push({url, result: 'REQUEST_FAILED', errorType: error.name});
    result = {ok: false, reason: 'REQUEST_FAILED'};
  }
  memo.set(url, result); return result;
}

const groups = [
  {key: 'fresco', repo: 'facebook/fresco', refs: ['v3.6.0', '3.6.0'], select: c => c.name.startsWith('com.facebook.fresco:') && c.version === '3.6.0'},
  {key: 'glide', repo: 'bumptech/glide', refs: ['v5.0.5', '5.0.5'], select: c => c.name.startsWith('com.github.bumptech.glide:') && c.version === '5.0.5'},
  {key: 'infer', repo: 'facebook/infer', refs: ['infer-annotation-0.18.0'], select: c => c.name === 'com.facebook.infer.annotation:infer-annotation' && c.version === '0.18.0'},
  {key: 'yoga', repo: 'facebook/yoga', refs: ['v1.19.0', '1.19.0'], select: c => c.name === 'com.facebook.yoga:proguard-annotations' && c.version === '1.19.0'},
  {key: 'sentry-java', repo: 'getsentry/sentry-java', refs: ['8.31.0', 'v8.31.0'], select: c => c.name.startsWith('io.sentry:') && c.version === '8.31.0'},
  {key: 'sentry-native', repo: 'getsentry/sentry-native', refs: ['0.12.3', 'v0.12.3'], select: c => c.name === 'io.sentry:sentry-native-ndk' && c.version === '0.12.3'},
  {key: 'pika', repo: 'lukmccall/pika', refs: ['v0.3.2', '0.3.2'], select: c => c.name === 'io.github.lukmccall.pika:pika-api' && c.version === '0.3.2'},
  {key: 'purchases-hybrid', repo: 'RevenueCat/purchases-hybrid-common', refs: ['18.26.0', 'v18.26.0'], select: c => c.name === 'com.revenuecat.purchases:purchases-hybrid-common' && c.version === '18.26.0'},
  {key: 'purchases-android', repo: 'RevenueCat/purchases-android', refs: ['10.15.1', 'v10.15.1'], select: c => c.name.startsWith('com.revenuecat.purchases:') && c.version === '10.15.1'},
  {key: 'protobuf', repo: 'protocolbuffers/protobuf', refs: ['v3.25.8', '3.25.8'], select: c => c.name === 'com.google.protobuf:protobuf-javalite' && c.version === '3.25.8'},
  {key: 'bolts', repo: 'BoltsFramework/Bolts-Android', refs: ['1.4.0', 'v1.4.0'], select: c => c.name === 'com.parse.bolts:bolts-tasks' && c.version === '1.4.0'},
  {key: 'brotli', repo: 'google/brotli', refs: ['v0.1.2', '0.1.2'], select: c => c.name === 'org.brotli:dec' && c.version === '0.1.2'},
  {key: 'avif', repo: 'AOMediaCodec/libavif', commitPrefix: '14d8e3c4', refs: [], select: c => c.name === 'org.aomedia.avif.android:avif' && c.version === '1.1.1.14d8e3c4'},
];
async function collectGroup(group) {
  let commit, observedRef;
  if (group.commitPrefix) {
    const result = await get(`https://api.github.com/repos/${group.repo}/commits/${group.commitPrefix}`);
    if (result.ok && result.data.sha.startsWith(group.commitPrefix)) {commit = result.data.sha; observedRef = group.commitPrefix;}
  } else {
    for (const ref of group.refs) {
      const result = await get(`https://api.github.com/repos/${group.repo}/git/ref/tags/${encodeURIComponent(ref)}`);
      if (!result.ok) continue;
      let object = result.data.object;
      for (let depth = 0; object.type === 'tag' && depth < 2; depth++) {
        const tag = await get(`https://api.github.com/repos/${group.repo}/git/tags/${object.sha}`);
        if (!tag.ok) {object = {}; break;} object = tag.data.object;
      }
      if (object.type === 'commit') {commit = object.sha; observedRef = ref; break;}
    }
  }
  if (!commit) return {key: group.key, result: 'NO_VERSION_BOUND_COMMIT_AFTER_BOUNDED_LOOKUP', refsTried: group.refs};
  assert.match(commit, /^[a-f0-9]{40}$/);
  const tree = await get(`https://api.github.com/repos/${group.repo}/git/trees/${commit}`);
  if (!tree.ok || tree.data.truncated) return {key: group.key, commit, result: 'ROOT_LICENSE_TREE_UNAVAILABLE'};
  const entries = tree.data.tree.filter(item => item.type === 'blob' && /^(?:licen[sc]e|notice|copying|patents)(?:[._-].*)?$/i.test(item.path));
  if (!entries.length) return {key: group.key, commit, result: 'NO_ROOT_LICENSE_FILE', observedRef};
  const collected = [];
  for (const entry of entries.slice(0, 6)) {
    const url = `https://api.github.com/repos/${group.repo}/git/blobs/${entry.sha}`;
    const response = await get(url);
    if (!response.ok) continue;
    assert.equal(response.data.encoding, 'base64');
    const bytes = Buffer.from(response.data.content, 'base64');
    assert.equal(createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex'), entry.sha);
    collected.push(saveText(bytes, {repo: group.repo, ref: observedRef, commit, path: entry.path, gitBlobSha1: entry.sha,
      url: `https://github.com/${group.repo}/blob/${commit}/${entry.path}`, kind: /^licen[sc]e|^copying/i.test(entry.path) ? 'LICENSE' : 'ADDITIONAL_NOTICE'}));
  }
  return {key: group.key, repo: group.repo, observedRef, commit, result: collected.some(item => item.kind === 'LICENSE') ? 'VERSION_BOUND_ROOT_LICENSE_TEXT_COLLECTED' : 'LICENSE_TEXT_NOT_COLLECTED', collected};
}
function looksLikeLicense(text, declarations) {
  return declarations.some(item => /MIT/i.test(item.name) && /Permission is hereby granted, free of charge/.test(text) && /THE SOFTWARE IS PROVIDED/.test(text)) ||
    declarations.some(item => /BSD/i.test(item.name) && /Redistribution and use in source and binary forms/.test(text) && /THIS SOFTWARE IS PROVIDED/.test(text));
}

(async () => {
  const apacheResult = await get('https://www.apache.org/licenses/LICENSE-2.0.txt', 'text');
  let apache;
  if (apacheResult.ok) {
    assert(/Apache License\s+Version 2\.0, January 2004/.test(apacheResult.data.toString()));
    assert(apacheResult.data.toString().includes('END OF TERMS AND CONDITIONS'));
    apache = saveText(apacheResult.data, {url: 'https://www.apache.org/licenses/LICENSE-2.0.txt', kind: 'CANONICAL_LICENSE', license: 'Apache-2.0'});
  }
  const byCoordinate = new Map(inventory.libraries.filter(item => item.coordinate).map(item => [item.coordinate, item]));
  const pendingGroups = new Set();
  for (const component of records) {
    const coordinate = component.name + ':' + component.version;
    const row = {coordinate, declared: component.declarations, previousNoticeIds: component.notices,
      licenseTexts: [], additionalNotices: [], status: 'UNRESOLVED', legalAcceptance: false};
    resolutions.push(row);
    if (component.declarations.every(item => /apache/i.test(item.name))) {
      if (apache) {row.licenseTexts.push(apache); row.status = 'CANONICAL_TEXT_BOUND_TO_DECLARED_LICENSE';}
      else row.reason = 'Canonical Apache text unavailable';
      continue;
    }
    if (component.declarations.some(item => /Software Development Kit|Program Materials/.test(item.name))) {
      row.status = 'NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION';
      row.reason = 'Retain provider terms references; no agreement accepted or full legal text republished by this collector.';
      continue;
    }
    const existing = component.notices.filter(id => looksLikeLicense(documents.get(id), component.declarations));
    if (existing.length) {
      row.status = 'PREVIOUS_ARTIFACT_LICENSE_TEXT_REUSED';
      row.licenseTexts.push(...existing.map(id => ({existingPayloadDocumentId: id, sha256: id}))); continue;
    }
    const item = byCoordinate.get(coordinate);
    const pkg = item?.package;
    if (pkg?.metadataMatchesLock && pkg.version === component.version) {
      const hashes = (pkg.licenseFiles || []).map(value => value.sha256).filter(id => documents.has(id) && looksLikeLicense(documents.get(id), component.declarations));
      if (hashes.length) {
        row.status = 'EXACT_NPM_OWNER_LICENSE_REUSED'; row.owner = {name: pkg.name, version: pkg.version};
        row.licenseTexts.push(...hashes.map(id => ({existingPayloadDocumentId: id, sha256: id}))); continue;
      }
      const packageComponent = payload.components.find(value => value.ecosystem === 'npm' && value.name === pkg.name && value.version === pkg.version);
      const ids = (packageComponent?.notices || []).filter(id => looksLikeLicense(documents.get(id), component.declarations));
      if (ids.length) {row.status = 'EXACT_NPM_OWNER_LICENSE_REUSED'; row.owner = {name: pkg.name, version: pkg.version};
        row.licenseTexts.push(...ids.map(id => ({existingPayloadDocumentId: id, sha256: id}))); continue;}
    }
    if (component.name === 'com.facebook.react:react-android') {
      const npm = payload.components.find(value => value.ecosystem === 'npm' && value.name === 'react-native' && value.version === component.version);
      const ids = (npm?.notices || []).filter(id => looksLikeLicense(documents.get(id), component.declarations));
      if (ids.length) {row.status = 'SAME_VERSION_REACT_NATIVE_ROOT_LICENSE_REUSED';
        row.licenseTexts.push(...ids.map(id => ({existingPayloadDocumentId: id, sha256: id}))); continue;}
    }
    const group = groups.find(value => value.select(component));
    if (group) {row.group = group.key; pendingGroups.add(group.key);}
    else row.reason = component.name === 'com.facebook.hermes:hermes-android'
      ? 'Compiler version matches Maven 250829098.0.17, but the installed RN hermes-v0.17.0 tag alone is not a proven exact native artifact source binding.'
      : 'No already bound license text or exact-source rule in this bounded pass.';
  }
  for (const group of groups.filter(item => pendingGroups.has(item.key))) {
    let result;
    try {result = await collectGroup(group);} catch (error) {result = {key: group.key, result: 'COLLECTION_STOPPED', errorType: error.name, reason: error.message};}
    if (result.result !== 'VERSION_BOUND_ROOT_LICENSE_TEXT_COLLECTED') failures.push(result);
    for (const row of resolutions.filter(item => item.group === group.key)) {
      row.sourceResolution = {...result, collected: undefined};
      if (result.result !== 'VERSION_BOUND_ROOT_LICENSE_TEXT_COLLECTED') {row.reason = result.result; continue;}
      const licenses = result.collected.filter(item => item.kind === 'LICENSE');
      if (!licenses.some(item => looksLikeLicense(localBodies.get(item.sha256), row.declared))) {
        row.reason = 'Root text collected but declared license-body marker not confirmed'; continue;
      }
      row.status = 'VERSION_BOUND_ROOT_LICENSE_TEXT_COLLECTED'; row.licenseTexts.push(...licenses);
      row.additionalNotices.push(...result.collected.filter(item => item.kind !== 'LICENSE'));
      if (row.declared.some(item => /Apache/i.test(item.name)) && apache) row.licenseTexts.push(apache);
    }
    console.log(JSON.stringify({group: group.key, result: result.result}));
  }
  assert.equal(hash(read(payloadFile)), sourceBinding.candidate.changes.find(item => item.file === payloadFile).sha256);
  const count = status => resolutions.filter(row => row.status === status).length;
  const result = {format: 'kurdlove.c04-native-fulltext-reconciliation.v1', taskIds: ['B06', 'C04'], recordedAt: new Date().toISOString(),
    result: 'BOUNDED_FULLTEXT_RECONCILIATION_NOT_LEGAL_OR_DISTRIBUTION_ACCEPTANCE',
    candidateCommit: sourceBinding.candidate.commit, retainedAndroidVersion: 147,
    summary: {mavenComponents: records.length, previousComponentsWithSomeNoticeText: records.filter(item => item.notices.length).length,
      previousComponentsWithoutAnyNoticeText: records.filter(item => !item.notices.length).length,
      componentsWithBoundLicenseBody: resolutions.filter(item => item.licenseTexts.length).length,
      canonicalApacheMappings: count('CANONICAL_TEXT_BOUND_TO_DECLARED_LICENSE'),
      existingArtifactBodiesReused: count('PREVIOUS_ARTIFACT_LICENSE_TEXT_REUSED'),
      exactNpmOwnerBodiesReused: count('EXACT_NPM_OWNER_LICENSE_REUSED') + count('SAME_VERSION_REACT_NATIVE_ROOT_LICENSE_REUSED'),
      componentsWithNewVersionBoundRootTexts: count('VERSION_BOUND_ROOT_LICENSE_TEXT_COLLECTED'),
      nonOssTermsDispositionsOpen: count('NON_OSS_TERMS_REFERENCE_REQUIRES_SEPARATE_DISPOSITION'),
      unresolvedLicenseBodyBindings: count('UNRESOLVED'), collectedTextFiles: new Set(sources.map(item => item.sha256)).size, publicRequests: requests.length},
    resolutions, sources, failures, requests,
    stopRules: {maxTagCandidatesPerGroup: 2, maxRootFilesPerGroup: 6, repeatedHostAccessFailures: 2,
      stoppedStandardNavigationSearchRepeated: false, stoppedFontRightsSearchRepeated: false},
    limitations: ['Root or canonical license body is not a complete transitive/vendored NOTICE inventory or legal permission determination.',
      'No root payload, candidate, APK or plan acceptance was silently changed. New texts are local evidence only.',
      'Google SDK and Amazon terms remain references with separate rights/acceptance questions, not generic open-source license copies.',
      'No inference from a license marker establishes commercial redistribution rights, patent clearance or all third-party obligations.'],
    boundaries: {sourceChange: false, dependencyChange: false, newCandidate: false, rebuild: false, install: false, appTest: false,
      privateAccountAccess: false, credentialsRead: false, email: false, termsAccepted: false, purchase: false, upload: false, production: false},
    references: [payloadFile, prior + 'native-license-inventory.json', prior + 'native-license-metadata.json', prior + 'native-license-completion.json',
      'docs/verification/c04-notices147-2026-11-18/source-candidate.json', __filename].map(evidence)};
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
  console.log(JSON.stringify(result.summary));
})().catch(error => {console.error(error.stack); process.exitCode = 1;});
