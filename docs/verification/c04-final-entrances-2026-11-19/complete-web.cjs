'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const {createHash} = require('node:crypto');
const ts = require('typescript');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = file => ({file: path.relative(root, path.resolve(root, file)).replaceAll('\\', '/'), sha256: hash(read(file))});
const webDirectory = path.join(__dirname, 'web');
const binding = json(path.join(__dirname, 'source-candidate.json'));
const web = json(path.join(webDirectory, 'completion.json'));
const manifest = json(path.join(webDirectory, 'artifact-manifest.json'));
const ci = json('docs/verification/c04-interaction-remainder-2026-11-19/report-target-remote-ci-execution.json');
assert.equal(web.candidate, ci.candidate);
assert.equal(manifest.candidate, ci.candidate);
assert.equal(binding.candidate.commit, ci.candidate);
assert.equal(web.result, 'LOCAL_CURRENT_CANDIDATE_WEB_EXPORT_AND_PACKAGE_PASS');
const helper = path.join(root, 'docs/verification/c04-web-build-2026-11-18/check-references.cjs');
let code = read(helper).toString('utf8');
const marker = "const root = path.resolve(__dirname, '../../..');";
assert(code.includes(marker));
code = code.replace(marker, 'const root = ' + JSON.stringify(root) + ';').replaceAll('__dirname', JSON.stringify(webDirectory));
if (!fs.existsSync(path.join(webDirectory, 'references.json'))) {
  const loaded = new Module(helper, module);
  loaded.filename = helper;
  loaded.paths = Module._nodeModulePaths(path.dirname(helper));
  loaded._compile(code, helper);
}
const references = json(path.join(webDirectory, 'references.json'));
assert.equal(references.candidate, ci.candidate);
assert.equal(references.result, 'PASS_CURRENT_ARTIFACT_STATIC_REFERENCES');
assert.equal(references.input.sha256, hash(read(path.join(webDirectory, 'artifact-manifest.json'))));
for (const item of manifest.packagedFiles) assert.equal(hash(read(path.join(manifest.packaged, item.file))), item.sha256);
const translationFile = path.join(binding.candidate.directory, 'rork-2026-main/expo/lib/i18n/soraniManual.ts');
const source = ts.createSourceFile(translationFile, read(translationFile).toString('utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const key = 'Profile photo retry belongs to another account.';
let translated;
function find(node) {
  if (ts.isPropertyAssignment(node) && ts.isStringLiteralLike(node.name) && node.name.text === key) {
    assert(ts.isStringLiteralLike(node.initializer));
    translated = node.initializer.text;
  }
  ts.forEachChild(node, find);
}
find(source);
assert(translated);
const bundle = manifest.packagedFiles.find(item => /^_expo\/static\/js\/web\/entry-/.test(item.file));
const bytes = read(path.join(manifest.packaged, bundle.file));
const sourceTranslation = translated;
translated = undefined;
const bundleAst = ts.createSourceFile(bundle.file, bytes.toString('utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
assert.equal(bundleAst.parseDiagnostics.length, 0);
find(bundleAst);
assert.equal(translated, sourceTranslation, 'Bundled Sorani value matches source after JavaScript escape decoding');
const old = json('docs/verification/c04-consolidated-package-2026-11-18/completion.json');
assert.equal(hash(read(old.android.apk.file)), old.android.apk.sha256);
const oldWeb = json('docs/verification/c04-consolidated-package-2026-11-18/web/artifact-manifest.json');
for (const item of oldWeb.packagedFiles) assert.equal(hash(read(path.join(oldWeb.packaged, item.file))), item.sha256);
const result = {
  format: 'kurdlove.c04-final-candidate-web-package.v1', taskIds: ['C04'], at: new Date().toISOString(),
  result: 'LOCAL_CI_PASSED_CANDIDATE_WEB_PACKAGE_BOUND', candidate: ci.candidate, ciRun: ci.runId,
  sourceFilesBound: binding.candidate.files, package: manifest.packaged,
  packagedFiles: manifest.packagedFiles.length, localAssetReferences: references.uniqueLocalAssetsReferenced,
  sourceMapsPackaged: false, soraniRetryTranslationIncluded: true,
  verificationCorrection: 'Initial raw-byte text assertion rejected valid Unicode escapes; structured JavaScript property parsing confirms the exact decoded translation. No product or bundle changed.',
  notices: {bytes: web.noticeBytes, sha256: web.noticeSha256},
  preserved: {oldAndroid148: true, oldWebPackage: true, priorFunctionalAcceptance: true},
  boundaries: {newProductCode: false, appUserJourneysRepeated: 0, newUserJourneysApproved: [],
    dependencyInstall: false, mobileBuild: false, mobileInstall: false, ciStarted: false,
    push: false, providerMutation: false, email: false, purchase: false, publication: false},
  remaining: [
    'Hosted/routing and signed-in acceptance require an authorized test deployment bound to this package and working browser control.',
    'Android148 remains on 66a8fe6 and lacks the one Sorani entry; binding an Android artifact to the current CI candidate is not complete.',
    'Native screen access, iOS/signing, rights gates and existing required acceptance remain open.'
  ],
  references: ['source-candidate.json', 'prerequisites.json', 'web/completion.json', 'web/artifact-manifest.json', 'web/references.json']
    .map(file => evidence(path.join(__dirname, file))),
};
fs.writeFileSync(path.join(__dirname, 'completion.json'), JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
console.log(JSON.stringify({result: result.result, candidate: result.candidate, files: result.packagedFiles,
  references: result.localAssetReferences, soraniRetryTranslationIncluded: true, published: false}));
