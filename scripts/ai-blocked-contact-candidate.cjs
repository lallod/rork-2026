const assert = require('node:assert/strict');
const { hash } = require('./supabase-stage-chat-package.cjs');
const SOURCE_SHA = 'ccc9b224a4fc60f1ee40d8adb4a08e8be558c47a15e6babd2a06ce4d05c905d3';
const REPLACEMENTS = [
  {
    "name": "set_beta_synthetic_profile_interaction",
    "old": "  if clean_interaction in ('pass', 'like', 'superlike') and coalesce(enabled_value, false) then",
    "new": "  -- Blocks stop new contact intent, but never prevent removing an own choice.\n  if coalesce(enabled_value, false)\n    and clean_interaction in ('follow', 'like', 'superlike', 'photo_request')\n    and exists (\n      select 1 from public.beta_synthetic_profile_interactions own_block\n      where own_block.user_id = current_user_id\n        and own_block.profile_id = profile_id_value\n        and own_block.interaction_type = 'block'\n    ) then\n    raise exception 'AI test profile is not available.' using errcode = '42501';\n  end if;\n\n  if clean_interaction in ('pass', 'like', 'superlike') and coalesce(enabled_value, false) then"
  },
  {
    "name": "create_beta_synthetic_service_contact",
    "old": "  if clean_service_name is null and clean_message is null then",
    "new": "  if exists (\n    select 1 from public.beta_synthetic_activities service_activity\n    join public.beta_synthetic_profile_interactions own_block\n      on own_block.profile_id = service_activity.actor_profile_id\n      and own_block.user_id = current_user_id\n      and own_block.interaction_type = 'block'\n    where service_activity.id = service_activity_id_value\n  ) then\n    raise exception 'AI test service is not available.' using errcode = '42501';\n  end if;\n\n  if clean_service_name is null and clean_message is null then"
  }
];
function validateCandidate(before, after, sql) {
  assert.equal(hash(sql), SOURCE_SHA);
  const clean = structuredClone(after), counts = new Map(REPLACEMENTS.map(p => [p.name, 0]));
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') for (const p of REPLACEMENTS) {
        if (value.includes('FUNCTION public.' + p.name + '(') && value.includes(p.new)) {
          assert.equal(value.split(p.new).length, 2);
          node[key] = value.replace(p.new, p.old); counts.set(p.name, counts.get(p.name) + 1);
        }
      } else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(clean);
  assert.ok([...counts.values()].every(n => n >= 1), 'Both intended clauses must be present');
  assert.deepEqual(clean, before, 'Only two exact contact clauses may change; grants, helpers, public reads, data and ledger unchanged');
}
module.exports = { SOURCE_SHA, REPLACEMENTS, validateCandidate };
