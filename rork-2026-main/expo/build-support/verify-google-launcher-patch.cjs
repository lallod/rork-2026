'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const SHA256 = '3471ac2be72d50721ab8404f9cb42b1462a69a79fcaf512e8d33bb32d77082c8';

function verifyGoogleRoot(directory) {
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(metadata.name, 'react-native-nitro-google-signin', 'Unexpected Google sign-in package');
  assert.equal(metadata.version, '2.3.0', 'Review launcher cancellation before changing versions');
  const file = path.join(directory, 'android/src/main/java/com/nitrogooglesignin/GoogleSignInController.kt');
  const source = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(source).digest('hex'), SHA256, 'Google launcher cancellation patch missing or changed');
  return directory;
}

function verifyProject(project = path.resolve(__dirname, '..')) {
  const lock = JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/react-native-nitro-google-signin']?.version, '2.3.0');
  verifyGoogleRoot(path.join(project, 'node_modules/react-native-nitro-google-signin'));
  console.log('Google launcher cancellation patch verified.');
}

module.exports = { verifyGoogleRoot, verifyProject, SHA256 };
if (require.main === module) verifyProject();
