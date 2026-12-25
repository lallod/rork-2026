'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const VERSION = '58.2.4';
const SHA256 = '2beb962bcfabb4814d71fcc84531a1cba129e069147db9133896fa26e075b1b0';
const relativeFile = 'android/src/main/java/expo/modules/kotlin/AppContext.kt';

function verifySource(source) {
  assert.equal(createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex'), SHA256,
    'Expo picker activity-recreation patch missing or changed');
}

function verifyProject(project = path.resolve(__dirname, '..')) {
  // bun.lock is the live lockfile (bun is the package manager); the lock assertion keeps its strength against it.
  const lockText = fs.readFileSync(path.join(project, 'bun.lock'), 'utf8');
  assert(new RegExp('"expo-modules-core@' + VERSION + '"').test(lockText), 'Review picker recreation before changing Expo core');
  const directory = path.join(project, 'node_modules/expo-modules-core');
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(metadata.name, 'expo-modules-core');
  assert.equal(metadata.version, VERSION);
  verifySource(fs.readFileSync(path.join(directory, relativeFile), 'utf8'));
  console.log('Expo picker activity-recreation patch verified.');
}

module.exports = { verifyProject, verifySource, VERSION, SHA256, relativeFile };
if (require.main === module) verifyProject();
