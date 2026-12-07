const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];
const jsonMode = process.argv.includes("--json");

function loadLocalTargetContext() {
  const envPath = path.join(root, ".env.local");
  if (!fs.existsSync(envPath)) return;

  const allowedKeys = new Set([
    "SUPABASE_TARGET_PROJECT_REF",
    "SUPABASE_TARGET_DB_HOST",
  ]);

  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(line);
    if (!match || !allowedKeys.has(match[1]) || process.env[match[1]]) continue;

    let value = match[2].trim();
    if (
      value.length >= 2
      && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

loadLocalTargetContext();

const sql = `
WITH unavailable_profiles AS (
  SELECT user_id
  FROM profiles
  WHERE deleted_at IS NOT NULL
    OR status IN ('deleted', 'hidden', 'suspended')
    OR coalesce(is_synthetic_user, false) = true
),
launch_members AS (
  SELECT user_id
  FROM profiles
  WHERE role = 'member'
    AND status = 'active'
    AND deleted_at IS NULL
    AND coalesce(is_synthetic_user, false) = false
    AND coalesce(is_internal_test_account, false) = false
    AND profile_completed_at IS NOT NULL
    AND coalesce(completion_score, 0) >= 70
    AND public.has_current_legal_consents(user_id)
),
counts(label, count_value) AS (
  VALUES
    ('real_active_profiles', (SELECT count(*)::text FROM profiles WHERE role = 'member' AND coalesce(is_synthetic_user, false) = false AND coalesce(is_internal_test_account, false) = false AND status = 'active' AND deleted_at IS NULL AND profile_completed_at IS NOT NULL AND coalesce(completion_score, 0) >= 70)),
    ('real_profiles_with_current_legal_consents', (SELECT count(*)::text FROM profiles p WHERE p.role = 'member' AND coalesce(p.is_synthetic_user, false) = false AND coalesce(p.is_internal_test_account, false) = false AND p.status = 'active' AND p.deleted_at IS NULL AND public.has_current_legal_consents(p.user_id))),
    ('real_incomplete_profiles', (SELECT count(*)::text FROM profiles WHERE role = 'member' AND coalesce(is_synthetic_user, false) = false AND coalesce(is_internal_test_account, false) = false AND status = 'incomplete' AND deleted_at IS NULL)),
    ('real_profile_photos_approved', (SELECT count(DISTINCT p.user_id)::text FROM profile_photos pp JOIN profiles p ON p.user_id = pp.user_id WHERE p.role = 'member' AND coalesce(p.is_synthetic_user, false) = false AND coalesce(p.is_internal_test_account, false) = false AND p.status = 'active' AND p.deleted_at IS NULL AND p.profile_completed_at IS NOT NULL AND coalesce(p.completion_score, 0) >= 70 AND pp.status = 'approved' AND pp.deleted_at IS NULL)),
    ('beta_invites', (SELECT count(*)::text FROM beta_invites WHERE status IN ('pending', 'accepted'))),
    ('human_verified_beta_sessions', (
      SELECT count(*)::text
      FROM beta_invites bi
      JOIN launch_members lm ON lm.user_id = bi.accepted_by
      JOIN profiles verifier ON verifier.user_id::text = nullif(bi.metadata ->> 'human_session_verified_by', '')
      WHERE bi.status = 'accepted'
        AND bi.metadata ->> 'human_session_status' = 'passed'
        AND nullif(bi.metadata ->> 'human_session_verified_at', '') IS NOT NULL
        AND length(btrim(coalesce(bi.metadata ->> 'human_session_device', ''))) >= 2
        AND length(btrim(coalesce(bi.metadata ->> 'human_session_build', ''))) >= 2
        AND length(btrim(coalesce(bi.metadata ->> 'human_session_evidence', ''))) >= 20
        AND verifier.role IN ('admin', 'super_admin')
        AND verifier.status = 'active'
        AND verifier.deleted_at IS NULL
        AND coalesce(verifier.is_synthetic_user, false) = false
        AND coalesce(verifier.is_internal_test_account, false) = false
    )),
    ('active_media_assets_with_unavailable_owners', (SELECT count(*)::text FROM media_assets ma WHERE ma.deleted_at IS NULL AND ma.status IN ('pending', 'approved') AND ma.owner_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_profile_photos_with_unavailable_owners', (SELECT count(*)::text FROM profile_photos pp WHERE pp.deleted_at IS NULL AND pp.status IN ('pending', 'approved') AND pp.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_profile_photos_with_unavailable_media', (SELECT count(*)::text FROM profile_photos pp WHERE pp.deleted_at IS NULL AND pp.status IN ('pending', 'approved') AND pp.media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets ma WHERE ma.id = pp.media_asset_id AND ma.deleted_at IS NULL AND ma.owner_id = pp.user_id))),
    ('active_profile_verifications_with_unavailable_owners', (SELECT count(*)::text FROM profile_verifications pv WHERE pv.deleted_at IS NULL AND pv.status IN ('pending', 'approved') AND pv.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_profile_verifications_with_unavailable_media', (SELECT count(*)::text FROM profile_verifications pv WHERE pv.deleted_at IS NULL AND pv.status IN ('pending', 'approved') AND pv.selfie_media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets ma WHERE ma.id = pv.selfie_media_asset_id AND ma.deleted_at IS NULL AND ma.owner_id = pv.user_id))),
    ('unsafe_user_settings_for_unavailable_profiles', (SELECT count(*)::text FROM user_settings us WHERE us.user_id IN (SELECT user_id FROM unavailable_profiles) AND (us.profile_visibility <> 'none' OR coalesce(us.show_online_status, true) = true OR coalesce(us.show_read_receipts, true) = true OR us.message_permission <> 'nobody'))),
    ('account_detail_rows_for_unavailable_profiles', ((SELECT count(*) FROM user_locations WHERE user_id IN (SELECT user_id FROM unavailable_profiles)) + (SELECT count(*) FROM kurdish_culture_info WHERE user_id IN (SELECT user_id FROM unavailable_profiles)) + (SELECT count(*) FROM dating_preferences WHERE user_id IN (SELECT user_id FROM unavailable_profiles)) + (SELECT count(*) FROM onboarding_events WHERE user_id IN (SELECT user_id FROM unavailable_profiles)))::text),
    ('hidden_synthetic_profiles', (SELECT count(*)::text FROM profiles WHERE is_synthetic_user = true AND status = 'hidden' AND deleted_at IS NULL)),
    ('synthetic_public_profile_leaks', (SELECT count(*)::text FROM profiles p LEFT JOIN user_settings s ON s.user_id = p.user_id WHERE p.is_synthetic_user = true AND p.deleted_at IS NULL AND (p.status <> 'hidden' OR p.profile_visibility <> 'none' OR coalesce(s.profile_visibility, 'none') <> 'none'))),
    ('dating_actions', (SELECT count(*)::text FROM dating_actions da WHERE da.actor_id IN (SELECT user_id FROM launch_members) AND da.target_id IN (SELECT user_id FROM launch_members))),
    ('automated_launch_activity_markers', (
      (SELECT count(*) FROM messages m WHERE m.deleted_at IS NULL AND m.sender_id IN (SELECT user_id FROM launch_members) AND (m.body ILIKE '%KurdLove QA write smoke%' OR m.body ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM posts p WHERE p.deleted_at IS NULL AND p.author_id IN (SELECT user_id FROM launch_members) AND (p.body ILIKE '%KurdLove QA write smoke%' OR p.body ILIKE '%KurdLove lifecycle smoke%' OR 'qa-write-smoke' = ANY(coalesce(p.hashtags, '{}'))))
      + (SELECT count(*) FROM post_comments pc WHERE pc.deleted_at IS NULL AND pc.author_id IN (SELECT user_id FROM launch_members) AND (pc.body ILIKE '%KurdLove QA write smoke%' OR pc.body ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM stories s WHERE s.deleted_at IS NULL AND s.author_id IN (SELECT user_id FROM launch_members) AND (coalesce(s.caption, '') ILIKE '%KurdLove QA write smoke%' OR coalesce(s.caption, '') ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM questions q WHERE q.deleted_at IS NULL AND q.author_id IN (SELECT user_id FROM launch_members) AND (q.title ILIKE '%KurdLove QA write smoke%' OR q.title ILIKE '%KurdLove lifecycle smoke%' OR q.body ILIKE '%KurdLove QA write smoke%' OR q.body ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM answers a WHERE a.deleted_at IS NULL AND a.author_id IN (SELECT user_id FROM launch_members) AND (a.body ILIKE '%KurdLove QA write smoke%' OR a.body ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM events e WHERE e.deleted_at IS NULL AND e.organizer_id IN (SELECT user_id FROM launch_members) AND (e.title ILIKE '%KurdLove QA write smoke%' OR e.title ILIKE '%KurdLove lifecycle smoke%' OR e.description ILIKE '%KurdLove QA write smoke%' OR e.description ILIKE '%KurdLove lifecycle smoke%'))
      + (SELECT count(*) FROM service_providers sp WHERE sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members) AND (sp.display_name ILIKE '%KurdLove QA write smoke%' OR sp.display_name ILIKE '%KurdLove lifecycle smoke%' OR coalesce(sp.bio, '') ILIKE '%KurdLove QA write smoke%' OR coalesce(sp.bio, '') ILIKE '%KurdLove lifecycle smoke%'))
    )::text),
    ('dating_actions_with_unavailable_profiles', (SELECT count(*)::text FROM dating_actions da WHERE da.actor_id IN (SELECT user_id FROM unavailable_profiles) OR da.target_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_matches', (SELECT count(*)::text FROM matches m WHERE m.unmatched_at IS NULL AND m.user_a_id IN (SELECT user_id FROM launch_members) AND m.user_b_id IN (SELECT user_id FROM launch_members))),
    ('active_matches_with_unavailable_profiles', (SELECT count(*)::text FROM matches m WHERE m.unmatched_at IS NULL AND (m.user_a_id IN (SELECT user_id FROM unavailable_profiles) OR m.user_b_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('conversations', (SELECT count(*)::text FROM conversations c WHERE c.deleted_at IS NULL AND (SELECT count(*) FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id IN (SELECT user_id FROM launch_members)) >= 2 AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id NOT IN (SELECT user_id FROM launch_members)))),
    ('conversations_with_unavailable_profiles', (SELECT count(*)::text FROM conversations c WHERE c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('messages', (SELECT count(*)::text FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.deleted_at IS NULL AND c.deleted_at IS NULL AND m.sender_id IN (SELECT user_id FROM launch_members) AND (SELECT count(*) FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id IN (SELECT user_id FROM launch_members)) >= 2 AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id NOT IN (SELECT user_id FROM launch_members)))),
    ('messages_with_unavailable_profiles', (SELECT count(*)::text FROM messages m WHERE m.deleted_at IS NULL AND (m.sender_id IN (SELECT user_id FROM unavailable_profiles) OR EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = m.conversation_id AND cm.user_id IN (SELECT user_id FROM unavailable_profiles))))),
    ('pending_message_requests', (SELECT count(*)::text FROM message_requests mr WHERE mr.status = 'pending' AND mr.sender_id IN (SELECT user_id FROM launch_members) AND mr.receiver_id IN (SELECT user_id FROM launch_members))),
    ('pending_message_requests_with_unavailable_profiles', (SELECT count(*)::text FROM message_requests mr WHERE mr.status = 'pending' AND (mr.sender_id IN (SELECT user_id FROM unavailable_profiles) OR mr.receiver_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_blocks_with_unavailable_profiles', (SELECT count(*)::text FROM blocks b WHERE b.deleted_at IS NULL AND (b.blocker_id IN (SELECT user_id FROM unavailable_profiles) OR b.blocked_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_profile_hides_with_unavailable_profiles', (SELECT count(*)::text FROM profile_hides ph WHERE ph.deleted_at IS NULL AND (ph.viewer_id IN (SELECT user_id FROM unavailable_profiles) OR ph.hidden_user_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_profile_follows_with_unavailable_profiles', (SELECT count(*)::text FROM profile_follows pf WHERE pf.deleted_at IS NULL AND (pf.follower_id IN (SELECT user_id FROM unavailable_profiles) OR pf.followed_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_profile_connections_with_unavailable_profiles', (SELECT count(*)::text FROM profile_connections pc WHERE pc.deleted_at IS NULL AND (pc.requester_id IN (SELECT user_id FROM unavailable_profiles) OR pc.receiver_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('approved_posts', (SELECT count(*)::text FROM posts p WHERE p.status = 'approved' AND p.deleted_at IS NULL AND p.author_id IN (SELECT user_id FROM launch_members))),
    ('approved_posts_with_unavailable_authors', (SELECT count(*)::text FROM posts p WHERE p.status = 'approved' AND p.deleted_at IS NULL AND p.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_post_comments', (SELECT count(*)::text FROM post_comments pc JOIN posts p ON p.id = pc.post_id WHERE pc.status = 'approved' AND pc.deleted_at IS NULL AND pc.author_id IN (SELECT user_id FROM launch_members) AND p.status = 'approved' AND p.deleted_at IS NULL AND p.author_id IN (SELECT user_id FROM launch_members))),
    ('approved_post_comments_with_unavailable_authors', (SELECT count(*)::text FROM post_comments pc WHERE pc.status = 'approved' AND pc.deleted_at IS NULL AND pc.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_post_comments_on_unavailable_posts', (SELECT count(*)::text FROM post_comments pc JOIN posts p ON p.id = pc.post_id WHERE pc.status = 'approved' AND pc.deleted_at IS NULL AND (p.deleted_at IS NOT NULL OR p.status <> 'approved' OR p.author_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_post_media_on_unavailable_posts', (SELECT count(*)::text FROM post_media pm WHERE pm.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM posts p WHERE p.id = pm.post_id AND p.deleted_at IS NULL AND p.status = 'approved' AND p.author_id NOT IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_post_media_with_unavailable_media_assets', (SELECT count(*)::text FROM post_media pm WHERE pm.deleted_at IS NULL AND pm.media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets ma WHERE ma.id = pm.media_asset_id AND ma.deleted_at IS NULL AND ma.owner_id NOT IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_post_hides_with_unavailable_users', (SELECT count(*)::text FROM post_hides ph WHERE ph.deleted_at IS NULL AND ph.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_post_hides_on_unavailable_posts', (SELECT count(*)::text FROM post_hides ph WHERE ph.deleted_at IS NULL AND NOT public.is_visible_moderation_target('post', ph.post_id))),
    ('post_reactions', (SELECT count(*)::text FROM post_reactions pr JOIN posts p ON p.id = pr.post_id WHERE pr.user_id IN (SELECT user_id FROM launch_members) AND p.status = 'approved' AND p.deleted_at IS NULL AND p.author_id IN (SELECT user_id FROM launch_members))),
    ('post_reactions_with_unavailable_users', (SELECT count(*)::text FROM post_reactions pr WHERE pr.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('post_reactions_on_unavailable_posts', (SELECT count(*)::text FROM post_reactions pr JOIN posts p ON p.id = pr.post_id WHERE p.deleted_at IS NOT NULL OR p.status <> 'approved' OR p.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('active_stories', (SELECT count(*)::text FROM stories s WHERE s.status = 'approved' AND s.deleted_at IS NULL AND s.expires_at > now() AND s.author_id IN (SELECT user_id FROM launch_members))),
    ('active_stories_with_unavailable_authors', (SELECT count(*)::text FROM stories s WHERE s.status = 'approved' AND s.deleted_at IS NULL AND s.expires_at > now() AND s.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('story_reactions_with_unavailable_users', (SELECT count(*)::text FROM story_reactions sr WHERE sr.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('story_reactions_on_unavailable_stories', (SELECT count(*)::text FROM story_reactions sr JOIN stories s ON s.id = sr.story_id WHERE s.deleted_at IS NOT NULL OR s.status <> 'approved' OR s.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('story_views_with_unavailable_viewers', (SELECT count(*)::text FROM story_views sv WHERE sv.viewer_id IN (SELECT user_id FROM unavailable_profiles))),
    ('story_views_on_unavailable_stories', (SELECT count(*)::text FROM story_views sv JOIN stories s ON s.id = sv.story_id WHERE s.deleted_at IS NOT NULL OR s.status <> 'approved' OR s.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_questions', (SELECT count(*)::text FROM questions q WHERE q.status = 'approved' AND q.deleted_at IS NULL AND q.author_id IN (SELECT user_id FROM launch_members))),
    ('approved_questions_with_unavailable_authors', (SELECT count(*)::text FROM questions q WHERE q.status = 'approved' AND q.deleted_at IS NULL AND q.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_answers', (SELECT count(*)::text FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.status = 'approved' AND a.deleted_at IS NULL AND a.author_id IN (SELECT user_id FROM launch_members) AND q.status = 'approved' AND q.deleted_at IS NULL AND q.author_id IN (SELECT user_id FROM launch_members))),
    ('approved_answers_with_unavailable_authors', (SELECT count(*)::text FROM answers a WHERE a.status = 'approved' AND a.deleted_at IS NULL AND a.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_answers_on_unavailable_questions', (SELECT count(*)::text FROM answers a JOIN questions q ON q.id = a.question_id WHERE a.status = 'approved' AND a.deleted_at IS NULL AND (q.deleted_at IS NOT NULL OR q.status <> 'approved' OR q.author_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('answer_reactions_with_unavailable_users', (SELECT count(*)::text FROM answer_reactions ar WHERE ar.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('answer_reactions_on_unavailable_answers', (SELECT count(*)::text FROM answer_reactions ar JOIN answers a ON a.id = ar.answer_id JOIN questions q ON q.id = a.question_id WHERE a.deleted_at IS NOT NULL OR a.status <> 'approved' OR q.deleted_at IS NOT NULL OR q.status <> 'approved' OR a.author_id IN (SELECT user_id FROM unavailable_profiles) OR q.author_id IN (SELECT user_id FROM unavailable_profiles))),
    ('upcoming_events', (SELECT count(*)::text FROM events e WHERE e.status = 'approved' AND e.deleted_at IS NULL AND e.starts_at > now() AND e.organizer_id IN (SELECT user_id FROM launch_members))),
    ('upcoming_events_with_unavailable_organizers', (SELECT count(*)::text FROM events e WHERE e.status = 'approved' AND e.deleted_at IS NULL AND e.starts_at > now() AND e.organizer_id IN (SELECT user_id FROM unavailable_profiles))),
    ('event_rsvps', (SELECT count(*)::text FROM event_rsvps er JOIN events e ON e.id = er.event_id WHERE er.user_id IN (SELECT user_id FROM launch_members) AND e.status = 'approved' AND e.deleted_at IS NULL AND e.organizer_id IN (SELECT user_id FROM launch_members))),
    ('event_rsvps_with_unavailable_users', (SELECT count(*)::text FROM event_rsvps er WHERE er.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('event_rsvps_on_unavailable_events', (SELECT count(*)::text FROM event_rsvps er JOIN events e ON e.id = er.event_id WHERE e.deleted_at IS NOT NULL OR e.status <> 'approved' OR e.organizer_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_service_providers', (SELECT count(*)::text FROM service_providers sp WHERE sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members))),
    ('approved_service_providers_with_unavailable_owners', (SELECT count(*)::text FROM service_providers sp WHERE sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_services', (SELECT count(*)::text FROM services s JOIN service_providers sp ON sp.id = s.provider_id WHERE s.status = 'approved' AND s.deleted_at IS NULL AND sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members))),
    ('approved_services_with_unavailable_provider_owners', (SELECT count(*)::text FROM services s JOIN service_providers sp ON sp.id = s.provider_id WHERE s.status = 'approved' AND s.deleted_at IS NULL AND (sp.deleted_at IS NOT NULL OR sp.status <> 'approved' OR sp.owner_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('live_service_listings', (SELECT count(*)::text FROM service_listings sl JOIN service_providers sp ON sp.id = sl.provider_id WHERE sl.status = 'active' AND sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members))),
    ('live_service_listings_with_unavailable_provider_owners', (SELECT count(*)::text FROM service_listings sl JOIN service_providers sp ON sp.id = sl.provider_id WHERE sl.status IN ('active', 'pending_payment') AND (sp.deleted_at IS NOT NULL OR sp.status <> 'approved' OR sp.owner_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('live_service_listings_with_unavailable_payments', (SELECT count(*)::text FROM service_listings sl JOIN service_providers sp ON sp.id = sl.provider_id WHERE sl.status IN ('active', 'pending_payment') AND sl.payment_transaction_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt.id = sl.payment_transaction_id AND pt.user_id = sp.owner_id AND pt.status IN ('pending', 'processing', 'requires_action', 'succeeded') AND pt.user_id NOT IN (SELECT user_id FROM unavailable_profiles)))),
    ('active_service_listings_without_succeeded_payment', (SELECT count(*)::text FROM service_listings sl JOIN service_providers sp ON sp.id = sl.provider_id WHERE sl.status = 'active' AND (sl.payment_transaction_id IS NULL OR NOT EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt.id = sl.payment_transaction_id AND pt.user_id = sp.owner_id AND pt.status = 'succeeded' AND pt.user_id NOT IN (SELECT user_id FROM unavailable_profiles))))),
    ('service_contacts', (SELECT count(*)::text FROM service_contacts sc JOIN services s ON s.id = sc.service_id JOIN service_providers sp ON sp.id = s.provider_id WHERE sc.requester_id IN (SELECT user_id FROM launch_members) AND s.status = 'approved' AND s.deleted_at IS NULL AND sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members))),
    ('service_contacts_with_unavailable_requesters', (SELECT count(*)::text FROM service_contacts sc WHERE sc.requester_id IN (SELECT user_id FROM unavailable_profiles))),
    ('service_contacts_with_unavailable_provider_owners', (SELECT count(*)::text FROM service_contacts sc JOIN services s ON s.id = sc.service_id JOIN service_providers sp ON sp.id = s.provider_id WHERE sp.deleted_at IS NOT NULL OR sp.status <> 'approved' OR sp.owner_id IN (SELECT user_id FROM unavailable_profiles))),
    ('service_gallery_on_unavailable_services', (SELECT count(*)::text FROM service_gallery sg WHERE NOT public.is_visible_saved_item('service', sg.service_id))),
    ('service_gallery_with_unavailable_media_assets', (SELECT count(*)::text FROM service_gallery sg WHERE sg.media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets ma WHERE ma.id = sg.media_asset_id AND ma.deleted_at IS NULL AND ma.owner_id NOT IN (SELECT user_id FROM unavailable_profiles)))),
    ('approved_service_reviews', (SELECT count(*)::text FROM service_reviews sr JOIN services s ON s.id = sr.service_id JOIN service_providers sp ON sp.id = s.provider_id WHERE sr.status = 'approved' AND sr.deleted_at IS NULL AND sr.reviewer_id IN (SELECT user_id FROM launch_members) AND s.status = 'approved' AND s.deleted_at IS NULL AND sp.status = 'approved' AND sp.deleted_at IS NULL AND sp.owner_id IN (SELECT user_id FROM launch_members))),
    ('approved_service_reviews_with_unavailable_reviewers', (SELECT count(*)::text FROM service_reviews sr WHERE sr.status = 'approved' AND sr.deleted_at IS NULL AND sr.reviewer_id IN (SELECT user_id FROM unavailable_profiles))),
    ('approved_service_reviews_with_unavailable_provider_owners', (SELECT count(*)::text FROM service_reviews sr JOIN services s ON s.id = sr.service_id JOIN service_providers sp ON sp.id = s.provider_id WHERE sr.status = 'approved' AND sr.deleted_at IS NULL AND (sp.deleted_at IS NOT NULL OR sp.status <> 'approved' OR sp.owner_id IN (SELECT user_id FROM unavailable_profiles)))),
    ('notifications', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.user_id IN (SELECT user_id FROM launch_members) AND (NOT (n.data ? 'actorId') OR (n.data->>'actorId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (n.data->>'actorId')::uuid IN (SELECT user_id FROM launch_members))))),
    ('paid_memberships', (SELECT count(*)::text FROM memberships WHERE tier <> 'free' OR status IN ('active', 'restored'))),
    ('paid_memberships_with_unavailable_profiles', (SELECT count(*)::text FROM memberships m WHERE (m.tier <> 'free' OR m.status IN ('active', 'restored')) AND m.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('premium_visibility_without_paid_membership', (SELECT count(*)::text FROM (SELECT user_id FROM profiles WHERE profile_visibility = 'premium' UNION SELECT user_id FROM user_settings WHERE profile_visibility = 'premium') premium_profiles WHERE NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = premium_profiles.user_id AND m.tier IN ('premium', 'gold') AND m.status IN ('active', 'restored')))),
    ('open_payment_transactions', (SELECT count(*)::text FROM payment_transactions WHERE status IN ('pending', 'processing', 'requires_action'))),
    ('open_payment_transactions_without_active_real_user', (SELECT count(*)::text FROM payment_transactions pt LEFT JOIN profiles p ON p.user_id = pt.user_id WHERE pt.status IN ('pending', 'processing', 'requires_action') AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR coalesce(p.is_synthetic_user, false) = true))),
    ('message_read_receipts_with_unavailable_users', (SELECT count(*)::text FROM message_read_receipts mrr WHERE mrr.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('message_read_receipts_on_unavailable_messages', (SELECT count(*)::text FROM message_read_receipts mrr WHERE NOT EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = mrr.message_id AND m.deleted_at IS NULL AND c.deleted_at IS NULL AND m.sender_id NOT IN (SELECT user_id FROM unavailable_profiles) AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id IN (SELECT user_id FROM unavailable_profiles))))),
    ('active_message_attachments_on_unavailable_messages', (SELECT count(*)::text FROM message_attachments ma WHERE ma.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ma.message_id AND m.deleted_at IS NULL AND c.deleted_at IS NULL AND m.sender_id NOT IN (SELECT user_id FROM unavailable_profiles) AND NOT EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id IN (SELECT user_id FROM unavailable_profiles))))),
    ('active_message_attachments_with_unavailable_media', (SELECT count(*)::text FROM message_attachments ma WHERE ma.deleted_at IS NULL AND ma.media_asset_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_assets asset WHERE asset.id = ma.media_asset_id AND asset.deleted_at IS NULL AND asset.owner_id NOT IN (SELECT user_id FROM unavailable_profiles)))),
    ('notifications_to_unavailable_profiles', (SELECT count(*)::text FROM notifications n LEFT JOIN profiles p ON p.user_id = n.user_id WHERE n.deleted_at IS NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR coalesce(p.is_synthetic_user, false) = true))),
    ('notifications_with_unavailable_actors', (SELECT count(*)::text FROM notifications n LEFT JOIN profiles p ON p.user_id = CASE WHEN n.data->>'actorId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'actorId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data ? 'actorId' AND n.data->>'actorId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR coalesce(p.is_synthetic_user, false) = true))),
    ('invalid_notification_actor_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data ? 'actorId' AND coalesce(n.data->>'actorId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('orphan_profile_notifications', (SELECT count(*)::text FROM notifications n LEFT JOIN profiles p ON p.user_id = CASE WHEN n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'entityId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'profile' AND n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR coalesce(p.is_synthetic_user, false) = true))),
    ('invalid_profile_notification_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'profile' AND coalesce(n.data->>'entityId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('orphan_post_notifications', (SELECT count(*)::text FROM notifications n LEFT JOIN posts p ON p.id = CASE WHEN n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'entityId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'post' AND n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (p.id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'approved'))),
    ('invalid_post_notification_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'post' AND coalesce(n.data->>'entityId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('orphan_question_notifications', (SELECT count(*)::text FROM notifications n LEFT JOIN questions q ON q.id = CASE WHEN n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'entityId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'question' AND n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (q.id IS NULL OR q.deleted_at IS NOT NULL OR q.status <> 'approved'))),
    ('invalid_question_notification_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'question' AND coalesce(n.data->>'entityId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('orphan_event_notifications', (SELECT count(*)::text FROM notifications n LEFT JOIN events e ON e.id = CASE WHEN n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'entityId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'event' AND n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (e.id IS NULL OR e.deleted_at IS NOT NULL OR e.status <> 'approved'))),
    ('invalid_event_notification_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'event' AND coalesce(n.data->>'entityId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('orphan_service_notifications', (SELECT count(*)::text FROM notifications n LEFT JOIN service_providers sp ON sp.id = CASE WHEN n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (n.data->>'entityId')::uuid ELSE NULL END WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'service' AND n.data->>'entityId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND (sp.id IS NULL OR sp.deleted_at IS NOT NULL OR sp.status <> 'approved'))),
    ('invalid_service_notification_ids', (SELECT count(*)::text FROM notifications n WHERE n.deleted_at IS NULL AND n.data->>'entityType' = 'service' AND coalesce(n.data->>'entityId', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')),
    ('enabled_push_devices', (SELECT count(*)::text FROM push_devices pd WHERE pd.disabled_at IS NULL AND pd.user_id IN (SELECT user_id FROM launch_members))),
    ('push_devices_for_unavailable_profiles', (SELECT count(*)::text FROM push_devices pd LEFT JOIN profiles p ON p.user_id = pd.user_id WHERE pd.disabled_at IS NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR coalesce(p.is_synthetic_user, false) = true))),
    ('saved_items', (SELECT count(*)::text FROM saved_items)),
    ('saved_items_for_unavailable_profiles', (SELECT count(*)::text FROM saved_items si WHERE si.user_id IN (SELECT user_id FROM unavailable_profiles))),
    ('orphan_saved_items', (SELECT count(*)::text FROM saved_items si WHERE NOT public.is_visible_saved_item(si.item_type, si.item_id))),
    ('pending_reports', (SELECT count(*)::text FROM reports WHERE status = 'pending')),
    ('pending_reports_from_unavailable_reporters', (SELECT count(*)::text FROM reports r WHERE r.status = 'pending' AND r.reporter_id IN (SELECT user_id FROM unavailable_profiles))),
    ('orphan_pending_reports', (SELECT count(*)::text FROM reports r WHERE r.status = 'pending' AND NOT public.is_visible_moderation_target(r.target_type, r.target_id))),
    ('pending_reports_with_invalid_evidence_media', (SELECT count(*)::text FROM reports r WHERE r.status = 'pending' AND EXISTS (SELECT 1 FROM unnest(coalesce(r.evidence_media_asset_ids, '{}'::uuid[])) AS evidence(media_id) WHERE NOT public.is_valid_report_evidence_media(r.reporter_id, evidence.media_id)))),
    ('pending_content_moderation_queue', (SELECT count(*)::text FROM content_moderation_queue WHERE status = 'pending')),
    ('orphan_pending_content_moderation_queue', (SELECT count(*)::text FROM content_moderation_queue cmq WHERE cmq.status = 'pending' AND NOT public.is_visible_moderation_target(cmq.target_type, cmq.target_id))),
    ('service_categories', (SELECT count(*)::text FROM service_categories)),
    ('active_profile_option_groups', (SELECT count(*)::text FROM profile_option_groups WHERE active = true)),
    ('active_profile_options', (SELECT count(*)::text FROM profile_options WHERE active = true)),
    ('active_profile_options_with_inactive_groups', (SELECT count(*)::text FROM profile_options po LEFT JOIN profile_option_groups pog ON pog.slug = po.group_slug WHERE po.active = true AND (pog.slug IS NULL OR pog.active = false))),
    ('active_service_category_options', (SELECT count(*)::text FROM service_category_options WHERE active = true)),
    ('active_event_categories', (SELECT count(*)::text FROM event_categories WHERE active = true)),
    ('active_question_categories', (SELECT count(*)::text FROM question_categories WHERE active = true)),
    ('active_report_categories', (SELECT count(*)::text FROM report_categories WHERE active = true)),
    ('active_invalid_report_categories', (SELECT count(*)::text FROM report_categories WHERE active = true AND (nullif(trim(slug), '') IS NULL OR nullif(trim(label), '') IS NULL OR severity NOT IN ('low', 'medium', 'high', 'critical')))),
    ('active_safety_content_pages', (SELECT count(*)::text FROM safety_content_pages WHERE active = true)),
    ('weak_active_safety_content_pages', (SELECT count(*)::text FROM safety_content_pages WHERE active = true AND (nullif(trim(slug), '') IS NULL OR nullif(trim(title), '') IS NULL OR length(trim(coalesce(body, ''))) < 20))),
    ('active_membership_plans', (SELECT count(*)::text FROM membership_plans WHERE active = true)),
    ('active_preview_membership_plans', (SELECT count(*)::text FROM membership_plans WHERE active = true AND (slug ~* '(preview|demo|test|sample|fake)' OR name ~* '(preview|demo|test|sample|fake)' OR coalesce(description, '') ~* '(preview|demo|test|sample|fake)' OR coalesce(price_label, '') ~* '(preview|demo|test|sample|fake)'))),
    ('active_paid_membership_plans_without_live_provider', (SELECT count(*)::text FROM membership_plans WHERE active = true AND slug <> 'free' AND (coalesce(metadata->>'checkout_mode', '') <> 'live' OR nullif(trim(coalesce(metadata->>'production_payment_provider', '')), '') IS NULL))),
    ('unsafe_feature_flags_enabled', (SELECT count(*)::text FROM feature_flags WHERE enabled = true AND key IN ('payments_enabled', 'push_delivery_enabled', 'story_video_uploads') AND coalesce(metadata->>'production_ready', '') <> 'true')),
    ('active_app_content_blocks', (SELECT count(*)::text FROM app_content_blocks WHERE active = true)),
    ('active_settings_policy_content_blocks', (SELECT count(DISTINCT area)::text FROM app_content_blocks WHERE active = true AND area IN ('settings-help', 'settings-guidelines', 'settings-privacy', 'settings-terms', 'settings-legal'))),
    ('unsafe_active_app_content_blocks', (SELECT count(*)::text FROM app_content_blocks WHERE active = true AND (nullif(trim(slug), '') IS NULL OR nullif(trim(area), '') IS NULL OR nullif(trim(title), '') IS NULL OR length(trim(coalesce(body, ''))) < 10 OR title ~* '(preview|demo|test|sample|fake)' OR body ~* '(preview|demo|test|sample|fake)'))),
    ('active_admin_sessions', (SELECT count(*)::text FROM admin_sessions)),
    ('admin_sessions_with_unavailable_admins', (SELECT count(*)::text FROM admin_sessions s LEFT JOIN profiles p ON p.user_id = s.admin_id WHERE p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true)),
    ('admin_actions_with_unavailable_admins', (SELECT count(*)::text FROM admin_actions aa LEFT JOIN profiles p ON p.user_id = aa.admin_id WHERE aa.admin_id IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('moderation_status_events_with_unavailable_actors', (SELECT count(*)::text FROM moderation_status_events mse LEFT JOIN profiles p ON p.user_id = mse.actor_id WHERE mse.actor_id IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('reports_with_unavailable_resolvers', (SELECT count(*)::text FROM reports r LEFT JOIN profiles p ON p.user_id = r.resolved_by WHERE r.resolved_by IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('moderation_queue_with_unavailable_reviewers', (SELECT count(*)::text FROM content_moderation_queue cmq LEFT JOIN profiles p ON p.user_id = cmq.reviewed_by WHERE cmq.reviewed_by IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('pending_profile_photo_reviews', (SELECT count(*)::text FROM profile_photo_reviews WHERE status = 'pending')),
    ('orphan_pending_profile_photo_reviews', (SELECT count(*)::text FROM profile_photo_reviews ppr WHERE ppr.status = 'pending' AND (ppr.user_id IN (SELECT user_id FROM unavailable_profiles) OR NOT EXISTS (SELECT 1 FROM profile_photos pp WHERE pp.id = ppr.profile_photo_id AND pp.user_id = ppr.user_id AND pp.deleted_at IS NULL AND pp.status = 'pending')))),
    ('profile_photo_reviews_with_unavailable_reviewers', (SELECT count(*)::text FROM profile_photo_reviews ppr LEFT JOIN profiles p ON p.user_id = ppr.reviewed_by WHERE ppr.reviewed_by IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('profile_photo_rows_with_unavailable_reviewers', (SELECT count(*)::text FROM profile_photos pp LEFT JOIN profiles p ON p.user_id = pp.reviewed_by WHERE pp.reviewed_by IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('profile_verifications_with_unavailable_reviewers', (SELECT count(*)::text FROM profile_verifications pv LEFT JOIN profiles p ON p.user_id = pv.reviewed_by WHERE pv.reviewed_by IS NOT NULL AND (p.user_id IS NULL OR p.deleted_at IS NOT NULL OR p.status <> 'active' OR p.role NOT IN ('admin', 'super_admin') OR coalesce(p.is_synthetic_user, false) = true))),
    ('invalid_active_admin_role_permissions', (SELECT count(*)::text FROM admin_role_permissions arp WHERE arp.active = true AND (arp.role_key NOT IN ('admin', 'super_admin') OR nullif(trim(arp.permission_key), '') IS NULL))),
    ('admin_actions', (SELECT count(*)::text FROM admin_actions))
)
SELECT label, count_value FROM counts ORDER BY label;
`;

function runLinkedDataQuery() {
  const tempDir = fs.mkdtempSync(path.join(root, ".supabase-readiness-"));
  const sqlPath = path.join(tempDir, "readiness.sql");
  fs.writeFileSync(sqlPath, sql, "utf8");

  const useDirectTarget = Boolean(
    process.env.SUPABASE_TARGET_PROJECT_REF && process.env.SUPABASE_TARGET_DB_HOST,
  );
  const result = useDirectTarget
    ? spawnSync(process.execPath, [path.join(root, "scripts", "supabase-target-read-query.cjs"), "--file", sqlPath], {
      cwd: root,
      shell: false,
      encoding: "utf8",
      env: process.env,
    })
    : spawnSync(`supabase db query --linked --file "${sqlPath}"`, {
      cwd: root,
      shell: true,
      encoding: "utf8",
    });

  fs.rmSync(tempDir, { recursive: true, force: true });

  if (result.status !== 0) {
    failures.push(useDirectTarget
      ? "Could not query the configured Supabase target through the read-only database connection."
      : "Could not query linked Supabase production data. Run `supabase link` and make sure Supabase CLI auth can access the production project.");
    if (result.error?.message) failures.push(result.error.message);
    if (result.stderr?.trim()) failures.push(result.stderr.trim());
    if (result.stdout?.trim()) failures.push(result.stdout.trim());
    return { ok: false, counts: new Map() };
  }

  try {
    const parsed = JSON.parse(result.stdout);
    return {
      ok: true,
      counts: new Map((parsed.rows ?? []).map((row) => [String(row.label), Number(row.count_value ?? 0)])),
    };
  } catch {
    failures.push("Could not parse linked Supabase data readiness output.");
    return { ok: false, counts: new Map() };
  }
}

const minimums = [
  ["real_active_profiles", 10, "Create and complete more launch-ready real user profiles."],
  ["real_profiles_with_current_legal_consents", 10, "Have at least 10 real launch users accept every current legal policy version."],
  ["real_profile_photos_approved", 10, "Approve at least one real profile photo for each launch-ready profile."],
  ["human_verified_beta_sessions", 10, "Have 10 consenting adults complete assigned tests on their own devices, then record device, build, and evidence in admin."],
  ["dating_actions", 1, "Have real users perform swipes/likes/passes through the app."],
  ["active_matches", 1, "Create at least one real mutual match."],
  ["conversations", 1, "Create at least one real conversation."],
  ["messages", 1, "Send at least one real message."],
  ["pending_message_requests", 1, "Create at least one real pending message request."],
  ["approved_posts", 5, "Publish more real feed posts."],
  ["approved_post_comments", 1, "Add real comments on posts."],
  ["post_reactions", 1, "Add real post reactions."],
  ["active_stories", 1, "Add a real story that has not expired."],
  ["approved_questions", 1, "Publish at least one real question."],
  ["approved_answers", 1, "Publish at least one real answer."],
  ["upcoming_events", 1, "Publish at least one real upcoming event."],
  ["event_rsvps", 1, "Add at least one real event RSVP."],
  ["approved_service_providers", 1, "Approve at least one real service provider."],
  ["approved_services", 1, "Publish at least one real service."],
  ["live_service_listings", 1, "Activate at least one real service listing."],
  ["service_contacts", 1, "Create at least one real service contact request."],
  ["approved_service_reviews", 1, "Add at least one real service review."],
  ["notifications", 1, "Trigger at least one real notification event."],
  ["enabled_push_devices", 1, "Register at least one native push device."],
  ["service_categories", 1, "Keep service categories populated."],
  ["active_profile_option_groups", 10, "Keep real profile option groups populated."],
  ["active_profile_options", 50, "Keep real profile/onboarding options populated."],
  ["active_service_category_options", 1, "Keep active service category options populated."],
  ["active_event_categories", 1, "Keep active event categories populated."],
  ["active_question_categories", 1, "Keep active question categories populated."],
  ["active_report_categories", 1, "Keep active report categories populated."],
  ["active_safety_content_pages", 1, "Keep active safety content pages populated."],
  ["active_membership_plans", 1, "Keep at least the free membership plan active."],
  ["active_app_content_blocks", 1, "Keep app content blocks populated."],
  ["active_settings_policy_content_blocks", 5, "Publish active app content blocks for settings-help, settings-guidelines, settings-privacy, settings-terms, and settings-legal."],
  ["admin_actions", 1, "Keep admin audit actions populated."],
];

const queryResult = runLinkedDataQuery();
const counts = queryResult.counts;
const zeroToleranceCounts = [
  ["automated_launch_activity_markers", "Automated smoke-test content must never count as launch activity."],
  ["notifications_to_unavailable_profiles", "Notifications must only target active real profiles."],
  ["active_media_assets_with_unavailable_owners", "Active media assets must belong to available profiles."],
  ["active_profile_photos_with_unavailable_owners", "Active profile photos must belong to available profiles."],
  ["active_profile_photos_with_unavailable_media", "Active profile photos must point to available media assets owned by the same profile."],
  ["active_profile_verifications_with_unavailable_owners", "Active verification rows must belong to available profiles."],
  ["active_profile_verifications_with_unavailable_media", "Active verification rows must point to available media assets owned by the same profile."],
  ["unsafe_user_settings_for_unavailable_profiles", "Unavailable profiles must have private/offline settings."],
  ["account_detail_rows_for_unavailable_profiles", "Unavailable profiles must not keep discovery or onboarding detail rows."],
  ["dating_actions_with_unavailable_profiles", "Dating actions must not involve unavailable profiles."],
  ["active_matches_with_unavailable_profiles", "Active matches must not involve unavailable profiles."],
  ["conversations_with_unavailable_profiles", "Active conversations must not include unavailable profiles."],
  ["messages_with_unavailable_profiles", "Visible messages must not include unavailable profiles."],
  ["pending_message_requests_with_unavailable_profiles", "Pending message requests must not involve unavailable profiles."],
  ["active_blocks_with_unavailable_profiles", "Active blocks must not involve unavailable profiles."],
  ["active_profile_hides_with_unavailable_profiles", "Active profile hides must not involve unavailable profiles."],
  ["active_profile_follows_with_unavailable_profiles", "Active follows must not involve unavailable profiles."],
  ["active_profile_connections_with_unavailable_profiles", "Active connections must not involve unavailable profiles."],
  ["approved_posts_with_unavailable_authors", "Approved posts must be owned by available profiles."],
  ["approved_post_comments_with_unavailable_authors", "Approved post comments must be written by available profiles."],
  ["approved_post_comments_on_unavailable_posts", "Approved post comments must point to approved visible posts."],
  ["active_post_media_on_unavailable_posts", "Active post media must point to approved visible posts."],
  ["active_post_media_with_unavailable_media_assets", "Active post media must point to available media assets."],
  ["active_post_hides_with_unavailable_users", "Active post hides must belong to available profiles."],
  ["active_post_hides_on_unavailable_posts", "Active post hides must point to approved visible posts."],
  ["post_reactions_with_unavailable_users", "Post reactions must be made by available profiles."],
  ["post_reactions_on_unavailable_posts", "Post reactions must point to approved visible posts."],
  ["active_stories_with_unavailable_authors", "Active stories must be owned by available profiles."],
  ["story_reactions_with_unavailable_users", "Story reactions must be made by available profiles."],
  ["story_reactions_on_unavailable_stories", "Story reactions must point to approved visible stories."],
  ["story_views_with_unavailable_viewers", "Story views must be made by available profiles."],
  ["story_views_on_unavailable_stories", "Story views must point to approved visible stories."],
  ["approved_questions_with_unavailable_authors", "Approved questions must be owned by available profiles."],
  ["approved_answers_with_unavailable_authors", "Approved answers must be written by available profiles."],
  ["approved_answers_on_unavailable_questions", "Approved answers must point to approved visible questions."],
  ["answer_reactions_with_unavailable_users", "Answer reactions must be made by available profiles."],
  ["answer_reactions_on_unavailable_answers", "Answer reactions must point to approved visible answers."],
  ["upcoming_events_with_unavailable_organizers", "Upcoming events must be organized by available profiles."],
  ["event_rsvps_with_unavailable_users", "Event RSVPs must be made by available profiles."],
  ["event_rsvps_on_unavailable_events", "Event RSVPs must point to approved visible events."],
  ["approved_service_providers_with_unavailable_owners", "Approved service providers must be owned by available profiles."],
  ["approved_services_with_unavailable_provider_owners", "Approved services must belong to available providers."],
  ["live_service_listings_with_unavailable_provider_owners", "Live service listings must belong to available providers."],
  ["live_service_listings_with_unavailable_payments", "Live service listing payments must belong to active real provider owners."],
  ["active_service_listings_without_succeeded_payment", "Active service listings must have a succeeded provider-owner payment."],
  ["service_contacts_with_unavailable_requesters", "Service contacts must not be attached to unavailable requesters."],
  ["service_contacts_with_unavailable_provider_owners", "Service contacts must point to available providers."],
  ["service_gallery_on_unavailable_services", "Service gallery rows must point to visible services or providers."],
  ["service_gallery_with_unavailable_media_assets", "Service gallery rows must point to available media assets."],
  ["approved_service_reviews_with_unavailable_reviewers", "Approved service reviews must be written by available profiles."],
  ["approved_service_reviews_with_unavailable_provider_owners", "Approved service reviews must point to available providers."],
  ["paid_memberships_with_unavailable_profiles", "Paid memberships must belong to active real profiles."],
  ["open_payment_transactions_without_active_real_user", "Open payment transactions must belong to active real profiles."],
  ["message_read_receipts_with_unavailable_users", "Message read receipts must belong to active real profiles."],
  ["message_read_receipts_on_unavailable_messages", "Message read receipts must point to visible conversations and messages."],
  ["active_message_attachments_on_unavailable_messages", "Active message attachments must point to visible conversations and messages."],
  ["active_message_attachments_with_unavailable_media", "Active message attachments must point to available media assets."],
  ["notifications_with_unavailable_actors", "Notification actors must be active real profiles."],
  ["invalid_notification_actor_ids", "Notification actor IDs must be valid UUIDs."],
  ["orphan_profile_notifications", "Profile notifications must point to active real profiles."],
  ["invalid_profile_notification_ids", "Profile notification entity IDs must be valid UUIDs."],
  ["orphan_post_notifications", "Post notifications must point to approved visible posts."],
  ["invalid_post_notification_ids", "Post notification entity IDs must be valid UUIDs."],
  ["orphan_question_notifications", "Question notifications must point to approved visible questions."],
  ["invalid_question_notification_ids", "Question notification entity IDs must be valid UUIDs."],
  ["orphan_event_notifications", "Event notifications must point to approved visible events."],
  ["invalid_event_notification_ids", "Event notification entity IDs must be valid UUIDs."],
  ["orphan_service_notifications", "Service notifications must point to approved visible service providers."],
  ["invalid_service_notification_ids", "Service notification entity IDs must be valid UUIDs."],
  ["push_devices_for_unavailable_profiles", "Enabled push devices must belong to active real profiles."],
  ["saved_items_for_unavailable_profiles", "Saved items must belong to active real profiles."],
  ["orphan_saved_items", "Saved items must point to active visible entities."],
  ["pending_reports_from_unavailable_reporters", "Pending reports must be submitted by available profiles."],
  ["orphan_pending_reports", "Pending reports must point to active visible moderation targets."],
  ["pending_reports_with_invalid_evidence_media", "Pending report evidence media must belong to the reporter and stay available."],
  ["orphan_pending_content_moderation_queue", "Pending moderation queue items must point to active visible targets."],
  ["active_profile_options_with_inactive_groups", "Active profile options must belong to active option groups."],
  ["active_invalid_report_categories", "Active report categories must have valid labels and severity."],
  ["weak_active_safety_content_pages", "Active safety content pages must have usable body copy."],
  ["active_preview_membership_plans", "Preview/demo/test/sample/fake membership plans must not be active."],
  ["active_paid_membership_plans_without_live_provider", "Active paid membership plans must declare live payment provider metadata."],
  ["premium_visibility_without_paid_membership", "Premium-only profile visibility requires an active paid membership row."],
  ["unsafe_feature_flags_enabled", "Payment, push delivery, and story video flags require production_ready metadata before enabling."],
  ["unsafe_active_app_content_blocks", "Active app content blocks must be production copy, not preview/demo/test/sample/fake copy."],
  ["admin_sessions_with_unavailable_admins", "Admin sessions must belong to active real admin profiles."],
  ["admin_actions_with_unavailable_admins", "Admin action actors must be active real admin profiles or anonymized."],
  ["moderation_status_events_with_unavailable_actors", "Moderation status event actors must be active real admins or anonymized."],
  ["reports_with_unavailable_resolvers", "Report resolver IDs must be active real admins or anonymized."],
  ["moderation_queue_with_unavailable_reviewers", "Moderation queue reviewer IDs must be active real admins or anonymized."],
  ["orphan_pending_profile_photo_reviews", "Pending profile photo reviews must point to pending visible profile photos."],
  ["profile_photo_reviews_with_unavailable_reviewers", "Profile photo review reviewer IDs must be active real admins or anonymized."],
  ["profile_photo_rows_with_unavailable_reviewers", "Profile photo reviewer IDs must be active real admins or anonymized."],
  ["profile_verifications_with_unavailable_reviewers", "Profile verification reviewer IDs must be active real admins or anonymized."],
  ["invalid_active_admin_role_permissions", "Active admin role permissions must use supported roles and non-empty permission keys."],
];

if (queryResult.ok) {
  if (!jsonMode) {
    console.log("Supabase production data readiness counts:");
    for (const [label, value] of [...counts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      console.log(`- ${label}: ${value}`);
    }
  }

  const syntheticLeaks = counts.get("synthetic_public_profile_leaks") ?? 0;
  if (syntheticLeaks > 0) {
    failures.push(`${syntheticLeaks} synthetic profile row(s) can still appear public. Synthetic profiles must remain hidden with profile_visibility=none.`);
  }

  for (const [label, action] of zeroToleranceCounts) {
    const value = counts.get(label) ?? 0;
    if (value > 0) {
      failures.push(`${label} is ${value}; expected 0. ${action}`);
    }
  }

  for (const [label, minimum, action] of minimums) {
    const value = counts.get(label) ?? 0;
    if (value < minimum) {
      failures.push(`${label} is ${value}; expected at least ${minimum}. ${action}`);
    }
  }
} else {
  if (!jsonMode) console.log("Supabase production data readiness counts: unavailable (the database query did not complete).\n");
}

if (jsonMode) {
  console.log(JSON.stringify({
    ok: failures.length === 0,
    counts: Object.fromEntries([...counts.entries()].sort(([a], [b]) => a.localeCompare(b))),
    minimums: minimums.map(([label, minimum, action]) => ({ label, minimum, action })),
    zeroTolerance: zeroToleranceCounts.map(([label, action]) => ({ label, expected: 0, action })),
    failures,
  }));
} else if (failures.length > 0) {
  console.error("\nSupabase production data readiness check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
} else {
  console.log("\nSupabase production data readiness check passed.");
}

if (failures.length > 0) process.exitCode = 1;
