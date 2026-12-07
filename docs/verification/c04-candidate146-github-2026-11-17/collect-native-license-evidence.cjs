'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const requireApp = createRequire(path.join(app, 'package.json'));
const { parseStringPromise } = requireApp('xml2js');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const hashBytes = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const hash = file => hashBytes(fs.readFileSync(file));
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(__dirname, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const evidence = file => ({ file: relative(file), sha256: hash(file) });
const buildRoot = path.join(root, 'tmp/b01-location-alerts122-20261106/android');
const model = path.join(buildRoot, 'app/build/intermediates/lint_vital_report_lint_model/release/generateReleaseLintVitalReportModel');
const cache = path.join(root, 'tmp/g/caches/modules-2/files-2.1');
const prior = json(path.join(__dirname, 'known-dependencies-artifact.json'));
const candidate = path.join(root, 'tmp/c04-reviewed-candidate-20261117/source');
const manifest = json(path.join(root, 'tmp/c04-reviewed-candidate-20261117/manifest.json'));
const lockPath = 'rork-2026-main/expo/package-lock.json';
assert.equal(hash(path.join(candidate, lockPath)), manifest.files.find(f => f.file === lockPath).sha256);
const lock = json(path.join(candidate, lockPath));
const outputFile = path.join(__dirname, 'native-license-inventory.json');
assert(!fs.existsSync(outputFile), 'Preserve existing receipts; do not repeat completed collection');

async function xml(file) {
  const text = fs.readFileSync(file, 'utf8');
  assert(!/<!DOCTYPE|<!ENTITY/i.test(text), 'No external XML entities');
  return parseStringPromise(text);
}
function childFiles(dir, extension) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isFile()) return file.endsWith(extension) ? [file] : [];
    if (!entry.isDirectory()) return [];
    return fs.readdirSync(file, { withFileTypes: true })
      .filter(item => item.isFile() && item.name.endsWith(extension)).map(item => path.join(file, item.name));
  });
}
function packageRecord(name) {
  const directory = path.join(app, 'node_modules', name);
  if (!fs.existsSync(path.join(directory, 'package.json'))) return null;
  const pkg = json(path.join(directory, 'package.json'));
  const locked = lock.packages['node_modules/' + name];
  assert(locked && pkg.version === locked.version, 'Native npm owner must match frozen lock: ' + name);
  const licenseFiles = fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(?:licen[sc]e|copying|notice|copyright)(?:[._-].*)?$/i.test(entry.name))
    .map(entry => evidence(path.join(directory, entry.name)));
  return { name, version: pkg.version, license: pkg.license || null, metadataMatchesLock: true, licenseFiles };
}

(async () => {
  const graphFile = path.join(model, 'release-artifact-dependencies.xml');
  const librariesFile = path.join(model, 'release-artifact-libraries.xml');
  const graph = (await xml(graphFile)).dependencies.package[0];
  const libraries = (await xml(librariesFile)).libraries.library;
  const names = new Set(graph.dependency.map(item => item.$.name));
  assert.equal(names.size, 296);
  assert.equal(libraries.length, 296);
  for (const library of libraries) assert(names.has(library.$.name));
  const autolinkFile = path.join(buildRoot, 'build/generated/autolinking/autolinking.json');
  const autolink = json(autolinkFile);
  const owners = new Map(Object.keys(autolink.dependencies).map(name => [name.replace(/^@/, '').replaceAll('/', '_'), name]));
  for (const name of ['expo-modules-core', 'expo-log-box', 'expo-constants']) owners.set(name, name);
  const firstParty = new Set(['native-map-capabilities', 'storage-process-guard']);
  const records = [];
  const archives = new Set();
  for (const library of libraries) {
    const item = library.$;
    if (item.project) {
      const module = item.project.slice(1);
      const name = owners.get(module);
      assert(name || firstParty.has(module), 'Unmapped native project: ' + module);
      records.push({ id: item.name, kind: firstParty.has(module) ? 'FIRST_PARTY_PROJECT' : 'NPM_NATIVE_PROJECT',
        project: item.project, package: name ? packageRecord(name) : null });
      continue;
    }
    const parts = item.resolved.split(':');
    assert.equal(parts.length, 3);
    const [group, artifact, version] = parts;
    assert(parts.every(part => /^[A-Za-z0-9_.+-]+$/.test(part)), 'Safe Maven coordinate');
    const extension = item.name.endsWith('@aar') ? '.aar' : '.jar';
    const classifier = item.name.split('@')[0].split(':')[3];
    const fileName = artifact + '-' + version + (classifier ? '-' + classifier : '') + extension;
    const cacheDir = path.join(cache, group, artifact, version);
    const original = childFiles(cacheDir, extension).filter(file => path.basename(file) === fileName);
    assert(original.length <= 1, 'Ambiguous cached artifact: ' + item.resolved);
    const jars = (item.jars || '').split(';').filter(Boolean);
    for (const file of [...original, ...jars]) {
      assert(path.resolve(file).startsWith(root + path.sep), 'Read archives only in project');
      if (fs.existsSync(file)) archives.add(path.resolve(file));
    }
    const record = { id: item.name, kind: 'MAVEN_LIBRARY', coordinate: item.resolved,
      cachedArtifacts: original.map(relative), transformedJars: jars.map(relative),
      missingArtifacts: [...original, ...jars].filter(file => !fs.existsSync(file)).map(relative),
      cachedPoms: childFiles(cacheDir, '.pom').map(relative) };
    if (artifact.startsWith('expo.modules.')) {
      const packages = Object.keys(lock.packages).filter(key => /^node_modules\/(?:expo-[^/]+|@expo\/[^/]+)$/.test(key));
      const relativePom = path.join('local-maven-repo', ...group.split('.'), artifact, version, artifact + '-' + version + '.pom');
      const matches = packages.filter(key => fs.existsSync(path.join(app, key, relativePom)));
      assert.equal(matches.length, 1, 'Exactly one local Expo Maven owner: ' + item.resolved);
      record.package = packageRecord(matches[0].slice('node_modules/'.length));
      record.cachedPoms.push(relative(path.join(app, matches[0], relativePom)));
    }
    records.push(record);
  }
  const input = { root, archives: [...archives], signedApk: path.resolve(root, prior.android.apk),
    unsignedApk: path.join(buildRoot, 'app/build/outputs/apk/release/app-release.apk') };
  const temporary = path.join(root, 'tmp/c04-native-license-20261118-inputs.json');
  if (fs.existsSync(temporary)) assert.deepEqual(json(temporary), input, 'Retain identical bounded archive inputs');
  else fs.writeFileSync(temporary, JSON.stringify(input), { flag: 'wx' });
  const scriptFile = path.join(__dirname, 'read-native-license-archives.ps1');
  const archiveRead = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', scriptFile, '-InputFile', temporary],
    { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 20 * 1024 * 1024 }));
  assert.equal(archiveRead.signed.sha256, prior.android.sha256);
  const build = json(path.join(root, 'docs/verification/b01-feed-startup146-build-2026-11-17/build-02.json'));
  assert.equal(archiveRead.unsigned.sha256, build.apk.sha256);
  const metadataFile = path.join(buildRoot, 'app/build/outputs/apk/release/output-metadata.json');
  assert.equal(json(metadataFile).elements[0].versionCode, 146);
  const notices = ['KurdLove Android 146: native archive license evidence',
    'Collected verbatim from named local archives; not a complete compliance or distribution approval.', ''];
  for (const archive of archiveRead.archives) {
    for (const notice of archive.notices) notices.push('=== ' + archive.file + '!/' + notice.entry + ' ===', notice.text, '');
  }
  for (const notice of archiveRead.signed.notices) notices.push('=== SIGNED APK!/' + notice.entry + ' ===', notice.text, '');
  const noticeFile = path.join(__dirname, 'third-party-notices.android146-native.txt');
  fs.writeFileSync(noticeFile, notices.join('\n'), { flag: 'wx' });
  const result = {
    format: 'kurdlove.c04-native-license-inventory.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: 'PRESERVED_RELEASE_GRAPH_AND_ARCHIVE_NOTICES_COLLECTED', candidateCommit: prior.candidateCommit,
    inputs: [graphFile, librariesFile, autolinkFile, metadataFile, scriptFile, __filename].map(evidence),
    candidateLock: evidence(path.join(candidate, lockPath)),
    provenance: 'Retained local release graph from the Android 146 build directory. Original and signed APK hashes match prior accepted receipts. This does not independently prove reproducibility or every graph entry in final DEX.',
    summary: { runtimeEntries: records.length, mavenLibraries: records.filter(r => r.kind === 'MAVEN_LIBRARY').length,
      npmNativeProjects: records.filter(r => r.kind === 'NPM_NATIVE_PROJECT').length,
      firstPartyProjects: records.filter(r => r.kind === 'FIRST_PARTY_PROJECT').length,
      archivesRead: archiveRead.archives.length,
      archiveNoticeDocuments: archiveRead.archives.reduce((n, a) => n + a.notices.length, 0),
      signedApkNoticeDocuments: archiveRead.signed.notices.length,
      signedApkNativeLibraries: archiveRead.signed.nativeLibraries.length },
    libraries: records, archiveRead, noticeCollection: evidence(noticeFile),
    boundaries: { appCodeChanged: false, dependencyChanged: false, rebuild: false, installation: false, newUserJourneyAccepted: false,
      networkRequests: 0, credentialsRead: false, publication: false, candidateChanged: false },
    limits: ['POM license declarations still require collection/attribution.', 'Nested or vendored licenses may require separate notices.',
      'Collected texts are not added to or shown by the app.', 'No iOS, assets/font rights, legal conclusion or whole C04/M1 acceptance.']
  };
  save('native-license-inventory.json', result);
  console.log(JSON.stringify(result.summary));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
