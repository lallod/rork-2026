const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const { seal, open } = require('./lib/encrypted-backup.cjs');
const { backupEnvironment, parseArguments } = require('./supabase-staging-encrypted-backup.cjs');

const key = crypto.randomBytes(32);
const payload = Buffer.from('Private local fixture, not real user data');

test('Authenticated encryption round-trips binary data without plaintext in the envelope', () => {
  const value = Buffer.concat([payload, Buffer.from([0, 255, 13, 10])]);
  const encrypted = seal(value, key);
  assert.deepEqual(open(encrypted, key), value);
  assert.equal(encrypted.includes(payload), false);
});
test('Every backup receives a new random nonce', () => {
  assert.notDeepEqual(seal(payload, key), seal(payload, key));
});
test('Wrong key is rejected without returning plaintext', () => {
  assert.throws(() => open(seal(payload, key), crypto.randomBytes(32)), /authentication failed/);
});
for (const [name, offset] of [['magic', 0], ['nonce', 8], ['tag', 20], ['ciphertext', 36]]) {
  test(`Changed ${name} is rejected`, () => {
    const envelope = seal(payload, key);
    envelope[offset] ^= 1;
    assert.throws(() => open(envelope, key));
  });
}
test('Truncation, appended data, empty data and invalid keys are rejected', () => {
  const envelope = seal(payload, key);
  for (const value of [envelope.subarray(0, 12), envelope.subarray(0, -1), Buffer.concat([envelope, Buffer.from([1])])]) {
    assert.throws(() => open(value, key));
  }
  assert.throws(() => seal(Buffer.alloc(0), key));
  assert.throws(() => seal(payload, Buffer.alloc(31)));
});
test('Export requires the explicit staging confirmation and tool directory', () => {
  assert.throws(() => parseArguments([]));
  assert.throws(() => parseArguments(['--export', '--confirm-project', 'eauapgyhgzzasibwfxpp', '--pg-bin', '.']));
  assert.throws(() => parseArguments(['--export', '--confirm-project', 'jajzwkfwuoxkvisvznet']));
  assert.throws(() => parseArguments(['--export', '--confirm-project', 'jajzwkfwuoxkvisvznet', '--pg-bin', '.', '--unsafe']));
});
test('Child database environment pins TLS, read-only mode and staging; ignores inherited PG settings', () => {
  const env = backupEnvironment('fixture-secret', 'fixture-ca', { PATH: 'fixture-path', PGHOST: 'production', PGSSLMODE: 'disable', PGSERVICE: 'unexpected' });
  assert.equal(env.PGHOST, 'aws-0-eu-central-1.pooler.supabase.com');
  assert.equal(env.PGUSER, 'postgres.jajzwkfwuoxkvisvznet');
  assert.equal(env.PGSSLMODE, 'verify-full');
  assert.equal(env.PGSSLROOTCERT, 'fixture-ca');
  assert.match(env.PGOPTIONS, /default_transaction_read_only=on/);
  assert.equal(env.PGSERVICE, undefined);
  assert.equal(env.PGPASSWORD, 'fixture-secret');
});

async function execute(failure) {
  const calls = { queries: [], processes: [], writes: [], ended: false, keyWrites: 0, logs: [] };
  const archive = Buffer.from('PGDMP-local-database-fixture');
  const sql = '\r\n' + ['public.profiles', 'auth.users', 'storage.objects', 'supabase_migrations.schema_migrations']
    .map(name => `COPY ${name} (id) FROM stdin;\r\n\\.`).join('\r\n');
  const keys = new Map();
  const files = new Map();
  let clone = value => value;
  let offlineReads = 0;
  class Entry {
    constructor(service, id) { this.id = `${service}/${id}`; this.service = service; }
    getPassword() { return this.service === 'kurdlove-supabase' ? 'fixture-db-secret' : keys.get(this.id); }
    setPassword(value) { calls.keyWrites++; keys.set(this.id, failure === 'key-readback' ? crypto.randomBytes(32).toString('base64') : value); }
  }
  class Client {
    constructor(options) { assert.equal(options.ssl.rejectUnauthorized, true); }
    on() {}
    async connect() { if (failure === 'connect') throw new Error('Synthetic connection failure'); }
    async query(sql) {
      calls.queries.push(sql);
      if (sql.includes('c01_integration_assurance.target')) return clone({ rows: [{ project_ref: failure === 'binding' ? 'wrong-project' : 'jajzwkfwuoxkvisvznet', environment: 'staging' }] });
      if (sql.includes('pg_export_snapshot')) return { rows: [{ read_only: 'on', server_version: 170011, captured_at: '2026-10-10T00:00:00.000Z', snapshot: '0001-A001-1' }] };
      if (sql.includes('as admins')) return { rows: [{ admins: failure === 'admins' ? 2 : 1, jobs: failure === 'schedule' ? 1 : 0, storage_objects: 0 }] };
      return { rows: [] };
    }
    async end() { calls.ended = true; }
  }
  const fakeFs = {
    readFileSync(file) {
      const bytes = files.has(file) ? Buffer.from(files.get(file)) : Buffer.from('local binary fixture');
      if (failure === 'disk-tamper' && file.endsWith('.kbackup')) bytes[bytes.length - 1] ^= 1;
      return bytes;
    },
    mkdirSync() {},
    writeFileSync(file, value, options) {
      assert.equal(options.flag, 'wx');
      if (files.has(file)) throw new Error('File already exists');
      if (failure === 'disk-write' && file.endsWith('.kbackup')) throw new Error('Synthetic disk failure');
      const bytes = Buffer.from(value);
      calls.writes.push({ file, bytes }); files.set(file, bytes);
    },
  };
  const imports = {
    'node:fs': fakeFs, 'node:path': path, 'node:crypto': crypto, 'node:assert/strict': assert,
    '@napi-rs/keyring': { Entry }, pg: { Client }, './lib/encrypted-backup.cjs': { seal, open },
    './supabase-stage-chat-package.cjs': require('./supabase-stage-chat-package.cjs'),
    'node:child_process': { spawnSync(file, args, options) {
      calls.processes.push({ file, args, env: options.env });
      if (args.includes('--version')) return { status: 0, stdout: 'tool (PostgreSQL) 17.11' };
      if (file === 'git') return { status: failure === 'git-ignore' ? 1 : 0 };
      let stdout = Buffer.alloc(0), stderr = Buffer.alloc(0), status = 0;
      if (file.endsWith('pg_dump.exe')) {
        stdout = archive;
        if (failure === 'dump-warning') stderr = Buffer.from('Private synthetic diagnostic');
        if (failure === 'dump-failure') status = 1;
      } else if (file.endsWith('pg_dumpall.exe')) {
        stdout = Buffer.from(failure === 'role-password' ? "ALTER ROLE private PASSWORD 'fixture-secret';" : 'CREATE ROLE fixture NOLOGIN;');
      } else if (file.endsWith('pg_restore.exe')) {
        offlineReads++;
        assert.equal(args.length, 2);
        assert.equal(args[0], '--file=-');
        assert.match(args[1], /^--restrict-key=[0-9a-f]{64}$/);
        stdout = Buffer.from(failure === 'coverage' ? '\nCOPY public.profiles (id) FROM stdin;\n\\.' : sql);
        if (failure === 'offline-process-error') return { status: 0, stdout, stderr, error: new Error('Synthetic EPIPE') };
        if (failure === 'recovered-sql-mismatch' && offlineReads === 2) stdout = Buffer.from(sql + '\nUnexpected change');
      }
      return { status, stdout, stderr };
    } },
  };
  const module = { exports: {} };
  const source = fs.readFileSync(path.join(__dirname, 'supabase-staging-encrypted-backup.cjs'), 'utf8');
  const context = vm.createContext({ Buffer, __dirname, module,
    require(name) { assert.ok(Object.hasOwn(imports, name), `Unexpected import ${name}`); return imports[name]; },
    process: { env: {}, argv: [], exitCode: 0 }, console: { log(value) { calls.logs.push(value); } } });
  const realmParse = vm.runInContext('JSON.parse', context);
  clone = value => realmParse(JSON.stringify(value));
  vm.runInContext(source, context);
  try {
    await module.exports.main(['--export', '--confirm-project', 'jajzwkfwuoxkvisvznet', '--pg-bin', '.']);
  } catch (error) { calls.error = error; }
  return calls;
}

test('Actual export pipeline persists only authenticated ciphertext and redacted evidence', async () => {
  const result = await execute();
  assert.equal(result.error, undefined);
  assert.equal(result.writes.length, 2);
  assert.ok(result.writes[0].bytes.subarray(0, 8).equals(Buffer.from('KLBK0001')));
  assert.equal(result.writes[0].bytes.includes(Buffer.from('PGDMP')), false);
  const report = JSON.parse(result.writes[1].bytes);
  assert.equal(report.recoveryAcceptance, false);
  assert.equal(report.storageFileBytesBackedUp, false);
  assert.equal(report.plaintextBackupWritten, false);
  assert.equal(report.tableDataEntries, 4);
  assert.equal(JSON.stringify(report).includes('fixture-db-secret'), false);
  assert.equal(result.ended, true);
  assert.ok(result.queries.every(sql => /^(select|begin|rollback)/i.test(sql)));
  const dump = result.processes.find(call => call.args.some(arg => arg.startsWith('--snapshot=')));
  assert.equal(dump.env.PGSSLMODE, 'verify-full');
  assert.equal(dump.args.includes('fixture-db-secret'), false);
});

for (const failure of ['connect', 'binding', 'admins', 'schedule', 'dump-warning', 'dump-failure',
  'role-password', 'coverage', 'key-readback', 'disk-write', 'git-ignore', 'disk-tamper',
  'offline-process-error', 'recovered-sql-mismatch']) {
  test(`Actual export pipeline fails closed for ${failure}`, async () => {
    const result = await execute(failure);
    assert.ok(result.error);
    assert.equal(result.ended, true);
    assert.equal(result.writes.some(write => write.file.endsWith('.json')), false);
    assert.equal(result.logs.length, 0);
    if (['binding', 'admins', 'schedule', 'connect'].includes(failure)) {
      assert.equal(result.processes.some(call => call.args.includes('--format=custom')), false);
      assert.equal(result.keyWrites, 0);
    }
    for (const written of result.writes) {
      assert.ok(written.bytes.subarray(0, 8).equals(Buffer.from('KLBK0001')));
      assert.equal(written.bytes.includes(Buffer.from('Private synthetic diagnostic')), false);
    }
  });
}
