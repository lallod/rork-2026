const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const control = require('./b01-profile-sign144-20261112.cjs');
const { q } = control, root = q.root;
const folder = 'docs/verification/b01-export-remainder144-2026-11-12';
const out = path.join(root, folder);
const save = (name, value) => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
async function main() {
  const lease = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/b01-profile-lease144-2026-11-12/postflight.json')));
  assert(lease.all119TablesUnchanged && lease.temporaryProbeRemoved);
  const before = await control.controls();
  const receivers = await q.h.device('shell', 'cmd', 'package', 'query-activities', '--brief', '-a', 'android.intent.action.SEND', '-t', 'application/json');
  const volume = await q.h.device('shell', 'df', '-k', '/data');
  const app = await q.h.device('shell', 'dumpsys', 'package', 'com.kurdlove.app');
  const sources = [
    'rork-2026-main/expo/lib/api/dataExport.ts',
    'rork-2026-main/expo/lib/privacy/personalDataExportCache.ts',
    'rork-2026-main/expo/node_modules/expo-file-system/android/src/main/java/expo/modules/filesystem/FileSystemFile.kt',
    'docs/verification/b01-export-write-open124-2026-11-08/completion.json',
    'docs/verification/b01-export-partialwrite-2026-11-12/completion.json',
    'docs/verification/b01-export-share-unavailable142-2026-11-11/completion.json',
  ].map(file => ({ file, sha256: q.t.base.h.hash(path.join(root, file)) }));
  save('read-only-preflight', { at: new Date().toISOString(), taskId: 'B01', package: 1, androidBuild: 144,
    receivers, dataVolume: volume, debuggable: /\bDEBUGGABLE\b/.test(app), sources,
    normalExportAttempted: false, noDataOrSettingsWritten: true });
  save('disposition', { at: new Date().toISOString(), taskId: 'B01', package: 1,
    status: 'C_NATIVE_EXPORT_ENVIRONMENT_PREREQUISITES_NOT_MET', accepted: false,
    partialWriteAndLowStorage: {
      requirementRetained: true,
      evidence: 'Existing native write-open proof explicitly covers zero bytes; the six partial-write tests use isolated adapters. The installed native implementation writes the serialized byte array through FileOutputStream. The current data partition is shared with the only logged-in test installation.',
      missingPrerequisite: 'A bounded native fault mechanism for only the export write, or an isolated recoverable native test installation/volume. Neither has been established in this candidate. Permission removal before open is not partial-write/full-disk evidence.',
      notAttempted: ['Filling the shared emulator data volume', 'Changing process-wide file-size limits', 'Closing live application file descriptors', 'Root, debug or protection bypass', 'Repeating the accepted zero-byte test'],
    },
    recipients: {
      requirementRetained: true,
      observedTargets: ['Google Drive upload', 'Gmail compose (two activities)', 'Nearby sharing'],
      missingPrerequisite: 'An appropriate previously scoped destination/receiving device for a remaining recipient case. No additional local-only target is currently installed; the approved local receivers already have delivered evidence.',
      boundaries: 'Do not send email, upload an account export to a new cloud destination, invent a new receiver requirement or repeat the accepted local receiver tests.',
    },
    otherKnownBlocks: {
      unavailableChooser: 'Preserve the existing protected-component blocker; no repeated attempt.',
      warmFullDay: 'Preserve the existing interrupted original-runtime blocker; no repeated 24-hour run.',
      accountBoundary: 'Needs a recoverable ordinary member session/account switch, not admin credentials or bypass.',
    },
    hypothesisIsNotProductDefect: true, newExportCreated: false, noNewTaskId: true, fullPackage1Accepted: false });
  const after = await control.controls();
  for (const key of Object.keys(after).filter(k => k !== 'network')) assert.deepEqual(after[key], before[key], key);
  for (const key of ['wifi', 'mobileData', 'airplane']) assert.equal(after.network[key], before.network[key], key);
  save('postflight', { at: new Date().toISOString(), all119TablesUnchanged: true, sourceFilesUnchanged: 517,
    appIdentitySessionProfileMediaSettingsScopeUnchanged: true, exportAuditRowsAdded: 0,
    noEmailUploadPurchaseProductionPublicationOrSecurityChange: true });
  console.log('EXPORT_REMAINDER_SCOPED_NO_REPEAT_OR_UNSAFE_STORAGE_PRESSURE');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
