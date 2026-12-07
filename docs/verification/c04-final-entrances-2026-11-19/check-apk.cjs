'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const dir = path.join(__dirname, 'android');
const work = path.join(root, 'tmp/c04-ci149');
const app = path.join(root, 'tmp/c04-ci-passed-source-20261119/source/rork-2026-main/expo');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const evidence = file => ({file: relative(path.resolve(root, file)), sha256: sha(read(file))});
const save = (name, value) => fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
const mode = process.argv[2];
assert(['unsigned', 'signed'].includes(mode));
const meta = json(path.join(dir, 'candidate.json'));
const build = json(path.join(dir, 'build-01.json'));
assert.equal(build.exitCode, 0);
assert.equal(build.offlineGradle, true);
const signing = mode === 'signed' ? json(path.join(dir, 'signing.json')) : null;
const apk = path.resolve(root, signing ? signing.apk : build.apk.path);
assert.equal(sha(read(apk)), signing ? signing.sha256 : build.apk.sha256);
const archive = JSON.parse(execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-File',
  path.join(root, 'docs/verification/c04-notices147-2026-11-18/read-apk-entries.ps1'), '-Apk', apk], {encoding: 'utf8', windowsHide: true, maxBuffer: 16e6, timeout: 120000}));
const entries = new Map(archive.entries.map(item => [item.entry, item]));
assert.equal(entries.size, archive.entries.length, 'No duplicate archive paths');
const notice = entries.get('assets/third_party_notices.json');
assert(notice);
assert.equal(notice.sha256, meta.sourceControls['assets/legal/third_party_notices.json']);
assert.equal(notice.bytes, read(path.join(app, 'assets/legal/third_party_notices.json')).length);
assert(!archive.entries.some(item => /\.map$/.test(item.entry)), 'No source maps in APK');
for (const item of meta.inventory) {
  assert.equal(sha(read(path.join(work, item.file))), item.sha256, item.file);
  assert.equal(sha(read(path.join(app, item.file))), meta.sourceControls[item.file], item.file);
}

if (mode === 'signed') {
  const unsigned = json(path.join(dir, 'artifact-check.json'));
  assert.equal(unsigned.result, 'PASS_NOTICE_IN_UNSIGNED_APK');
  const content = values => values.filter(item => !/^META-INF\/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))$/i.test(item.entry)).sort((a,b) => a.entry.localeCompare(b.entry));
  assert.deepEqual(content(archive.entries), content(unsigned.archiveEntries), 'Signing preserves application payload');
  assert(signing.existingIdentityPreserved && signing.privateFileAclVerified && signing.privateFileRemoved);
  assert(signing.permissionsUnchanged && signing.backupGuardsPreserved && signing.sixteenKbZipAlignment);
  save('signed-artifact-check', {taskIds: meta.taskIds, at: new Date().toISOString(), result: 'PASS_NOTICE_IN_SIGNED_APK',
    versionCode: 149, apk: evidence(apk), notice, signedPayloadMatchesUnsigned: true,
    existingSigningIdentityPreserved: true, temporaryPrivateFileRemoved: true, installed: false,
    newUserJourneysApproved: [], references: ['artifact-check.json', 'signing.json'].map(file => evidence(path.join(dir, file))),
    limits: ['Local APK packaging and signature evidence only; not GitHub CI, a new runtime acceptance, IPA or full license clearance.']});
  console.log(JSON.stringify({result: 'PASS_NOTICE_IN_SIGNED_APK', noticeBytes: notice.bytes, sha256: signing.sha256, installed: false}));
} else {
  const mapFile = path.join(work, 'android/app/build/intermediates/sourcemaps/react/release/index.android.bundle.packager.map');
  const map = json(mapFile);
  const baselineFile = path.join(root, 'tmp/c04-notices148/android/app/build/intermediates/sourcemaps/react/release/index.android.bundle.packager.map');
  const baseline = json(baselineFile);
  const priorSource = json('docs/verification/c04-consolidated-package-2026-11-18/android/candidate.json');
  const priorArtifact = json('docs/verification/c04-consolidated-package-2026-11-18/android/artifact-check.json');
  const prior = {
    files: json('docs/verification/b01-feed-startup146-build-2026-11-17/bundle-audit.json').files,
    nativeLibraries: priorArtifact.nativeChecks.map(item => item.entry),
    elfChecks: priorArtifact.nativeChecks.map(item => ({file: item.entry, sha256: item.sha256, loadAlignments: item.loadAlignments})),
  };
  const matched = [];
  for (const item of meta.inventory) {
    if (!/\.(?:[cm]?[jt]sx?|json)$/.test(item.file)) continue;
    const index = map.sources.indexOf('/' + item.file);
    if (index < 0) continue;
    assert.equal(sha(map.sourcesContent[index]), item.sha256, item.file);
    matched.push(item.file);
  }
  assert.deepEqual(matched, prior.files, 'Same previously bound app source files');
  assert.deepEqual(map.sources, baseline.sources, 'No new JavaScript modules');
  const generatedDifferences = [];
  for (let index = 0; index < map.sources.length; index++) {
    const before = baseline.sourcesContent[index];
    const after = map.sourcesContent[index];
    if (before === after) continue;
    const name = map.sources[index];
    if (name === '/lib/i18n/soraniManual.ts') {
      assert.equal(sha(before), priorSource.sourceControls['lib/i18n/soraniManual.ts']);
      assert.equal(sha(after), meta.sourceControls['lib/i18n/soraniManual.ts']);
      generatedDifferences.push({source: name, beforeSha256: sha(before), afterSha256: sha(after),
        reason: 'Only declared product delta: the CI-passed Sorani retry translation'});
      continue;
    }
    const generatedRoutes = name === '/app?ctx=e6a1aea4960de44c18a5ce9190ce6cab071b72da';
    assert(generatedRoutes || ['__debugid__', '\0polyfill:environment-variables'].includes(name), 'Unexpected module source change: ' + name);
    if (generatedRoutes) {
      assert.equal(before.replaceAll('c04-notices148', 'c04-ci149'), after,
        'Generated route map may change only the candidate working directory');
    }
    if (name === '\0polyfill:environment-variables') {
      const release = /kurdlove-[a-z0-9-]+@2026-11-\d\d/g;
      assert.equal(before.replace(release, '[release-id]'), after.replace(release, '[release-id]'), 'Only the declared build release may change');
    }
    generatedDifferences.push({source: name, beforeSha256: sha(before), afterSha256: sha(after),
      reason: generatedRoutes ? 'Generated route map uses the new isolated working directory' :
        name === '__debugid__' ? 'Generated bundle identifier' : 'Declared candidate release identifier'});
  }
  assert.equal(generatedDifferences.filter(item => item.source === '/lib/i18n/soraniManual.ts').length, 1);
  const bundle = path.join(work, 'android/app/build/generated/assets/react/release/index.android.bundle');
  assert.equal(entries.get('assets/index.android.bundle').sha256, sha(read(bundle)));
  const native = archive.entries.filter(item => /^lib\/[^/]+\/[^/]+\.so$/.test(item.entry));
  assert.deepEqual(native.map(item => item.entry).sort(), [...prior.nativeLibraries].sort());
  const nativeChecks = native.map(item => {
    const before = prior.elfChecks.find(check => check.file === item.entry);
    return {...item, unchangedSince148: before.sha256 === item.sha256,
      loadAlignments: before.sha256 === item.sha256 ? before.loadAlignments : null};
  });
  const changed = nativeChecks.filter(item => !item.unchangedSince148);
  if (changed.length) {
    const extraction = path.join(work, 'artifact-native-check');
    fs.mkdirSync(extraction);
    execFileSync(path.join(root, 'tmp/c05-storage-process-jdk/jdk-17.0.20.1+1/bin/jar.exe'),
      ['xf', apk, ...changed.map(item => item.entry)], {cwd: extraction, windowsHide: true});
    for (const item of changed) {
      const file = path.join(extraction, item.entry);
      assert.equal(sha(read(file)), item.sha256);
      const headers = execFileSync(path.join(root, 'tmp/c05-android-runtime-20261010/sdk/ndk/27.1.12297006/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-readelf.exe'),
        ['-lW', file], {encoding: 'utf8', windowsHide: true});
      item.loadAlignments = headers.split(/\r?\n/).filter(line => /^\s*LOAD\s/.test(line)).map(line => Number.parseInt(line.trim().split(/\s+/).at(-1), 16));
    }
  }
  assert(nativeChecks.every(item => item.loadAlignments.length && item.loadAlignments.every(value => value >= 16384)));
  save('artifact-check', {taskIds: meta.taskIds, at: new Date().toISOString(), result: 'PASS_NOTICE_IN_UNSIGNED_APK',
    versionCode: 149, apk: evidence(apk), notice, controlledSources: meta.inventory.length, matchedSourceFiles: matched.length,
    onlyDeclaredSoraniModuleChanged: true, otherApplicationAndDependencyModuleSourcesUnchanged: true, generatedDifferences, sourceModuleCount: map.sources.length,
    nativeChecks, reusedNativeAlignmentChecks: nativeChecks.length - changed.length, newNativeAlignmentChecks: changed.length,
    archiveEntries: archive.entries, noSourceMapsPackaged: true, installed: false, newUserJourneysApproved: [],
    references: [mapFile, baselineFile, 'docs/verification/b01-feed-startup146-build-2026-11-17/bundle-audit.json',
      path.join(dir, 'candidate.json'), path.join(dir, 'build-01.json')].map(evidence),
    limits: ['Unsigned local packaging evidence only. Runtime tests retained for unchanged functional sources; not a claim of new runtime acceptance.',
      'Existing standard-navigation, font and other rights limitations remain. IPA not built or verified.']});
  console.log(JSON.stringify({result: 'PASS_NOTICE_IN_UNSIGNED_APK', controlledSources: meta.inventory.length,
    boundAppSources: matched.length, nativeLibraries: native.length, reusedNativeAlignmentChecks: native.length - changed.length, noticeBytes: notice.bytes}));
}
