'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

// Upstream PR #1160, commit 889cee0901659df2379f4153be322a45c6f202b5.
const RSA_SHA256 = 'f1c736cb0dcd2615e9e8225ab894cd4cab55a384f6f07df221da1436096f3761';

function verifyForgeRoot(directory) {
  const manifest = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'node-forge', 'Unexpected signing dependency');
  assert.equal(manifest.version, '1.4.0', 'Review the signing patch before changing node-forge');
  const source = readFileSync(path.join(directory, 'lib/rsa.js'), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(source).digest('hex'), RSA_SHA256,
    'The reviewed node-forge security patch is missing or changed. Install with lifecycle scripts enabled and rerun security:patch-check.');
  return directory;
}

function verifyProject(project) {
  let resolve = createRequire(path.join(project, 'package.json'));
  for (const name of ['expo/package.json', '@expo/cli/package.json']) {
    resolve = createRequire(resolve.resolve(name));
  }
  const cliForge = path.dirname(resolve.resolve('node-forge/package.json'));
  const signingResolve = createRequire(resolve.resolve('@expo/code-signing-certificates/package.json'));
  const signingForge = path.dirname(signingResolve.resolve('node-forge/package.json'));
  return [...new Set([cliForge, signingForge])].map(verifyForgeRoot);
}

module.exports = { verifyForgeRoot, verifyProject, RSA_SHA256 };

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    assert(args.length === 0 || (args.length === 2 && args[0] === '--project'), 'Use --project <directory>');
    const project = args.length ? path.resolve(args[1]) : path.resolve(__dirname, '..');
    const checked = verifyProject(project);
    console.log(`node-forge reviewed patch verified in ${checked.length} signing dependency location(s).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
