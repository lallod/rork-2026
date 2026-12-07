const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const probe = require('./b01-profile-cachemiss144-20261112.cjs');
const control = require('./b01-profile-sign144-20261112.cjs');
const { current, read, save, out, work } = probe;
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function closeout() {
  const before = read('baseline');
  const after = await control.controls();
  for (const key of Object.keys(after).filter(k => !['network', 'database'].includes(k))) {
    assert.deepEqual(after[key], before[key], key);
  }
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], before.network[key]);
  assert.deepEqual(after.database.settings, before.database.settings);
  assert.equal(after.database.tables.length, before.database.tables.length);
  const changed = after.database.tables.filter(row => !isDeepStrictEqual(row, before.database.tables.find(v => v.name === row.name)));
  assert.deepEqual(changed.map(row => row.name), ['storage.migrations']);
  const priorMigration = before.database.tables.find(row => row.name === 'storage.migrations');
  assert.equal(changed[0].rows, priorMigration.rows + 1);
  const migrationMetadata = await current.x.database(async db =>
    (await db.query('select to_jsonb(m) entry from storage.migrations m order by id desc limit 2')).rows.map(row => row.entry));
  assert.equal(await current.h.device('shell', 'pm', 'list', 'packages', 'com.kurdlove.qa.imagecachemiss'), '');
  const result = read('instrumentation-result');
  const match = result.output.match(/^INSTRUMENTATION_RESULT: metadata=(\{.*\})$/m);
  assert(match);
  const metadata = JSON.parse(match[1]);
  assert.equal(metadata.imageCacheCleared, false);
  assert.equal(metadata.accountDataOrExportCacheChanged, false);
  assert.equal(metadata.failure, 'NoMatchingNativeImageWithin90Seconds');
  assert(read('04-restored-editor').nodes.some(node => node.id === 'edit-profile-save'));
  save('postflight', {
    at: new Date().toISOString(), status: 'TEST_APP_RESTORED_WITH_SEPARATE_DATABASE_DRIFT',
    unchangedTables: 118, all119TablesUnchanged: false,
    observedDrift: { table: 'storage.migrations', before: priorMigration, after: changed[0], newestMetadata: migrationMetadata,
      causation: 'Not attributed to this read-only test; no migration was executed by the test and no rollback of external changes was attempted.' },
    sourcesUnchanged: 517, appIdentitySessionProfileMediaSettingsAndScopeUnchanged: true,
    temporaryProbeRemoved: true, imageCacheCleared: false, newExportCreated: false,
    restoredEditorVisuallyReviewed: true, originalNeutralImageVisible: true,
  });
  save('observation-disposition', {
    at: new Date().toISOString(), taskId: 'B01', package: 1,
    classification: 'C: native test setup did not reach the required image source; B acceptance remains open',
    observed: 'Android displayed an app-not-responding dialog while instrumentation was active. No initial image sample, natural-expiry event or cache eviction occurred. The bounded probe stopped after 91 seconds. Ordinary profile editing and the neutral photo were restored after probe removal.',
    productDefectEstablished: false, noAutomaticSameMethodRetry: true,
    missingPrerequisite: 'A responsive bounded native observation setup that reaches the signed image source without the instrumentation-time hang.',
    testHarnessCorrection: 'The prepared nested loader entry-point replacement was corrected before native execution; no application source changed.',
    cleanupNotes: 'A source-process stop preserved app data. A redundant cleanup capture was rejected by exclusive-file creation; the existing restored screenshot was preserved and reviewed.',
    inheritedBuildMetadataClarification: 'The inherited build label metadataOnly describes the compiler template, not the full intended probe. The intended scope permits Glide-only cache eviction; runtime evidence proves eviction was not reached.',
    exportRemainder: '../b01-export-remainder144-2026-11-12/disposition.json',
    exportPrerequisitesChanged: false, newExportCreated: false,
  });
  save('completion', {
    at: new Date().toISOString(), preparedAt: '2026-11-12', executedAt: '2026-11-15',
    taskId: 'B01', package: 1, androidBuild: 144,
    status: 'NOT_ACCEPTED_NATIVE_IMAGE_CACHE_MISS_SETUP', accepted: false,
    evidence: ['00-startup-observation.png', 'attempt-disposition.json', 'instrumentation-result.json',
      'removed.json', '04-restored-editor.png', 'observation-disposition.json', 'postflight.json'],
    appCodeChanged: false, backendChangedByTest: false, newExportCreated: false,
    fullPackage1Accepted: false, package2Started: false,
  });
  console.log(JSON.stringify({ status: 'NOT_ACCEPTED_NATIVE_IMAGE_CACHE_MISS_SETUP', restored: true,
    unchangedTables: 118, driftTable: 'storage.migrations', newestMigration: migrationMetadata[0] }));
}

function archive() {
  assert.equal(read('completion').accepted, false);
  assert(read('postflight').temporaryProbeRemoved);
  const signed = read('signing');
  const apk = path.resolve(current.root, signed.apk);
  const expected = path.resolve(work, 'probe.apk');
  assert.equal(apk.toLowerCase(), expected.toLowerCase());
  assert.equal(sha(apk), signed.sha256);
  const removed = [];
  for (const file of [apk, apk + '.idsig']) {
    assert.equal(path.dirname(file).toLowerCase(), path.resolve(work).toLowerCase());
    if (fs.existsSync(file)) { fs.unlinkSync(file); removed.push(path.basename(file)); }
  }
  save('artifact-cleanup', { at: new Date().toISOString(), signedProbeArtifactsRemoved: removed,
    originalAppApkPreserved: true, privateSigningFileRemoved: signed.privateFileRemoved });
  const fixture = path.join(out, 'fixture');
  fs.mkdirSync(fixture);
  for (const file of ['tmp/b01-profile-cachemiss144-20261112.cjs',
    'tmp/b01-profile-cachemiss144-closeout-20261115.cjs',
    'tmp/b01-profile-cachemiss144-20261112/ImageLeaseProbe.java',
    'tmp/b01-profile-cachemiss144-20261112/AndroidManifest.xml']) {
    fs.copyFileSync(path.join(current.root, file), path.join(fixture, path.basename(file)), fs.constants.COPYFILE_EXCL);
  }
  const files = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(file);
      else files.push({ file: path.relative(out, file).replaceAll('\\', '/'), sha256: sha(file) });
    }
  }
  visit(out);
  save('manifest', { at: new Date().toISOString(), taskId: 'B01', files });
  for (const item of files) assert.equal(sha(path.join(out, item.file)), item.sha256);
  console.log(JSON.stringify({ archived: files.length, signedProbeRemoved: !fs.existsSync(apk) }));
}

if (require.main === module) {
  const action = process.argv[2];
  assert(['closeout', 'archive'].includes(action));
  Promise.resolve(action === 'closeout' ? closeout() : archive()).catch(error => {
    console.error(error.message); process.exitCode = 1;
  });
}
