const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { seal, open } = require('./lib/encrypted-backup.cjs');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function parseArguments(args) {
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const name = args[i];
    if (name === '--export' && !values.export) values.export = true;
    else if (['--confirm-project', '--pg-bin'].includes(name) && !values[name]) values[name] = args[++i];
    else throw new Error('Unsupported or duplicate backup option');
  }
  if (!values.export || values['--confirm-project'] !== STAGING_REF || !values['--pg-bin']) {
    throw new Error('Explicit staging-only export confirmation and PostgreSQL tool directory are required');
  }
  return { bin: path.resolve(values['--pg-bin']) };
}

function backupEnvironment(password, caFile, inherited = process.env) {
  const env = Object.fromEntries(Object.entries(inherited).filter(([name]) => !/^PG/i.test(name)));
  return { ...env, PGHOST: STAGING_HOST, PGPORT: '5432', PGUSER: `postgres.${STAGING_REF}`,
    PGDATABASE: 'postgres', PGPASSWORD: password, PGSSLMODE: 'verify-full', PGSSLROOTCERT: caFile,
    PGCONNECT_TIMEOUT: '20', PGAPPNAME: 'kurdlove-c05-encrypted-backup',
    PGOPTIONS: '-c default_transaction_read_only=on -c statement_timeout=120000 -c lock_timeout=10000' };
}

async function main(args) {
  const { bin } = parseArguments(args);
  const caFile = path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt');
  const options = packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: caFile });
  const tools = Object.fromEntries(['pg_dump', 'pg_dumpall', 'pg_restore'].map(name => {
    const file = path.join(bin, `${name}.exe`);
    const result = spawnSync(file, ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 0, 'PostgreSQL backup tool must be available');
    assert.match(result.stdout, /PostgreSQL\) 17\./);
    return [name, { file, version: result.stdout.trim(), sha256: hash(fs.readFileSync(file)) }];
  }));
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  assert.ok(password, 'Existing staging database credential required');
  const env = backupEnvironment(password, caFile);
  const db = new Client({ ...options, password, application_name: 'kurdlove-c05-backup-snapshot' });
  db.on('error', () => {});
  const startedAt = new Date().toISOString();
  const backupId = `${STAGING_REF}-${crypto.randomUUID()}`;
  const run = (name, commandArgs, input) => {
    const result = spawnSync(tools[name].file, commandArgs, { env, input, windowsHide: true,
      timeout: 180000, maxBuffer: 80 * 1024 * 1024 });
    if (result.error || result.status !== 0 || result.stderr?.length) {
      // Native errors can contain SQL or data. Do not echo them into logs or reports.
      const error = new Error('Backup command failed; no successful archive is claimed');
      error.code = 'BACKUP_COMMAND_FAILED';
      error.tool = name;
      error.exitCode = result.status;
      const diagnostic = Buffer.from(result.stderr?.length ? result.stderr : result.error?.message || 'Native process failed');
      const diagnosticId = `${STAGING_REF}-diagnostic-${crypto.randomUUID()}`;
      const diagnosticKey = crypto.randomBytes(32);
      new Entry('kurdlove-encrypted-backup', diagnosticId).setPassword(diagnosticKey.toString('base64'));
      const diagnosticPath = path.join(ROOT, '.local/state/c05-backups', `${diagnosticId}.kbackup`);
      fs.mkdirSync(path.dirname(diagnosticPath), { recursive: true });
      fs.writeFileSync(diagnosticPath, seal(diagnostic, diagnosticKey), { flag: 'wx', mode: 0o600 });
      diagnosticKey.fill(0); diagnostic.fill(0);
      error.diagnosticId = diagnosticId;
      throw error;
    }
    return result.stdout;
  };
  let archive, roles, plaintext, key;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    const binding = (await db.query('select project_ref, environment from c01_integration_assurance.target')).rows;
    assert.deepEqual(binding, [{ project_ref: STAGING_REF, environment: 'staging' }]);
    const identity = (await db.query("select current_setting('transaction_read_only') as read_only, current_setting('server_version_num')::int as server_version, clock_timestamp() as captured_at, pg_export_snapshot() as snapshot")).rows[0];
    assert.equal(identity.read_only, 'on');
    assert.ok(identity.server_version >= 170000 && identity.server_version < 180000);
    assert.match(identity.snapshot, /^[0-9A-F-]+$/);
    const inventory = (await db.query(`select n.nspname as schema, c.relname as name, c.relkind as kind,
      c.relrowsecurity as rls, c.relforcerowsecurity as force_rls, pg_get_userbyid(c.relowner) as owner
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where c.relkind in ('r','p','S') and n.nspname not like 'pg_%' and n.nspname <> 'information_schema'
      order by n.nspname,c.relname`)).rows;
    const extensions = (await db.query('select extname,extversion from pg_extension order by extname')).rows;
    const counts = (await db.query(`select (select count(*)::int from public.profiles where role in ('admin','super_admin') and deleted_at is null and not coalesce(is_synthetic_user,false)) as admins,
      (select count(*)::int from cron.job) as jobs,
      (select count(*)::int from storage.objects) as storage_objects`)).rows[0];
    assert.equal(counts.admins, 1);
    assert.equal(counts.jobs, 0);
    archive = run('pg_dump', ['--format=custom', '--no-password', '--lock-wait-timeout=10000', `--snapshot=${identity.snapshot}`]);
    assert.equal(archive.subarray(0, 5).toString(), 'PGDMP');
    roles = run('pg_dumpall', ['--roles-only', '--no-role-passwords', '--no-password']);
    assert.equal(/\bPASSWORD\s+'/i.test(roles.toString()), false);
    await db.query('rollback');
    // Read the entire archive offline. --list can close stdin early on Windows,
    // causing EPIPE before the writer has sent all data, and does not validate data blocks.
    const offlineReadArgs = ['--file=-', `--restrict-key=${crypto.randomBytes(32).toString('hex')}`];
    const sql = run('pg_restore', offlineReadArgs, archive);
    const sqlText = sql.toString('utf8');
    for (const relation of ['public.profiles', 'auth.users', 'storage.objects', 'supabase_migrations.schema_migrations']) {
      assert.ok(sqlText.includes(`\nCOPY ${relation} (`), 'Required backup coverage must be present');
    }
    const sqlSha256 = hash(sql);
    const tableDataEntries = sqlText.split(/\r?\n/).filter(line => /^COPY .+ FROM stdin;$/.test(line)).length;
    sql.fill(0);
    plaintext = Buffer.from(JSON.stringify({ format: 'kurdlove-logical-backup-v1', backupId,
      projectRef: STAGING_REF, capturedAt: identity.captured_at, serverVersion: identity.server_version,
      inventory, extensions, counts, archiveBase64: archive.toString('base64'),
      rolesWithoutPasswords: roles.toString('utf8'), archiveSha256: hash(archive),
      limitations: ['Storage object bytes not included', 'Global role export is separate from the database snapshot',
        'Provider configuration and encryption root keys are not exported', 'No recovery acceptance without isolated restore'] }));
    key = crypto.randomBytes(32);
    const entry = new Entry('kurdlove-encrypted-backup', backupId);
    assert.ok(!entry.getPassword(), 'Backup key entry must be new');
    entry.setPassword(key.toString('base64'));
    const persistedKey = Buffer.from(entry.getPassword(), 'base64');
    assert.ok(crypto.timingSafeEqual(key, persistedKey), 'Backup key must be re-readable from the OS key store');
    const envelope = seal(plaintext, key);
    const destination = path.join(ROOT, '.local/state/c05-backups', `${backupId}.kbackup`);
    assert.equal(spawnSync('git', ['check-ignore', '--quiet', destination], { cwd: ROOT, windowsHide: true }).status, 0);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, envelope, { flag: 'wx', mode: 0o600 });
    const disk = fs.readFileSync(destination);
    const recovered = open(disk, persistedKey);
    assert.equal(hash(recovered), hash(plaintext));
    const content = JSON.parse(recovered.toString('utf8'));
    assert.equal(content.backupId, backupId);
    const recoveredArchive = Buffer.from(content.archiveBase64, 'base64');
    assert.equal(hash(recoveredArchive), hash(archive));
    const recoveredSql = run('pg_restore', offlineReadArgs, recoveredArchive);
    assert.equal(hash(recoveredSql), sqlSha256);
    recoveredSql.fill(0);
    const damaged = Buffer.from(disk);
    damaged[damaged.length - 1] ^= 1;
    assert.throws(() => open(damaged, persistedKey), /authentication failed/);
    assert.throws(() => open(disk, crypto.randomBytes(32)), /authentication failed/);
    const report = { taskIds: ['C05','H08'], status: 'ENCRYPTED_DATABASE_ARCHIVE_VERIFIED_RESTORE_PENDING',
      startedAt, completedAt: new Date().toISOString(), projectRef: STAGING_REF, backupId,
      destination: path.relative(ROOT, destination).replaceAll('\\', '/'),
      envelopeSha256: hash(disk), encryptedBytes: disk.length, archiveBytes: archive.length,
      capturedAt: identity.captured_at, serverVersion: identity.server_version,
      tools: Object.fromEntries(Object.entries(tools).map(([name, value]) => [name, { version: value.version, sha256: value.sha256 }])),
      counts, inventoryRelations: inventory.length,
      tableDataEntries,
      certificateVerified: true, readOnlySnapshot: true, plaintextBackupWritten: false,
      keyCustody: 'Windows credential store; separate off-device recovery key not yet established',
      archiveRoundTripVerified: true, tamperRejected: true, wrongKeyRejected: true,
      isolatedRestorePerformed: false, storageFileBytesBackedUp: false, offDeviceCopyCreated: false,
      providerConfigurationBackedUp: false, globalRolePasswordsBackedUp: false,
      recoveryAcceptance: false, productionAccessed: false, remoteMutationsPerformed: false };
    const reportDir = path.join(ROOT, 'docs/verification/c05-encrypted-backup-2026-10-10');
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, `${backupId}.json`), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    recovered.fill(0); recoveredArchive.fill(0); persistedKey.fill(0);
    console.log(JSON.stringify(report));
  } finally {
    for (const buffer of [archive, roles, plaintext, key]) buffer?.fill(0);
    await db.query('rollback').catch(() => {});
    await db.end();
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({ status: 'NOT_ACCEPTED', code: error.code || error.name,
    tool: error.tool || null, exitCode: error.exitCode ?? null, diagnosticId: error.diagnosticId || null }));
  process.exitCode = 1;
});
module.exports = { parseArguments, backupEnvironment, main };
