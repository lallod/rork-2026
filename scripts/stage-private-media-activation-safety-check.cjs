const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, validateActivation, validateBefore, applyAtomic, checkAfter, readState } = require('./a06-activate-stage-private-media.cjs');
const sql = fs.readFileSync(path.join(__dirname, '..', FILE), 'utf8');
const manifest = require('../docs/verification/a06-private-media-2026-09-28/candidate-package.json');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

test('single approved migration requires exact stage, flag, file and baseline hashes', () => {
  assert.doesNotThrow(() => validateActivation(env, ['--apply-approved-package'], sql, manifest));
  assert.throws(() => validateActivation({ ...env, SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, ['--apply-approved-package'], sql, manifest));
  assert.throws(() => validateActivation({ ...env, SUPABASE_TARGET_CONFIRM: '' }, ['--apply-approved-package'], sql, manifest));
  assert.throws(() => validateActivation(env, [], sql, manifest));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql + '\n--changed', manifest));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql, { ...manifest, files: [...manifest.files, manifest.files[0]] }));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql, { ...manifest, beforeFingerprint: 'different' }));
});

function harness({ drift, sqlFailure, ledgerFailure, saveFailure, commitFailure, acceptanceFailure } = {}) {
  const calls = [], before = { core: { versions: ['old'] }, data: [{ count: 6 }] }; let reads = 0;
  const db = { async query(text, values) {
    calls.push({ text, values });
    if (sqlFailure && text === sql) throw new Error('migration failed');
    if (ledgerFailure && text.startsWith('insert into supabase_migrations')) throw new Error('ledger failed');
    if (commitFailure && text === 'commit') throw new Error('connection lost');
  } };
  return { calls, run: () => applyAtomic(db, { before, sql,
    read: async () => { reads++; return drift && reads === 1 ? { ...before, changed: true } : before; },
    validate: () => { if (acceptanceFailure) throw new Error('acceptance failed'); return { ok: true }; },
    persist: async () => { calls.push({ text: 'SAVE_EVIDENCE' }); if (saveFailure) throw new Error('disk failed'); },
  }) };
}

test('exact SQL, one ledger row and durable evidence precede one commit', async () => {
  const h = harness(); await h.run();
  assert.equal(h.calls.filter((entry) => entry.text === sql).length, 1);
  assert.equal(h.calls.filter((entry) => entry.text === 'commit').length, 1);
  assert.deepEqual(h.calls.find((entry) => entry.text.startsWith('insert into supabase_migrations')).values, [VERSION, [sql], 'private_profile_photo_access']);
  assert.ok(h.calls.findIndex((entry) => entry.text === 'SAVE_EVIDENCE') < h.calls.findIndex((entry) => entry.text === 'commit'));
  assert.ok(h.calls.some((entry) => entry.text.includes('share row exclusive mode')));
});

test('drift refuses writes and rolls back', async () => {
  const h = harness({ drift: true }); await assert.rejects(h.run(), /Staging changed/);
  assert.ok(!h.calls.some((entry) => entry.text === sql)); assert.equal(h.calls.at(-1).text, 'rollback');
});

test('SQL, ledger, acceptance or evidence failure never commits', async () => {
  for (const name of ['sqlFailure', 'ledgerFailure', 'acceptanceFailure', 'saveFailure']) {
    const h = harness({ [name]: true }); await assert.rejects(h.run());
    assert.ok(!h.calls.some((entry) => entry.text === 'commit')); assert.equal(h.calls.at(-1).text, 'rollback');
  }
});

test('uncertain acknowledgement is explicitly reported and never retried', async () => {
  const h = harness({ commitFailure: true }); await assert.rejects(h.run(), /acknowledgement uncertain/);
  assert.equal(h.calls.filter((entry) => entry.text === 'commit').length, 1);
});

test('baseline guard rejects a stale or already applied package', () => {
  assert.throws(() => validateBefore({ core: {}, helper: [], guard: [], ledger: [] }));
});

test('catalog role names use a driver-supported text array', async () => {
  const calls = [];
  await readState({ async query(text) { calls.push(text); return { rows: [] }; } });
  assert.ok(calls.some((text) => text.includes('roles::text[] as roles')));
});

test('after-state enforces only the enum fix and restrictive policy with unchanged rows/flags', () => {
  const signature = 'respond_profile_photo_access(uuid,boolean)';
  const old = { signature, acl: 'original', definition: "status = case when approve then 'approved' else 'rejected' end," };
  const before = { core: { versions: ['old'], flags: [{ enabled: false }], buckets: [{ public: false }], policies: [], functions: [old] }, data: [{ count: 6 }] };
  const after = { core: { ...before.core, versions: ['old', VERSION], policies: [{ policyname: 'storage_profile_photo_privacy_guard' }],
    functions: [{ ...old, definition: "status = (case when approve then 'approved' else 'rejected' end)::public.photo_access_request_status," }] },
    data: before.data, ledger: [{ version: VERSION, name: 'private_profile_photo_access', statements: [sql] }],
    helper: [{ body: sql.split('$$')[1], security_definer: true, anon: true, authenticated: true, service: true, public_execute: false, result: 'boolean', config: ['search_path=public'] }],
    guard: [{ permissive: 'RESTRICTIVE', cmd: 'SELECT', roles: ['anon', 'authenticated'], qual: "((bucket_id <> 'profile-photos'::text) OR can_read_profile_storage_object(name))" }],
  };
  assert.doesNotThrow(() => checkAfter(before, after, sql));
  for (const mutate of [(s) => { s.core.flags[0].enabled = true; }, (s) => { s.data[0].count++; },
    (s) => { s.guard[0].permissive = 'PERMISSIVE'; }, (s) => { s.core.functions[0].acl = 'broader'; },
    (s) => { s.helper[0].public_execute = true; }, (s) => { s.ledger[0].statements = ['other']; },
    (s) => { s.core.policies.push({ policyname: 'extra' }); }]) {
    const changed = structuredClone(after); mutate(changed); assert.throws(() => checkAfter(before, changed, sql));
  }
});
