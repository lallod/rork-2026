const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { SOURCE_SHA, REPLACEMENTS, validateCandidate } = require('./ai-safety-restoration-candidate.cjs');
const { FILE, validateRun } = require('./a06-ai-safety-restoration-check.cjs');
const { hash, STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const sql = fs.readFileSync(FILE, 'utf8');
const before = { functions: REPLACEMENTS.map(p => ({ definition: 'CREATE OR REPLACE FUNCTION public.' + p.name + '()\n' + p.old, acl: 'authenticated=execute' })), data: { own: 2 }, ledger: [188] };
const after = structuredClone(before);
after.functions.forEach((f, i) => { f.definition = f.definition.replace(REPLACEMENTS[i].old, REPLACEMENTS[i].new); });
test('Exact candidate changes only the four recorded clauses', () => { assert.equal(hash(sql), SOURCE_SHA); validateCandidate(before, after, sql); });
test('Changed SQL bytes are refused', () => assert.throws(() => validateCandidate(before, after, sql + '\n')));
test('Unexpected grants, data, ledger or function changes are refused', () => {
  for (const mutate of [s => { s.functions[0].acl = 'public=execute'; }, s => { s.data.own = 0; }, s => { s.ledger.push(189); }, s => { s.functions[0].definition += ' malicious'; }]) {
    const changed = structuredClone(after); mutate(changed); assert.throws(() => validateCandidate(before, changed, sql));
  }
});
test('A missing intended clause is refused', () => { const changed = structuredClone(after); changed.functions[0] = before.functions[0]; assert.throws(() => validateCandidate(before, changed, sql)); });
test('Removal stays own-only, authenticated, false-only and non-disclosing', () => {
  for (const name of ['set_beta_synthetic_profile_interaction', 'set_beta_synthetic_activity_interaction']) {
    const patch = REPLACEMENTS.find(p => p.name === name).new;
    assert.match(patch, /enabled_value = false/); assert.match(patch, /interaction\.user_id = current_user_id/);
    assert.match(patch, /'count', 0/); assert.doesNotMatch(patch, /select\s+count|grant\s|update\s+public/i);
  }
  assert.equal((sql.match(/perform public\.require_real_active_profile/g) || []).length, 2);
  assert.equal((sql.match(/Authentication required\./g) || []).length, 2);
});
test('ID read exceptions are only for personal safety, not likes/follows or content', () => {
  assert.match(REPLACEMENTS.find(p => p.name === 'beta_synthetic_user_profile_ids').new, /in \('hide', 'block'\)/);
  assert.match(REPLACEMENTS.find(p => p.name === 'beta_synthetic_user_activity_ids').new, /interaction_type = 'hide' and activity\.activity_type = 'post'/);
  assert.doesNotMatch(sql, /CREATE OR REPLACE FUNCTION public\.beta_synthetic_public_/);
});
test('Only exact staging and rollback modes are accepted', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com', SUPABASE_TARGET_DB_CA_FILE: 'C:/Users/Lallo/Desktop/codex/1/tmp/certificates/supabase-prod-ca-2021.crt' };
  assert.equal(validateRun(env, ['--rollback-only']), false); assert.equal(validateRun(env, ['--candidate-rollback']), true);
  assert.throws(() => validateRun(env, ['--apply'])); assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_CONFIRM: 'production' }, ['--rollback-only']));
});
