const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { SOURCE_SHA, REPLACEMENTS, validateCandidate } = require('./ai-blocked-content-candidate.cjs');
const { FILE, validateRun } = require('./a06-ai-blocked-content-check.cjs');
const { hash, STAGING_REF } = require('./supabase-stage-chat-package.cjs');
const sql = fs.readFileSync(FILE, 'utf8');
const names = [...new Set(REPLACEMENTS.map(p => p.name))];
const before = { functions: names.map(name => ({ definition: 'CREATE OR REPLACE FUNCTION public.' + name + '()\n' + REPLACEMENTS.filter(p => p.name === name).map(p => p.old).join('\n'), acl: 'authenticated=execute' })), data: { own: 2 }, ledger: [190] };
const after = structuredClone(before);
after.functions.forEach((f, i) => { for (const p of REPLACEMENTS.filter(p => p.name === names[i])) f.definition = f.definition.replace(p.old, p.new); });
test('Exact six clauses in five write functions only', () => { assert.equal(names.length, 5); assert.equal(REPLACEMENTS.length, 6); assert.equal(hash(sql), SOURCE_SHA); validateCandidate(before, after, sql); });
test('Changed SQL bytes refused', () => assert.throws(() => validateCandidate(before, after, sql + '\n')));
test('Unexpected grants/data/ledger/function changes refused', () => {
  for (const mutate of [s => { s.functions[0].acl = 'public=execute'; }, s => { s.data.own = 0; }, s => { s.ledger.push(191); }, s => { s.functions[0].definition += 'other'; }]) {
    const value = structuredClone(after); mutate(value); assert.throws(() => validateCandidate(before, value, sql));
  }
});
test('Each individual clause is required, including both comment clauses', () => {
  for (const p of REPLACEMENTS) {
    const value = structuredClone(after), f = value.functions[names.indexOf(p.name)];
    f.definition = f.definition.replace(p.new, p.old); assert.throws(() => validateCandidate(before, value, sql));
  }
});
test('Block guards bind current member, target actor and block type', () => {
  for (const p of REPLACEMENTS.filter(p => p.new.includes('own_block'))) {
    assert.ok(p.new.includes('own_block.user_id = current_user_id'));
    assert.ok(p.new.includes("own_block.interaction_type = 'block'"));
    assert.ok(p.new.includes('own_block.profile_id = target_activity.actor_profile_id'));
    assert.ok(p.new.includes("errcode = '42501'"));
  }
});
test('Reaction guards preserve false/removal and non-contact choices; AI comment checks parent too', () => {
  const activity = REPLACEMENTS.find(p => p.name === 'set_beta_synthetic_activity_interaction').new;
  assert.ok(activity.includes("coalesce(enabled_value, false) and clean_interaction in ('like', 'rsvp')"));
  assert.ok(activity.includes("target_activity.activity_type = 'post_comment'"));
  assert.ok(activity.includes('own_block.profile_id = parent_activity.actor_profile_id'));
  assert.ok(REPLACEMENTS.find(p => p.name === 'set_beta_synthetic_post_comment_reaction').new.includes('coalesce(liked_value, false) and exists'));
});
test('Existing authorization and availability are preserved; no global helper/read/delete rewrite', () => {
  assert.equal((sql.match(/perform public\.require_real_active_profile/g) || []).length, 5);
  assert.equal((sql.match(/Authentication required\./g) || []).length, 5);
  assert.ok(sql.includes("public.is_visible_beta_synthetic_activity(activity.id, array['post'])"));
  assert.doesNotMatch(sql, /grant |revoke |create.*table|create.*policy|FUNCTION public\.(delete_|is_visible_)/i);
});
test('Only exact staging rollback modes accepted', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF, SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com', SUPABASE_TARGET_DB_CA_FILE: 'C:/Users/Lallo/Desktop/codex/1/tmp/certificates/supabase-prod-ca-2021.crt' };
  assert.equal(validateRun(env, ['--rollback-only']), false); assert.equal(validateRun(env, ['--candidate-rollback']), true);
  assert.throws(() => validateRun(env, ['--apply'])); assert.throws(() => validateRun({ ...env, SUPABASE_TARGET_CONFIRM: 'production' }, ['--rollback-only']));
});
