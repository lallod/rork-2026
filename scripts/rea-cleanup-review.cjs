const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const zlib = require('node:zlib');
const { parse } = require('csv-parse/sync');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo/';
const output = path.join(root, 'docs/verification/rea-cleanup-2026-10-22');
const archive = path.join(root, '.local/state/analysis-tools/cleanup-20261022/removed-files');
const inventory = JSON.parse(fs.readFileSync(path.join(output, 'inventory.json'), 'utf8'));
const removed = [
  app + 'constants/designSystem.ts',
  app + 'assets/images/welcome-chat-function.png',
  app + 'assets/images/welcome-kurdish-concert-function.png',
  app + 'assets/images/welcome-kurdish-party-function.png',
];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const relative = value => path.relative(root, value).replaceAll('\\', '/');
const write = (name, data) => fs.writeFileSync(path.join(output, name), JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const read = name => JSON.parse(fs.readFileSync(path.join(output, name), 'utf8'));

function prepare() {
  assert.equal(fs.existsSync(path.join(output, 'removal-preflight.json')), false);
  assert.equal(fs.existsSync(archive), false);
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--', ...removed], { cwd: root });
  const proofs = removed.map(file => {
    const row = inventory.files.find(item => item.file === file);
    assert.ok(row, file);
    const candidate = inventory.candidates.find(item => item.file === file)
      || inventory.assets.find(item => item.file === file);
    assert.ok(candidate, file);
    assert.deepEqual(candidate.references || candidate.otherTextReferences, [], file);
    assert.deepEqual(candidate.directCodeReferences || [], [], file);
    assert.equal(inventory.reachableFiles.includes(file), false, file);
    const absolute = path.resolve(root, file);
    assert.ok(absolute.startsWith(root + path.sep));
    assert.equal(fs.lstatSync(absolute).isSymbolicLink(), false);
    const bytes = fs.readFileSync(absolute);
    assert.equal(hash(bytes), row.sha256, file);
    const original = execFileSync('git', ['show', `${head}:${file}`], { cwd: root, maxBuffer: 4 * 1024 * 1024 });
    const same = file.endsWith('.ts')
      ? original.toString('utf8').replaceAll('\r\n', '\n') === bytes.toString('utf8').replaceAll('\r\n', '\n')
      : original.equals(bytes);
    assert.ok(same, `Original committed content changed: ${file}`);
    return { ...row, gitCommit: head, gitContentSha256: hash(original), archiveFile: relative(path.join(archive, path.basename(file))) };
  });
  // Preserve byte-identical working copies independently of Git's line-ending conversion.
  fs.mkdirSync(archive, { recursive: true });
  for (const row of proofs) {
    fs.copyFileSync(path.join(root, row.file), path.join(root, row.archiveFile), fs.constants.COPYFILE_EXCL);
    assert.equal(hash(fs.readFileSync(path.join(root, row.archiveFile))), row.sha256);
  }
  write('removal-preflight.json', {
    capturedAt: new Date().toISOString(), taskIds: ['A01', 'A04', 'A05', 'B06'],
    inventorySha256: hash(fs.readFileSync(path.join(output, 'inventory.json'))),
    files: proofs, totalSourceBytes: proofs.reduce((total, row) => total + row.bytes, 0),
    decision: 'Remove only these four unreferenced, unchanged, committed source/resource files. No runtime behavior change intended.',
    exclusions: ['All fixtures, historical evidence, language catalogs, native resources, account/member data, media stores and backups are retained.',
      'No dependency removal: implicit native/build/peer use exists; absence of text references alone is insufficient.',
      'No app-size, startup, frame-rate or device-memory improvement is claimed.'],
  });
  console.log(`Prepared ${proofs.length} removals; ${proofs.reduce((total, row) => total + row.bytes, 0)} bytes independently archived and matched to Git.`);
}

function verify() {
  assert.equal(fs.existsSync(path.join(output, 'verification.json')), false);
  const preflight = read('removal-preflight.json');
  assert.deepEqual(preflight.files.map(row => row.file), removed);
  for (const row of preflight.files) {
    assert.equal(fs.existsSync(path.join(root, row.file)), false, row.file);
    assert.equal(hash(fs.readFileSync(path.join(root, row.archiveFile))), row.sha256, row.archiveFile);
  }
  // Every other snapshotted source/resource must remain byte-identical during this cleanup.
  const preserved = inventory.files.filter(row => !removed.includes(row.file));
  for (const row of preserved) {
    assert.equal(hash(fs.readFileSync(path.join(root, row.file))), row.sha256, row.file);
  }
  const checks = [];
  for (const args of [
    ['scripts/active-app-asset-budget-check.cjs'],
    ['scripts/active-app-performance-integrity-check.cjs'],
    ['scripts/repository-file-audit-test.cjs'],
    ['scripts/route-integrity-check.cjs'],
    [app + 'node_modules/typescript/bin/tsc', '--project', app + 'tsconfig.json', '--noEmit', '--incremental', 'false'],
  ]) {
    const started = Date.now();
    const stdout = execFileSync(process.execPath, args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 300_000 });
    checks.push({ command: ['node', ...args].join(' '), passed: true, durationMs: Date.now() - started, output: stdout.trim() });
    console.log(`PASS ${args[0]}`);
  }
  write('verification.json', {
    capturedAt: new Date().toISOString(), removedCount: removed.length,
    removedSourceBytes: preflight.totalSourceBytes, byteIdenticalPreservedFiles: preserved.length,
    preservedBytes: preserved.reduce((total, row) => total + row.bytes, 0),
    archivesRechecked: true, checks,
    limits: ['Structural list/query/asset checks and TypeScript are not native performance measurements or a new member/browser acceptance.',
      'No active component, route, query, library version, backend, provider account or runtime data changed.'],
  });
}

function dependencies() {
  const modules = path.join(root, app, 'node_modules');
  const packages = fs.readdirSync(modules).flatMap(name => name.startsWith('@')
    ? fs.readdirSync(path.join(modules, name)).map(child => name + '/' + child) : [name]);
  const reviewed = inventory.dependencies.filter(row => !row.references.length).map(row => {
    const consumers = [];
    for (const name of packages) {
      const file = path.join(modules, name, 'package.json');
      if (!fs.existsSync(file)) continue;
      const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        if (manifest[section]?.[row.name]) consumers.push({ package: manifest.name, version: manifest.version,
          section, range: manifest[section][row.name], optionalPeer: manifest.peerDependenciesMeta?.[row.name]?.optional === true });
      }
    }
    return { ...row, consumers, disposition: 'retain-installed-version-and-lockfile' };
  });
  write('dependency-review.json', { capturedAt: new Date().toISOString(), reviewed,
    implicitBuildEvidence: [
      { package: 'expo-system-ui', file: app + 'node_modules/@expo/prebuild-config/build/plugins/withDefaultPlugins.js', reason: 'Versioned Expo SDK default prebuild plugin; native user-interface style/background support.' },
      { package: 'react-native-worklets', file: app + 'node_modules/babel-preset-expo/build/configs/expo.js', reason: 'Preset auto-resolves the installed worklets plugin.' },
      { package: 'react-native-reanimated', file: app + 'node_modules/babel-preset-expo/build/configs/expo.js', reason: 'Preset auto-resolves reanimated fallback plugin; router optional peer.' },
    ].map(row => ({ ...row, sha256: hash(fs.readFileSync(path.join(root, row.file))) })),
    unknownRetained: [{ package: 'zustand', reason: 'No direct source/first-level consumer found. Dependency-tree and native/archive equivalence were not proven; no speculative uninstall or lockfile churn.' }],
    changedPackages: 0, advisoryStatusChanged: false,
  });
  console.log(`Classified ${reviewed.length} apparent unused dependencies without changing installed packages.`);
}

function complete() {
  const verification = read('verification.json');
  assert.equal(verification.checks.length, 5);
  assert.ok(verification.checks.every(check => check.passed));
  const dependencyReview = read('dependency-review.json');
  assert.equal(dependencyReview.reviewed.length, 11);
  const retainedReasons = {
    'components/AnimatedPressable.tsx': 'Retain: button-integrity-check.cjs explicitly checks this shared control; removing it would also change the established regression surface.',
    'components/SkeletonLoader.tsx': 'Retain: reduced-motion-check.cjs exercises its animation cleanup; static app unreachability does not erase that test contract.',
    'constants/profile-health.ts': 'Retain: language-export.generated.json and language-source.generated.json still identify this source in the preserved language review metadata. It is not imported by current app routes.',
    'lib/supabase/eventMedia.ts': 'Retain: shared media-writer/compensation regression contract in active-app-media-upload-integrity-check.cjs and implementation-integrity-check.cjs. Current composer uses composerImageUpload.ts.',
    'lib/supabase/postMedia.ts': 'Retain: legacy upload safety and signed-media regression contract; the current composer uses composerImageUpload.ts. Other postMedia substring hits are not module imports.',
    'lib/supabase/serviceMedia.ts': 'Retain: shared media-writer/compensation regression contract; the current service composer uses composerImageUpload.ts.',
    'lib/supabase/storyMedia.ts': 'Retain: shared media-writer/compensation regression contract; the current composer uses composerImageUpload.ts. Other storyMedia substring hits are not module imports.',
  };
  const candidateDecisions = inventory.candidates.map(row => ({ file: row.file, sha256: row.sha256,
    decision: removed.includes(row.file) ? 'removed-with-recovery-copy' : 'retain',
    reason: removed.includes(row.file) ? 'No static import, route, config or verification reference found; unchanged committed original and independent byte-exact archive preserved.'
      : retainedReasons[row.file.slice(app.length)] }));
  assert.ok(candidateDecisions.every(row => row.reason));
  const duplicateDecisions = inventory.duplicates.map(group => {
    const files = group.files.map(row => row.file);
    let reason;
    if (files.some(file => file.startsWith('supabase/candidates/'))) reason = 'Isolated deployment/rollback candidate and active server source have distinct operational roles.';
    else if (files.some(file => file.includes('/fonts/'))) reason = 'Separate native app and admin/web builds need their own font/license resources; Rudaw bold is retained for the font regression fixture.';
    else if (files.some(file => file.includes('/format-data/'))) reason = 'Each bundled FormatJS package retains its own license notice even when the notice bytes are identical.';
    else if (files.some(file => file.includes('/sentry.'))) reason = 'Next.js discovers server and edge Sentry entry points separately.';
    else if (files.some(file => file.endsWith('auth-session-events.ts'))) reason = 'The separately configured legacy workspace and current app have distinct auth-event modules; legacy workspace retirement is not established.';
    else reason = 'Native icons, legacy-workspace resources and web/PWA icon URLs are distinct manifest/build targets, not interchangeable filesystem aliases.';
    return { sha256: group.sha256, files, bytesEach: group.bytesEach, decision: 'retain-all-copies', reason };
  });
  const oldCandidateBase = 'docs/verification/b01-profile-deadline-web-2026-10-22/attempt-2/';
  const priorMap = JSON.parse(fs.readFileSync(path.join(root, oldCandidateBase, 'source-map-check.json'), 'utf8'));
  const priorPackage = JSON.parse(fs.readFileSync(path.join(root, oldCandidateBase, 'candidate.json'), 'utf8'));
  const oldBundleAbsence = read('removal-preflight.json').files.map(row => ({ file: row.file,
    sourceMapContainsPath: priorMap.mapped.includes(row.file.slice(app.length)),
    packageContainsResourceHash: priorPackage.files.some(file => file.sha256 === row.sha256),
  }));
  assert.ok(oldBundleAbsence.every(row => !row.sourceMapContainsPath && !row.packageContainsResourceHash));
  const performanceReview = [
    { file: app + 'lib/ui/listPerformance.ts', result: 'Long lists start with six rows, batches of eight and window size seven; compact lists use eight/ten/five. Native clipping is enabled, web clipping is not. Configuration/source review, not frame-rate measurement.' },
    { file: app + 'contexts/AppDataContext.tsx', result: 'Existing query keys, 30-second stale window, one retry and auth/consent/public-route guards are retained. No new duplicate-request defect reproduced.' },
    { file: app + 'lib/api/profiles.ts', result: 'Existing batched profile hydration and list cap checked by active-app-performance-integrity-check.cjs; no per-profile Promise.all request chain found by that guard.' },
    { file: app + 'lib/messages/useMessageTimeZone.ts', result: '60-second timer runs only while active/focused; timer, AppState listeners and web focus listener are disposed. Source review only.' },
    { file: app + 'lib/i18n/languagePackRuntime.ts', result: 'Stop path cancels loader and startup/refresh/expiry timers; subscribe returns listener cleanup. Source review only.' },
    { file: app + 'app/_layout.tsx', result: 'Media recovery AppState/online listeners are removed on cleanup. No blanket deletion of queued/private media was attempted.' },
    { file: app + 'lib/i18n/formatters.ts', result: '1,359,627-byte time-zone table is a used Sorani Intl fallback input, not dead JSON. Locale data is registered once; device zone is read each call. No speculative locale reduction.' },
    { file: 'apps/web/app/admin/MasterDataWorkspace.tsx', result: 'LanguageCenter is dynamically loaded after its tab is first visited; large source/export/catalog JSON inputs serve the language workflow, not unused build output.' },
    { file: 'apps/web/app/admin/overview/UserWorldMap.tsx', result: 'City/world reference JSON is fetched by the map and supplies matching/position data; it is not duplicate member data or a deletion target.' },
  ].map(row => ({ ...row, sha256: hash(fs.readFileSync(path.join(root, row.file))) }));
  write('completion.json', {
    schemaVersion: 1, capturedAt: new Date().toISOString(), taskIds: ['A01', 'A04', 'A05', 'B06'], bolk: 5,
    result: 'bounded-cleanup-and-performance-review-delivered-not-full-runtime-or-launch-acceptance',
    evidence: ['inventory.json', 'removal-preflight.json', 'dependency-review.json', 'verification.json'],
    summary: { inventoriedFiles: inventory.summary.selectedFiles, parsedModules: inventory.summary.parsedMobileModules,
      duplicateGroupsReviewed: duplicateDecisions.length, unreachableCandidatesReviewed: candidateDecisions.length,
      removedFiles: verification.removedCount, removedSourceBytes: verification.removedSourceBytes,
      otherSnapshottedFilesByteIdentical: verification.byteIdenticalPreservedFiles, changedDependencies: 0,
      removedDatabaseRows: 0, removedUserFiles: 0 },
    candidateDecisions, duplicateDecisions,
    assets: inventory.assets.map(row => ({ file: row.file, sha256: row.sha256,
      decision: removed.includes(row.file) ? 'removed-with-recovery-copy' : 'retain',
      reason: removed.includes(row.file) ? 'No route/import/config/fixture reference; known committed design asset, not user content.'
        : row.file.endsWith('welcome-event-card.png') ? 'Used by browser/visual event fixtures, not a live route import.'
          : row.file.endsWith('Rudaw-Bold.ttf') ? 'Kept for explicit font-shaping regression/reference fixtures.'
            : 'Active route, native/web build configuration, test fixture, or required font/license documentation.' })),
    dynamicImportReview: { file: app + 'metro-image-size-guard.cjs', line: 2,
      result: 'require argument is require.resolve(image-size), a fixed dependency build-security wrapper, not dynamic loading of removed app files.' },
    priorCandidateEvidence: { sourceMap: oldCandidateBase + 'source-map-check.json', package: oldCandidateBase + 'candidate.json',
      absence: oldBundleAbsence, reusedNotRerun: true,
      limit: 'The removed files were absent from this existing web artifact. No new native build or browser acceptance is claimed; previous recovery-copy changes are still unpublished.' },
    performanceReview,
    preserved: ['All 14 duplicate groups with separate build, regression, license or rollback roles.',
      'Legacy workspaces, migration history, generated language inputs, operational procedures, previous candidate/evidence archives.',
      'Local private stores, member/profile data, media queues, expired/uncertain attachments and all backups; no retention decision inferred.',
      'Existing node-forge/braces/http-cache-semantics patches and all lockfiles. Three previously documented advisories remain unresolved.',
      'The only administrator, accounts, MFA, staging settings/data and production; no commit/push/deployment or purchase.'],
    remainingWithinExistingPlan: [
      { taskId: 'C03', nextBolk: 6, work: 'Fix the three reproduced legacy editor audit failures atomically with safe same-operation retry; preserve delivered moderation/operator evidence.' },
      { taskId: 'C04', work: 'Candidate-dependent artifact/security/license acceptance at the existing release boundary, not a new general scan.' },
      { taskId: 'B06', work: 'The three documented advisories still need suitable upstream correction or documented handling; no new version or risk acceptance inferred.' },
      { taskId: 'B01', work: 'Previously named controlled network/upload interruption, cleared image cache and native/device acceptance remain open.' },
      { taskId: 'A04', work: 'Native/physical storage, lifecycle and performance proof (T08/T19/T20) remains outside this local source review.' },
    ],
    milestoneM1Achieved: false, noNewQueue: true,
  });
  console.log('REA bolk 5: four proven-unused source files removed; all other analyzed source/resources preserved. Next: existing C03 audit repair in bolk 6.');
}

function inventoryReview(accept) {
  const acceptanceFile = path.join(root, 'docs/i18n/current-inventory-acceptance.json');
  const previous = JSON.parse(fs.readFileSync(acceptanceFile, 'utf8'));
  assert.equal(previous.evidence, 'docs/verification/rea-admin-2026-10-22/inventory-review.json');
  const oldDir = path.join(root, 'docs/verification/rea-admin-2026-10-22/inventory');
  const newDir = path.join(output, 'inventory');
  const inspection = JSON.parse(fs.readFileSync(path.join(newDir, 'inspection.json'), 'utf8'));
  const normalizedHash = text => hash(text.replaceAll('\r\n', '\n'));
  const unzip = (directory, name) => zlib.gunzipSync(fs.readFileSync(path.join(directory, name + '.gz'))).toString('utf8');
  for (const entry of previous.files) {
    const current = inspection.files.find(row => row.name === entry.name);
    assert.equal(normalizedHash(unzip(oldDir, entry.name)), entry.currentSha256);
    assert.equal(current.previousAcceptedSha256, entry.currentSha256);
    assert.equal(current.historicalSha256, entry.historicalSha256);
    assert.equal(normalizedHash(unzip(newDir, entry.name)), current.currentSha256);
    assert.equal(normalizedHash(fs.readFileSync(path.join(root, 'docs/i18n', entry.name), 'utf8')), entry.historicalSha256);
  }
  const counts = directory => {
    const result = new Map();
    for (const row of parse(unzip(directory, 'translation-source-occurrences.csv'), { columns: true, skip_empty_lines: true })) {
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
  assert.ok(changes.every(row => row.file === 'apps/web/app/admin/launch-status.generated.json'
    || (row.file === app + 'constants/designSystem.ts' && row.delta < 0)), 'Unreviewed runtime text change');
  assert.equal(fs.existsSync(path.join(root, app, 'constants/designSystem.ts')), false);
  const preflight = read('removal-preflight.json');
  const removedDesign = preflight.files.find(row => row.file === app + 'constants/designSystem.ts');
  assert.equal(hash(fs.readFileSync(path.join(root, removedDesign.archiveFile))), removedDesign.sha256);
  const reviewFile = path.join(output, 'inventory-review.json');
  if (!accept) {
    write('inventory-review.json', { schemaVersion: 1, date: '2026-10-22', taskIds: ['B02', 'C02'],
      previousEvidence: previous.evidence, previousSnapshot: relative(oldDir) + '/', currentSnapshot: relative(newDir) + '/',
      purpose: 'Only plan snapshot text and deletion of an unreachable design-constant source. Not new translation quality, runtime or release acceptance.',
      changes, approved: false, historicalCsvsPreserved: true,
    });
  } else {
    const report = JSON.parse(fs.readFileSync(reviewFile, 'utf8'));
    assert.equal(report.approved, true); assert.deepEqual(report.changes, changes);
    const next = { ...previous, date: '2026-10-22', evidence: relative(reviewFile),
      files: inspection.files.map(({ name, historicalSha256, currentSha256 }) => ({ name, historicalSha256, currentSha256 })) };
    const temporary = acceptanceFile + '.rea-cleanup.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2) + '\n', { flag: 'wx' });
      fs.renameSync(temporary, acceptanceFile);
    } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  }
  console.log(JSON.stringify({ accepted: accept, differenceRows: changes.length, files: [...new Set(changes.map(row => row.file))] }));
}

const action = process.argv[2];
if (action === 'prepare') prepare();
else if (action === 'verify') verify();
else if (action === 'dependencies') dependencies();
else if (action === 'complete') complete();
else if (action === 'inventory') inventoryReview(false);
else if (action === 'accept-inventory') inventoryReview(true);
else throw new Error('Expected prepare, verify, dependencies, complete, inventory or accept-inventory.');
