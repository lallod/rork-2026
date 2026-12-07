'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const app = path.join(root, 'rork-2026-main/expo');
const requireApp = createRequire(path.join(app, 'package.json'));
const officialPlugin = requireApp('expo-asset/app.plugin').default;
const ignore = requireApp('ignore');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = file => path.relative(root, file).replaceAll('\\', '/');
const read = file => fs.readFileSync(path.resolve(root, file));
const json = file => JSON.parse(read(file));
const receiptFile = path.join(__dirname, 'distribution-notice-local-check.json');
assert(!fs.existsSync(receiptFile), 'Preserve completed local acceptance');
const configFile = path.join(app, 'app.json');
const beforeConfig = read(configFile);
const config = JSON.parse(beforeConfig);
const frozenConfig = json('tmp/c04-reviewed-candidate-20261117/source/rork-2026-main/expo/app.json');
const payloadFile = path.join(app, 'assets/legal/third_party_notices.json');
const payloadBytes = read(payloadFile);
const payload = JSON.parse(payloadBytes);
const native = json(path.join(__dirname, 'native-license-inventory.json'));
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', reason: error.message }); }
}
const fixture = fs.mkdtempSync(path.join(root, 'tmp/c04-notice-plugin-'));
const androidRoot = path.join(fixture, 'android');
const pluginEntry = config.expo.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-asset');
let configured;

(async () => {
  await test('Reproduce the old configuration omission without changing the frozen candidate', () => {
    assert(frozenConfig.expo.plugins.includes('expo-asset'));
    assert(!frozenConfig.expo.plugins.some(p => Array.isArray(p) && p[0] === 'expo-asset' && p[1]?.assets?.length));
  });
  await test('Existing Android 146 has no named combined notice asset', () => {
    const apk = path.resolve(root, native.archiveRead.signed.file);
    assert.equal(hash(read(apk)), native.archiveRead.signed.sha256);
    const escaped = apk.replaceAll("'", "''");
    const ps = `Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead('${escaped}')
try { @($zip.Entries | Where-Object { $_.FullName -eq 'assets/third_party_notices.json' }).Count } finally { $zip.Dispose() }`;
    const count = Number(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { encoding: 'utf8', windowsHide: true, timeout: 30000 }).trim());
    assert.equal(count, 0);
  });
  await test('Only the existing expo-asset configuration changes', () => {
    assert.deepEqual(pluginEntry, ['expo-asset', { assets: ['./assets/legal/third_party_notices.json'] }]);
    const comparison = structuredClone(config);
    comparison.expo.plugins = comparison.expo.plugins.map(p => Array.isArray(p) && p[0] === 'expo-asset' ? 'expo-asset' : p);
    assert.deepEqual(comparison, frozenConfig);
  });
  await test('Payload is reproducible from existing bound notices without network access', () => {
    execFileSync(process.execPath, [path.join(__dirname, 'build-distribution-notices.cjs'), '--check'], { windowsHide: true, timeout: 30000 });
  });
  await test('Every notice reference resolves and original text hashes remain exact', () => {
    const documents = new Map(payload.documents.map(doc => [doc.id, doc]));
    assert.equal(documents.size, payload.documents.length);
    assert.equal(payload.components.length, 403);
    for (const doc of payload.documents) assert.equal(hash(Buffer.from(doc.text)), doc.id);
    for (const component of payload.components) for (const id of component.notices) assert(documents.has(id));
  });
  await test('Evidence paths and report metadata are not shipped in the public payload', () => {
    const text = payloadBytes.toString('utf8');
    for (const privateMarker of ['C:\\Users\\', 'docs/verification/', 'Package path:', 'candidateCommit', 'sb_secret_']) assert(!text.includes(privateMarker));
    assert(!text.includes('\uFFFD'));
    assert.deepEqual(Object.keys(payload).sort(), ['components', 'documents', 'format', 'title']);
  });
  await test('Existing standard-navigation text gap stays explicit instead of fabricating a license', () => {
    assert.deepEqual(payload.components.filter(c => c.ecosystem === 'npm' && !c.notices.length).map(c => c.name), ['standard-navigation']);
  });
  await test('Existing EAS upload rules include the generated asset', () => {
    const ignored = ignore().add(fs.readFileSync(path.join(app, '.easignore'), 'utf8'));
    assert.equal(ignored.ignores('assets/legal/third_party_notices.json'), false);
  });
  await test('Installed official Expo plugin registers native asset mods', () => {
    configured = officialPlugin({ name: 'KurdLove', slug: 'kurdlove', _internal: { projectRoot: app } }, pluginEntry[1]);
    assert.equal(typeof configured.mods?.android?.dangerous, 'function');
    assert.equal(typeof configured.mods?.ios?.xcodeproj, 'function');
  });
  const runAndroid = () => configured.mods.android.dangerous({ ...configured, modResults: {},
    modRequest: { projectRoot: app, platformProjectRoot: androidRoot, platform: 'android', modName: 'dangerous', introspect: false } });
  const copiedFile = path.join(androidRoot, 'app/src/main/assets/third_party_notices.json');
  await test('Real Android asset mod copies identical bytes to the isolated generated project', async () => {
    await runAndroid();
    assert.deepEqual(fs.readFileSync(copiedFile), payloadBytes);
  });
  await test('Repeating the packaging mod is idempotent', async () => {
    await runAndroid();
    assert.deepEqual(fs.readFileSync(copiedFile), payloadBytes);
    assert.deepEqual(fs.readdirSync(path.dirname(copiedFile)), ['third_party_notices.json']);
  });
  await test('Only the local fixture is written by the packaging test', () => {
    assert.deepEqual(read(configFile), beforeConfig);
    assert.deepEqual(read(payloadFile), payloadBytes);
    assert.equal(hash(read(native.archiveRead.signed.file)), native.archiveRead.signed.sha256);
  });
  const receipt = {
    format: 'kurdlove.c04-distribution-notice-local-check.v1', taskIds: ['B06', 'C04'], checkedAt: new Date().toISOString(),
    result: results.every(r => r.status === 'PASS') ? 'PASS_SCOPED_NOTICE_GENERATION_AND_ANDROID_ASSET_MOD' : 'FAIL_LOCAL_NOTICE_CHECK',
    summary: { passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length,
      components: payload.components.length, documents: payload.documents.length, assetBytes: payloadBytes.length },
    reproducedGap: 'Frozen app.json gives expo-asset no explicit bundled notices. Preserved Android 146 lacks assets/third_party_notices.json. This is not a claim that every other notice or copyright is absent.',
    affectedPriorEvidence: ['reviewed-candidate-completion.json', 'native-license-inventory.json'],
    preservation: 'Prior candidate and APK acceptance remain historical and unchanged. This narrow working-tree fix is not in candidate 26ae97c or installed Android 146.',
    changedProductFiles: ['rork-2026-main/expo/app.json', 'rork-2026-main/expo/assets/legal/third_party_notices.json'],
    artifacts: [configFile, payloadFile, copiedFile].filter(file => fs.existsSync(file)).map(file => ({ file: relative(file), sha256: hash(read(file)) })),
    setupCorrections: ['The test harness initially used a non-exported plugin path, then omitted the exported default member. Both setup failures preceded an asset copy; the documented public plugin entry/default is used in this run.'],
    results, fixture: relative(fixture),
    limits: ['Actual next APK/IPA inclusion requires the next approved candidate build, not this local copy test.',
      'iOS resource mod registration is checked; no Xcode compilation or iOS runtime acceptance.',
      'Web packaging is not covered by the native expo-asset plugin.',
      'No blanket distribution rights, complete vendored notices, H05 font clearance or M1 completion.'],
    boundaries: { appJourneysRepeated: 0, newMobileAcceptance: false, dependencyChange: false, candidateRepacked: false,
      backendChange: false, signing: false, deployment: false, email: false, purchase: false },
    procedure: { file: relative(__filename), sha256: hash(read(__filename)) }
  };
  fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ result: receipt.result, ...receipt.summary, failedChecks: results.filter(r => r.status === 'FAIL') }));
  if (results.some(r => r.status === 'FAIL')) process.exitCode = 1;
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
