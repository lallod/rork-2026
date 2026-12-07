const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const ROOT = path.resolve(__dirname, '..');
const STAGING_REF = 'jajzwkfwuoxkvisvznet';
const STAGING_HOST = 'aws-0-eu-central-1.pooler.supabase.com';
const FILES = Object.freeze([
  '202609250001_synthetic_message_history_pages.sql',
  '202609250002_synthetic_message_send_receipts.sql',
]);
const NEW_FUNCTIONS = ['beta_synthetic_profile_message_page', 'send_beta_synthetic_profile_message_v2'];
const INDEX_NAME = 'beta_synthetic_profile_messages_history_idx';

const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const canonicalSql = (value) => value.replace(/\r\n/g, '\n').trim();

function assertTarget(env) {
  if (env.SUPABASE_TARGET_PROJECT_REF !== STAGING_REF || env.SUPABASE_TARGET_DB_HOST !== STAGING_HOST) {
    throw new Error('This package is restricted to the existing KurdLove staging project and pooler');
  }
  if (!env.SUPABASE_TARGET_DB_CA_FILE) throw new Error('A verified database CA file is required');
}

function packageConnectionOptions(env) {
  assertTarget(env);
  return { ...connectionOptions(env), application_name: 'kurdlove-a06-chat-package-read-only' };
}

function readMigrations(directory) {
  return fs.readdirSync(directory).filter((name) => /^\d+_.+\.sql$/u.test(name)).sort().map((name) => {
    const sql = fs.readFileSync(path.join(directory, name), 'utf8');
    return { file: name, version: name.split('_')[0], sha256: hash(sql), sql };
  });
}

function historyComparison(migrations, history) {
  const rows = new Map(history.map((entry) => [entry.version, entry]));
  const local = new Set(migrations.map((entry) => entry.version));
  const exact = [];
  const unavailable = [];
  const different = [];
  for (const migration of migrations) {
    const remote = rows.get(migration.version);
    if (!remote) continue;
    if (!Array.isArray(remote.statements) || remote.statements.length === 0) {
      unavailable.push(migration.file);
    } else if (canonicalSql(remote.statements.join('\n')) === canonicalSql(migration.sql)) {
      exact.push(migration.file);
    } else {
      different.push(migration.file);
    }
  }
  return {
    localCount: migrations.length, recordedCount: history.length,
    pending: migrations.filter((entry) => !rows.has(entry.version)).map((entry) => entry.file),
    remoteOnly: history.filter((entry) => !local.has(entry.version)).map((entry) => entry.version),
    matchingRecordedSource: exact, differentRecordedSource: different, unavailableRecordedSource: unavailable,
  };
}

function evaluate(snapshot, comparison) {
  const checks = [];
  const check = (name, ok) => checks.push({ name, ok: ok === true });
  check('read_only_transaction', snapshot.identity.readOnly === 'on');
  check('database_project_matches_when_exposed', !snapshot.identity.projectRef || snapshot.identity.projectRef === STAGING_REF);
  check('only_the_two_approved_candidates_are_pending', JSON.stringify(comparison.pending) === JSON.stringify(FILES));
  check('no_unknown_remote_migration_versions', comparison.remoteOnly.length === 0);
  check('client_roles_cannot_bypass_rls', snapshot.clientRolesRestricted);
  const oldSend = snapshot.functions.filter((item) => item.proname === 'send_beta_synthetic_profile_message');
  const expectedSignature = 'send_beta_synthetic_profile_message(uuid,text,text,uuid,text,uuid,text,uuid,text,text,text,uuid)';
  check('legacy_send_signature_available', oldSend.length === 1 && oldSend[0].signature === expectedSignature);
  check('legacy_send_authenticated_only', oldSend.length === 1 && !oldSend[0].anon_execute && oldSend[0].authenticated_execute);
  check('new_contracts_not_already_installed', !snapshot.functions.some((item) => NEW_FUNCTIONS.includes(item.proname)));
  check('history_index_not_already_installed', !snapshot.indexes.some((item) => item.name === INDEX_NAME));
  check('retry_unique_index_ready', snapshot.indexes.some((item) => item.unique && item.valid && item.ready
    && item.predicate === null && JSON.stringify(item.keys) === JSON.stringify(['sender_id', 'client_message_id'])));
  for (const [name, args] of [
    ['require_real_active_profile', 'uuid,text'],
    ['is_visible_beta_synthetic_profile', 'uuid'],
    ['is_visible_beta_synthetic_activity', 'uuid,text[]'],
  ]) {
    const functions = snapshot.functions.filter((item) => item.proname === name);
    check(`dependency_${name}`, functions.length === 1 && functions[0].signature === `${name}(${args})`);
  }
  for (const name of ['beta_synthetic_profile_messages', 'beta_synthetic_profile_interactions',
    'beta_synthetic_profiles', 'beta_synthetic_activities', 'media_assets']) {
    check(`rls_${name}`, snapshot.tables.some((item) => item.name === name && item.rls_enabled));
  }
  const messages = snapshot.tables.find((item) => item.name === 'beta_synthetic_profile_messages');
  check('no_anonymous_message_table_access', messages && !messages.anon_select && !messages.anon_insert);
  check('no_direct_client_message_writes', messages && !messages.authenticated_insert
    && !messages.authenticated_update && !messages.authenticated_delete);
  return checks;
}

function quoteIdentifier(value) {
  if (typeof value !== 'string' || !value || value.includes('\0')) throw new Error('Invalid SQL identifier');
  return `"${value.replace(/"/g, '""')}"`;
}

function rollbackReference(snapshot) {
  const original = snapshot.functions.find((item) => item.proname === 'send_beta_synthetic_profile_message');
  if (!original || snapshot.functions.some((item) => NEW_FUNCTIONS.includes(item.proname))
    || snapshot.indexes.some((item) => item.name === INDEX_NAME)) return null;
  const args = '(uuid, text, text, uuid, text, uuid, text, uuid, text, text, text, uuid)';
  const signature = `public.send_beta_synthetic_profile_message${args}`;
  const grants = original.grants.map((item) => {
    if (item.privilege !== 'EXECUTE') throw new Error('Unexpected function privilege');
    const role = item.grantee === 'PUBLIC' ? 'PUBLIC' : quoteIdentifier(item.grantee);
    return `grant execute on function ${signature} to ${role}${item.grantable ? ' with grant option' : ''};`;
  });
  // Reference only: an operator must compare the applied-state fingerprint first.
  return [
    '-- A06 rollback REFERENCE, not an automatically approved rollback.',
    '-- Verify staging identity, applied-state hashes, no later dependencies, and owner approval before execution.',
    '-- Restores functions/ACLs/index/history only. It does not remove or rewrite any messages.',
    'begin;',
    "set local lock_timeout = '5s';",
    `drop function public.send_beta_synthetic_profile_message_v2${args};`,
    'drop function public.beta_synthetic_profile_message_page(uuid, integer, timestamptz, uuid, uuid);',
    `drop index public.${INDEX_NAME};`,
    original.definition.trim().replace(/;?$/u, ';'),
    `alter function ${signature} owner to ${quoteIdentifier(original.owner)};`,
    // CREATE OR REPLACE preserves ACLs. Remove the principals the candidate can grant before restoring them.
    `revoke all on function ${signature} from public, anon, authenticated;`,
    ...grants,
    "delete from supabase_migrations.schema_migrations where version in ('202609250001', '202609250002');",
    "notify pgrst, 'reload schema';",
    'commit;', '',
  ].join('\n');
}

function buildPackage(snapshot, migrations, now = new Date().toISOString()) {
  const comparison = historyComparison(migrations, snapshot.history);
  const checks = evaluate(snapshot, comparison);
  const candidates = FILES.map((file) => {
    const entry = migrations.find((item) => item.file === file);
    if (!entry) throw new Error(`Missing candidate: ${file}`);
    return { file, version: entry.version, sha256: entry.sha256, bytes: Buffer.byteLength(entry.sql) };
  });
  const priorState = { ...snapshot, history: snapshot.history.map(({ version, name, statements }) => ({
    version, name, sourceSha256: Array.isArray(statements) ? hash(JSON.stringify(statements)) : null,
  })) };
  const manifest = {
    schemaVersion: 1, task: 'A06', projectRef: STAGING_REF, host: STAGING_HOST, preparedAt: now,
    mode: 'read-only preparation', candidates, priorStateSha256: hash(JSON.stringify(priorState)),
    checks, preflightPassed: checks.every((item) => item.ok), comparison,
    messageCounts: snapshot.messageCounts,
    rollbackReferenceAvailable: rollbackReference(snapshot) !== null,
    restrictions: [
      'No activation, rollback, client-token calls or writes were executed by this tool.',
      'Exact owner approval is required before applying this two-file package to staging.',
      'Re-read baseline and re-hash candidate files immediately before atomic application.',
      'Recorded migration text is historical evidence, not proof that all deployed objects match local code.',
      'Triggers, default grants and dependencies require review; this is not a complete RLS/security approval.',
      'No Edge Function, bucket, scheduled-job, private-media, report or reaction contract was verified here.',
    ],
  };
  return { manifest, priorState, rollback: rollbackReference(snapshot) };
}

async function prepare(client, migrations, sql, writeArtifacts) {
  await client.query('begin isolation level repeatable read read only');
  try {
    const result = await client.query({ text: sql, queryMode: 'extended' });
    const prepared = buildPackage(result.rows[0].snapshot, migrations);
    await client.query('rollback');
    await writeArtifacts(prepared);
    return prepared.manifest;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

async function main() {
  if (process.argv.length !== 2) throw new Error('No arguments accepted. This tool only prepares; it cannot apply migrations.');
  const options = packageConnectionOptions(process.env);
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', STAGING_REF).getPassword();
  if (!password) throw new Error('Staging database credential is unavailable');
  const migrations = readMigrations(path.join(ROOT, 'supabase', 'migrations'));
  const sql = fs.readFileSync(path.join(__dirname, 'sql', 'a06-chat-package-preflight.sql'), 'utf8');
  const directory = path.join(ROOT, 'tmp', 'a06-chat-package', crypto.randomUUID());
  const client = new Client({ ...options, password });
  try {
    await client.connect();
    const manifest = await prepare(client, migrations, sql, ({ manifest, priorState, rollback }) => {
      fs.mkdirSync(directory, { recursive: true });
      const write = (name, body) => fs.writeFileSync(path.join(directory, name), body, { flag: 'wx', mode: 0o600 });
      write('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
      write('prior-state.json', `${JSON.stringify(priorState, null, 2)}\n`);
      if (rollback) write('rollback-reference.sql', rollback);
    });
    console.log(JSON.stringify({
      ok: manifest.preflightPassed, mode: manifest.mode, projectRef: STAGING_REF,
      local: manifest.comparison.localCount, recorded: manifest.comparison.recordedCount,
      pending: manifest.comparison.pending, messages: manifest.messageCounts,
      checks: manifest.checks.length, failed: manifest.checks.filter((item) => !item.ok).map((item) => item.name),
      sourceMatches: manifest.comparison.matchingRecordedSource.length,
      sourceDifferences: manifest.comparison.differentRecordedSource,
      sourceUnavailable: manifest.comparison.unavailableRecordedSource.length,
      rollbackReferenceAvailable: manifest.rollbackReferenceAvailable,
      report: path.relative(ROOT, path.join(directory, 'manifest.json')),
    }));
    if (!manifest.preflightPassed) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

module.exports = { STAGING_REF, STAGING_HOST, FILES, assertTarget, packageConnectionOptions,
  readMigrations, historyComparison, evaluate, rollbackReference, buildPackage, prepare, hash };
if (require.main === module) main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
