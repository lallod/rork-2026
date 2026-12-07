const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { STAGING_REF, STAGING_HOST, FILES, readMigrations } = require('./supabase-stage-chat-package.cjs');
const { validateActivation, applyAtomic, checkAfter } = require('./a06-activate-stage-chat.cjs');
const approved = require('../docs/verification/a06-staging-preflight-2026-09-28/chat-package.json');
const migrations = readMigrations(path.join(__dirname, '../supabase/migrations'));
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

function snapshot() {
  return { identity: { readOnly: 'on' }, history: [], functions: [], indexes: [], tables: [],
    policies: [], triggers: [], clientRolesRestricted: true, messageCounts: { total: 0, notDeleted: 0 } };
}

test('activation requires exact stage, confirmation, command and both reviewed hashes', () => {
  assert.doesNotThrow(() => validateActivation(env, ['--apply-approved-package'], migrations, approved));
  assert.throws(() => validateActivation({ ...env, SUPABASE_TARGET_CONFIRM: '' }, ['--apply-approved-package'], migrations, approved));
  assert.throws(() => validateActivation({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--apply-approved-package'], migrations, approved));
  assert.throws(() => validateActivation(env, [], migrations, approved));
  assert.throws(() => validateActivation(env, ['--apply'], migrations, approved));
  const changed = migrations.map((entry) => entry.file === FILES[0] ? { ...entry, sql: entry.sql + '\n-- changed' } : entry);
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], changed, approved), /differs/);
});

function harness({ failSecond = false, drift = false, failCommit = false, failBackup = false } = {}) {
  const before = snapshot(), calls = [];
  let reads = 0;
  const client = { async query(text, values) {
    calls.push({ text, values });
    if (failSecond && text === migrations.find((entry) => entry.file === FILES[1]).sql) throw new Error('second failed');
    if (failCommit && text === 'commit') throw new Error('connection lost');
  } };
  return { calls, run: () => applyAtomic(client, {
    migrations, before, readSnapshot: async () => {
      reads++;
      return { ...before, identity: { readOnly: 'off' }, ...(drift && reads === 1 ? { clientRolesRestricted: false } : {}) };
    }, validateAfter: () => ({ ok: true }),
    beforeCommit: async () => { calls.push({ text: 'SAVE_PRECOMMIT' }); if (failBackup) throw new Error('disk failed'); },
  }) };
}

test('both migrations and history inserts precede one commit and durable precommit evidence', async () => {
  const h = harness(); await h.run();
  assert.equal(h.calls.filter((item) => item.text === 'commit').length, 1);
  const inserts = h.calls.filter((item) => item.text.startsWith('insert into supabase_migrations'));
  assert.deepEqual(inserts.map((entry) => entry.values[0]), FILES.map((file) => file.split('_')[0]));
  assert.ok(h.calls.findIndex((entry) => entry.text === 'SAVE_PRECOMMIT') < h.calls.findIndex((entry) => entry.text === 'commit'));
  assert.ok(h.calls.some((entry) => entry.text.includes("lock_timeout = '5s'")));
  assert.ok(h.calls.some((entry) => entry.text.includes('share row exclusive mode')));
});

test('failure in the second migration rolls back without committing the first', async () => {
  const h = harness({ failSecond: true }); await assert.rejects(h.run(), /second failed/);
  assert.equal(h.calls.at(-1).text, 'rollback');
  assert.equal(h.calls.some((entry) => entry.text === 'commit'), false);
});

test('baseline drift aborts before any migration', async () => {
  const h = harness({ drift: true }); await assert.rejects(h.run(), /Staging changed/);
  assert.equal(h.calls.some((entry) => entry.text === migrations.find((m) => m.file === FILES[0]).sql), false);
  assert.equal(h.calls.at(-1).text, 'rollback');
});

test('failed evidence persistence aborts before commit', async () => {
  const h = harness({ failBackup: true }); await assert.rejects(h.run(), /disk failed/);
  assert.equal(h.calls.some((entry) => entry.text === 'commit'), false);
  assert.equal(h.calls.at(-1).text, 'rollback');
});

test('lost commit acknowledgement is explicitly uncertain and not retried', async () => {
  const h = harness({ failCommit: true }); await assert.rejects(h.run(), /acknowledgement uncertain/);
  assert.equal(h.calls.filter((entry) => entry.text === 'commit').length, 1);
});

test('post-activation acceptance requires both contracts, private permissions and unchanged data', () => {
  const before = snapshot(), subset = migrations.filter((entry) => FILES.includes(entry.file));
  const after = { ...snapshot(), history: subset.map((entry) => ({ version: entry.version, statements: [entry.sql] })),
    functions: ['send_beta_synthetic_profile_message', 'send_beta_synthetic_profile_message_v2', 'beta_synthetic_profile_message_page']
      .map((proname) => ({ proname, security_definer: true, authenticated_execute: true, anon_execute: false, result_type: 'jsonb' })),
    indexes: [{ name: 'beta_synthetic_profile_messages_history_idx', valid: true, ready: true,
      keys: ['sender_id', 'profile_id', 'created_at', 'id'] }],
  };
  assert.doesNotThrow(() => checkAfter(before, after, subset));
  for (const mutate of [
    (s) => { s.functions[1].anon_execute = true; }, (s) => { s.functions.pop(); },
    (s) => { s.messageCounts.total = 1; }, (s) => { s.policies.push({ unsafe: true }); },
    (s) => { s.indexes[0].valid = false; }, (s) => { s.history[0].statements = ['different']; },
  ]) { const changed = structuredClone(after); mutate(changed); assert.throws(() => checkAfter(before, changed, subset)); }
});
