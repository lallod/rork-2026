const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { PROJECT, dataManifest, compareData, compareInventory, validatePair, compareArchivedStorage } = require('./lib/c05-recovery-archive.cjs');
const { hash } = require('./lib/storage-backup.cjs');
const { main, verifyIsolation } = require('./c05-isolated-restore-check.cjs');
const { IMAGE } = require('./c05-isolated-runtime-check.cjs');
const now = Date.parse('2026-10-10T01:00:00Z');
const inventory = [{ schema: 'fixture', name: 'records', kind: 'r', owner: 'source_owner', rls: true, force_rls: true }];
const copy = (name, rows, columns = 'id, text') => `COPY ${name} (${columns}) FROM stdin;\n${rows.length ? rows.join('\n') + '\n' : ''}\\.\n`;
const dump = rows => Buffer.from("-- data\n\\restrict ABC123\nSET statement_timeout = 0;\nSELECT pg_catalog.set_config('search_path', '', false);\n"
  + copy('fixture.records', rows) + "SELECT pg_catalog.setval('fixture.ids', 7, true);\n\\unrestrict ABC123\n");

function pair() {
  const body = Buffer.from('synthetic\x00\xff'), archive = Buffer.from('PGDMP-synthetic');
  const etag = crypto.createHash('md5').update(body).digest('hex');
  const database = { format: 'kurdlove-logical-backup-v1', projectRef: PROJECT,
    backupId: `${PROJECT}-00000000-0000-4000-8000-000000000001`, serverVersion: 170006,
    capturedAt: '2026-10-10T00:00:00Z', counts: { jobs: 0, storage_objects: 1 }, inventory: structuredClone(inventory),
    extensions: [{ extname: 'plpgsql', extversion: '1.0' }], rolesWithoutPasswords: 'CREATE ROLE source_owner;',
    archiveBase64: archive.toString('base64'), archiveSha256: hash(archive) };
  const row = { id: '1', bucket_id: 'fixture', name: 'synthetic/file.bin', owner: 'synthetic',
    metadata: JSON.stringify({ size: body.length, mimetype: 'application/octet-stream', eTag: etag }) };
  const storage = { format: 'kurdlove-storage-backup-v1', projectRef: PROJECT,
    storageBackupId: `${PROJECT}-storage-00000000-0000-4000-8000-000000000002`, databaseBackupId: database.backupId,
    databaseArchiveSha256: database.archiveSha256, databaseCapturedAt: database.capturedAt,
    objects: { columns: Object.keys(row), rows: [row] }, buckets: { columns: ['id'], rows: [{ id: 'fixture' }] },
    files: [{ objectId: '1', base64: body.toString('base64'), sha256: hash(body), etag, contentType: 'application/octet-stream' }] };
  return { database, storage };
}

test('COPY verification ignores row order but preserves duplicate rows and escaped contents', () => {
  const rows = ['1\t\\N', '2\tline\\ntext', '3\t\\\\.', '2\tline\\ntext'];
  assert.deepEqual(compareData(dump(rows), dump([...rows].reverse())), { tables: 1, rows: 4, sequences: 1 });
  assert.throws(() => compareData(dump(rows), dump(rows.slice(0, -1))), { code: 'RESTORED_DATA_MISMATCH' });
});

test('quoted identifiers, empty COPY tables and CRLF dumps are supported', () => {
  const sql = copy('"quoted schema"."table""name"', [], '"quoted column", value');
  const manifest = dataManifest(Buffer.from(sql));
  assert.equal(manifest.sections[0].key, JSON.stringify(['quoted schema', 'table"name']));
  assert.deepEqual(compareData(Buffer.from(sql), Buffer.from(sql.replaceAll('\n', '\r\n'))), { tables: 1, rows: 0, sequences: 0 });
});

test('changed bytes, columns, table name and sequence state all fail comparison', () => {
  const source = dump(['1\tvalue']);
  for (const changed of ['value', '(id, text)', 'fixture.records', ', 7, true)'].map((part, i) =>
    Buffer.from(source.toString().replace(part, ['changed', '(id, other)', 'fixture.other', ', 8, true)'][i])))) {
    assert.throws(() => compareData(source, changed), { code: 'RESTORED_DATA_MISMATCH' });
  }
});

test('missing or duplicate COPY, invalid UTF-8, unsupported sections and truncated data fail closed', () => {
  for (const input of [Buffer.from(''), Buffer.from(copy('fixture.records', []) + copy('fixture.records', [])),
    Buffer.from(copy('fixture.records', []).replace('\\.\n', '')), Buffer.from('SELECT pg_catalog.lo_create(1);\n'),
    Buffer.from('CREATE TABLE unsafe();\n'), Buffer.from('COPY fixture.records (id); DROP TABLE x; (x) FROM stdin;\n\\.\n'),
    Buffer.from([255])]) assert.throws(() => compareData(input, input));
});

test('duplicate sequence state is rejected instead of hiding extra operations', () => {
  const line = "SELECT pg_catalog.setval('fixture.ids', 7, true);\n";
  assert.throws(() => dataManifest(Buffer.concat([dump([]), Buffer.from(line)])), { code: 'DATA_DUPLICATE_SEQUENCE' });
});

test('COPY rows require exact field counts and columns cannot be duplicated', () => {
  for (const sql of [copy('fixture.records', ['only-one-field']), copy('fixture.records', ['1\t2\t3']),
    copy('fixture.records', [], 'id, id'), copy('fixture.records', [], 'id, "id"')]) {
    assert.throws(() => dataManifest(Buffer.from(sql)));
  }
  assert.doesNotThrow(() => dataManifest(Buffer.from(copy('fixture.records', ['a\tb'], '"a, b", "c""d"'))));
});

test('relation order is irrelevant while owner, RLS, forced RLS and relation kind are exact', () => {
  const second = { ...inventory[0], name: 'second' };
  assert.equal(compareInventory([...inventory, second], [second, ...inventory]), 2);
  for (const patch of [{ owner: 'other' }, { rls: false }, { force_rls: false }, { kind: 'S' }, { name: 'other' }]) {
    assert.throws(() => compareInventory(inventory, [{ ...inventory[0], ...patch }]), { code: 'RESTORED_OWNERSHIP_OR_RLS_MISMATCH' });
  }
});

test('duplicate, malformed, missing and control-character inventory entries are rejected', () => {
  for (const input of [[], [...inventory, ...inventory], [{ ...inventory[0], owner: '' }], [{ ...inventory[0], name: 'a\nb' }],
    [{ ...inventory[0], rls: 'true' }], [{ ...inventory[0], kind: 'v' }]]) assert.throws(() => compareInventory(inventory, input));
});

test('database and Storage pair is bound to staging, the capture and the archive', () => {
  const { database, storage } = pair();
  const result = validatePair(database, storage, now);
  assert.equal(result.archive.toString(), 'PGDMP-synthetic');
  assert.equal(result.captureAgeMs, 3600000); assert.equal(result.totals.objects, 1); result.archive.fill(0);
});

for (const [label, mutate] of Object.entries({
  'database project': p => { p.database.projectRef = 'production'; },
  'database id': p => { p.database.backupId = '../escape'; },
  'storage project': p => { p.storage.projectRef = 'production'; },
  'storage id': p => { p.storage.storageBackupId = '../escape'; },
  'archive binding': p => { p.storage.databaseArchiveSha256 = 'wrong'; },
  'database binding': p => { p.storage.databaseBackupId = 'other'; },
  'capture binding': p => { p.storage.databaseCapturedAt = 'other'; },
  'future capture': p => { p.database.capturedAt = '2027-01-01T00:00:00Z'; },
  'server version': p => { p.database.serverVersion = 160000; },
  'active schedule': p => { p.database.counts.jobs = 1; },
  'missing object': p => { p.storage.files = []; },
  'object count': p => { p.database.counts.storage_objects = 2; },
  'archive damage': p => { p.database.archiveBase64 = Buffer.from('PGDMP-changed').toString('base64'); },
  'noncanonical archive': p => { p.database.archiveBase64 += '\n'; },
  'role password': p => { p.database.rolesWithoutPasswords += "\nALTER ROLE someone PASSWORD 'private';"; },
  'duplicate extension': p => { p.database.extensions.push(...p.database.extensions); },
  'file damage': p => { p.storage.files[0].base64 = 'AAAA'; },
  'duplicate bucket': p => { p.storage.buckets.rows.push(...p.storage.buckets.rows); },
  'duplicate object': p => { p.storage.objects.rows.push(...p.storage.objects.rows); },
})) test(`pair rejects ${label} without exposing payloads in the message`, () => {
  const p = pair(); mutate(p);
  assert.throws(() => validatePair(p.database, p.storage, now), error => {
    assert.match(error.message, /^[A-Z0-9_]+$/); return true;
  });
});

test('Storage metadata must also match the actual database COPY payload', () => {
  const { storage } = pair();
  const sql = Buffer.from(copy('storage.buckets', ['fixture'], 'id')
    + copy('storage.objects', [storage.objects.columns.map(column => storage.objects.rows[0][column]).join('\t')], storage.objects.columns.join(', ')));
  assert.doesNotThrow(() => compareArchivedStorage(sql, storage));
  storage.objects.rows[0].owner = 'another-owner';
  assert.throws(() => compareArchivedStorage(sql, storage), { code: 'ARCHIVED_STORAGE_METADATA_MISMATCH' });
});

function isolation() {
  return { Name: '/fixture', Config: { Labels: { 'kurdlove.c05.restore': 'id' }, User: 'postgres', Image: IMAGE },
    HostConfig: { NetworkMode: 'none', Privileged: false, ReadonlyRootfs: true, CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges=true'], RestartPolicy: { Name: 'no' }, LogConfig: { Type: 'none' },
      Memory: 1073741824, MemorySwap: 1073741824, PidsLimit: 256, NanoCpus: 2000000000, CgroupnsMode: 'private',
      Tmpfs: { '/tmp': 'rw,nosuid,nodev,mode=1777,size=536870912' } }, Mounts: [] };
}

test('container identity and isolation must be checked before any database work', () => {
  verifyIsolation(isolation(), 'id', 'fixture');
  for (const patch of [{ NetworkMode: 'host' }, { Privileged: true }, { ReadonlyRootfs: false }, { MemorySwap: 0 },
    { Binds: ['C:\\:/host'] }, { PortBindings: { '5432/tcp': [] } }, { CapDrop: [] }, { SecurityOpt: [] },
    { LogConfig: { Type: 'json-file' } }, { Tmpfs: {} }, { RestartPolicy: { Name: 'always' } }]) {
    const state = isolation(); Object.assign(state.HostConfig, patch);
    assert.throws(() => verifyIsolation(state, 'id', 'fixture'), { code: 'CONTAINER_ISOLATION_NOT_VERIFIED' });
  }
  assert.throws(() => verifyIsolation(isolation(), 'other', 'fixture'));
  assert.throws(() => verifyIsolation(isolation(), 'id', 'other'));
  const mounted = isolation(); mounted.Mounts = [{ Type: 'bind' }];
  assert.throws(() => verifyIsolation(mounted, 'id', 'fixture'));
});

test('the executable accepts only synthetic mode and never a real backup path or restore flag', () => {
  for (const args of [[], ['--restore'], ['--synthetic', '--restore'], ['--synthetic', '--backup', 'private.kbackup']]) {
    assert.throws(() => main(args), /Only an explicit synthetic rehearsal/);
  }
});
