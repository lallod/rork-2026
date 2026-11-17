const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  assert.ok(file.startsWith(root + path.sep));
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) { const data = JSON.parse(fs.readFileSync(file, 'utf8')); cache.set(file, data); return data; }
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => name.startsWith('.') ? load(path.resolve(path.dirname(file), name))
    : require(require.resolve(name, { paths: [path.join(root, 'apps/web')] })), module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const parse = require(require.resolve('xcode/lib/parser/pbxproj', { paths: [path.join(root, 'rork-2026-main/expo')] })).parse;
const parseStrings = text => Object.fromEntries(Object.entries(parse('// !$*UTF8*$!\n{\n' + text + '\n}\n').project)
  .map(([key, value]) => [key, JSON.parse(value)]));
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-native-resource-check');
  fs.mkdirSync(out, { recursive: true });
  const api = load('apps/web/app/admin/languageNativeResources.ts');
  const writer = load('apps/web/app/admin/languageWorkbook.ts');
  const importer = load('apps/web/app/admin/languageImport.ts');
  const config = load('rork-2026-main/expo/app.json');
  const mapping = load('apps/web/app/admin/language-export.generated.json');
  const catalog = load('apps/web/app/admin/language-catalog.generated.json');
  const native = mapping.resources.filter(row => row.key.startsWith('native.'));
  const configBefore = fs.readFileSync(path.join(root, 'rork-2026-main/expo/app.json'));
  const checks = [], proposals = {}, results = {};
  const check = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); console.error(name, error.message); } };
  for (const locale of ['ckb', 'en']) await check(`Real ${locale} Excel export/edit/import feeds the native adapter`, async () => {
    const { workbook: book } = await writer.createLanguageWorkbook(locale);
    const sheet = book.getWorksheet('Resources');
    const original = locale === 'ckb' ? native[0].translation : native[0].source;
    sheet.getCell(2, 2).value = original + ' "quoted" \\ path\nnext\tline\rline; NSFake = "injection";';
    sheet.getCell(2, 3).value = 'PRIVATE_REVIEW_COMMENT_NOT_FOR_NATIVE_FILES';
    book.getWorksheet('Translations').getCell(2, 2).value += ' test';
    const bytes = Buffer.from(await book.xlsx.writeBuffer());
    const proposal = await importer.reviewLanguageWorkbook(new Uint8Array(bytes).buffer, 'translations.xlsx', locale);
    assert.equal(proposal.valid, true, JSON.stringify(proposal.issues)); assert.equal(proposal.changes.length, 3);
    proposals[locale] = proposal;
    const result = await api.createNativePermissionReview(proposal); results[locale] = result;
    assert.equal(result.manifest.resources.length, 4); assert.equal(result.manifest.excludedChanges, 2);
    assert.equal(result.manifest.proposalFingerprint, proposal.fingerprint);
    fs.writeFileSync(path.join(out, `${locale}-review-manifest.json`), JSON.stringify(result.manifest, null, 2) + '\n');
  });
  assert.ok(proposals.ckb && proposals.en, 'Both real workbook reviews must succeed');
  await check('Only four fixed iOS keys are serialized; escaping cannot create a fifth key', () => {
    for (const [locale, result] of Object.entries(results)) {
      const parsed = parseStrings(result.files[0].content);
      assert.deepEqual(Object.keys(parsed), Object.values(api.NATIVE_PERMISSION_KEYS));
      assert.equal(parsed.NSPhotoLibraryUsageDescription, proposals[locale].changes.find(row => row.id === native[0].id && row.field === 'Proposed translation').after);
      assert.equal(parsed.NSMicrophoneUsageDescription, locale === 'en' ? native[3].source : native[3].translation);
    }
  });
  await check('Sorani includes unchanged English fallback; English does not duplicate its locale directory', () => {
    assert.deepEqual(results.ckb.files.map(row => row.name), ['ckb.lproj/InfoPlist.strings', 'en.lproj/InfoPlist.strings']);
    assert.deepEqual(results.en.files.map(row => row.name), ['en.lproj/InfoPlist.strings']);
    const fallback = parseStrings(results.ckb.files[1].content);
    for (const row of native) assert.equal(fallback[api.NATIVE_PERMISSION_KEYS[row.key]], row.source);
  });
  await check('Manifest binds every UTF-8 file and contains no private comments, config, credentials or automatic approval', () => {
    for (const result of Object.values(results)) {
      for (const [index, file] of result.files.entries()) assert.deepEqual(result.manifest.artifacts[index], {
        name: file.name, bytes: Buffer.byteLength(file.content), sha256: hash(file.content) });
      assert.equal(result.manifest.approval, 'not-granted'); assert.equal(result.manifest.activation, 'not-requested');
      assert.equal(result.manifest.buildRequired, true); assert.match(result.manifest.permissionSourceHash, /^[a-f0-9]{64}$/);
      assert.doesNotMatch(JSON.stringify(result), /PRIVATE_REVIEW_COMMENT|projectId|bundleIdentifier|scheme|api[_-]?key/i);
      assert.equal(result.manifest.resources.filter(row => row.origin === 'workbook-proposal').length, 1);
    }
  });
  await check('The installed Expo writer emits exactly the same escaped bytes in an isolated temporary Xcode-group fixture', async () => {
    const { writeStringsFile } = require('../rork-2026-main/expo/node_modules/@expo/config-plugins/build/ios/Locales');
    const group = { children: ['KurdLove', 'Supporting', 'ckb.lproj', 'en.lproj', 'InfoPlist.strings'].map(comment => ({ comment })) };
    const project = { getFirstProject: () => ({ firstProject: { mainGroup: 'test' } }), getPBXGroupByKey: () => group, pbxGroupByName: () => group };
    const supportingDirectory = fs.mkdtempSync(path.join(out, 'expo-writer-'));
    const localesMap = Object.fromEntries(results.ckb.files.map(file => [file.name.split('.')[0],
      Object.fromEntries(Object.entries(parseStrings(file.content)).map(([key, value]) => [key, api.nativeStringsValue(value)]))]));
    await writeStringsFile({ localesMap, supportingDirectory, fileName: 'InfoPlist.strings', projectName: 'KurdLove', project });
    for (const file of results.ckb.files) assert.equal(fs.readFileSync(path.join(supportingDirectory, file.name), 'utf8'), file.content);
  });
  await check('The installed permission plugins contain the four target Info.plist keys', () => {
    for (const [key, iosKey] of Object.entries(api.NATIVE_PERMISSION_KEYS)) {
      const plugin = key.split('.')[1];
      const filename = { 'expo-image-picker': 'withImagePicker', 'expo-location': 'withLocation', 'expo-audio': 'withAudio' }[plugin];
      assert.ok(fs.readFileSync(path.join(root, `rork-2026-main/expo/node_modules/${plugin}/plugin/build/${filename}.js`), 'utf8').includes(iosKey));
    }
  });
  await check('ZIP readback contains just manifest and fixed locale files, never imported paths or unrelated proposals', async () => {
    const { ZipReader, BlobReader, TextWriter } = require('../apps/web/node_modules/@zip.js/zip.js');
    const zip = await api.nativePermissionReviewZip(proposals.ckb);
    const reader = new ZipReader(new BlobReader(zip.blob), { useWebWorkers: false });
    try {
      const entries = await reader.getEntries();
      assert.deepEqual(entries.map(row => row.filename), [...results.ckb.files.map(row => row.name), 'review-manifest.json']);
      for (const file of results.ckb.files) assert.equal(await entries.find(row => row.filename === file.name).getData(new TextWriter()), file.content);
      assert.deepEqual(JSON.parse(await entries.at(-1).getData(new TextWriter())), results.ckb.manifest);
      fs.writeFileSync(path.join(out, zip.filename), Buffer.from(await zip.blob.arrayBuffer()));
    } finally { await reader.close(); }
  });
  await check('Invalid, wrong-locale, issue-bearing, missing-identity and duplicate proposals fail closed', async () => {
    for (const change of [value => value.valid = false, value => value.locale = '../ckb', value => value.locale = 'fr',
      value => value.issueCount = 1, value => value.issues.push({ sheet: '', row: 0, field: '', message: '' }),
      value => value.fingerprint = '', value => value.changes.push({ ...value.changes.find(row => row.sheet === 'Resources' && row.field === 'Proposed translation') })]) {
      const value = structuredClone(proposals.ckb); change(value); await assert.rejects(api.createNativePermissionReview(value));
    }
  });
  await check('Stale source, stale before-value, changed review boundary and unchanged proposal cannot be exported', async () => {
    for (const field of ['source', 'before', 'reviewOnly', 'after']) {
      const value = structuredClone(proposals.ckb), target = value.changes.find(row => row.sheet === 'Resources' && row.field === 'Proposed translation');
      target[field] = field === 'reviewOnly' ? false : field === 'after' ? target.before : 'stale';
      await assert.rejects(api.createNativePermissionReview(value));
    }
  });
  await check('Comments, store, runtime, unknown IDs and empty proposals cannot trigger native export', async () => {
    for (const changes of [[], proposals.ckb.changes.filter(row => row.field === 'Translator comment'),
      proposals.ckb.changes.filter(row => row.sheet === 'Translations'), [{ ...proposals.ckb.changes[0], id: 'unknown' }],
      [{ ...proposals.ckb.changes[0], id: mapping.resources.find(row => row.key.startsWith('store.')).id }]]) {
      const value = { ...proposals.ckb, changes }; assert.equal(api.hasNativePermissionChanges(value), false);
      await assert.rejects(api.createNativePermissionReview(value));
    }
  });
  await check('Native source drift, duplicate mappings, source-hash drift and wrong app version block delivery', async () => {
    const options = config.expo.plugins.find(row => Array.isArray(row) && row[0] === 'expo-image-picker')[1];
    const original = options.photosPermission;
    try { options.photosPermission += ' drift'; await assert.rejects(api.createNativePermissionReview(proposals.ckb)); }
    finally { options.photosPermission = original; }
    mapping.resources.push({ ...native[0] });
    try { await assert.rejects(api.createNativePermissionReview(proposals.ckb)); } finally { mapping.resources.pop(); }
    const sourceHash = native[0].sourceHash;
    try { native[0].sourceHash = '0'.repeat(64); await assert.rejects(api.createNativePermissionReview(proposals.ckb)); }
    finally { native[0].sourceHash = sourceHash; }
    const version = catalog.sourceAppVersion;
    try { catalog.sourceAppVersion = '99.0.0'; await assert.rejects(api.createNativePermissionReview(proposals.ckb)); }
    finally { catalog.sourceAppVersion = version; }
  });
  await check('Control characters, empty text, oversized cells and broken Unicode are rejected without truncation', async () => {
    for (const after of ['', '  ', '\u0000', '\u007f', '\ud800', '\udc00', 'x'.repeat(32768)]) {
      const value = structuredClone(proposals.ckb); value.changes.find(row => row.field === 'Proposed translation').after = after;
      await assert.rejects(api.createNativePermissionReview(value));
    }
    assert.equal(JSON.parse('"' + api.nativeStringsValue('\u0626\u200c\u0626 \ud83d\udc9a "\\\n\r\t') + '"'), '\u0626\u200c\u0626 \ud83d\udc9a "\\\n\r\t');
    assert.equal(api.nativeStringsValue('x'.repeat(32767)).length, 32767);
  });
  await check('A proposal mutated while hashing cannot change the exported snapshot', async () => {
    const value = structuredClone(proposals.ckb), pending = api.createNativePermissionReview(value);
    value.changes.find(row => row.field === 'Proposed translation').after = 'MUTATED'; value.fingerprint = '0'.repeat(64);
    assert.deepEqual(await pending, results.ckb);
  });
  await check('No native app config, locale activation or runtime translation permission changed', () => {
    assert.deepEqual(fs.readFileSync(path.join(root, 'rork-2026-main/expo/app.json')), configBefore);
    assert.equal(config.expo.locales, undefined);
    assert.equal(config.expo.ios.infoPlist.CFBundleAllowMixedLocalizations, undefined);
    assert.ok(mapping.resources.every(row => row.status === 'requires-review-not-active'));
  });
  const report = { checkedAt: new Date().toISOString(), ok: checks.every(row => row.status === 'PASS'), checks,
    scope: 'Local native permission export adapter; actual Excel parser, ZIP readback, Xcode syntax parser and installed Expo writer. Xcode group is a fixture, not a compiled iOS build or device acceptance.',
    appConfigSha256: hash(configBefore), sources: ['apps/web/app/admin/languageNativeResources.ts', 'apps/web/app/admin/NativePermissionReview.tsx',
      'apps/web/app/admin/WorkbookReviewPanel.tsx'].map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })) };
  fs.writeFileSync(path.join(out, 'native-resource-results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
