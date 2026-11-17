const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const finalCheck = process.argv.includes('--final');
assert.ok(process.argv.slice(2).every(arg => arg === '--final'), 'Unknown argument.');
const suffix = finalCheck ? '-final' : '';
const output = path.join(root, `tmp/b06-export-2026-10-09${suffix}`);
const evidence = path.join(root, 'docs/verification/b06-dependencies-2026-10-09');
assert.ok(!fs.existsSync(output), 'Use a fresh output directory, not stale export files.');
fs.mkdirSync(evidence, { recursive: true });
const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const inputs = ['package.json', 'package-lock.json', 'components/OnboardingDraftCleanup.tsx',
  'components/RegistrationDraftCleanup.tsx'].map(file => ({ file, sha256: hash(path.join(app, file)) }));
const run = spawnSync(process.execPath, ['node_modules/expo/bin/cli', 'export', '--platform', 'all',
  '--source-maps', '--output-dir', output], { cwd: app, encoding: 'utf8', windowsHide: true,
  timeout: 600000, maxBuffer: 32 * 1024 * 1024,
  env: { ...process.env, CI: '1', EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_LAUNCH_QA_MODE: 'false', SENTRY_DISABLE_AUTO_UPLOAD: 'true' } });
fs.writeFileSync(path.join(evidence, `exports${suffix}.log`), `${run.stdout || ''}\n${run.stderr || ''}`);
if (run.error) throw run.error;
assert.equal(run.status, 0, `Expo export failed; inspect exports${suffix}.log.`);
function list(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(item => {
    const file = path.join(directory, item.name);
    return item.isDirectory() ? list(file) : [file];
  });
}
function sources(map) {
  return [...(map.sources || []), ...(map.sections || []).flatMap(section => sources(section.map))];
}
const risks = /(?:^|\/)node_modules\/(?:node-forge|braces|http-cache-semantics)(?:\/|$)/;
const maps = list(output).filter(file => file.endsWith('.map')).map(file => {
  const entries = sources(JSON.parse(fs.readFileSync(file, 'utf8'))).map(source => source.replaceAll('\\', '/'));
  return { file: path.relative(output, file).replaceAll('\\', '/'), sha256: hash(file),
    sourceCount: entries.length, riskSources: entries.filter(source => risks.test(source)) };
});
for (const platform of ['ios', 'android', 'web']) {
  assert.ok(maps.some(map => map.file.includes(`/${platform}/`) && map.sourceCount > 100), `Missing ${platform} source evidence`);
}
assert.ok(maps.every(map => map.riskSources.length === 0), 'A risk package is included in the generated runtime sources.');
assert.deepEqual(inputs, inputs.map(input => ({ file: input.file, sha256: hash(path.join(app, input.file)) })));
const report = { checkedAt: new Date().toISOString(), status: 'PASS', inputs, maps,
  scope: 'Local production-mode JavaScript exports only; absent source-map entries do not waive build-tool risks or prove signed native acceptance',
  nativeCompilation: false, signedBuild: false, uploaded: false };
fs.writeFileSync(path.join(evidence, `bundle-sources${suffix}.json`), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
