const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { DISTRO, IMAGE, REQUIRED, verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');
const { seal, open } = require('./lib/encrypted-backup.cjs');
const { hash, parseStorageCopy } = require('./lib/storage-backup.cjs');
const { PROJECT, fail, requireValue, text, compareData, compareInventory, validatePair,
  compareArchivedStorage, inventorySql } = require('./lib/c05-recovery-archive.cjs');

const ROOT = path.resolve(__dirname, '..');
const LIMIT = 80 * 1024 * 1024;
const sourceRole = 'c05_source_owner';
const readerRole = 'c05_fixture_reader';

function native(args, input) {
  const env = Object.fromEntries(['SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA']
    .filter(name => process.env[name]).map(name => [name, process.env[name]]));
  const executable = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wsl.exe');
  const result = spawnSync(executable, ['--distribution', DISTRO, '--exec', ...args], {
    cwd: ROOT, input, env, windowsHide: true, timeout: 180000, maxBuffer: LIMIT,
  });
  // PostgreSQL diagnostics can contain SQL/data. Only fixed error codes leave this boundary.
  result.stderr?.fill(0);
  if (result.error || result.status !== 0) { result.stdout?.fill(0); fail('ISOLATED_COMMAND_FAILED'); }
  return result.stdout;
}

function verifyIsolation(state, id, name) {
  const host = state?.HostConfig;
  requireValue(state?.Name === `/${name}` && state.Config?.Labels?.['kurdlove.c05.restore'] === id
    && state.Config.User === 'postgres' && state.Config.Image === IMAGE && host?.NetworkMode === 'none'
    && host.Privileged === false && host.ReadonlyRootfs === true && host.CapDrop?.length === 1
    && host.CapDrop[0] === 'ALL' && host.SecurityOpt?.includes('no-new-privileges=true')
    && host.RestartPolicy?.Name === 'no' && host.LogConfig?.Type === 'none'
    && host.Memory === 1073741824 && host.MemorySwap === host.Memory && host.PidsLimit === 256
    && host.NanoCpus === 2000000000 && host.CgroupnsMode === 'private'
    && !host.Binds?.length && !Object.keys(host.PortBindings || {}).length
    && Object.keys(host.Tmpfs || {}).length === 1 && host.Tmpfs['/tmp'] === 'rw,nosuid,nodev,mode=1777,size=536870912'
    && Array.isArray(state.Mounts) && state.Mounts.every(mount => mount.Type === 'tmpfs'), 'CONTAINER_ISOLATION_NOT_VERIFIED');
}

function verifyRuntime() {
  const [image] = JSON.parse(text(native(['docker', 'image', 'inspect', IMAGE])));
  requireValue(image?.RepoDigests?.includes(IMAGE) && image.Architecture === 'amd64' && image.Os === 'linux'
    && !Object.keys(image.Config.Volumes || {}).length, 'PINNED_IMAGE_NOT_VERIFIED');
  verifyHostMounts(JSON.parse(text(native(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS']))));
  assert.equal(text(native(['cat', '/etc/wsl.conf'])).trim().replace(/\r/g, ''),
    '[automount]\nenabled=false\nmountFsTab=false\n\n[interop]\nenabled=false\nappendWindowsPath=false');
  const daemon = JSON.parse(text(native(['cat', '/etc/docker/daemon.json'])));
  assert.deepEqual(daemon.hosts, ['unix:///run/docker.sock']);
  for (const key of ['iptables', 'ip6tables', 'ip-forward', 'ip-masq']) assert.equal(daemon[key], false);
  assert.equal(daemon.bridge, 'none'); assert.equal(daemon['log-driver'], 'none');
}

function withContainer(work) {
  const id = crypto.randomUUID(), name = `c05-restore-${id}`;
  let containerId;
  try {
    containerId = text(native(['docker', 'create', '--name', name, '--label', `kurdlove.c05.restore=${id}`,
      '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges=true',
      '--user', 'postgres', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912',
      '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '256', '--cpus', '2', '--cgroupns', 'private',
      '--shm-size', '128m', '--restart', 'no', '--log-driver', 'none', '--no-healthcheck',
      '--entrypoint', '/bin/sleep', IMAGE, 'infinity'])).trim();
    requireValue(/^[a-f0-9]{64}$/.test(containerId), 'CONTAINER_ID_INVALID');
    verifyIsolation(JSON.parse(text(native(['docker', 'inspect', containerId])))[0], id, name);
    native(['docker', 'start', containerId]).fill(0);
    const exec = (args, input) => native(['docker', 'exec', '-i', containerId, ...args], input);
    const probe = `set -euo pipefail
test "$(id -u)" -ne 0
test ! -e /var/run/docker.sock
test ! -e /mnt/c
test "$(stat -f -c %T /tmp)" = tmpfs
grep -Eq '^CapEff:[[:space:]]+0+$' /proc/self/status
grep -Eq '^NoNewPrivs:[[:space:]]+1$' /proc/self/status
grep -Eq '^Seccomp:[[:space:]]+2$' /proc/self/status
test "$(awk 'NR>1 {n++} END {print n+0}' /proc/net/route)" = 0
test "$(awk '$NF != "lo" {n++} END {print n+0}' /proc/net/ipv6_route)" = 0
if timeout 3 bash -c 'exec 3<>/dev/tcp/1.1.1.1/443' >/dev/null 2>&1; then exit 1; fi
`;
    exec(['/bin/bash', '-s'], Buffer.from(probe)).fill(0);
    return work({ exec, id });
  } finally {
    if (containerId && /^[a-f0-9]{64}$/.test(containerId)) {
      const [state] = JSON.parse(text(native(['docker', 'inspect', containerId])));
      requireValue(state?.Name === `/${name}` && state.Config?.Labels?.['kurdlove.c05.restore'] === id,
        'CONTAINER_CLEANUP_IDENTITY_MISMATCH');
      if (state.State.Running) native(['docker', 'stop', '--time', '5', containerId]).fill(0);
      native(['docker', 'rm', containerId]).fill(0);
    }
  }
}

function initialize(runtime) {
  const bootstrap = `c05_boot_${runtime.id.replaceAll('-', '')}`;
  runtime.exec(['initdb', '-D', '/tmp/c05-db', `--username=${bootstrap}`, '--auth=trust', '--no-sync']).fill(0);
  runtime.exec(['pg_ctl', '-D', '/tmp/c05-db', '-l', '/tmp/c05-db.log', '-o',
    "-c listen_addresses='' -c unix_socket_directories=/tmp -c shared_preload_libraries=pg_stat_statements,pg_cron -c cron.database_name=postgres -c cron.launch_active_jobs=off -c max_connections=20", '-w', 'start']).fill(0);
  const connection = ['-h', '/tmp', '-U', bootstrap, '-d', 'postgres'];
  const sql = statement => runtime.exec(['psql', '-X', ...connection, '-Atq', '-v', 'ON_ERROR_STOP=1'], Buffer.from(statement));
  const json = statement => { const bytes = sql(statement); try { return JSON.parse(text(bytes)); } finally { bytes.fill(0); } };
  const protection = json(`select json_build_object('listen',current_setting('listen_addresses'),
    'cron',current_setting('cron.launch_active_jobs'),'preload',current_setting('shared_preload_libraries'))`);
  requireValue(protection.listen === '' && protection.cron === 'off' && !protection.preload.includes('pg_net'), 'RESTORED_WORKERS_NOT_CONTAINED');
  return { ...runtime, bootstrap, connection, sql, json };
}

function writeTmp(runtime, name, bytes) {
  requireValue(/^c05-[a-z0-9-]+\.(?:dump|sql|bin)$/.test(name), 'TEMPORARY_FILE_NAME_INVALID');
  runtime.exec(['install', '-m', '600', '/dev/null', `/tmp/${name}`]).fill(0);
  runtime.exec(['dd', `of=/tmp/${name}`, 'status=none'], bytes).fill(0);
}

function sourceFixture(source) {
  const bodies = [Buffer.from([0, 1, 2, 10, 255, 128]), Buffer.from('synthetic second file\n')];
  const literal = value => "'" + value.replaceAll("'", "''") + "'";
  const rows = bodies.map((body, index) => `('${index + 1}','fixture','user-${index + 1}/sample.bin','user-${index + 1}',` +
    `${literal(JSON.stringify({ size: body.length, mimetype: 'application/octet-stream', eTag: crypto.createHash('md5').update(body).digest('hex') }))})`).join(',');
  source.sql(`CREATE ROLE ${sourceRole} NOLOGIN; CREATE ROLE ${readerRole} NOLOGIN;
    CREATE SCHEMA c05_fixture AUTHORIZATION ${sourceRole}; CREATE SCHEMA storage AUTHORIZATION ${sourceRole};
    SET ROLE ${sourceRole};
    CREATE TABLE c05_fixture.parent (id serial PRIMARY KEY);
    CREATE TABLE c05_fixture.attachment (id integer PRIMARY KEY,parent_id integer REFERENCES c05_fixture.parent(id),
      label text NOT NULL CHECK(length(label)>0),bytes bytea NOT NULL);
    INSERT INTO c05_fixture.parent DEFAULT VALUES; INSERT INTO c05_fixture.parent DEFAULT VALUES;
    INSERT INTO c05_fixture.attachment VALUES (1,1,'visible fixture',decode('000a09ff','hex')),
      (2,2,'hidden fixture',decode('fffe0001','hex'));
    ALTER TABLE c05_fixture.attachment ENABLE ROW LEVEL SECURITY;
    ALTER TABLE c05_fixture.attachment FORCE ROW LEVEL SECURITY;
    CREATE POLICY fixture_visibility ON c05_fixture.attachment FOR SELECT TO ${readerRole} USING (parent_id=1);
    GRANT USAGE ON SCHEMA c05_fixture TO ${readerRole}; GRANT SELECT ON c05_fixture.attachment TO ${readerRole};
    CREATE TABLE storage.buckets (id text PRIMARY KEY,name text NOT NULL,public boolean NOT NULL);
    CREATE TABLE storage.objects (id text PRIMARY KEY,bucket_id text REFERENCES storage.buckets(id),name text NOT NULL,
      owner text NOT NULL,metadata jsonb NOT NULL);
    INSERT INTO storage.buckets VALUES ('fixture','fixture',false);
    INSERT INTO storage.objects VALUES ${rows};
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_files ON storage.objects FOR SELECT TO ${readerRole} USING(owner='user-1');
    GRANT USAGE ON SCHEMA storage TO ${readerRole}; GRANT SELECT ON storage.objects TO ${readerRole}; RESET ROLE;`).fill(0);
  const archive = source.exec(['pg_dump', ...source.connection, '--format=custom']);
  const roles = source.exec(['pg_dumpall', '-h', '/tmp', '-U', source.bootstrap, '--roles-only', '--no-role-passwords']);
  const data = source.exec(['pg_dump', ...source.connection, '--data-only']);
  try {
    const database = { format: 'kurdlove-logical-backup-v1', projectRef: PROJECT,
      backupId: `${PROJECT}-${crypto.randomUUID()}`, capturedAt: new Date().toISOString(),
      serverVersion: source.json("select to_json(current_setting('server_version_num')::int)"),
      inventory: source.json(inventorySql), extensions: source.json('select json_agg(row_to_json(t)) from (select extname,extversion from pg_extension order by extname)t'),
      counts: { admins: 0, jobs: 0, storage_objects: bodies.length }, archiveBase64: archive.toString('base64'),
      archiveSha256: hash(archive), rolesWithoutPasswords: text(roles) };
    const storage = { format: 'kurdlove-storage-backup-v1', projectRef: PROJECT,
      storageBackupId: `${PROJECT}-storage-${crypto.randomUUID()}`, databaseBackupId: database.backupId,
      databaseArchiveSha256: database.archiveSha256, databaseCapturedAt: database.capturedAt,
      objects: parseStorageCopy(text(data), 'objects'), buckets: parseStorageCopy(text(data), 'buckets'),
      files: bodies.map((body, index) => ({ objectId: String(index + 1), base64: body.toString('base64'), sha256: hash(body),
        etag: crypto.createHash('md5').update(body).digest('hex'), contentType: 'application/octet-stream' })) };
    return { database, storage };
  } finally { archive.fill(0); roles.fill(0); data.fill(0); bodies.forEach(body => body.fill(0)); }
}

function encryptedRoundTrip(bundle) {
  const key = crypto.randomBytes(32), plaintext = Buffer.from(JSON.stringify(bundle));
  let recovered;
  try {
    const envelope = seal(plaintext, key);
    recovered = open(envelope, key);
    requireValue(hash(plaintext) === hash(recovered), 'ENCRYPTED_ROUND_TRIP_MISMATCH');
    return JSON.parse(text(recovered));
  } finally { key.fill(0); plaintext.fill(0); recovered?.fill(0); }
}

function restoreSynthetic(target, database, storage) {
  const validated = validatePair(database, storage);
  let sourceData, restoredData;
  try {
    requireValue(!database.rolesWithoutPasswords.includes(target.bootstrap), 'BOOTSTRAP_ROLE_COLLISION');
    for (const extension of database.extensions) requireValue(REQUIRED[extension.extname] === extension.extversion, 'EXTENSION_VERSION_UNSUPPORTED');
    writeTmp(target, 'c05-archive.dump', validated.archive);
    const roleBytes = Buffer.from(database.rolesWithoutPasswords);
    try { target.exec(['psql', '-X', ...target.connection, '-q', '-v', 'ON_ERROR_STOP=1'], roleBytes).fill(0); }
    finally { roleBytes.fill(0); }
    sourceData = target.exec(['pg_restore', '--data-only', '--file=-', '/tmp/c05-archive.dump']);
    compareArchivedStorage(sourceData, storage);
    target.exec(['pg_restore', ...target.connection, '--exit-on-error', '--single-transaction', '/tmp/c05-archive.dump']).fill(0);
    restoredData = target.exec(['pg_dump', ...target.connection, '--data-only']);
    const contents = compareData(sourceData, restoredData);
    const relations = compareInventory(database.inventory, target.json(inventorySql));
    const extensions = target.json('select json_agg(row_to_json(t)) from (select extname,extversion from pg_extension order by extname)t');
    requireValue(JSON.stringify(extensions) === JSON.stringify(database.extensions), 'RESTORED_EXTENSIONS_MISMATCH');
    const verifyFile = (index, file) => {
      const read = target.exec(['cat', `/tmp/c05-media-${index}.bin`]);
      try { requireValue(hash(read) === file.sha256, 'RESTORED_FILE_MISMATCH'); } finally { read.fill(0); }
    };
    for (const [index, file] of storage.files.entries()) {
      const bytes = Buffer.from(file.base64, 'base64');
      try { writeTmp(target, `c05-media-${index}.bin`, bytes); } finally { bytes.fill(0); }
      verifyFile(index, file);
    }
    target.sql(`SET ROLE ${readerRole};
      DO $$ BEGIN
        IF (SELECT count(*) FROM c05_fixture.attachment)<>1 OR
          (SELECT id FROM c05_fixture.attachment)<>1 OR
          (SELECT count(*) FROM storage.objects)<>1 OR
          (SELECT id FROM storage.objects)<>'1' THEN RAISE EXCEPTION 'Visibility fixture failed'; END IF;
        BEGIN INSERT INTO c05_fixture.attachment VALUES(3,1,'denied','\\x00');
          RAISE EXCEPTION 'Unexpected write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        BEGIN DELETE FROM storage.objects;
          RAISE EXCEPTION 'Unexpected delete'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      END $$; RESET ROLE;
      DO $$ BEGIN
        BEGIN INSERT INTO c05_fixture.attachment VALUES(3,99,'bad parent','\\x00');
          RAISE EXCEPTION 'Missing FK'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
        BEGIN INSERT INTO c05_fixture.attachment VALUES(3,1,'','\\x00');
          RAISE EXCEPTION 'Missing check'; EXCEPTION WHEN check_violation THEN NULL; END;
      END $$;`).fill(0);
    // Mutation controls use only this disposable synthetic destination.
    writeTmp(target, 'c05-media-0.bin', Buffer.from('changed fixture'));
    assert.throws(() => verifyFile(0, storage.files[0]), { code: 'RESTORED_FILE_MISMATCH' });
    target.sql("UPDATE c05_fixture.attachment SET label='changed fixture' WHERE id=2").fill(0);
    const changed = target.exec(['pg_dump', ...target.connection, '--data-only']);
    try { assert.throws(() => compareData(sourceData, changed), { code: 'RESTORED_DATA_MISMATCH' }); }
    finally { changed.fill(0); }
    target.sql('ALTER TABLE c05_fixture.attachment DISABLE ROW LEVEL SECURITY').fill(0);
    assert.throws(() => compareInventory(database.inventory, target.json(inventorySql)), { code: 'RESTORED_OWNERSHIP_OR_RLS_MISMATCH' });
    return { ...contents, relations, files: validated.totals.objects, fileBytes: validated.totals.bytes,
      roleExportRestoredInSeparateCluster: true, bootstrapRoleCollisionAvoided: true,
      copyDataAndSequenceValuesMatched: true, relationOwnersAndRlsMatched: true, archivedStorageMetadataMatched: true,
      fileHashesMatchedBeforeMutation: true, fixtureVisibilityAndWriteDenialPassed: true,
      fixtureForeignKeyAndCheckEnforced: true, dataCorruptionRejected: true, fileCorruptionRejected: true,
      disabledRlsRejected: true };
  } finally { validated.archive.fill(0); sourceData?.fill(0); restoredData?.fill(0); }
}

function main(args) {
  assert.deepEqual(args, ['--synthetic'], 'Only an explicit synthetic rehearsal is available; no private backup input');
  const started = Date.now();
  verifyRuntime();
  const source = withContainer(runtime => sourceFixture(initialize(runtime)));
  const database = encryptedRoundTrip(source.database), storage = encryptedRoundTrip(source.storage);
  const result = withContainer(runtime => restoreSynthetic(initialize(runtime), database, storage));
  const report = { taskIds: ['C05', 'H08'], status: 'SYNTHETIC_PAIRED_BACKUP_RESTORE_PASSED',
    startedAt: new Date(started).toISOString(), completedAt: new Date().toISOString(), syntheticDurationMs: Date.now() - started,
    distribution: DISTRO, image: IMAGE, result, network: 'none', hostMounts: false, temporaryData: 'container tmpfs',
    containersRemoved: true, scheduledWorkersEnabled: false, encryptedFormatRoundTrips: 2,
    privateBackupOpened: false, privateKeyRead: false, realSourceDataRestored: false, providerCalls: false,
    newKurdLoveAccountsCreated: false, offDeviceCopyAccepted: false, recoveryObjectivesAccepted: false,
    recoveryAcceptance: false, sourceHashes: Object.fromEntries([__filename, path.join(__dirname, 'lib/c05-recovery-archive.cjs')]
      .map(file => [path.basename(file), hash(fs.readFileSync(file))])) };
  const destination = path.join(ROOT, 'docs/verification/c05-recovery-runtime-2026-10-10', `paired-restore-${crypto.randomUUID()}.json`);
  fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ...report, evidence: path.relative(ROOT, destination).replaceAll('\\', '/') }));
  return report;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(JSON.stringify({ status: 'NOT_ACCEPTED', code: error.code || error.name,
    privateBackupOpened: false, recoveryAcceptance: false })); process.exitCode = 1; }
}
module.exports = { main, verifyIsolation };
