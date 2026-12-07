const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
if (process.platform !== 'darwin') {
  console.error('NOT RUN: native Foundation backup-attribute checks require macOS and the Xcode command-line tools. This is not a passing result.');
  process.exitCode = 2;
} else {
  fs.mkdirSync(path.join(root, 'tmp'), { recursive: true });
  const output = fs.mkdtempSync(path.join(root, 'tmp/ios-event-cover-native-'));
  const binary = path.join(output, 'native-check');
  const source = path.join(root, 'rork-2026-main/expo/modules/private-device-backup/ios/PrivateEventCoverBackup.swift');
  const test = path.join(root, 'scripts/fixtures/ios-event-cover-backup/main.swift');
  const build = spawnSync('xcrun', ['swiftc', '-swift-version', '5', source, test, '-o', binary], {
    encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(output, 'build.log'), (build.stdout || '') + (build.stderr || '') + (build.error?.message || ''));
  if (build.status !== 0) {
    console.error('Native compilation failed; see ' + path.join(output, 'build.log')); process.exitCode = 1;
  } else {
    const result = spawnSync(binary, [output], { encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    console.log(result.stdout || ''); console.error(result.stderr || result.error?.message || '');
    console.log('Native evidence: ' + output); process.exitCode = result.status === 0 ? 0 : 1;
  }
}
