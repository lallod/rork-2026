const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { SOURCE_SHA, REPLACEMENTS, validateCandidate } = require('./ai-blocked-contact-candidate.cjs');
const { FILE, validateRun } = require('./a06-ai-blocked-contact-check.cjs');
const { hash, STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const sql = fs.readFileSync(FILE, 'utf8');
const before = { functions: REPLACEMENTS.map(p => ({ definition: 'CREATE OR REPLACE FUNCTION public.' + p.name + '()\n' + p.old, acl: 'authenticated=execute' })), data: { own: 2 }, ledger: [188] };
const after = structuredClone(before);
after.functions.forEach((f, i) => { f.definition = f.definition.replace(REPLACEMENTS[i].old, REPLACEMENTS[i].new); });
test('Exact candidate changes only the two recorded clauses', () => { assert.equal(hash(sql), SOURCE_SHA); validateCandidate(before, after, sql); });
test('Changed SQL bytes are refused', () => assert.throws(() => validateCandidate(before, after, sql + '\n')));
test('Unexpected grants, data, ledger or function changes are refused', () => {
  for (const mutate of [s => { s.functions[0].acl = 'public=execute'; }, s => { s.data.own = 0; }, s => { s.ledger.push(189); }, s => { s.functions[0].definition += ' malicious'; }]) {
    const changed = structuredClone(after); mutate(changed); assert.throws(() => validateCandidate(before, changed, sql));
  }
});
test('A missing intended clause is refused', () => { const changed = structuredClone(after); changed.functions[0] = before.functions[0]; assert.throws(() => validateCandidate(before, changed, sql)); });
test('Profile block guard is positive-only, own-only and contact-only', () => {
  const patch = REPLACEMENTS.find(p => p.name === 'set_beta_synthetic_profile_interaction').new;
  assert.match(patch, /if coalesce\(enabled_value, false\)/);
  assert.match(patch, /clean_interaction in \('follow', 'like', 'superlike', 'photo_request'\)/);
  assert.match(patch, /own_block.user_id = current_user_id/);
  assert.match(patch, /own_block.profile_id = profile_id_value/);
  assert.match(patch, /own_block.interaction_type = 'block'/);
  assert.match(patch, /errcode = '42501'/);
  assert.doesNotMatch(patch, /delete from|insert into|update public/i);
});
test('Service guard binds both the requested activity and its actor to own block', () => {
  const patch = REPLACEMENTS.find(p => p.name === 'create_beta_synthetic_service_contact').new;
  for (const fragment of ['own_block.profile_id = service_activity.actor_profile_id', 'own_block.user_id = current_user_id',
    "own_block.interaction_type = 'block'", 'service_activity.id = service_activity_id_value']) assert.ok(patch.includes(fragment));
  assert.match(patch, /errcode = '42501'/);
  assert.equal((sql.match(/perform public\.require_real_active_profile/g) || []).length, 2);
  assert.equal((sql.match(/Authentication required\./g) || []).length, 2);
  assert.doesNotMatch(sql, /grant |revoke |create.*table|create.*policy/i);
});
test('Only exact staging and rollback modes are accepted', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com', SUPABASE_TARGET_DB_CA_FILE: 'C:/Users/Lallo/Desktop/codex/1/tmp/certificates/supabase-prod-ca-2021.crt' };
  assert.equal(validateRun(env, ['--rollback-only']), false); assert.equal(validateRun(env, ['--candidate-rollback']), true);
  assert.throws(() => validateRun(env, ['--apply'])); assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_CONFIRM: 'production' }, ['--rollback-only']));
});
