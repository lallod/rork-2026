const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { buildBundle } = require('./admin-language-draft-stage-bundle.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function validateBundle(directory) {
  const absolute = path.resolve(ROOT, directory);
  assert.ok(absolute.startsWith(path.join(ROOT, 'tmp/c02-language-stage-package') + path.sep));
  assert.equal(fs.realpathSync(absolute), absolute, 'Linked package directories are not allowed');
  const expected = buildBundle();
  const expectedFiles = ['manifest.json', ...expected.files.keys()].sort();
  const present = [];
  const walk = (current, prefix = '') => {
    for (const name of fs.readdirSync(current)) {
      const file = path.join(current, name), relative = prefix + name;
      const stat = fs.lstatSync(file);
      assert.equal(stat.isSymbolicLink(), false, 'Linked package entries are not allowed');
      if (stat.isDirectory()) walk(file, relative + '/');
      else { assert.ok(stat.isFile()); present.push(relative); }
    }
  };
  walk(absolute);
  assert.deepEqual(present.sort(), expectedFiles, 'Unexpected or missing package files');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(absolute, 'manifest.json'))), expected.manifest);
  for (const [file, content] of expected.files) assert.deepEqual(fs.readFileSync(path.join(absolute, file)), content, 'Package byte identity changed: ' + file);
  return { absolute, manifest: expected.manifest };
}
function main() {
  const argv = process.argv.slice(2);
  assert.equal(argv.length, 6, 'Use --deno <installed binary> --bundle <prepared inactive directory> --out <new evidence file>');
  assert.equal(argv[0], '--deno'); assert.equal(argv[2], '--bundle'); assert.equal(argv[4], '--out');
  const out = outputPath(argv.slice(4)), bundle = validateBundle(argv[3]);
  const binary = path.resolve(argv[1]); assert.ok(fs.statSync(binary).isFile());
  const env = { ...process.env, NO_COLOR: '1', DENO_NO_UPDATE_CHECK: '1' };
  for (const key of Object.keys(env)) if (/^(?:SUPABASE_|C02_LANGUAGE_)|^ADMIN_REQUIRE_MFA$/.test(key)) delete env[key];
  const options = { cwd: ROOT, env, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024 };
  const version = spawnSync(binary, ['--version'], options);
  assert.equal(version.status, 0); assert.match(version.stdout, /^deno 2\.9\.6 /);
  const commands = ['command', 'read'].map(name => {
    const directory = path.join(bundle.absolute, `supabase/functions/c02-language-draft-${name}`);
    return { name: `Packaged ${name} entrypoint and exact frozen dependency graph`, args: ['check', '--config', path.join(directory, 'deno.json'), '--frozen', '--cached-only', path.join(directory, 'index.ts')] };
  });
  commands.push({ name: 'Default-off staging endpoint and original Auth/SDK regression', args: [
    'test', '--config', 'supabase/candidates/c02-language-drafts/deno.json', '--frozen', '--cached-only', '--allow-net=127.0.0.1',
    '--allow-env=SUPABASE_URL,SUPABASE_ANON_KEY,SUPABASE_SERVICE_ROLE_KEY,ADMIN_REQUIRE_MFA',
    'scripts/admin-language-draft-stage-endpoint-test.ts', 'scripts/admin-language-draft-runtime-test.ts',
  ] });
  const results = commands.map(({ name, args }) => {
    const result = spawnSync(binary, args, options);
    return { name, ok: result.status === 0 && !result.error, exitCode: result.status, error: result.error?.code || null, stdout: result.stdout, stderr: result.stderr };
  });
  validateBundle(argv[3]);
  const tools = ['scripts/admin-language-draft-stage-bundle.cjs', 'scripts/admin-language-draft-stage-bundle-check.cjs',
    'scripts/admin-language-draft-stage-runtime-check.cjs', 'scripts/admin-language-draft-stage-endpoint-test.ts'];
  const report = { ok: results.every(row => row.ok), checkedAt: new Date().toISOString(),
    scope: 'Offline relocated package type/dependency check and actual local Deno/SDK fixture runtime, not deployed Supabase Edge or real Auth/MFA.',
    version: version.stdout.trim(), results, manifest: bundle.manifest,
    toolSources: tools.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))) })),
    deployedEdgeAcceptance: false, realAuthMfaHttpAcceptance: false, installationPerformed: false };
  outputPath(argv.slice(4)); fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: report.ok, checks: results.length, out: path.relative(ROOT, out) }));
  if (!report.ok) process.exitCode = 1;
}
module.exports = { validateBundle };
if (require.main === module) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } }
