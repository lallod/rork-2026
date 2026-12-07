const assert = require('node:assert/strict');
const { hash } = require('./supabase-stage-chat-package.cjs');
const SOURCE_SHA = 'd732ab255342cea96419a4109c664eda74127c7d16c9a9d7e4a81e04edeec839';
const REPLACEMENTS = [
  {
    "name": "beta_synthetic_user_profile_ids",
    "old": "    and public.is_visible_beta_synthetic_profile(interaction.profile_id)",
    "new": "    and (\n      interaction.interaction_type in ('hide', 'block')\n      or public.is_visible_beta_synthetic_profile(interaction.profile_id)\n    )"
  },
  {
    "name": "beta_synthetic_user_activity_ids",
    "old": "    and public.is_visible_beta_synthetic_activity(activity.id, null)",
    "new": "    and (\n      (interaction.interaction_type = 'hide' and activity.activity_type = 'post')\n      or public.is_visible_beta_synthetic_activity(activity.id, null)\n    )"
  },
  {
    "name": "set_beta_synthetic_profile_interaction",
    "old": "  if not public.is_visible_beta_synthetic_profile(profile_id_value) then",
    "new": "  if not public.is_visible_beta_synthetic_profile(profile_id_value) then\n    -- Removing an own safety choice must not depend on public availability.\n    if enabled_value = false and clean_interaction in ('hide', 'block') then\n      delete from public.beta_synthetic_profile_interactions interaction\n      where interaction.profile_id = profile_id_value\n        and interaction.user_id = current_user_id\n        and interaction.interaction_type = clean_interaction;\n      return jsonb_build_object(\n        'profileId', profile_id_value::text,\n        'interactionType', clean_interaction,\n        'enabled', false,\n        'count', 0\n      );\n    end if;"
  },
  {
    "name": "set_beta_synthetic_activity_interaction",
    "old": "  perform public.require_real_active_profile(current_user_id, 'Interaction user');",
    "new": "  perform public.require_real_active_profile(current_user_id, 'Interaction user');\n\n  -- Return only an own-choice acknowledgement, never unavailable content or totals.\n  if enabled_value = false and clean_interaction = 'hide'\n    and not public.is_visible_beta_synthetic_activity(activity_id_value, array['post']) then\n    delete from public.beta_synthetic_activity_interactions interaction\n    where interaction.activity_id = activity_id_value\n      and interaction.user_id = current_user_id\n      and interaction.interaction_type = 'hide';\n    return jsonb_build_object(\n      'activityId', 'ai:' || activity_id_value::text,\n      'interactionType', clean_interaction,\n      'enabled', false,\n      'count', 0,\n      'reaction', null\n    );\n  end if;"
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
  assert.ok([...counts.values()].every(n => n >= 1), 'All four intended clauses must be present');
  assert.deepEqual(clean, before, 'Only four exact safety clauses may change; grants, helpers, public reads, data and ledger unchanged');
}
module.exports = { SOURCE_SHA, REPLACEMENTS, validateCandidate };
