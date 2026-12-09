'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const VERSION = '57.0.17';
const SHA256 = 'a3e1c5f8fab1164bfcf802bafd76d72418d2763bb0ebc01035a0c6b5a4be98e0';
const relativeFile = 'android/src/main/java/expo/modules/kotlin/AppContext.kt';

function verifySource(source) {
  assert.equal(createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex'), SHA256,
    'Expo picker activity-recreation patch missing or changed');
}

function verifyProject(project = path.resolve(__dirname, '..')) {
  const lock = JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/expo-modules-core']?.version, VERSION, 'Review picker recreation before changing Expo core');
  const directory = path.join(project, 'node_modules/expo-modules-core');
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(metadata.name, 'expo-modules-core');
  assert.equal(metadata.version, VERSION);
  verifySource(fs.readFileSync(path.join(directory, relativeFile), 'utf8'));
  console.log('Expo picker activity-recreation patch verified.');
}

module.exports = { verifyProject, verifySource, VERSION, SHA256, relativeFile };
if (require.main === module) verifyProject();
