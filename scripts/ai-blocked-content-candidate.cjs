const assert = require('node:assert/strict');
const { hash } = require('./supabase-stage-chat-package.cjs');
const SOURCE_SHA = '1935dad08507c867f2c9d24185dfc0809ec0fb5bf8f3aa968c783247b65badcf';
const REPLACEMENTS = [
  {
    "name": "create_beta_synthetic_post_comment",
    "old": "  insert into public.beta_synthetic_post_comments (post_activity_id, author_id, body)",
    "new": "  if exists (\n    select 1 from public.beta_synthetic_activities target_activity\n    join public.beta_synthetic_profile_interactions own_block\n      on own_block.profile_id = target_activity.actor_profile_id\n      and own_block.user_id = current_user_id\n      and own_block.interaction_type = 'block'\n    where target_activity.id = post_activity_id_value\n  ) then\n    raise exception 'AI test post is not available.' using errcode = '42501';\n  end if;\n\n  insert into public.beta_synthetic_post_comments (post_activity_id, author_id, body)"
  },
  {
    "name": "create_beta_synthetic_post_comment",
    "old": "      and activity.visible_to_users = true\n  ) then",
    "new": "      and activity.visible_to_users = true\n      and public.is_visible_beta_synthetic_activity(activity.id, array['post'])\n  ) then"
  },
  {
    "name": "create_beta_synthetic_question_answer",
    "old": "  if char_length(clean_body) < 1 or char_length(clean_body) > 2000 then",
    "new": "  if exists (\n    select 1 from public.beta_synthetic_activities target_activity\n    join public.beta_synthetic_profile_interactions own_block\n      on own_block.profile_id = target_activity.actor_profile_id\n      and own_block.user_id = current_user_id\n      and own_block.interaction_type = 'block'\n    where target_activity.id = question_activity_id_value\n  ) then\n    raise exception 'AI test question is not available.' using errcode = '42501';\n  end if;\n\n  if char_length(clean_body) < 1 or char_length(clean_body) > 2000 then"
  },
  {
    "name": "upsert_beta_synthetic_service_review",
    "old": "  if coalesce(rating_value, 0) not between 1 and 5 then",
    "new": "  if exists (\n    select 1 from public.beta_synthetic_activities target_activity\n    join public.beta_synthetic_profile_interactions own_block\n      on own_block.profile_id = target_activity.actor_profile_id\n      and own_block.user_id = current_user_id\n      and own_block.interaction_type = 'block'\n    where target_activity.id = service_activity_id_value\n  ) then\n    raise exception 'AI test service is not available.' using errcode = '42501';\n  end if;\n\n  if coalesce(rating_value, 0) not between 1 and 5 then"
  },
  {
    "name": "set_beta_synthetic_post_comment_reaction",
    "old": "  if coalesce(liked_value, false) then",
    "new": "  if coalesce(liked_value, false) and exists (\n    select 1 from public.beta_synthetic_activities target_activity\n    join public.beta_synthetic_profile_interactions own_block\n      on own_block.profile_id = target_activity.actor_profile_id\n      and own_block.user_id = current_user_id\n      and own_block.interaction_type = 'block'\n    where target_activity.id = post_activity_id_value\n  ) then\n    raise exception 'Comment is not available.' using errcode = '42501';\n  end if;\n\n  if coalesce(liked_value, false) then"
  },
  {
    "name": "set_beta_synthetic_activity_interaction",
    "old": "  if coalesce(enabled_value, false) then",
    "new": "  -- Personal blocks stop new public interactions, not removal or private choices.\n  if coalesce(enabled_value, false) and clean_interaction in ('like', 'rsvp')\n    and exists (\n      select 1 from public.beta_synthetic_activities target_activity\n      left join public.beta_synthetic_activities parent_activity\n        on target_activity.activity_type = 'post_comment'\n        and parent_activity.id = target_activity.parent_activity_id\n      join public.beta_synthetic_profile_interactions own_block\n        on own_block.user_id = current_user_id\n        and own_block.interaction_type = 'block'\n        and (\n          own_block.profile_id = target_activity.actor_profile_id\n          or own_block.profile_id = parent_activity.actor_profile_id\n        )\n      where target_activity.id = activity_id_value\n    ) then\n    raise exception 'AI test content is not available.' using errcode = '42501';\n  end if;\n\n  if coalesce(enabled_value, false) then"
  }
];
function validateCandidate(before, after, sql) {
  assert.equal(hash(sql), SOURCE_SHA);
  const clean = structuredClone(after), counts = REPLACEMENTS.map(() => 0);
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string') {
        let text = value;
        REPLACEMENTS.forEach((p, index) => {
          if (text.includes('FUNCTION public.' + p.name + '(') && text.includes(p.new)) {
            assert.equal(text.split(p.new).length, 2);
            text = text.replace(p.new, p.old); counts[index]++;
          }
        });
        node[key] = text;
      } else if (value && typeof value === 'object') walk(value);
    }
  }
  walk(clean);
  assert.ok(counts.every(n => n >= 1), 'Every intended clause must be present');
  assert.deepEqual(clean, before, 'Only six exact clauses in five write functions may change; all other schema/data/grants/ledger unchanged');
}
module.exports = { SOURCE_SHA, REPLACEMENTS, validateCandidate };
