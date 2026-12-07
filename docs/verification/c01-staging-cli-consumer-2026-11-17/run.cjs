// One existing read-only consumer, using only the named staging test credential.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Entry } = require('@napi-rs/keyring');

const root = path.resolve(__dirname, '../../..');
const project = 'jajzwkfwuoxkvisvznet';
const service = 'kurdlove-c01-staging-read-test';
const consumer = 'scripts/supabase-edge-deployment-scan.cjs';
const npmRoot = 'C:/Users/Lallo/AppData/Roaming/npm';
const binary = path.join(npmRoot, 'node_modules/supabase/node_modules/@supabase/cli-windows-x64/bin/supabase.exe');
const protectedFiles = [consumer, 'scripts/lib/load-local-target-context.cjs', 'scripts/lib/edge-deployment-inventory.cjs'];
const digest = (filename) => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const print = (value) => process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
const stop = (code) => { const error = new Error(code); error.safeCode = code; throw error; };

function main() {
  if (process.platform !== 'win32') stop('WINDOWS_REQUIRED');
  if (!fs.existsSync(binary)) stop('INSTALLED_CLI_MISSING');
  const before = Object.fromEntries(protectedFiles.map((file) => [file, digest(path.join(root, file))]));
  const cliSha256 = digest(binary);
  const cliPackage = JSON.parse(fs.readFileSync(path.join(path.dirname(binary), '../package.json'), 'utf8'));
  if (cliPackage.version !== '2.108.0') stop('CLI_VERSION_CHANGED');
  const env = {};
  for (const key of ['SystemRoot', 'WINDIR', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'PATHEXT', 'ProgramData']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.PATH = [npmRoot, path.dirname(process.execPath), path.join(process.env.SystemRoot, 'System32')].join(path.delimiter);
  env.SUPABASE_TARGET_PROJECT_REF = project;
  env.SUPABASE_CLI_BINARY_OVERRIDE = binary;
  env.NO_COLOR = '1';
  let token = new Entry(service, project).getPassword();
  if (!token || !/^sbp_[A-Za-z0-9_-]{20,1020}$/.test(token)) stop('NAMED_TEST_CREDENTIAL_MISSING');
  env.SUPABASE_ACCESS_TOKEN = token;
  const startedAt = new Date().toISOString();
  let result;
  try {
    result = spawnSync(process.execPath, [path.join(root, consumer)], {
      cwd: root, env, encoding: 'utf8', timeout: 70000,
      maxBuffer: 6 * 1024 * 1024, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
  } finally {
    delete env.SUPABASE_ACCESS_TOKEN;
    token = null;
  }
  const completedAt = new Date().toISOString();
  const sourcesUnchanged = protectedFiles.every((file) => before[file] === digest(path.join(root, file)));
  if (!sourcesUnchanged) stop('CONSUMER_SOURCE_CHANGED');
  let inventory;
  try { inventory = JSON.parse(result.stdout || ''); } catch { /* Only fixed, non-secret outcome below. */ }
  const valid = inventory?.projectRef === project
    && inventory.source === 'Supabase CLI function inventory'
    && inventory.runtimeBehaviorVerified === false
    && typeof inventory.ok === 'boolean'
    && Number.isInteger(inventory.localCount)
    && Number.isInteger(inventory.deployedCount)
    && Array.isArray(inventory.missing)
    && Array.isArray(inventory.results)
    && inventory.results.length === inventory.localCount
    && inventory.missing.length === inventory.localCount - inventory.deployedCount;
  const accepted = !result.error && valid && result.status === (inventory.ok ? 0 : 1);
  const missing = valid ? inventory.missing.map((entry) => ({
    slug: /^[a-z0-9-]{1,100}$/.test(entry.slug) ? entry.slug : 'UNEXPECTED_SLUG',
    status: /^[A-Z_]{1,40}$/.test(entry.status) ? entry.status : 'UNEXPECTED_STATUS',
  })) : [];
  const receipt = {
    format: 'kurdlove.c01-staging-cli-consumer.v1', startedAt, completedAt,
    tasks: ['C01', 'H02'], project, credentialService: service,
    command: `node ${consumer}`, underlyingCommand: `supabase functions list --project-ref ${project} --output json`,
    cliVersion: cliPackage.version, cliSha256, sourceHashes: before, sourcesUnchanged,
    ordinaryReadConsumerAccepted: accepted, exitCode: result.status,
    inventory: valid ? { allLocalFunctionsActive: inventory.ok, localCount: inventory.localCount,
      activeLocalCount: inventory.deployedCount, missing } : null,
    processError: result.error ? 'PROCESS_FAILED_OR_TIMED_OUT' : null,
    rawOutputPublished: false, credentialWrittenToFileOrArgv: false,
    credentialReadFromNamedWindowsEntryOnly: true, credentialStoreModified: false,
    legacyCredentialModified: false, inheritedCredentialEnvironmentExcluded: true,
    runtimeBehaviorVerified: false, deploymentPerformed: false,
    acceptedBoundary: 'Existing CLI consumer only; not deployment parity, write access, rotation, expiry, or app acceptance.',
  };
  result.stdout = null;
  result.stderr = null;
  print(receipt);
  if (!accepted) process.exitCode = 2;
}

try { main(); }
catch (error) {
  print({ format: 'kurdlove.c01-staging-cli-consumer.v1', ordinaryReadConsumerAccepted: false,
    stopped: error.safeCode || 'BOUNDED_CONSUMER_FAILED', rawOutputPublished: false });
  process.exitCode = 1;
}
