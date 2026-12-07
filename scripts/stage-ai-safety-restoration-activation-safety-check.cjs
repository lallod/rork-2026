const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const { FILE, VERSION, NAME, validateActivation, validateBefore, checkAfter, applyAtomic } = require('./a06-activate-stage-ai-safety-restoration.cjs');
const sql = fs.readFileSync(FILE, 'utf8'), root = '../docs/verification/a06-ai-safety-restoration-2026-09-29/';
const manifest = JSON.parse(fs.readFileSync(require('node:path').resolve(__dirname, root + 'candidate-package.json'), 'utf8').replace(/^\uFEFF/, '')), baseline = require(root + 'candidate/before.json'), candidate = require(root + 'candidate/candidate.json');
const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
  SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
test('Exact package and staging invocation required', () => {
  validateActivation(env, ['--apply-approved-package'], sql, manifest);
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' },
    { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) assert.throws(() => validateActivation({ ...env, ...patch }, ['--apply-approved-package'], sql, manifest));
  assert.throws(() => validateActivation(env, [], sql, manifest));
  assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql + '\n', manifest));
  for (const patch of [{ files: [...manifest.files, manifest.files[0]] }, { baselineFingerprint: 'changed' },
    { candidateFingerprint: 'changed' }, { projectRef: 'other' }, { status: 'APPLIED' }]) assert.throws(() => validateActivation(env, ['--apply-approved-package'], sql, { ...manifest, ...patch }));
});
test('Changed or already activated baseline refused', () => {
  validateBefore({ core: baseline, ledger: [] });
  assert.throws(() => validateBefore({ core: baseline, ledger: [{}] }));
  assert.throws(() => validateBefore({ core: candidate, ledger: [] }));
});
function harness(failure) {
  const calls = [], before = { core: baseline }, after = { applied: true }; let reads = 0;
  const db = { async query(text, values) { calls.push({ text, values });
    if (failure === 'sql' && text === sql || failure === 'ledger' && text.startsWith('insert into supabase_migrations') || failure === 'commit' && text === 'commit') throw Error(failure);
  } };
  return { calls, run: () => applyAtomic(db, { before, sql, read: async () => ++reads === 1 && failure !== 'drift' ? before : after,
    validate: () => { if (failure === 'acceptance') throw Error(failure); return { pass: true }; },
    persist: async () => { calls.push({ text: 'SAVE' }); if (failure === 'save') throw Error(failure); } }) };
}
test('Single package/ledger commit follows locked preflight and saved acceptance', async () => {
  const h = harness(); await h.run();
  assert.equal(h.calls.filter(c => c.text === sql).length, 1); assert.equal(h.calls.filter(c => c.text === 'commit').length, 1);
  assert.deepEqual(h.calls.find(c => c.text.startsWith('insert into supabase_migrations')).values, [VERSION, [sql], NAME]);
  assert.ok(h.calls.findIndex(c => c.text === 'SAVE') < h.calls.findIndex(c => c.text === 'commit'));
  assert.ok(h.calls.some(c => c.text.includes('share row exclusive mode')));
});
test('Precommit failures roll back and never retry', async () => {
  for (const failure of ['drift', 'sql', 'ledger', 'acceptance', 'save']) {
    const h = harness(failure); await assert.rejects(h.run()); assert.equal(h.calls.at(-1).text, 'rollback');
    assert.ok(!h.calls.some(c => c.text === 'commit')); if (failure === 'drift') assert.ok(!h.calls.some(c => c.text === sql));
  }
});
test('Uncertain commit is reported without retry', async () => {
  const h = harness('commit'); await assert.rejects(h.run(), /acknowledgement uncertain/);
  assert.equal(h.calls.filter(c => c.text === 'commit').length, 1);
});
test('Actual candidate accepted, other identity/data/ledger changes rejected', () => {
  const before = { core: baseline, ledger: [] }, after = { core: structuredClone(candidate), ledger: [{ version: VERSION, name: NAME, statements: [sql] }] };
  const walk = node => { for (const [key, value] of Object.entries(node)) { if (key === 'versions') value.push({ version: VERSION }); else if (value && typeof value === 'object') walk(value); } };
  walk(after.core); checkAfter(before, after, sql);
  for (const mutate of [s => s.core.data.beta_synthetic_profile_interactions.count++, s => s.core.functions[0].definition = 'true', s => s.core.functions.pop(),
    s => s.core.functions[0].acl = 'changed', s => s.ledger[0].statements = ['wrong'], s => s.ledger.push({ version: 'extra' })]) {
    const changed = structuredClone(after); mutate(changed); assert.throws(() => checkAfter(before, changed, sql));
  }
});
