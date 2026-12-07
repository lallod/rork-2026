const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, NAME, GUARD, HELPERS, TRIGGERS, validateActivation, validateBefore, applyAtomic, checkAfter } = require('./a06-activate-stage-attachments.cjs');
const sql = fs.readFileSync(FILE, 'utf8');
const manifest = require('../docs/verification/a06-attachments-2026-09-28/candidate-package.json');
const baseline = require('../docs/verification/a06-attachments-2026-09-28/before.json');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };

test('activation requires the one approved file, baseline, staging and explicit mode', () => {
  assert.doesNotThrow(() => validateActivation(env, ['--apply-approved-package'], sql, manifest));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'eauapgyhgzzasibwfxpp' }, { SUPABASE_TARGET_CONFIRM: '' }, { SUPABASE_TARGET_DB_HOST: 'localhost' }])
    assert.throws(() => validateActivation({ ...env, ...patch }, ['--apply-approved-package'], sql, manifest));
  assert.throws(() => validateActivation(env, [], sql, manifest));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql + '\n', manifest));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql, { ...manifest, files: [...manifest.files, manifest.files[0]] }));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql, { ...manifest, baselineFingerprint: 'changed' }));
});

test('baseline rejects drift and already installed helpers or ledger', () => {
  const state = { core: baseline, helpers: [], ledger: [] };
  assert.doesNotThrow(() => validateBefore(state));
  for (const patch of [{ core: { ...baseline, flags: [] } }, { helpers: [{}] }, { ledger: [{}] }])
    assert.throws(() => validateBefore({ ...state, ...patch }));
});

function harness(failure) {
  const calls = [], before = { core: baseline }, after = { applied: true }; let reads = 0;
  const db = { async query(text, values) {
    calls.push({ text, values });
    if (failure === 'sql' && text === sql || failure === 'ledger' && text.startsWith('insert into supabase_migrations') || failure === 'commit' && text === 'commit') throw new Error(failure);
  } };
  return { calls, run: () => applyAtomic(db, { before, sql, read: async () => {
    reads++; return reads === 1 && failure !== 'drift' ? before : after;
  }, validate: () => { if (failure === 'acceptance') throw new Error(failure); return { pass: true }; },
  persist: async () => { calls.push({ text: 'SAVE' }); if (failure === 'save') throw new Error(failure); } }) };
}

test('SQL and ledger commit once together after durable evidence', async () => {
  const h = harness(); await h.run();
  assert.equal(h.calls.filter((row) => row.text === sql).length, 1);
  assert.equal(h.calls.filter((row) => row.text === 'commit').length, 1);
  assert.deepEqual(h.calls.find((row) => row.text.startsWith('insert into supabase_migrations')).values, [VERSION, [sql], NAME]);
  assert.ok(h.calls.findIndex((row) => row.text === 'SAVE') < h.calls.findIndex((row) => row.text === 'commit'));
  assert.ok(h.calls.some((row) => row.text.includes('share row exclusive mode')));
});

test('drift fails before writes; SQL, ledger, acceptance and evidence failures roll back', async () => {
  for (const failure of ['drift', 'sql', 'ledger', 'acceptance', 'save']) {
    const h = harness(failure); await assert.rejects(h.run());
    assert.equal(h.calls.at(-1).text, 'rollback'); assert.ok(!h.calls.some((row) => row.text === 'commit'));
    if (failure === 'drift') assert.ok(!h.calls.some((row) => row.text === sql));
  }
});

test('uncertain commit acknowledgement never retries', async () => {
  const h = harness('commit'); await assert.rejects(h.run(), /acknowledgement uncertain/);
  assert.equal(h.calls.filter((row) => row.text === 'commit').length, 1);
});

test('after-state preserves users, MFA, data, grants, flags and all unrelated definitions', () => {
  const before = { core: baseline, helpers: [], ledger: [], data: [{ table: 'auth.mfa_factors', count: 1, fingerprint: 'same' }] };
  const after = structuredClone(before), bodies = [...sql.matchAll(/as \$\$([\s\S]*?)\$\$;/g)].map((match) => match[1]);
  after.core.versions.push({ version: VERSION });
  after.ledger = [{ version: VERSION, name: NAME, statements: [sql] }];
  const guard = after.core.functions.find((row) => row.signature === GUARD);
  guard.definition = "CREATE OR REPLACE FUNCTION public.guard_message_attachment_visible_target() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$" + bodies[2] + '$function$';
  after.helpers = HELPERS.map((name) => ({ name, body: bodies[name === HELPERS[0] ? 1 : 0], result: 'trigger', security_definer: true,
    config: ['search_path=public'], anon: false, authenticated: false, service: false, public_execute: false }));
  after.core.policies.push(...[['public','media_assets','media_private_attachment_read_guard'],['storage','objects','storage_message_reference_guard']].map(([schemaname,tablename,policyname]) => ({
    schemaname,tablename,policyname,permissive:'RESTRICTIVE',cmd:'SELECT',roles:['anon','authenticated'],with_check:null,
    qual:'can_access_conversation message.media_asset_id attachment.deleted_at IS NULL',
  })));
  after.core.triggers = after.core.triggers.filter((row) => !TRIGGERS[row.tgname]);
  after.core.triggers.push(...Object.entries(TRIGGERS).map(([tgname,definition]) => ({ tgname,definition })));
  assert.doesNotThrow(() => checkAfter(before, after, sql));
  for (const mutate of [
    (s) => { s.core.flags[0].enabled = !s.core.flags[0].enabled; }, (s) => { s.data[0].count++; },
    (s) => { s.helpers[0].public_execute = true; }, (s) => { s.helpers[0].body += 'changed'; },
    (s) => { s.ledger[0].statements = ['other']; }, (s) => { s.core.functions.find((row) => row.signature === GUARD).acl = 'broader'; },
    (s) => { s.core.policies.at(-1).permissive = 'PERMISSIVE'; }, (s) => { s.core.triggers.at(-1).definition += 'changed'; },
    (s) => { s.core.policies.push({ policyname: 'extra' }); }, (s) => { s.core.versions.push({ version: 'extra' }); },
  ]) { const bad = structuredClone(after); mutate(bad); assert.throws(() => checkAfter(before, bad, sql)); }
});
