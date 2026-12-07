'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

// Security-only backport of upstream PR #87, d44b9b1ee12e7804d4232d5a47a4a0c61d2fbefe.
// parse.js deliberately retains 3.0.3 quote/range behavior, not unrelated master changes.
const HASHES = {
  'lib/compile.js': 'b651f7715e6db8942ce61d3394357b4d81c8ece88240aa31a458ea1165edd195',
  'lib/constants.js': 'f9fb688959232eee3e6ad7906a5b0e3234815db49ee857ef86983d65b917dc7c',
  'lib/expand.js': '7ea3e14c2b2b256ef244fd3d83b8fcaa20aa2232b4e6d768c3bb6ab567f66cf5',
  'lib/parse.js': '72aabaadaa555cdfbd07fbd7c7f743373e4dc8eec04a97550cc57bbeec30eb6c',
  'lib/stringify.js': '49dc2d8bafa74f34715a18a845bcb82ce66caaf3bab4cf117998e06b1f9a50a9',
};

function verifyBracesRoot(directory) {
  const manifest = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'braces', 'Unexpected pattern dependency');
  assert.equal(manifest.version, '3.0.3', 'Review the depth guard before changing braces');
  for (const [file, expected] of Object.entries(HASHES)) {
    const source = readFileSync(path.join(directory, file), 'utf8').replaceAll('\r\n', '\n');
    assert.equal(createHash('sha256').update(source).digest('hex'), expected,
      `The reviewed braces security patch is missing or changed: ${file}. Install with lifecycle scripts enabled and rerun security:patch-check.`);
  }
  return directory;
}

function verifyProject(project) {
  const lock = JSON.parse(readFileSync(path.join(project, 'package-lock.json'), 'utf8'));
  const locations = Object.keys(lock.packages).filter(key => /(?:^|\/)node_modules\/braces$/.test(key));
  assert(locations.length > 0, 'Review braces removal before changing the guard');
  return locations.map(location => {
    const directory = path.resolve(project, location);
    const relative = path.relative(project, directory);
    assert(!relative.startsWith('..') && !path.isAbsolute(relative), 'Unexpected dependency path');
    return verifyBracesRoot(directory);
  });
}

module.exports = { verifyBracesRoot, verifyProject, HASHES };
if (require.main === module) {
  try {
    const checked = verifyProject(path.resolve(__dirname, '..'));
    console.log(`braces reviewed depth guard verified in ${checked.length} dependency location(s).`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
