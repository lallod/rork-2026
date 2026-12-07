// Build the existing admin export locally; this helper never deploys it.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const { verifyExport } = require('../../../scripts/admin-pages-export.cjs');
const { writeHeaders } = require('../../../scripts/lib/admin-pages-headers.cjs');

const root = path.resolve(__dirname, '../../..');
const web = path.join(root, 'apps/web');
const outputName = '.next-c01-staging-20261117';
const output = path.join(web, outputName);
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fail = (message) => { throw new Error(message); };

function main() {
  if (fs.existsSync(output)) fail('Separate export destination already exists; do not overwrite it.');
  for (const directory of [path.join(web, '.next'), path.join(root, '.admin-next-build.lock')]) {
    if (!path.resolve(directory).startsWith(root + path.sep)) fail('Build path escaped workspace.');
    if (fs.existsSync(directory) && fs.lstatSync(directory).isSymbolicLink()) fail('Build path must not be a symbolic link.');
  }
  if (fs.existsSync(path.join(root, '.admin-next-build.lock'))) fail('Another admin build owns the build lock.');
  const evidence = JSON.parse(fs.readFileSync(path.join(__dirname, 'completion.json'), 'utf8'));
  const reused = evidence.sourceFiles.filter(({ path: file }) => file.startsWith('apps/web/') || file === 'packages/shared/src/integrationAccounts.ts');
  for (const file of reused) {
    if (hash(path.join(root, file.path)) !== file.sha256) fail(`Previously tested source changed: ${file.path}`);
  }
  const publicEnv = {};
  for (const name of ['.env', '.env.production', '.env.local', '.env.production.local']) {
    const file = path.join(web, name);
    if (!fs.existsSync(file)) continue;
    const values = parseEnv(fs.readFileSync(file, 'utf8'));
    if (Object.keys(values).some((key) => !key.startsWith('NEXT_PUBLIC_'))) fail('Unexpected private build dotenv key.');
    Object.assign(publicEnv, values);
  }
  const project = 'jajzwkfwuoxkvisvznet';
  if (publicEnv.NEXT_PUBLIC_SUPABASE_URL !== `https://${project}.supabase.co`) fail('Wrong admin staging project.');
  const key = publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const claims = JSON.parse(Buffer.from((key || '').split('.')[1] || '', 'base64url').toString('utf8'));
  if (claims.role !== 'anon' || claims.ref !== project || claims.exp * 1000 <= Date.now()) fail('Public key claims mismatch.');
  if (JSON.stringify(publicEnv).toLowerCase().includes('autoviken@gmail.com')) fail('Forbidden account reference in public build configuration.');
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PATHEXT', 'ProgramData', 'PATH']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  Object.assign(env, publicEnv, {
    NODE_ENV: 'production', ADMIN_STATIC_EXPORT: 'true', ADMIN_NEXT_DIST_DIR: outputName,
    NEXT_TELEMETRY_DISABLED: '1', SENTRY_AUTH_TOKEN: '', SENTRY_DSN: '',
    SENTRY_ORG: '', SENTRY_PROJECT: '', NEXT_PUBLIC_SENTRY_DSN: '',
  });
  require.resolve('next/dist/bin/next', { paths: [web] });
  env.PATH = [path.join(web, 'node_modules/.bin'), path.dirname(process.execPath), env.PATH].join(path.delimiter);
  const sourceFiles = [...reused.map((file) => file.path), 'apps/web/next.config.mjs', 'scripts/admin-pages-export.cjs', 'scripts/lib/admin-pages-headers.cjs', 'apps/web/next-env.d.ts'];
  const before = Object.fromEntries(sourceFiles.map((file) => [file, hash(path.join(root, file))]));
  const startedAt = new Date().toISOString();
  const build = spawnSync(process.execPath, [path.join(root, 'scripts/admin-next-build-lock.cjs'), 'next', 'build'], {
    cwd: web, env, timeout: 600000, maxBuffer: 10 * 1024 * 1024,
    encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (build.error || build.status !== 0) {
    // Keep diagnostics bounded; no provider key or full inherited environment is logged.
    let diagnostic = `${build.stdout || ''}\n${build.stderr || ''}`;
    for (const value of Object.values(publicEnv)) if (value && value.length > 30) diagnostic = diagnostic.split(value).join('[public build value]');
    console.log(JSON.stringify({ buildPassed: false, exitCode: build.status, processError: build.error?.code || null, diagnostic: diagnostic.slice(-16000) }));
    process.exitCode = 1;
    return;
  }
  writeHeaders(output, env);
  const validation = verifyExport(output, env);
  const files = fs.readdirSync(output, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
    const absolute = path.join(entry.parentPath || entry.path, entry.name);
    const relative = path.relative(output, absolute).split(path.sep).join('/');
    if (/\.(map|xlsx|zip|sql|env|key|pem)$/i.test(relative) || /(^|\/)(?:\.git|docs|verification|tmp|node_modules)(\/|$)/i.test(relative)) fail('Unexpected private/source file in export.');
    return { path: relative, bytes: fs.statSync(absolute).size, sha256: hash(absolute) };
  }).sort((a, b) => a.path.localeCompare(b.path));
  const expectedMarkers = ['Integration accounts', 'admin_record_integration_account', 'admin_read_integration_accounts'];
  const scripts = files.filter((file) => file.path.endsWith('.js')).map((file) => fs.readFileSync(path.join(output, file.path), 'utf8'));
  if (!expectedMarkers.every((marker) => scripts.some((source) => source.includes(marker)))) fail('New account register is missing from compiled export.');
  const unchanged = sourceFiles.every((file) => before[file] === hash(path.join(root, file)));
  if (!unchanged) fail('A checked source changed during build; inspect before publishing.');
  const receipt = {
    task: 'C01', relatedTask: 'C04', result: 'LOCAL_STATIC_CANDIDATE_READY_NOT_DEPLOYED',
    startedAt, completedAt: new Date().toISOString(), output: path.relative(root, output).split(path.sep).join('/'),
    project, buildExitCode: build.status, reusedSourceHashes: before, testedSourcesUnchanged: unchanged,
    publicKeyClaimsOnly: true, artifactValidation: validation,
    fileCount: files.length, totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    manifestSha256: crypto.createHash('sha256').update(JSON.stringify(files)).digest('hex'),
    newRegisterCompiled: true, deployments: 0, oldExportOverwritten: false,
    appAcceptanceTestsRepeated: false, privateEvidenceUploaded: false, sentryUploadDisabled: true,
    boundary: 'Current local admin source, not only one component. No backend, mobile app, production, account permission or MFA change.',
    files,
  };
  fs.writeFileSync(path.join(__dirname, 'hosted-candidate.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ ...receipt, files: undefined }, null, 2));
}

try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
