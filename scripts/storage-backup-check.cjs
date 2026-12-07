const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const storage = require('./lib/storage-backup.cjs');
const { seal, open } = require('./lib/encrypted-backup.cjs');
const { parseArguments } = require('./supabase-staging-storage-backup.cjs');
const REF = 'jajzwkfwuoxkvisvznet';
const ID = `${REF}-dfb0d3dd-2203-45ff-b194-4c5e43a48e59`;
const body = Buffer.from('Private binary fixture\x00\xff');
const etag = crypto.createHash('md5').update(body).digest('hex');
const row = { id: 'private-object-id', bucket_id: 'private-bucket', name: 'private-user/file with space.bin',
  owner: 'private-owner-id', metadata: JSON.stringify({ size: body.length, mimetype: 'application/octet-stream', eTag: etag }),
  version: 'private-version', archived_at: null, is_delete_marker: 'f', is_versioned: 'f' };
const objectColumns = Object.keys(row);
const objects = { columns: objectColumns, rows: [row] };
const buckets = { columns: ['id', 'name', 'public'], rows: [{ id: row.bucket_id, name: row.bucket_id, public: 'f' }] };
const copyField = value => value === null ? '\\N' : value.replaceAll('\\', '\\\\').replaceAll('\t', '\\t').replaceAll('\r', '\\r').replaceAll('\n', '\\n');
const copy = (table, section) => `COPY storage.${table} (${section.columns.join(', ')}) FROM stdin;\r\n` +
  section.rows.map(item => section.columns.map(column => copyField(item[column])).join('\t')).join('\r\n') + '\r\n\\.\r\n';

test('COPY parser preserves null, empty, escaped delimiters, backslashes and UTF-8', () => {
  for (const value of [null, '', '\\N', 'a\tb\nc\rd\\e', '\u0626\u06ce\u0648\u06d5', String.fromCharCode(8, 11, 12)]) {
    assert.equal(storage.decodeCopyField(copyField(value)), value);
  }
  assert.equal(storage.decodeCopyField('\\303\\251'), '\u00e9');
  assert.equal(storage.decodeCopyField('\\xC3\\xA9'), '\u00e9');
  assert.equal(storage.decodeCopyField('\\b\\v\\f'), String.fromCharCode(8, 11, 12));
  assert.equal(storage.decodeCopyField('\\z'), 'z');
  assert.deepEqual(storage.parseStorageCopy(copy('objects', objects), 'objects'), objects);
});

test('COPY parser rejects missing/duplicate/truncated sections, bad identifiers, rows and escapes', () => {
  const sql = copy('objects', objects);
  for (const input of ['', sql + sql, sql.replace('\\.\r\n', ''), sql.replace('id,', 'id); DROP TABLE users;,')]) {
    assert.throws(() => storage.parseStorageCopy(input, 'objects'));
  }
  assert.throws(() => storage.parseStorageCopy(sql.replace('private-object-id\t', ''), 'objects'));
  assert.throws(() => storage.parseStorageCopy(sql, 'users'));
  for (const field of ['end\\', '\\777', '\\x', '\\xFF']) assert.throws(() => storage.decodeCopyField(field));
});

test('Archived metadata must match all fields; row order is irrelevant', () => {
  const second = { ...row, id: 'other-id' };
  storage.verifyMetadata({ columns: objectColumns, rows: [row, second] }, { columns: objectColumns, rows: [second, row] });
  for (const field of objectColumns) assert.throws(() => storage.verifyMetadata(objects, { columns: objectColumns, rows: [{ ...row, [field]: 'changed' }] }));
  assert.throws(() => storage.verifyMetadata(objects, { columns: objectColumns, rows: [] }));
  assert.throws(() => storage.metadataDigest({ columns: ['missing'], rows: [row] }));
});

test('Target confirmation and safe existing database ID are mandatory', () => {
  assert.equal(parseArguments(['--export', '--confirm-project', REF, '--database-backup-id', ID, '--pg-bin', '.']).databaseId, ID);
  for (const id of ['../secret', 'eauapgyhgzzasibwfxpp-0000', '']) {
    assert.throws(() => parseArguments(['--export', '--confirm-project', REF, '--database-backup-id', id, '--pg-bin', '.']));
  }
  assert.throws(() => parseArguments(['--export', '--confirm-project', 'production', '--database-backup-id', ID, '--pg-bin', '.']));
});

test('Storage paths, versions, size, ETag and MIME are validated before any request', async () => {
  const invalid = [{ name: '../escape' }, { name: 'a/../b' }, { name: 'a\\b' }, { name: '/a' }, { name: 'a//b' },
    { name: 'a\nb' }, { bucket_id: '../escape' }, { is_versioned: 't' }, { is_delete_marker: 't' }, { archived_at: '2026-01-01' },
    { metadata: '{}' }, { metadata: JSON.stringify({ size: -1 }) }, { metadata: JSON.stringify({ size: storage.MAX_OBJECT_BYTES + 1 }) }];
  for (const change of invalid) await assert.rejects(storage.downloadObject({ ...row, ...change }, REF, 'fixture', () => assert.fail('Must not fetch')));
  await assert.rejects(storage.downloadObject(row, 'production', 'fixture', () => assert.fail('Must not fetch')));
});

function response(url, changes = {}) {
  const headers = new Headers({ etag: `"${etag}"`, 'content-length': String(body.length), 'content-type': 'application/octet-stream', ...changes.headers });
  return { status: changes.status ?? 200, redirected: changes.redirected ?? false, url: changes.url ?? url,
    headers, body: new ReadableStream({ start(controller) { controller.enqueue(Uint8Array.from(changes.bytes ?? body)); controller.close(); } }) };
}

test('Download uses only pinned staging GET, no redirects, version condition and bounded bytes', async () => {
  const downloaded = await storage.downloadObject(row, REF, 'fixture-token', async (url, options) => {
    assert.equal(url, `https://${REF}.supabase.co/storage/v1/object/private-bucket/private-user/file%20with%20space.bin`);
    assert.equal(options.method, 'GET'); assert.equal(options.redirect, 'error');
    assert.equal(options.headers['If-Match'], `"${etag}"`);
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    assert.ok(options.signal); return response(url);
  });
  assert.deepEqual(downloaded.body, body); assert.equal(downloaded.sha256, storage.hash(body));
  downloaded.body.fill(0);
});

for (const [label, changes] of Object.entries({ missing: { status: 404 }, unauthorized: { status: 403 },
  redirect: { redirected: true }, origin: { url: 'https://example.com/object' },
  etag: { headers: { etag: '"wrong"' } }, length: { headers: { 'content-length': '1' } },
  mime: { headers: { 'content-type': 'text/html' } }, encoding: { headers: { 'content-encoding': 'gzip' } },
  truncation: { bytes: body.subarray(0, -1) }, overflow: { bytes: Buffer.concat([body, Buffer.from('x')]) },
  content: { bytes: Buffer.alloc(body.length) } })) {
  test(`Download fails closed for ${label}`, async () => {
    await assert.rejects(storage.downloadObject(row, REF, 'fixture', async url => response(url, changes)));
  });
}

test('Encrypted bundle binds bytes, ownership and object inventory to one database archive', () => {
  const bundle = { format: 'kurdlove-storage-backup-v1', projectRef: REF, databaseBackupId: ID,
    databaseArchiveSha256: 'archive-hash', objects, buckets,
    files: [{ objectId: row.id, base64: body.toString('base64'), sha256: storage.hash(body), etag, contentType: 'application/octet-stream' }] };
  assert.deepEqual(storage.verifyBundle(bundle, ID, 'archive-hash'), { objects: 1, bytes: body.length });
  for (const change of [{ files: [] }, { files: [...bundle.files, ...bundle.files] }, { databaseBackupId: 'other' }, { buckets: { ...buckets, rows: [] } }]) {
    assert.throws(() => storage.verifyBundle({ ...bundle, ...change }, ID, 'archive-hash'));
  }
  for (const change of [{ base64: 'AAAA' }, { sha256: 'wrong' }, { objectId: 'wrong' }, { etag: 'wrong' }]) {
    assert.throws(() => storage.verifyBundle({ ...bundle, files: [{ ...bundle.files[0], ...change }] }, ID, 'archive-hash'));
  }
});

async function execute(failure) {
  const calls = { queries: [], writes: [], requests: 0, ended: false, keys: 0, logs: [] };
  const dbKey = crypto.randomBytes(32), archive = Buffer.from('PGDMP-fixture'), executable = Buffer.from('native-fixture');
  const database = { format: 'kurdlove-logical-backup-v1', projectRef: REF, backupId: ID,
    capturedAt: '2026-10-10T00:24:37.822Z', counts: { storage_objects: 1 }, archiveBase64: archive.toString('base64'), archiveSha256: storage.hash(archive) };
  const encrypted = seal(Buffer.from(JSON.stringify(database)), dbKey);
  const receipt = { backupId: ID, projectRef: REF, archiveRoundTripVerified: true, counts: database.counts,
    envelopeSha256: storage.hash(encrypted), tools: { pg_restore: { sha256: storage.hash(executable) } } };
  const keys = new Map(), files = new Map();
  let clone = value => value, reads = 0;
  class Entry {
    constructor(service, id) { this.service = service; this.id = id; }
    getPassword() {
      if (this.service === 'kurdlove-supabase') return 'private-db-password';
      if (this.service === 'kurdlove-supabase-service-role') return 'header.' + Buffer.from(JSON.stringify({ ref: failure === 'credential-project' ? 'wrong' : REF, role: 'service_role' })).toString('base64url') + '.signature';
      if (this.id === ID) return dbKey.toString('base64');
      return keys.get(this.id);
    }
    setPassword(value) { calls.keys++; keys.set(this.id, failure === 'key-readback' ? crypto.randomBytes(32).toString('base64') : value); }
  }
  class Client {
    constructor(options) { assert.equal(options.ssl.rejectUnauthorized, true); }
    on() {}
    async connect() {}
    async query(sql) {
      calls.queries.push(sql);
      if (sql.includes('target')) return clone({ rows: [{ project_ref: failure === 'project-binding' ? 'wrong' : REF, environment: 'staging' }] });
      if (sql.includes('current_setting')) return { rows: [{ value: 'on' }] };
      if (sql.includes('as admins')) return clone({ rows: [{ admins: 1, jobs: failure === 'schedule' ? 1 : 0 }] });
      if (sql.includes('from storage.buckets')) {
        assert.ok(sql.includes(`pg_typeof("public") = 'boolean'::regtype then left("public"::text, 1)`));
        return clone({ rows: buckets.rows });
      }
      if (sql.includes('from storage.objects')) {
        reads++;
        return clone({ rows: failure === 'before-drift' || (failure === 'after-drift' && reads === 2) ? [{ ...row, version: 'changed' }] : objects.rows });
      }
      return { rows: [] };
    }
    async end() { calls.ended = true; }
  }
  const fakeFs = { mkdirSync() {}, readFileSync(file) {
    if (file.endsWith(`${ID}.json`)) return JSON.stringify(receipt);
    if (file.endsWith(`${ID}.kbackup`)) { const bytes = Buffer.from(encrypted); if (failure === 'database-tamper') bytes[40] ^= 1; return bytes; }
    if (file.endsWith('pg_restore.exe')) return failure === 'native-hash' ? Buffer.from('changed') : executable;
    if (files.has(file)) { const bytes = Buffer.from(files.get(file)); if (failure === 'disk-tamper') bytes[40] ^= 1; return bytes; }
    throw new Error('Unexpected file read');
  }, writeFileSync(file, bytes, options) {
    assert.equal(options.flag, 'wx'); assert.equal(files.has(file), false);
    if (failure === 'disk-write') throw new Error('Synthetic write failure');
    const copy = Buffer.from(bytes); files.set(file, copy); calls.writes.push({ file, bytes: copy });
  } };
  const imports = { 'node:fs': fakeFs, 'node:path': path, 'node:crypto': crypto, 'node:assert/strict': assert,
    '@napi-rs/keyring': { Entry }, pg: { Client }, './lib/encrypted-backup.cjs': { seal, open },
    './lib/storage-backup.cjs': { ...storage, async downloadObject(...args) { calls.requests++;
      return storage.downloadObject(...args, async url => response(url, failure === 'download' ? { status: 404 } : {})); } },
    './supabase-stage-chat-package.cjs': require('./supabase-stage-chat-package.cjs'),
    'node:child_process': { spawnSync(file, args, options) {
      if (file === 'git') return { status: failure === 'git-ignore' ? 1 : 0 };
      assert.equal(options.env.PGHOST, undefined); assert.deepEqual(Array.from(args), ['--file=-']);
      return { status: 0, stdout: Buffer.from(copy('buckets', buckets) + copy('objects', objects)), stderr: Buffer.alloc(0),
        error: failure === 'offline-read' ? new Error('Synthetic failure') : undefined };
    } } };
  const module = { exports: {} };
  const context = vm.createContext({ module, Buffer, __dirname, process: { env: { PGHOST: 'unwanted-host', NODE_TLS_REJECT_UNAUTHORIZED: failure === 'tls-disabled' ? '0' : undefined } },
    console: { log(value) { calls.logs.push(value); } }, require(name) { assert.ok(Object.hasOwn(imports, name)); return imports[name]; } });
  const parse = vm.runInContext('JSON.parse', context); clone = value => parse(JSON.stringify(value));
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'supabase-staging-storage-backup.cjs'), 'utf8'), context);
  try { await module.exports.main(['--export', '--confirm-project', REF, '--database-backup-id', ID, '--pg-bin', '.']); }
  catch (error) { calls.error = error; }
  return calls;
}

test('Actual pipeline writes only ciphertext and redacted evidence, without DB export or remote mutation', async () => {
  const result = await execute();
  assert.equal(result.error, undefined);
  assert.equal(result.writes.length, 2); assert.equal(result.requests, 1); assert.equal(result.ended, true);
  assert.equal(result.writes[0].bytes.subarray(0, 8).toString(), 'KLBK0001');
  const report = JSON.parse(result.writes[1].bytes);
  assert.equal(report.objects, 1); assert.equal(report.fileBytes, body.length); assert.equal(report.recoveryAcceptance, false);
  assert.equal(report.crossServiceAtomicSnapshot, false);
  assert.equal(report.archivedMetadataMatched, true);
  assert.equal(result.writes[1].bytes.includes(Buffer.from('private-')), false);
  assert.ok(result.queries.every(query => /^(select|begin|set local|rollback)/i.test(query)));
});

for (const failure of ['tls-disabled', 'database-tamper', 'native-hash', 'offline-read', 'credential-project', 'project-binding', 'schedule',
  'before-drift', 'download', 'after-drift', 'key-readback', 'git-ignore', 'disk-write', 'disk-tamper']) {
  test(`Actual pipeline fails closed for ${failure}`, async () => {
    const result = await execute(failure);
    assert.ok(result.error); assert.equal(result.logs.length, 0);
    assert.equal(result.writes.some(write => write.file.endsWith('.json')), false);
    for (const written of result.writes) assert.equal(written.bytes.subarray(0, 8).toString(), 'KLBK0001');
    if (['tls-disabled', 'database-tamper', 'native-hash', 'offline-read', 'credential-project', 'project-binding', 'schedule', 'before-drift'].includes(failure)) assert.equal(result.requests, 0);
  });
}
