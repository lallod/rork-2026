const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { test, after } = require('node:test');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kurdlove-operations-tls-'));
const caPath = path.join(fixtureDir, 'fixture-ca.pem');
fs.writeFileSync(caPath, 'LOCAL CERTIFICATE FIXTURE - NOT USED FOR NETWORK');
after(() => {
  assert.equal(path.dirname(path.resolve(fixtureDir)), path.resolve(os.tmpdir()));
  assert.ok(path.basename(fixtureDir).startsWith('kurdlove-operations-tls-'));
  fs.rmSync(fixtureDir, { recursive: true, force: true });
});
const target = {
  SUPABASE_TARGET_PROJECT_REF: 'jajzwkfwuoxkvisvznet',
  SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com',
};
const scripts = ['supabase-account-deletion-worker-status.cjs', 'supabase-target-backup-restore-drill.cjs'];

// Execute each actual CLI with isolated database/keyring/filesystem boundaries.
async function execute(file, env = {}, failure = null, suppliedSource = null, fixture = {}) {
  const calls = { credentials: 0, queries: [], options: null, ended: false, logs: [], reports: [] };
  const fakeProcess = { env: { ...target, ...env }, argv: ['node', file, ...(fixture.args ?? ['--json'])], exitCode: 0 };
  const source = suppliedSource ?? fs.readFileSync(path.join(__dirname, file), 'utf8');
  class Client {
    constructor(options) { calls.options = options; }
    async connect() {}
    async query(sql) {
      calls.queries.push(sql);
      if (sql.includes('from public.profiles')) return { rows: [{ user_id: 'local-fixture-admin' }] };
      if (sql.includes('admin_account_deletion_worker_status()')) {
        if (failure) throw new Error(failure);
        return { rows: [{ status: fixture.status ?? { deploymentVerified: false, schedule: {}, heartbeat: {} } }] };
      }
      if (sql.includes('information_schema.tables')) return { rows: [{ public_tables: 1 }] };
      if (sql.includes('as row_count')) {
        if (failure) throw new Error(failure);
        return { rows: [{ row_count: 0, digest: 'same-fixture-digest' }] };
      }
      return { rows: [] };
    }
    async end() { calls.ended = true; }
  }
  const imports = {
    'node:fs': { mkdirSync() {}, writeFileSync(_file, value) { calls.reports.push(JSON.parse(value)); } },
    'node:path': path,
    '@napi-rs/keyring': { Entry: class {
      constructor(service, project) { assert.equal(service, 'kurdlove-supabase'); assert.equal(project, target.SUPABASE_TARGET_PROJECT_REF); }
      getPassword() { calls.credentials++; return 'local-fixture-secret'; }
    } },
    pg: { Client },
    './lib/load-local-target-context.cjs': { loadLocalTargetContext(options) {
      assert.ok(options.allowedKeys.includes('SUPABASE_TARGET_DB_CA_FILE'));
    } },
    './profile-access-read-audit.cjs': { connectionOptions },
  };
  try {
    await vm.runInNewContext(source, {
      require(name) { assert.ok(Object.hasOwn(imports, name), `Unexpected import: ${name}`); return imports[name]; },
      __dirname, process: fakeProcess,
      console: { log(value) { calls.logs.push(String(value)); }, error(value) { calls.logs.push(String(value)); } },
    }, { filename: file, timeout: 2000 });
  } catch (error) { calls.thrown = error; }
  return { ...calls, exitCode: fakeProcess.exitCode };
}

for (const file of scripts) {
  test(`${file}: system trust stays enabled without a custom CA`, async () => {
    const result = await execute(file);
    assert.ifError(result.thrown);
    assert.equal(result.options.ssl.rejectUnauthorized, true);
    assert.equal(result.options.ssl.ca, undefined);
    assert.equal(result.ended, true);
  });
  test(`${file}: configured CA is passed unchanged, never a TLS bypass`, async () => {
    const result = await execute(file, { SUPABASE_TARGET_DB_CA_FILE: caPath });
    assert.ifError(result.thrown);
    assert.equal(result.options.ssl.rejectUnauthorized, true);
    assert.equal(result.options.ssl.ca, fs.readFileSync(caPath, 'utf8'));
    assert.equal(result.options.host, target.SUPABASE_TARGET_DB_HOST);
    assert.equal(result.options.user, `postgres.${target.SUPABASE_TARGET_PROJECT_REF}`);
    assert.ok(!JSON.stringify(result.logs).includes('local-fixture-secret'));
  });
  test(`${file}: invalid host/ref or missing CA fails before credentials or DB`, async () => {
    for (const env of [
      { SUPABASE_TARGET_PROJECT_REF: 'invalid' },
      { SUPABASE_TARGET_DB_HOST: 'trusted.pooler.supabase.com.attacker.invalid' },
      { SUPABASE_TARGET_DB_HOST: 'user@aws-0-eu-central-1.pooler.supabase.com' },
      { SUPABASE_TARGET_DB_CA_FILE: path.join(fixtureDir, 'missing.pem') },
    ]) {
      const result = await execute(file, env);
      assert.ok(result.thrown);
      assert.equal(result.credentials, 0);
      assert.equal(result.options, null);
    }
  });
  test(`${file}: query failure still rolls back and closes`, async () => {
    const result = await execute(file, {}, 'local query failure');
    assert.equal(result.exitCode, 1);
    assert.equal(result.queries.at(-1), 'rollback');
    assert.equal(result.ended, true);
  });
  test(`${file}: regression control detects the former disabled TLS verification`, async () => {
    const source = fs.readFileSync(path.join(__dirname, file), 'utf8').replace('    ssl,', '    ssl: { rejectUnauthorized: false },');
    const result = await execute(file, {}, null, source);
    assert.equal(result.options.ssl.rejectUnauthorized, false);
    assert.throws(() => assert.equal(result.options.ssl.rejectUnauthorized, true));
  });
}

test('status remains read-only and inactive operations are not a passed result', async () => {
  const result = await execute(scripts[0]);
  assert.equal(result.queries[0], 'begin read only');
  assert.equal(result.queries.at(-1), 'rollback');
  assert.ok(result.queries.every(sql => !/\b(insert|update|delete|create|commit)\b/i.test(sql)));
  const report = JSON.parse(result.logs[0]);
  assert.equal(report.ok, false);
  assert.equal(report.status.scheduleActive, false);
  assert.equal(result.exitCode, 1);
});

test('restore stays temporary and explicitly does not prove an external restore', async () => {
  const result = await execute(scripts[1]);
  assert.equal(result.queries.filter(sql => sql.startsWith('create temporary table')).length, 10);
  assert.equal(result.queries.at(-1), 'rollback');
  assert.ok(!result.queries.includes('commit'));
  assert.equal(result.reports[0].fullExternalRestorePending, true);
  assert.equal(result.reports[0].privateUserRowsExported, false);
});

const observedAt = '2026-10-10T01:00:00.000Z';
const successfulHeartbeat = {
  lastStartedAt: '2026-10-10T00:58:00.000Z',
  lastSucceededAt: '2026-10-10T00:59:00.000Z',
  lastFailedAt: null,
  lastErrorCode: null,
};
function activeStatus(heartbeat = successfulHeartbeat) {
  return {
    generatedAt: observedAt,
    deploymentVerified: true,
    postActivationRunConfirmed: true,
    activation: { status: 'passed', completedAt: '2026-10-09T00:00:00.000Z' },
    schedule: { configured: true, active: true, expression: '17 3 * * *' },
    heartbeatStale: false,
    heartbeat,
  };
}

test('active schedule with no successful heartbeat must not pass', async () => {
  for (const heartbeat of [undefined, null, {}, { lastStartedAt: observedAt }]) {
    const status = activeStatus();
    status.heartbeat = heartbeat;
    const result = await execute(scripts[0], {}, null, null, { status });
    assert.ifError(result.thrown);
    assert.equal(JSON.parse(result.logs[0]).ok, false);
    assert.equal(result.exitCode, 1);
    assert.equal(result.ended, true);
  }
});

test('later failed heartbeat without an error-code string must not pass', async () => {
  const status = activeStatus({ ...successfulHeartbeat, lastFailedAt: observedAt });
  const result = await execute(scripts[0], {}, null, null, { status });
  assert.equal(JSON.parse(result.logs[0]).ok, false);
  assert.equal(result.exitCode, 1);
});

test('old success must fail even when the source stale flag is false', async () => {
  const status = activeStatus({ ...successfulHeartbeat, lastSucceededAt: '2026-10-08T00:00:00.000Z' });
  const result = await execute(scripts[0], {}, null, null, { status });
  assert.equal(JSON.parse(result.logs[0]).ok, false);
  assert.equal(result.exitCode, 1);
});

test('invalid or future heartbeat timestamps do not prove health', async () => {
  for (const value of ['invalid', 42, true, {}, '2026-10-11T01:00:00.000Z']) {
    const status = activeStatus({ ...successfulHeartbeat, lastSucceededAt: value });
    const result = await execute(scripts[0], {}, null, null, { status });
    assert.equal(JSON.parse(result.logs[0]).ok, false);
    assert.equal(result.exitCode, 1);
  }
});

test('fresh success and recovered older failure still pass; strict post-activation flag remains enforced', async () => {
  const status = activeStatus({ ...successfulHeartbeat, lastFailedAt: '2026-10-09T01:00:00.000Z' });
  const result = await execute(scripts[0], {}, null, null, { status });
  assert.equal(JSON.parse(result.logs[0]).ok, true);
  assert.equal(result.exitCode, 0);
  status.postActivationRunConfirmed = false;
  const strict = await execute(scripts[0], {}, null, null, { status, args: ['--json', '--require-post-activation-run'] });
  assert.equal(JSON.parse(strict.logs[0]).ok, false);
  assert.equal(strict.exitCode, 1);
});

test('heartbeat state distinguishes missing, pending, failed, stale, unknown and healthy', async () => {
  const cases = [
    [activeStatus({}), 'missing'],
    [activeStatus({ lastStartedAt: observedAt }), 'pending'],
    [activeStatus({ lastFailedAt: observedAt }), 'failed'],
    [activeStatus({ ...successfulHeartbeat, lastFailedAt: observedAt }), 'failed'],
    [{ ...activeStatus(), heartbeatStale: true }, 'stale'],
    [{ ...activeStatus(), generatedAt: null }, 'unknown'],
    [{ ...activeStatus(), heartbeatStale: undefined }, 'unknown'],
    [{ ...activeStatus(), heartbeatStale: 'false' }, 'unknown'],
    [activeStatus('invalid'), 'unknown'],
    [activeStatus([]), 'unknown'],
    [activeStatus(), 'healthy'],
  ];
  for (const [status, expected] of cases) {
    const result = await execute(scripts[0], {}, null, null, { status });
    const report = JSON.parse(result.logs[0]);
    assert.equal(report.status.heartbeatState, expected);
    assert.equal(report.ok, expected === 'healthy');
    assert.equal(result.queries[0], 'begin read only');
    assert.equal(result.queries.at(-1), 'rollback');
    assert.ok(result.queries.every(sql => !/\b(insert|update|delete|create|commit)\b/i.test(sql)));
    assert.equal(result.ended, true);
  }
});

test('36-hour threshold follows the existing database rule exactly', async () => {
  for (const [ageMs, expected] of [[36 * 60 * 60 * 1000, 'healthy'], [36 * 60 * 60 * 1000 + 1, 'stale']]) {
    const status = activeStatus({ ...successfulHeartbeat,
      lastSucceededAt: new Date(Date.parse(observedAt) - ageMs).toISOString() });
    const result = await execute(scripts[0], {}, null, null, { status });
    assert.equal(JSON.parse(result.logs[0]).status.heartbeatState, expected);
  }
});

test('invalid or future start/failure timestamp is not hidden by a valid success', async () => {
  for (const field of ['lastStartedAt', 'lastFailedAt']) {
    for (const value of ['', 'invalid', 42, true, '2026-10-11T01:00:00.000Z']) {
      const status = activeStatus({ ...successfulHeartbeat, [field]: value });
      const result = await execute(scripts[0], {}, null, null, { status });
      assert.equal(JSON.parse(result.logs[0]).status.heartbeatState, 'unknown');
      assert.equal(result.exitCode, 1);
    }
  }
});

test('text output explicitly names a missing heartbeat and does not print a passed result', async () => {
  const result = await execute(scripts[0], {}, null, null, { status: activeStatus({}), args: [] });
  assert.ok(result.logs.includes('- heartbeat: missing'));
  assert.ok(!result.logs.some(line => line.includes('worker status passed')));
  assert.equal(result.exitCode, 1);
});

test('regression control reproduces false readiness when the heartbeat gate is removed', async () => {
  const source = fs.readFileSync(path.join(__dirname, scripts[0]), 'utf8')
    .replace("if (safeStatus.heartbeatState !== 'healthy') {", 'if (false) {');
  assert.ok(source.includes('if (false) {'));
  const result = await execute(scripts[0], {}, null, source, { status: activeStatus({}) });
  assert.equal(JSON.parse(result.logs[0]).ok, true);
  assert.throws(() => assert.equal(result.exitCode, 1));
});
