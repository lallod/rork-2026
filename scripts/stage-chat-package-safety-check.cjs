const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
  STAGING_REF, STAGING_HOST, FILES, assertTarget, historyComparison, evaluate,
  rollbackReference, buildPackage, prepare, hash,
} = require('./supabase-stage-chat-package.cjs');
const { readMetadata } = require('./a06-stage-read-evidence.cjs');

function fixture() {
  const migrations = ['202609010001_baseline.sql', ...FILES].map((file) => ({
    file, version: file.split('_')[0], sql: `-- ${file}\r\nselect 1;\r\n`, sha256: hash(file),
  }));
  const snapshot = {
    identity: { readOnly: 'on', projectRef: STAGING_REF },
    history: [{ version: '202609010001', name: 'baseline', statements: [migrations[0].sql] }],
    clientRolesRestricted: true,
    functions: [{
      proname: 'send_beta_synthetic_profile_message',
      signature: 'send_beta_synthetic_profile_message(uuid,text,text,uuid,text,uuid,text,uuid,text,text,text,uuid)',
      owner: 'postgres', anon_execute: false, authenticated_execute: true,
      definition: 'CREATE OR REPLACE FUNCTION public.send_beta_synthetic_profile_message() RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;',
      grants: [
        { grantee: 'postgres', grantor: 'postgres', privilege: 'EXECUTE', grantable: false },
        { grantee: 'authenticated', grantor: 'postgres', privilege: 'EXECUTE', grantable: false },
      ],
    }, ...[
      ['require_real_active_profile', 'uuid,text'], ['is_visible_beta_synthetic_profile', 'uuid'],
      ['is_visible_beta_synthetic_activity', 'uuid,text[]'],
    ].map(([proname, args]) => ({ proname, signature: `${proname}(${args})` }))],
    indexes: [{ name: 'retry_idx', unique: true, ready: true, valid: true, predicate: null, keys: ['sender_id', 'client_message_id'] }],
    tables: ['beta_synthetic_profile_messages', 'beta_synthetic_profile_interactions',
      'beta_synthetic_profiles', 'beta_synthetic_activities', 'media_assets'].map((name) => ({
      name, rls_enabled: true, anon_select: false, anon_insert: false,
      authenticated_insert: false, authenticated_update: false, authenticated_delete: false,
    })),
    messageCounts: { total: 0, notDeleted: 0, tableBytes: 8192 }, policies: [], triggers: [],
  };
  return { migrations, snapshot };
}

const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: 'ca.pem' };
const failures = (snapshot, migrations) => evaluate(snapshot, historyComparison(migrations, snapshot.history))
  .filter((item) => !item.ok).map((item) => item.name);

test('only the exact existing staging target and verified TLS configuration are accepted', () => {
  assert.doesNotThrow(() => assertTarget(env));
  for (const changed of [
    {}, { ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' },
    { ...env, SUPABASE_TARGET_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa' },
    { ...env, SUPABASE_TARGET_DB_HOST: 'aws-1-eu-west-1.pooler.supabase.com' },
    { ...env, SUPABASE_TARGET_DB_CA_FILE: '' },
  ]) assert.throws(() => assertTarget(changed));
});

test('metadata fixture passes all bounded preflight checks', () => {
  const { migrations, snapshot } = fixture();
  assert.deepEqual(failures(snapshot, migrations), []);
  assert.equal(evaluate(snapshot, historyComparison(migrations, snapshot.history)).length, 20);
});

test('a new pending migration cannot silently enter the package', () => {
  const { migrations, snapshot } = fixture();
  migrations.push({ file: '202610010001_other.sql', version: '202610010001', sql: 'select 1;', sha256: hash('other') });
  assert.ok(failures(snapshot, migrations).includes('only_the_two_approved_candidates_are_pending'));
});

test('an already applied or unknown remote migration blocks preparation approval', () => {
  for (const version of ['202609250001', '203001010001']) {
    const { migrations, snapshot } = fixture();
    snapshot.history.push({ version, statements: [] });
    assert.notDeepEqual(failures(snapshot, migrations), []);
  }
});

test('history comparison distinguishes missing text, line endings and real differences', () => {
  const { migrations, snapshot } = fixture();
  snapshot.history[0].statements = [migrations[0].sql.replace(/\r\n/g, '\n')];
  assert.equal(historyComparison(migrations, snapshot.history).matchingRecordedSource.length, 1);
  snapshot.history[0].statements = ['select 2;'];
  assert.deepEqual(historyComparison(migrations, snapshot.history).differentRecordedSource, ['202609010001_baseline.sql']);
  snapshot.history[0].statements = null;
  assert.equal(historyComparison(migrations, snapshot.history).unavailableRecordedSource.length, 1);
});

test('unexpected project identity or writeable transaction is rejected', () => {
  for (const identity of [{ readOnly: 'off', projectRef: STAGING_REF }, { readOnly: 'on', projectRef: 'wrong' }]) {
    const { migrations, snapshot } = fixture();
    snapshot.identity = identity;
    assert.notDeepEqual(failures(snapshot, migrations), []);
  }
});

test('retry uniqueness must be ready, valid, unconditional and scoped to sender/attempt', () => {
  for (const patch of [{ unique: false }, { ready: false }, { valid: false },
    { predicate: 'deleted_at IS NULL' }, { keys: ['client_message_id'] }]) {
    const { migrations, snapshot } = fixture();
    Object.assign(snapshot.indexes[0], patch);
    assert.ok(failures(snapshot, migrations).includes('retry_unique_index_ready'));
  }
});

test('missing dependencies, changed signatures, anonymous execute and role bypass fail explicitly', () => {
  const mutations = [
    (s) => { s.functions = s.functions.filter((f) => f.proname !== 'require_real_active_profile'); },
    (s) => { s.functions[0].signature = 'send_beta_synthetic_profile_message(uuid)'; },
    (s) => { s.functions[0].anon_execute = true; },
    (s) => { s.functions[0].authenticated_execute = false; },
    (s) => { s.functions[1].signature = 'require_real_active_profile(text,text)'; },
    (s) => { s.functions.push({ ...s.functions[1] }); },
    (s) => { s.clientRolesRestricted = false; },
  ];
  for (const mutate of mutations) {
    const { migrations, snapshot } = fixture();
    mutate(snapshot);
    assert.notDeepEqual(failures(snapshot, migrations), []);
  }
});

test('RLS or direct-write regressions are not hidden behind RPC checks', () => {
  for (const key of ['rls_enabled', 'anon_select', 'anon_insert', 'authenticated_insert', 'authenticated_update', 'authenticated_delete']) {
    const { migrations, snapshot } = fixture();
    snapshot.tables[0][key] = key !== 'rls_enabled';
    assert.notDeepEqual(failures(snapshot, migrations), []);
  }
});

test('column-level grants are included, not just whole-table grants', () => {
  const sql = fs.readFileSync(path.join(__dirname, 'sql', 'a06-chat-package-preflight.sql'), 'utf8');
  for (const [role, privilege] of [['anon', 'SELECT'], ['anon', 'INSERT'],
    ['authenticated', 'INSERT'], ['authenticated', 'UPDATE']]) {
    assert.ok(sql.includes(`has_any_column_privilege('${role}', c.oid, '${privilege}')`));
  }
});

test('pre-existing new objects block a destructive rollback reference', () => {
  const { snapshot } = fixture();
  snapshot.functions.push({ proname: 'send_beta_synthetic_profile_message_v2' });
  assert.equal(rollbackReference(snapshot), null);
  snapshot.functions.pop();
  snapshot.indexes.push({ name: 'beta_synthetic_profile_messages_history_idx' });
  assert.equal(rollbackReference(snapshot), null);
});

test('rollback reference preserves old definition/owner/ACL and never deletes message rows', () => {
  const { snapshot } = fixture();
  const sql = rollbackReference(snapshot);
  assert.ok(sql.includes(snapshot.functions[0].definition));
  assert.match(sql, /owner to "postgres"/);
  assert.match(sql, /revoke all .* from public, anon, authenticated/);
  assert.match(sql, /grant execute .* to "authenticated"/);
  assert.match(sql, /where version in \('202609250001', '202609250002'\)/);
  assert.doesNotMatch(sql, /cascade|delete from public|truncate|drop table/i);
});

test('rollback metadata uses quoted role identifiers and refuses unexpected grants', () => {
  const { snapshot } = fixture();
  snapshot.functions[0].owner = 'a"b';
  assert.match(rollbackReference(snapshot), /owner to "a""b"/);
  snapshot.functions[0].grants.push({ grantee: 'test', privilege: 'UPDATE' });
  assert.throws(() => rollbackReference(snapshot), /Unexpected function privilege/);
});

test('package contains exact candidate hashes and a private before-state, not historical SQL in the public manifest', () => {
  const { snapshot, migrations } = fixture();
  const output = buildPackage(snapshot, migrations, '2026-09-28T00:00:00.000Z');
  assert.deepEqual(output.manifest.candidates.map((entry) => entry.file), FILES);
  assert.equal(output.manifest.candidates[0].sha256, migrations[1].sha256);
  assert.equal(output.manifest.priorStateSha256, hash(JSON.stringify(output.priorState)));
  assert.equal(output.priorState.history[0].statements, undefined);
  assert.equal(output.priorState.functions[0].definition, snapshot.functions[0].definition);
  assert.equal(JSON.stringify(output.manifest).includes('CREATE OR REPLACE FUNCTION'), false);
  assert.equal(output.manifest.mode, 'read-only preparation');
});

test('missing candidate aborts package generation', () => {
  const { snapshot, migrations } = fixture();
  assert.throws(() => buildPackage(snapshot, migrations.slice(0, -1)), /Missing candidate/);
});

test('read-only transaction ends before writing any local report and never commits', async () => {
  const { snapshot, migrations } = fixture();
  const calls = [];
  const sql = 'select 1 as snapshot';
  const client = { async query(query) {
    calls.push(query);
    return query.text ? { rows: [{ snapshot }] } : {};
  } };
  await prepare(client, migrations, sql, () => { calls.push('write-report'); });
  assert.deepEqual(calls, [
    'begin isolation level repeatable read read only',
    { text: sql, queryMode: 'extended' }, 'rollback', 'write-report',
  ]);
});

test('read failure rolls back and produces no misleading package', async () => {
  const { migrations } = fixture();
  const calls = [];
  let written = false;
  const client = { async query(query) {
    calls.push(query);
    if (query.text) throw new Error('query failed');
  } };
  await assert.rejects(prepare(client, migrations, 'select 1', () => { written = true; }), /query failed/);
  assert.equal(calls.at(-1), 'rollback');
  assert.equal(written, false);
});

test('production credentials and write commands are absent from the preparation entry point', () => {
  const source = fs.readFileSync(path.join(__dirname, 'supabase-stage-chat-package.cjs'), 'utf8');
  assert.match(source, /process\.argv\.length !== 2/);
  assert.match(source, /queryMode: 'extended'/);
  assert.doesNotMatch(source, /client\.query\(['"]commit/);
  assert.doesNotMatch(source, /rejectUnauthorized:\s*false/);
  assert.doesNotMatch(source, /loadLocalTargetContext/);
  assert.match(source, /application_name: 'kurdlove-a06-chat-package-read-only'/);
});

function metadataClient({ cronAvailable = true, readOnly = 'on', fail = false } = {}) {
  const queries = [];
  return { queries, async query(query) {
    queries.push(query);
    if (typeof query === 'string') return {};
    assert.equal(query.queryMode, 'extended');
    assert.match(query.text, /^select\b/);
    if (fail) throw new Error('metadata unavailable');
    if (query.text.includes('cron_available')) return { rows: [{ cron_available: cronAvailable }] };
    if (query.text.includes('draft_retention_policies')) return { rows: [{ read_only: readOnly }] };
    return { rows: [] };
  } };
}

test('operational metadata reads never invoke workers or return cron command text', async () => {
  const client = metadataClient();
  const result = await readMetadata(client);
  assert.equal(result.workerInvoked, false);
  assert.equal(result.schedulerChanged, false);
  assert.equal(result.bucketConfigurationChanged, false);
  assert.equal(client.queries[0], 'begin isolation level repeatable read read only');
  assert.equal(client.queries.at(-1), 'rollback');
  for (const query of client.queries.filter((item) => typeof item === 'object')) {
    assert.doesNotMatch(query.text, /\b(insert|update|delete|truncate|alter|grant|revoke|net\.http_post)\b/i);
    assert.doesNotMatch(query.text, /select\s+command\b|,\s*command\s*,/i);
  }
});

test('absent cron extension is recorded instead of querying an absent table', async () => {
  const client = metadataClient({ cronAvailable: false });
  const result = await readMetadata(client);
  assert.equal(result.cronAvailable, false);
  assert.deepEqual(result.jobs, []);
  assert.equal(client.queries.some((query) => query.text?.includes('from cron.job')), false);
});

test('operational query failure and a writeable connection roll back without a success report', async () => {
  for (const options of [{ fail: true }, { readOnly: 'off' }]) {
    const client = metadataClient(options);
    await assert.rejects(readMetadata(client));
    assert.equal(client.queries.at(-1), 'rollback');
  }
});

test('source comparison reports missing and additional files instead of comparing only common names', () => {
  const source = fs.readFileSync(path.join(__dirname, 'a06-stage-read-evidence.cjs'), 'utf8');
  assert.match(source, /new Set\(\[\.\.\.localFiles, \.\.\.remoteFiles\]\)/);
  assert.match(source, /left && right && left\.equals\(right\)/);
  assert.match(source, /entry\.isSymbolicLink\(\)/);
  assert.match(source, /fullCompiledBundlesCompared: false/);
  assert.match(source, /sharedFilesLimitation/);
});
