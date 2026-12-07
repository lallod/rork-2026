'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const output = path.join(__dirname, 'web');
const filename = path.join(root, 'docs/verification/c04-web-build-2026-11-18/build.cjs');
assert(!fs.existsSync(output), 'Never replace existing web evidence');
fs.mkdirSync(output);
let code = fs.readFileSync(filename, 'utf8');
const replace = (from, to) => {assert(code.includes(from), 'Procedure marker: ' + from); code = code.replaceAll(from, () => to);};
replace("const root = path.resolve(__dirname, '../../..');", 'const root = ' + JSON.stringify(root) + ';');
replace('c04-web-notices-2026-11-18/source-candidate.json', 'c04-native-final-reconciliation-2026-11-18/source-candidate.json');
replace('tmp/c04-web-build-20261118', 'tmp/c04-consolidated-web-build-20261118');
replace('  assert.equal(hash(read(binding.android.apk.file)), binding.android.apk.sha256);',
  "  const prior = json('docs/verification/c04-notices147-2026-11-18/signing.json'); assert.equal(hash(read(prior.apk)), prior.sha256);");
replace('__dirname', JSON.stringify(output));
replace('__filename', JSON.stringify(__filename));
fs.writeFileSync(path.join(output, 'procedure.json'), JSON.stringify({
  at: new Date().toISOString(), retainedProcedure: path.relative(root, filename).replaceAll('\\', '/'),
  retainedSha256: createHash('sha256').update(fs.readFileSync(filename)).digest('hex'),
  adaptations: ['New frozen source binding and isolated output paths', 'Preserve Android147 via its original signing receipt'],
  appFunctionalTestsRepeated: 0, publish: false,
}, null, 2) + '\n', {flag: 'wx'});
const loaded = new Module(filename, module); loaded.filename = filename; loaded.paths = Module._nodeModulePaths(path.dirname(filename));
loaded._compile(code, filename);
