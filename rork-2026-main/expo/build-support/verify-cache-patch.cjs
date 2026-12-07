'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const SHA256 = 'bf064ba2555210a19c8e208619c5bc78eb585115ee358dedaa76b1474f3623d1';

function verifyCacheRoot(directory) {
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(metadata.name, 'http-cache-semantics', 'Unexpected cache package');
  assert.equal(metadata.version, '4.2.0', 'Review the cache patch before changing versions');
  const source = fs.readFileSync(path.join(directory, 'index.js'), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(createHash('sha256').update(source).digest('hex'), SHA256, 'Cache reuse patch missing or changed');
  return directory;
}

function verifyProject(project = path.resolve(__dirname, '..')) {
  const lock = JSON.parse(fs.readFileSync(path.join(project, 'package-lock.json'), 'utf8'));
  const entries = Object.keys(lock.packages).filter(name => /(^|\/)node_modules\/http-cache-semantics$/.test(name));
  assert(entries.length > 0, 'Cache package is missing from the lockfile');
  for (const entry of entries) {
    const location = path.resolve(project, entry);
    assert(location.startsWith(path.resolve(project) + path.sep), 'Package path escapes project');
    verifyCacheRoot(location);
  }
  console.log(`Cache reuse patch verified: ${entries.length} installed package(s).`);
  return entries;
}

module.exports = { verifyCacheRoot, verifyProject, SHA256 };
if (require.main === module) verifyProject();
