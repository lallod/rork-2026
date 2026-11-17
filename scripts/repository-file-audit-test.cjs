const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { category, inspectFiles } = require('./repository-file-audit.cjs');

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'kurdlove-file-audit-'));
const fixtureFiles = ['first.ts', 'second.ts', 'distinct.ts', 'empty.ts', 'old-copy.bak'];
try {
  for (const file of fixtureFiles) fs.writeFileSync(path.join(temporary, file), file === 'empty.ts' ? '' : file === 'distinct.ts' ? 'different' : 'same');
  const result = inspectFiles(temporary, [...fixtureFiles, 'missing.ts', 'first.ts']);
  assert.equal(result.fileCount, 5);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].files.length, 3);
  assert.equal(result.duplicates[0].redundantBytes, 8);
  assert.deepEqual(result.missing, ['missing.ts']);
  assert.deepEqual(result.oldNameCandidates, ['old-copy.bak']);
  assert.equal(category('rork-2026-main/expo/app/auth.tsx'), 'active-app');
  assert.equal(category('apps/web/app/admin/page.tsx'), 'admin-and-public-web');
  assert.throws(() => inspectFiles(temporary, ['../outside']), /outside repository/);
  assert.equal(fs.readFileSync(path.join(temporary, 'first.ts'), 'utf8'), 'same');
} finally {
  for (const file of fixtureFiles) fs.unlinkSync(path.join(temporary, file));
  fs.rmdirSync(temporary);
}

const root = path.resolve(__dirname, '..');
const ignore = require(require.resolve('ignore', { paths: [path.join(root, 'rork-2026-main/expo')] }));
for (const file of ['.easignore', 'rork-2026-main/expo/.easignore']) {
  const rules = ignore().add(fs.readFileSync(path.join(root, file), 'utf8'));
  // EAS checks this directory name without a trailing slash before packing Git.
  assert.equal(rules.ignores('.git'), true, `${file} must exclude EAS's Git metadata check`);
  for (const excluded of [
    '.local/state/c05-backups/staging-backup.enc',
    '.local/state/c05-recovery-runtime/host-report.json',
    'nested/.local/state/private-backup.enc',
  ]) {
    assert.equal(rules.ignores(excluded), true, `${file} must exclude local backup and recovery state: ${excluded}`);
  }
  for (const excluded of ['.private-beta-testers/intake.csv', '.private-synthetic-photo-host/token.json', '.wrangler/state.json', 'sharakam-platform/package.json', 'beta-launch-status.csv', 'beta-send-list.csv', 'testers.csv', 'apps/web/.next-admin-pages/index.html', '.next-admin-pages/index.html', '.env.local', 'node_modules/example/index.js']) {
    assert.equal(rules.ignores(excluded), true, `${file} must exclude ${excluded}`);
  }
  for (const required of ['app/auth.tsx', 'assets/images/icon.png', 'package.json', 'package-lock.json', 'metro.config.js',
    'modules/private-device-backup/ios/PrivateEventCoverBackup.swift',
    'modules/private-device-backup/ios/PrivateDeviceBackupModule.swift',
    'modules/private-device-backup/ios/PrivateDeviceBackupAppDelegateSubscriber.swift',
    'modules/private-device-backup/ios/KurdLovePrivateDeviceBackup.podspec',
    'rork-2026-main/expo/modules/private-device-backup/ios/PrivateEventCoverBackup.swift',
    'rork-2026-main/expo/modules/private-device-backup/ios/PrivateDeviceBackupModule.swift',
    'rork-2026-main/expo/modules/private-device-backup/ios/PrivateDeviceBackupAppDelegateSubscriber.swift',
    'rork-2026-main/expo/modules/private-device-backup/ios/KurdLovePrivateDeviceBackup.podspec']) {
    assert.equal(rules.ignores(required), false, `${file} must retain ${required}`);
  }
  for (const excluded of ['ios/Generated/Info.plist', 'android/Generated/AndroidManifest.xml',
    ...(file === '.easignore' ? ['rork-2026-main/expo/ios/Generated/Info.plist', 'rork-2026-main/expo/android/Generated/AndroidManifest.xml'] : [])]) {
    assert.equal(rules.ignores(excluded), true, `${file} must exclude generated native output: ${excluded}`);
  }
}
console.log('Repository file audit and private Expo archive boundaries passed.');
