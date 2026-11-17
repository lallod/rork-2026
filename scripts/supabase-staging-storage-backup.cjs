const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { seal, open } = require('./lib/encrypted-backup.cjs');
const { parseStorageCopy, verifyMetadata, validateObject, downloadObject, verifyBundle, hash, MAX_TOTAL_BYTES } = require('./lib/storage-backup.cjs');
const { STAGING_REF, STAGING_HOST, packageConnectionOptions } = require('./supabase-stage-chat-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const REPORTS = path.join(ROOT, 'docs/verification/c05-encrypted-backup-2026-10-10');
const PRIVATE = path.join(ROOT, '.local/state/c05-backups');

function parseArguments(args) {
  const values = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--export' && !values.export) values.export = true;
    else if (['--confirm-project', '--database-backup-id', '--pg-bin'].includes(arg) && !values[arg]) values[arg] = args[++i];
    else throw new Error('Unsupported or duplicate storage backup option');
  }
  assert.ok(values.export && values['--confirm-project'] === STAGING_REF && values['--pg-bin']);
  assert.match(values['--database-backup-id'] || '', new RegExp(`^${STAGING_REF}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`));
  return { databaseId: values['--database-backup-id'], bin: path.resolve(values['--pg-bin']) };
}

async function readStorage(db, expected) {
  await db.query('begin isolation level repeatable read read only');
  try {
    await db.query("set local timezone to 'UTC'");
    await db.query("set local datestyle to 'ISO, MDY'");
    assert.deepEqual((await db.query('select project_ref, environment from c01_integration_assurance.target')).rows,
      [{ project_ref: STAGING_REF, environment: 'staging' }]);
    assert.equal((await db.query("select current_setting('transaction_read_only') as value")).rows[0].value, 'on');
    const counts = (await db.query(`select (select count(*)::int from public.profiles where role in ('admin','super_admin') and deleted_at is null and not coalesce(is_synthetic_user,false)) as admins,
      (select count(*)::int from cron.job) as jobs`)).rows[0];
    assert.deepEqual(counts, { admins: 1, jobs: 0 });
    for (const table of ['buckets', 'objects']) {
      const section = expected[table];
      assert.ok(section.columns.every(column => /^[a-z][a-z0-9_]*$/.test(column)));
      // COPY uses t/f for booleans; an explicit ::text cast uses true/false.
      const projection = section.columns.map(column => `case when pg_typeof("${column}") = 'boolean'::regtype then left("${column}"::text, 1) else "${column}"::text end as "${column}"`).join(', ');
      const rows = (await db.query(`select ${projection} from storage.${table} order by id`)).rows;
      verifyMetadata(section, { columns: section.columns, rows });
    }
    return { checkedAt: new Date().toISOString(), counts };
  } finally { await db.query('rollback'); }
}

async function main(args) {
  const { databaseId, bin } = parseArguments(args);
  assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0', 'TLS verification must remain enabled');
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const sensitiveBuffers = [];
  let db;
  let phase = 'database-receipt';
  const track = buffer => { sensitiveBuffers.push(buffer); return buffer; };
  const startedAt = new Date().toISOString();
  try {
    const receipt = JSON.parse(fs.readFileSync(path.join(REPORTS, `${databaseId}.json`), 'utf8'));
    assert.equal(receipt.backupId, databaseId);
    assert.equal(receipt.projectRef, STAGING_REF);
    assert.equal(receipt.archiveRoundTripVerified, true);
    phase = 'database-envelope';
    const envelope = fs.readFileSync(path.join(PRIVATE, `${databaseId}.kbackup`));
    assert.equal(hash(envelope), receipt.envelopeSha256);
    const databaseKey = track(Buffer.from(new Entry('kurdlove-encrypted-backup', databaseId).getPassword(), 'base64'));
    const plaintextDatabase = track(open(envelope, databaseKey));
    const database = JSON.parse(plaintextDatabase.toString('utf8'));
    assert.equal(database.format, 'kurdlove-logical-backup-v1');
    assert.equal(database.projectRef, STAGING_REF);
    assert.equal(database.backupId, databaseId);
    assert.equal(database.counts.storage_objects, receipt.counts.storage_objects);
    const archive = track(Buffer.from(database.archiveBase64, 'base64'));
    assert.equal(hash(archive), database.archiveSha256);
    phase = 'offline-archive';
    const executable = path.join(bin, 'pg_restore.exe');
    assert.equal(hash(fs.readFileSync(executable)), receipt.tools.pg_restore.sha256);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^PG/i.test(name)));
    const result = spawnSync(executable, ['--file=-'], { input: archive, env, windowsHide: true,
      timeout: 120000, maxBuffer: 80 * 1024 * 1024 });
    assert.ok(!result.error && result.status === 0 && !result.stderr?.length, 'Offline archive read required');
    const sql = track(result.stdout);
    const objects = parseStorageCopy(sql.toString('utf8'), 'objects');
    const buckets = parseStorageCopy(sql.toString('utf8'), 'buckets');
    phase = 'archived-storage-metadata';
    assert.equal(objects.rows.length, database.counts.storage_objects);
    assert.ok(objects.rows.reduce((total, row) => total + validateObject(row).size, 0) <= MAX_TOTAL_BYTES);
    assert.ok(objects.rows.every(row => buckets.rows.some(bucket => bucket.id === row.bucket_id)));
    phase = 'staging-credentials';
    const serviceKey = new Entry('kurdlove-supabase-service-role', STAGING_REF).getPassword();
    assert.ok(serviceKey && serviceKey.split('.').length === 3);
    const claims = JSON.parse(Buffer.from(serviceKey.split('.')[1], 'base64url').toString('utf8'));
    assert.equal(claims.ref, STAGING_REF);
    assert.equal(claims.role, 'service_role');
    const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
    assert.ok(password);
    const options = packageConnectionOptions({ SUPABASE_TARGET_PROJECT_REF: STAGING_REF,
      SUPABASE_TARGET_DB_HOST: STAGING_HOST,
      SUPABASE_TARGET_DB_CA_FILE: path.join(ROOT, 'tmp/certificates/supabase-prod-ca-2021.crt') });
    db = new Client({ ...options, password, application_name: 'kurdlove-c05-storage-backup-readonly' });
    db.on('error', () => {});
    phase = 'staging-metadata-before';
    await db.connect();
    const before = await readStorage(db, { objects, buckets });
    const files = [];
    phase = 'storage-download';
    for (const row of objects.rows) {
      const downloaded = await downloadObject(row, STAGING_REF, serviceKey);
      try { files.push({ objectId: row.id, base64: downloaded.body.toString('base64'),
        sha256: downloaded.sha256, etag: downloaded.etag, contentType: downloaded.contentType }); }
      finally { downloaded.body.fill(0); }
    }
    phase = 'staging-metadata-after';
    const after = await readStorage(db, { objects, buckets });
    const storageId = `${STAGING_REF}-storage-${crypto.randomUUID()}`;
    const bundle = { format: 'kurdlove-storage-backup-v1', projectRef: STAGING_REF, storageBackupId: storageId,
      databaseBackupId: databaseId, databaseArchiveSha256: database.archiveSha256,
      databaseCapturedAt: database.capturedAt, startedAt, downloadedAt: after.checkedAt,
      objects, buckets, files, consistency: 'Archived metadata matched before and after reads; ETag and size pinned per object. Not an atomic cross-service snapshot.' };
    const totals = verifyBundle(bundle, databaseId, database.archiveSha256);
    phase = 'encrypted-storage-write';
    const plaintext = track(Buffer.from(JSON.stringify(bundle)));
    const key = track(crypto.randomBytes(32));
    const entry = new Entry('kurdlove-encrypted-backup', storageId);
    assert.ok(!entry.getPassword());
    entry.setPassword(key.toString('base64'));
    const persistedKey = track(Buffer.from(entry.getPassword(), 'base64'));
    assert.ok(crypto.timingSafeEqual(key, persistedKey));
    const encrypted = seal(plaintext, key);
    const destination = path.join(PRIVATE, `${storageId}.kbackup`);
    assert.equal(spawnSync('git', ['check-ignore', '--quiet', destination], { cwd: ROOT, windowsHide: true }).status, 0);
    fs.mkdirSync(PRIVATE, { recursive: true });
    fs.writeFileSync(destination, encrypted, { flag: 'wx', mode: 0o600 });
    const disk = fs.readFileSync(destination);
    phase = 'encrypted-storage-readback';
    const recovered = track(open(disk, persistedKey));
    assert.equal(hash(recovered), hash(plaintext));
    assert.deepEqual(verifyBundle(JSON.parse(recovered.toString('utf8')), databaseId, database.archiveSha256), totals);
    const damaged = Buffer.from(disk); damaged[damaged.length - 1] ^= 1;
    assert.throws(() => open(damaged, persistedKey), /authentication failed/);
    assert.throws(() => open(disk, crypto.randomBytes(32)), /authentication failed/);
    const report = { taskIds: ['C05', 'H08'], status: 'ENCRYPTED_STORAGE_BYTES_VERIFIED_RESTORE_PENDING',
      projectRef: STAGING_REF, databaseBackupId: databaseId, storageBackupId: storageId, startedAt,
      completedAt: new Date().toISOString(), databaseCapturedAt: database.capturedAt,
      databaseArchiveSha256: database.archiveSha256, databaseEnvelopeSha256: receipt.envelopeSha256,
      envelopeSha256: hash(disk), encryptedBytes: disk.length, objects: totals.objects, fileBytes: totals.bytes,
      destination: path.relative(ROOT, destination).replaceAll('\\', '/'), metadataBefore: before.checkedAt,
      metadataAfter: after.checkedAt, archivedMetadataMatched: true, sizeAndEtagMatched: true,
      encryptedDiskReadbackVerified: true, perFileSha256Verified: true, wrongKeyRejected: true, tamperRejected: true,
      metadataOwnershipIncluded: true, certificateVerified: true, sourceTransactionsReadOnly: true,
      crossServiceAtomicSnapshot: false, plaintextBackupWritten: false, remoteMutationsPerformed: false,
      productionAccessed: false, offDeviceCopyCreated: false, isolatedRestorePerformed: false,
      keyCustody: 'Windows credential store; off-device recovery key not yet established', recoveryAcceptance: false };
    fs.writeFileSync(path.join(REPORTS, `${storageId}.json`), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(report));
    return report;
  } catch (error) {
    error.backupPhase = phase;
    throw error;
  } finally {
    for (const buffer of sensitiveBuffers) buffer.fill(0);
    if (db) { await db.query('rollback').catch(() => {}); await db.end(); }
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({ status: 'NOT_ACCEPTED', phase: error.backupPhase || 'arguments', code: error.code || error.name,
    changedColumns: error.changedColumns, expectedRows: error.expectedRows, actualRows: error.actualRows }));
  process.exitCode = 1;
});
module.exports = { parseArguments, readStorage, main };
