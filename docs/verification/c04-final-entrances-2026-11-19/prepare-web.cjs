'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {execFileSync} = require('node:child_process');
const Module = require('node:module');
const root = path.resolve(__dirname, '../../..');
const repository = path.join(root, 'tmp/c04-ci-memory-source-20261118/source');
const commit = '8072c9e2bebadc14652feae7eac475df9fbb8830';
const baseline = '66a8fe67e5dec480d6da10bdccef09c9888d6e6f';
const snapshot = path.join(root, 'tmp/c04-ci-passed-source-20261119');
const source = path.join(snapshot, 'source');
const output = path.join(__dirname, 'web');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const rel = file => path.relative(root, file).replaceAll('\\', '/');
const json = file => JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8'));
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});
const git = args => execFileSync('git', args, {cwd: repository, windowsHide: true, maxBuffer: 256e6});

assert.equal(json('docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json').candidate, commit);
assert.equal(json('docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json').conclusion, 'success');
assert(!fs.existsSync(snapshot) && !fs.existsSync(output), 'Preserve all previous builds');
const entries = git(['ls-tree', '-r', '-z', commit]).toString('utf8').split('\0').filter(Boolean).map(row => {
  const tab = row.indexOf('\t');
  const [mode, type, object] = row.slice(0, tab).split(' ');
  const file = row.slice(tab + 1);
  assert(type === 'blob' && ['100644', '100755'].includes(mode), 'Only regular committed files');
  assert(file && !path.isAbsolute(file) && !file.includes('\\') && !file.split('/').includes('..'));
  return {mode, object, file};
});
const appChanges = git(['diff', '--name-only', baseline, commit, '--', 'rork-2026-main/expo']).toString('utf8').trim().split('\n');
const runtimeChanges = appChanges.filter(file => !file.startsWith('rork-2026-main/expo/scripts/'));
assert.deepEqual(runtimeChanges, ['rork-2026-main/expo/lib/i18n/soraniManual.ts']);

// Read exact Git blobs, not the mutable working tree or its line endings.
const objects = execFileSync('git', ['cat-file', '--batch'], {
  cwd: repository, windowsHide: true, input: entries.map(item => item.object).join('\n') + '\n', maxBuffer: 256e6,
});
fs.mkdirSync(source, {recursive: true});
let offset = 0;
const files = [];
for (const entry of entries) {
  const end = objects.indexOf(10, offset);
  assert(end >= offset);
  const [object, type, sizeText] = objects.subarray(offset, end).toString('ascii').split(' ');
  const size = Number(sizeText);
  assert(object === entry.object && type === 'blob' && Number.isSafeInteger(size) && size >= 0);
  offset = end + 1;
  const bytes = objects.subarray(offset, offset + size);
  assert.equal(bytes.length, size);
  assert.equal(createHash('sha1').update(Buffer.from('blob ' + size + '\0')).update(bytes).digest('hex'), object);
  const destination = path.resolve(source, entry.file);
  assert(destination.startsWith(source + path.sep));
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.writeFileSync(destination, bytes, {flag: 'wx'});
  files.push({...entry, bytes: size, sha256: hash(bytes)});
  offset += size;
  assert.equal(objects[offset++], 10);
}
assert.equal(offset, objects.length);
const manifestFile = path.join(snapshot, 'manifest.json');
save(manifestFile, {commit, files});
const oldAndroid = json('docs/verification/c04-consolidated-package-2026-11-18/completion.json').android;
const bindingFile = path.join(__dirname, 'source-candidate.json');
save(bindingFile, {
  format: 'kurdlove.c04-ci-passed-source.v1', taskIds: ['C04'], at: new Date().toISOString(),
  candidate: {commit, directory: rel(source), files: files.length,
    manifest: {file: rel(manifestFile), sha256: hash(fs.readFileSync(manifestFile))}},
  baseline, changedAppFiles: appChanges, runtimeChanges,
  runtimeChange: 'One existing account-bound profile-photo retry message now has its Sorani translation; no new app behavior.',
  android: {apk: oldAndroid.apk, versionCode: 148, sourceCandidate: baseline, includesNewSoraniEntry: false},
  newAppTests: 0, published: false,
});
fs.mkdirSync(output);
const procedure = path.join(root, 'docs/verification/c04-web-build-2026-11-18/build.cjs');
let code = fs.readFileSync(procedure, 'utf8');
const replace = (from, to) => {assert(code.includes(from), 'Retained procedure marker: ' + from); code = code.replaceAll(from, () => to);};
replace("const root = path.resolve(__dirname, '../../..');", 'const root = ' + JSON.stringify(root) + ';');
replace('docs/verification/c04-web-notices-2026-11-18/source-candidate.json', rel(bindingFile));
replace('tmp/c04-web-build-20261118', 'tmp/c04-ci-passed-web-20261119');
replace('frozenCandidateAndAndroid147Preserved', 'frozenCandidateAndAndroid148Preserved');
replace('Six web-packager checks and existing Android147 acceptance; no repeat of app journeys.',
  'Private CI 44446918114 passed all required steps and 154 interactions; existing Android148 packaging retained. No app journeys repeated.');
replace('iOS/IPA/signing, exact private submission/free CI and existing rights/other M1 requirements remain open.',
  'Exact private CI has passed. Hosted/signed-in/native final entrances, iOS/signing and existing rights/other M1 requirements remain open.');
replace('__dirname', JSON.stringify(output));
replace('__filename', JSON.stringify(__filename));
save(path.join(output, 'procedure.json'), {at: new Date().toISOString(), retainedProcedure: rel(procedure),
  retainedSha256: hash(fs.readFileSync(procedure)), candidate: commit,
  adaptations: ['Exact CI-passed Git source and new isolated paths', 'Preserve Android148', 'Current evidence limits'],
  appUserJourneysRepeated: 0, publication: false});
const loaded = new Module(procedure, module);
loaded.filename = procedure;
loaded.paths = Module._nodeModulePaths(path.dirname(procedure));
loaded._compile(code, procedure);
