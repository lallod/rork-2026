'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../..');
const requireApp = createRequire(path.join(root, 'rork-2026-main/expo/package.json'));
const { parseStringPromise } = requireApp('xml2js');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const inventoryFile = path.join(__dirname, 'native-license-inventory.json');
const inventory = JSON.parse(fs.readFileSync(inventoryFile));
const output = path.join(__dirname, 'native-license-metadata.json');
assert(!fs.existsSync(output), 'Preserve completed metadata evidence');
const cache = path.join(root, 'tmp/c04-native-license-poms-20261118');
fs.mkdirSync(cache, { recursive: true });
const central = 'https://repo.maven.apache.org/maven2/';
const google = 'https://dl.google.com/dl/android/maven2/';
const requests = [];
const memo = new Map();
const hostFailures = new Map();
const first = value => Array.isArray(value) ? value[0] : value;
const text = value => typeof first(value) === 'string' ? first(value) : null;
const coordinates = value => {
  const parts = value.split(':');
  assert(parts.length === 3 && parts.every(p => /^[A-Za-z0-9_.+-]+$/.test(p)), 'Fixed safe Maven coordinate');
  return parts;
};
function defaultRepository(group) {
  return /^(androidx\.|com\.google\.android\.(?:gms|material|play)|com\.google\.firebase|com\.android\.billingclient|com\.google\.mlkit)/.test(group) ? google : central;
}
async function parsePom(bytes, coordinate, source, depth) {
  const raw = bytes.toString('utf8');
  assert(!/<!DOCTYPE|<!ENTITY/i.test(raw), 'No external XML entities');
  const parsed = (await parseStringPromise(raw)).project;
  const parent = first(parsed.parent);
  const group = text(parsed.groupId) || (parent && text(parent.groupId));
  const version = text(parsed.version) || (parent && text(parent.version));
  const artifact = text(parsed.artifactId);
  const observed = [group, artifact, version].join(':');
  assert.equal(observed, coordinate, 'Published POM coordinate binding');
  const own = first(parsed.licenses)?.license || [];
  const declared = own.map(item => ({ name: text(item.name), url: text(item.url), distribution: text(item.distribution), comments: text(item.comments) }));
  const result = { coordinate, source, sha256: hash(bytes), bytes: bytes.length,
    name: text(parsed.name), projectUrl: text(parsed.url), declaredLicenses: declared, inheritedFrom: null };
  if (declared.length === 0 && parent && depth < 4) {
    const parentCoordinate = [text(parent.groupId), text(parent.artifactId), text(parent.version)].join(':');
    if (/^[A-Za-z0-9_.+-]+:[A-Za-z0-9_.+-]+:[A-Za-z0-9_.+-]+$/.test(parentCoordinate) && parentCoordinate !== coordinate) {
      const inherited = await readPom(parentCoordinate, [], depth + 1);
      result.inheritedFrom = { coordinate: parentCoordinate, result: inherited.result, source: inherited.source || null, sha256: inherited.sha256 || null };
      if (inherited.declaredLicenses?.length) result.declaredLicenses = inherited.declaredLicenses;
    }
  }
  result.result = result.declaredLicenses.length ? 'VERSIONED_POM_LICENSE_DECLARATION' : 'POM_WITHOUT_RESOLVED_LICENSE_DECLARATION';
  return result;
}
async function readPom(coordinate, localFiles = [], depth = 0) {
  if (memo.has(coordinate)) return memo.get(coordinate);
  const [group, artifact, version] = coordinates(coordinate);
  for (const local of localFiles) {
    const file = path.resolve(root, local);
    assert(file.startsWith(root + path.sep));
    if (!fs.existsSync(file)) continue;
    const result = await parsePom(fs.readFileSync(file), coordinate, { file: relative(file) }, depth);
    memo.set(coordinate, result);
    return result;
  }
  const repository = defaultRepository(group);
  const url = repository + group.replaceAll('.', '/') + '/' + artifact + '/' + version + '/' + artifact + '-' + version + '.pom';
  if ((hostFailures.get(repository) || 0) >= 2) return { coordinate, result: 'STOPPED_REPEATED_REPOSITORY_ACCESS_FAILURE', source: { url } };
  const file = path.join(cache, hash(Buffer.from(url)) + '.pom');
  let bytes;
  if (fs.existsSync(file)) bytes = fs.readFileSync(file);
  else {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      requests.push({ url, status: response.status });
      if (!response.ok) {
        // Distinct missing versions are recorded individually; repeated access/service failures stop the host.
        if (response.status !== 404) hostFailures.set(repository, (hostFailures.get(repository) || 0) + 1);
        const failure = { coordinate, result: 'POM_HTTP_' + response.status, source: { url } };
        memo.set(coordinate, failure);
        return failure;
      }
      hostFailures.set(repository, 0);
      bytes = Buffer.from(await response.arrayBuffer());
      assert(bytes.length <= 2 * 1024 * 1024, 'Bounded POM read');
      fs.writeFileSync(file, bytes, { flag: 'wx' });
    } catch (error) {
      hostFailures.set(repository, (hostFailures.get(repository) || 0) + 1);
      const failure = { coordinate, result: 'POM_REQUEST_FAILED', source: { url }, error: error.message };
      memo.set(coordinate, failure);
      return failure;
    }
  }
  const result = await parsePom(bytes, coordinate, { url, cachedFile: relative(file) }, depth);
  memo.set(coordinate, result);
  return result;
}

(async () => {
  const libraries = [];
  for (const item of inventory.libraries.filter(item => item.kind === 'MAVEN_LIBRARY')) {
    libraries.push({ id: item.id, ...(await readPom(item.coordinate, item.cachedPoms)) });
    if (libraries.length % 50 === 0) console.log(JSON.stringify({ metadataProcessed: libraries.length, total: 276 }));
  }
  const unresolved = libraries.filter(item => item.result !== 'VERSIONED_POM_LICENSE_DECLARATION');
  const result = {
    format: 'kurdlove.c04-native-license-metadata.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: unresolved.length ? 'MAVEN_DECLARATIONS_COLLECTED_WITH_NAMED_GAPS' : 'MAVEN_DECLARATIONS_COLLECTED',
    candidateCommit: inventory.candidateCommit, inventory: { file: relative(inventoryFile), sha256: hash(fs.readFileSync(inventoryFile)) },
    summary: { mavenLibraries: libraries.length, withDeclaration: libraries.length - unresolved.length,
      unresolved: unresolved.length, localPoms: libraries.filter(item => item.source?.file).length,
      inheritedDeclarations: libraries.filter(item => item.inheritedFrom && item.declaredLicenses.length).length,
      anonymousPublicRequests: requests.length },
    libraries, parentPoms: [...memo.values()].filter(p => !libraries.some(l => l.coordinate === p.coordinate)),
    unresolved: unresolved.map(item => ({ coordinate: item.coordinate, result: item.result, source: item.source })), requests,
    boundaries: { authenticationUsed: false, appDataSent: false, dependencyInstall: false, candidateChange: false,
      email: false, payment: false, appTest: false, distributionApproval: false },
    limitations: ['License declarations in exact-version POMs are metadata, not collected license texts or legal acceptance.',
      'Public POMs are bound by coordinate and receipt hash, not publisher signatures or a reproducible build.',
      'Inherited declarations do not establish vendored/native subcomponent attribution.',
      'No unapproved upgrade, APK notice injection, app/store publishing, font-rights or iOS acceptance.'],
    procedure: { file: relative(__filename), sha256: hash(fs.readFileSync(__filename)) }
  };
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result.summary));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
