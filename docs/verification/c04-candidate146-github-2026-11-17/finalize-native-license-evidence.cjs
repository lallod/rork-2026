'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const { parseStringPromise } = createRequire(path.join(app, 'package.json'))('xml2js');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const read = name => JSON.parse(fs.readFileSync(path.join(__dirname, name)));
const bound = file => ({ file: relative(file), sha256: hash(fs.readFileSync(file)) });
const inventory = read('native-license-inventory.json');
const metadata = read('native-license-metadata.json');
const javascript = read('android-license-resolution.json');
const destination = path.join(__dirname, 'native-license-completion.json');
assert(!fs.existsSync(destination), 'Do not repeat completed reconciliation');
const first = values => values?.[0] || null;
const followups = [];

(async () => {
  assert.equal(metadata.unresolved.length, 6);
  for (const item of metadata.unresolved) {
    const [group, artifact, version] = item.coordinate.split(':');
    assert(/^[A-Za-z0-9_.+-]+:[A-Za-z0-9_.+-]+:[A-Za-z0-9_.+-]+$/.test(item.coordinate));
    const repository = group === 'com.github.Dimezis' ? 'https://www.jitpack.io/' : 'https://dl.google.com/dl/android/maven2/';
    const url = repository + group.replaceAll('.', '/') + '/' + artifact + '/' + version + '/' + artifact + '-' + version + '.pom';
    let result;
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
      result = { coordinate: item.coordinate, url, status: response.status };
      if (response.ok) {
        const bytes = Buffer.from(await response.arrayBuffer());
        assert(bytes.length <= 2 * 1024 * 1024);
        assert(!/<!DOCTYPE|<!ENTITY/i.test(bytes.toString('utf8')));
        const pom = (await parseStringPromise(bytes)).project;
        assert.equal([first(pom.groupId), first(pom.artifactId), first(pom.version)].join(':'), item.coordinate);
        result.licenses = (first(pom.licenses)?.license || []).map(license => ({ name: first(license.name), url: first(license.url) }));
        result.sha256 = hash(bytes);
        const cache = path.join(root, 'tmp/c04-native-license-poms-20261118', hash(Buffer.from(url)) + '.pom');
        fs.writeFileSync(cache, bytes, { flag: 'wx' });
        result.cachedFile = relative(cache);
        result.result = result.licenses.length ? 'VERSIONED_POM_LICENSE_DECLARATION' : 'POM_WITHOUT_LICENSE_DECLARATION';
      } else result.result = 'POM_HTTP_' + response.status;
    } catch (error) { result = { ...result, coordinate: item.coordinate, url, result: 'FOLLOWUP_FAILED', error: error.message }; }
    followups.push(result);
  }
  // Gradle's project name omits the npm scope; this supplements, rather than rewrites, the first inventory.
  const packagePath = 'node_modules/@expo/log-box';
  const lockFile = path.join(root, 'tmp/c04-reviewed-candidate-20261117/source/rork-2026-main/expo/package-lock.json');
  const lock = JSON.parse(fs.readFileSync(lockFile));
  const pkgFile = path.join(app, packagePath, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgFile));
  assert.equal(pkg.version, lock.packages[packagePath].version);
  const licenses = fs.readdirSync(path.dirname(pkgFile), { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(licen[sc]e|notice|copying|copyright)([._-].*)?$/i.test(entry.name))
    .map(entry => bound(path.join(path.dirname(pkgFile), entry.name)));
  const alias = { project: ':expo-log-box', name: pkg.name, version: pkg.version, declaredLicense: pkg.license,
    packagePath, metadataMatchesLock: true, licenseFiles: licenses, manifest: bound(pkgFile) };
  const reused = [];
  for (const item of inventory.libraries.filter(item => item.package && item.package.licenseFiles.length === 0)) {
    const prior = javascript.resolutions.find(row => row.name === item.package.name);
    assert(prior?.status === 'PINNED_UPSTREAM_LICENSE_TEXT_COLLECTED', 'Reuse only previously resolved license evidence');
    reused.push({ library: item.id, package: item.package.name, version: item.package.version,
      priorEvidence: 'android-license-resolution.json', licenses: prior.licenses });
  }
  const unresolved = followups.filter(item => item.result !== 'VERSIONED_POM_LICENSE_DECLARATION');
  const result = {
    format: 'kurdlove.c04-native-license-completion.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: 'NATIVE_LICENSE_EVIDENCE_COLLECTED_NOT_DISTRIBUTION_APPROVAL', candidateCommit: inventory.candidateCommit,
    evidence: ['native-license-inventory.json', 'native-license-metadata.json', 'android-license-resolution.json']
      .map(file => bound(path.join(__dirname, file))),
    summary: { runtimeEntries: 296, mavenLibraries: 276,
      mavenLicenseDeclarations: metadata.summary.withDeclaration + followups.length - unresolved.length,
      unresolvedMavenDeclarations: unresolved.length, npmNativeProjects: 18, mappedNpmNativeProjects: 18,
      firstPartyProjects: 2, localExpoPrebuiltPoms: metadata.summary.localPoms,
      archiveNoticeDocuments: inventory.summary.archiveNoticeDocuments,
      signedApkNoticeDocuments: inventory.summary.signedApkNoticeDocuments,
      signedApkNativeLibraries: inventory.summary.signedApkNativeLibraries,
      reusedUpstreamNpmLicenseTexts: reused.length, additionalPublicRequests: followups.length,
      newAppJourneysAccepted: 0 },
    followups, gradleNpmAlias: alias, reusedNpmLicenses: reused, unresolvedMavenDeclarations: unresolved,
    procedureCorrections: ['The initial collector omitted scoped Expo Maven owners; corrected before report creation.',
      'The child PowerShell process lacked Get-FileHash; the collector uses the standard .NET SHA-256 API.',
      'Six POMs were not on Maven Central. This receipt records one lookup each at a repository already named by the retained build.',
      'The initial native project inventory left expo-log-box unowned. The exact scoped package above supplies the mapping.'],
    remainingWithinExistingCriteria: ['License declarations are not a full set of applicable license/NOTICE texts or legal rights.',
      'Reconcile required notices with actual in-app/artifact distribution before distribution acceptance.',
      'Vendored native components, assets/font rights, other platforms and competent final acceptance remain.',
      'standard-navigation@0.0.5 remains the separately documented JavaScript text gap; do not repeat the stopped search.',
      'Build metadata is preserved evidence, not an independently reproducible build or blanket security clearance.'],
    boundaries: { sourceChanged: false, dependenciesChanged: false, candidateChanged: false, install: false, rebuild: false,
      appOrEmulatorTest: false, accountOrPermissionChange: false, production: false, email: false, purchase: false, publish: false },
    procedure: bound(__filename)
  };
  fs.writeFileSync(destination, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result.summary));
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
