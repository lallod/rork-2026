const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
}
if (confirmedProjectRef !== projectRef) {
  throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
}
if (!host || !host.endsWith('.pooler.supabase.com')) {
  throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
}

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!anonKey) throw new Error('Supabase anon key was not found in Windows Credential Manager');
if (!databasePassword) throw new Error('Supabase database credential was not found');

const accountCandidates = [
  {
    key: 'ADMIN',
    email: 'kurdish.designer@gmail.com',
    passwordService: `kurdlove-super-admin-${projectRef}`,
  },
  ...['01', '02', '03'].map((suffix) => ({
    key: `QA-${suffix}`,
    email: `kurdish.designer+qa${suffix}@gmail.com`,
    passwordService: `kurdlove-qa-password-${projectRef}`,
  })),
];

const runId = `${new Date().toISOString().replace(/[-:.TZ]/gu, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
const marker = `[KurdLove AI interaction smoke ${runId}]`;
const clientMessageId = crypto.randomUUID();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, { accessToken, allowFailure = false, ...init } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  const responseText = await response.text();
  let body = null;
  if (responseText) {
    try {
      body = JSON.parse(responseText);
    } catch {
      body = { raw: responseText };
    }
  }
  if (!response.ok && !allowFailure) {
    const detail = body?.message || body?.error_description || body?.hint || body?.details || body?.raw || 'unknown error';
    throw new Error(`${path} failed (${response.status}): ${detail}`);
  }
  return { body, ok: response.ok, status: response.status };
}

async function rpc(session, functionName, payload = {}) {
  const response = await request(`/rest/v1/rpc/${functionName}`, {
    method: 'POST',
    accessToken: session.accessToken,
    body: JSON.stringify(payload),
  });
  return response.body;
}

async function signIn(candidate) {
  const password = new Entry(candidate.passwordService, candidate.email).getPassword();
  if (!password) return null;
  const response = await request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email: candidate.email, password }),
    allowFailure: true,
  });
  if (!response.ok || !response.body?.access_token || !response.body?.user?.id) return null;
  return {
    key: candidate.key,
    id: response.body.user.id,
    accessToken: response.body.access_token,
  };
}

async function chooseActiveSession(client) {
  for (const candidate of accountCandidates) {
    const session = await signIn(candidate);
    if (!session) continue;
    const result = await client.query('select public.is_real_active_profile($1::uuid) as active', [session.id]);
    if (result.rows[0]?.active) return session;
  }
  throw new Error('No stored test credential belongs to a launch-ready real profile');
}

async function chooseSyntheticProfile(client, userId) {
  const result = await client.query(
    `select profile.id
     from public.beta_synthetic_profiles profile
     join public.beta_synthetic_pool_settings settings
       on settings.singleton = true and settings.enabled = true
     where profile.status = 'available'
       and not exists (
         select 1 from public.beta_synthetic_profile_interactions interaction
         where interaction.profile_id = profile.id and interaction.user_id = $1
       )
       and not exists (
         select 1 from public.beta_synthetic_profile_messages message
         where message.profile_id = profile.id and message.sender_id = $1 and message.deleted_at is null
       )
       and not exists (
         select 1 from public.reports report
         where report.reporter_id = $1 and report.target_type = 'profile' and report.target_id = profile.id
       )
       and exists (
         select 1
         from public.synthetic_photo_pool photo
         where photo.identity_key = profile.photo_identity_key
           and photo.image_slot between 0 and 3
           and photo.status = 'available'
           and photo.deleted_at is null
           and nullif(trim(photo.external_url), '') is not null
         group by photo.identity_key
         having count(*) = 4 and count(distinct photo.image_slot) = 4
       )
     order by profile.created_at, profile.id
     limit 1`,
    [userId],
  );
  assert(result.rows[0]?.id, 'No unused visible AI test profile is available for the smoke test');
  return result.rows[0].id;
}

async function chooseSyntheticActivity(client, userId, activityType) {
  const extraGuard = activityType === 'question'
    ? `and not exists (
         select 1 from public.beta_synthetic_question_answers answer
         where answer.question_activity_id = activity.id and answer.author_id = $1
       )`
    : activityType === 'service'
      ? `and not exists (
           select 1 from public.beta_synthetic_service_reviews review
           where review.service_activity_id = activity.id and review.reviewer_id = $1
         )`
      : activityType === 'event'
        ? `and not exists (
             select 1 from public.reports report
             where report.reporter_id = $1 and report.target_type = 'event' and report.target_id = activity.id
           )`
        : '';
  const result = await client.query(
    `select activity.id, activity.actor_profile_id
     from public.beta_synthetic_activities activity
     join public.beta_synthetic_activity_settings settings
       on settings.singleton = true and settings.enabled = true
     join public.beta_synthetic_profiles actor
       on actor.id = activity.actor_profile_id and actor.status = 'available'
     where activity.activity_type = $2
       and activity.status = 'available'
       and activity.visible_to_users = true
       and not exists (
         select 1 from public.beta_synthetic_activity_interactions interaction
         where interaction.activity_id = activity.id and interaction.user_id = $1
       )
       ${extraGuard}
     order by activity.created_at, activity.id
     limit 1`,
    [userId, activityType],
  );
  assert(result.rows[0]?.id, `No unused visible AI test ${activityType} is available for the smoke test`);
  return result.rows[0];
}

function unwrapJsonRows(rows, property) {
  return Array.isArray(rows) ? rows.map((row) => row?.[property]).filter(Boolean) : [];
}

async function runTransactionalAuthenticatedSmoke(client) {
  const memberResult = await client.query(
    `select profile.user_id
     from public.profiles profile
     where public.is_real_active_profile(profile.user_id)
     order by profile.created_at, profile.user_id
     limit 1`,
  );
  const memberId = memberResult.rows[0]?.user_id;
  assert(memberId, 'No launch-ready real profile exists for the transactional smoke test');

  const profileId = await chooseSyntheticProfile(client, memberId);
  const activities = {};
  for (const activityType of ['post', 'post_comment', 'story', 'question', 'event', 'service']) {
    activities[activityType] = await chooseSyntheticActivity(client, memberId, activityType);
  }

  let anonymousWriteRejected = false;
  await client.query('begin');
  try {
    await client.query('set local role anon');
    await client.query(
      `select public.set_beta_synthetic_profile_interaction($1::uuid, 'follow'::text, true)`,
      [profileId],
    );
  } catch {
    anonymousWriteRejected = true;
  } finally {
    await client.query('rollback');
  }
  assert(anonymousWriteRejected, 'Anonymous database role could execute an AI profile write');

  const postId = activities.post.id;
  const commentId = activities.post_comment.id;
  const storyId = activities.story.id;
  const questionId = activities.question.id;
  const eventId = activities.event.id;
  const serviceId = activities.service.id;
  const transactionalClientMessageId = crypto.randomUUID();

  await client.query('begin');
  try {
    await client.query(
      `select
         set_config('request.jwt.claim.sub', $1::text, true),
         set_config('request.jwt.claim.role', 'authenticated', true),
         set_config(
           'request.jwt.claims',
           jsonb_build_object('sub', $1::text, 'role', 'authenticated')::text,
           true
         )`,
      [memberId],
    );
    await client.query('set local role authenticated');
    const identity = await client.query('select auth.uid() as user_id');
    assert(identity.rows[0]?.user_id === memberId, 'Authenticated database role did not receive the selected member identity');

    const activityWrites = [
      [postId, 'like', 'love'],
      [postId, 'save', null],
      [postId, 'hide', null],
      [commentId, 'like', 'like'],
      [storyId, 'view', null],
      [storyId, 'like', 'love'],
      [questionId, 'save', null],
      [eventId, 'save', null],
      [eventId, 'rsvp', null],
      [serviceId, 'save', null],
    ];
    for (const [activityId, interactionType, reaction] of activityWrites) {
      await client.query(
        `select public.set_beta_synthetic_activity_interaction($1::uuid, $2::text, true, $3::text)`,
        [activityId, interactionType, reaction],
      );
    }

    const activityEngagement = await client.query(
      `select * from public.beta_synthetic_activity_engagement($1::uuid[])`,
      [[postId, commentId, storyId, questionId, eventId, serviceId]],
    );
    const postEngagement = activityEngagement.rows.find((row) => row.activity_id === postId);
    const commentEngagement = activityEngagement.rows.find((row) => row.activity_id === commentId);
    const storyEngagement = activityEngagement.rows.find((row) => row.activity_id === storyId);
    const eventEngagement = activityEngagement.rows.find((row) => row.activity_id === eventId);
    assert(postEngagement?.liked && postEngagement?.reaction === 'love' && postEngagement?.saved && postEngagement?.hidden, 'Post interactions were not persisted in the authenticated transaction');
    assert(commentEngagement?.liked, 'Seeded comment like was not persisted in the authenticated transaction');
    assert(storyEngagement?.liked && storyEngagement?.viewed, 'Story interactions were not persisted in the authenticated transaction');
    assert(eventEngagement?.saved && eventEngagement?.rsvp, 'Event interactions were not persisted in the authenticated transaction');

    const savedActivityIds = await client.query(
      `select * from public.beta_synthetic_user_activity_ids('save'::text, null::text)`,
    );
    assert(savedActivityIds.rows.some((row) => row.activity_id === `ai:${postId}`), 'Saved post was not returned for the authenticated member');

    for (const interactionType of ['follow', 'save', 'hide', 'block', 'photo_request', 'superlike']) {
      await client.query(
        `select public.set_beta_synthetic_profile_interaction($1::uuid, $2::text, true)`,
        [profileId, interactionType],
      );
    }
    const profileEngagement = await client.query(
      `select * from public.beta_synthetic_profile_engagement($1::uuid[])`,
      [[profileId]],
    );
    const profileState = profileEngagement.rows[0];
    assert(
      profileState?.followed
        && profileState?.saved
        && profileState?.hidden
        && profileState?.blocked
        && profileState?.photo_access_requested
        && profileState?.dating_action === 'superlike',
      'Profile interactions were not persisted in the authenticated transaction',
    );
    const datingActions = await client.query('select * from public.beta_synthetic_dating_actions()');
    assert(datingActions.rows.some((row) => row.profile_id === profileId && row.action === 'superlike'), 'Synthetic swipe action was not returned');
    await client.query(`select * from public.beta_synthetic_profile_follower_ids($1::uuid)`, [profileId]);
    await client.query(`select * from public.beta_synthetic_user_profile_ids('save'::text)`);

    const answerResult = await client.query(
      `select public.create_beta_synthetic_question_answer($1::uuid, $2::text) as value`,
      [questionId, `${marker} answer`],
    );
    const answerId = answerResult.rows[0]?.value?.id;
    assert(answerId, 'Question answer did not return an id');
    const answers = await client.query(
      `select * from public.beta_synthetic_question_answers($1::uuid, 100)`,
      [questionId],
    );
    assert(answers.rows.some((row) => row.answer?.id === answerId), 'Question answer was not returned');
    const answerCounts = await client.query(
      `select * from public.beta_synthetic_question_answer_counts($1::uuid[])`,
      [[questionId]],
    );
    assert(Number(answerCounts.rows[0]?.answer_count ?? 0) >= 1, 'Question answer count did not update');

    const reviewResult = await client.query(
      `select public.upsert_beta_synthetic_service_review($1::uuid, $2::text, 5) as value`,
      [serviceId, `${marker} review`],
    );
    const reviewId = reviewResult.rows[0]?.value?.id;
    assert(reviewId, 'Service review did not return an id');
    const reviews = await client.query(
      `select * from public.beta_synthetic_service_reviews($1::uuid, 100)`,
      [serviceId],
    );
    assert(reviews.rows.some((row) => row.review?.id === reviewId && row.review?.rating === 5), 'Service review was not returned');
    const reviewStats = await client.query(
      `select * from public.beta_synthetic_service_review_stats($1::uuid[])`,
      [[serviceId]],
    );
    assert(Number(reviewStats.rows[0]?.review_count ?? 0) >= 1, 'Service review statistics did not update');

    const contactResult = await client.query(
      `select public.create_beta_synthetic_service_contact($1::uuid, $2::text, $3::text) as value`,
      [serviceId, 'Smoke test service', `${marker} contact`],
    );
    assert(contactResult.rows[0]?.value?.id, 'Service contact did not return an id');

    const messageResult = await client.query(
      `select public.send_beta_synthetic_profile_message_v2(
         $1::uuid, $2::text, 'text'::text, null::uuid, null::text, null::uuid,
         null::text, null::uuid, null::text, null::text, null::text, $3::uuid
       ) as value`,
      [profileId, `${marker} message`, transactionalClientMessageId],
    );
    const messageId = messageResult.rows[0]?.value?.id;
    assert(messageId, 'Synthetic profile message did not return an id');
    assert(messageResult.rows[0]?.value?.clientMessageId === transactionalClientMessageId, 'Synthetic attempt receipt did not match');
    assert(messageResult.rows[0]?.value?.sourceActivityId === null, 'Synthetic source receipt did not match');
    const duplicateMessage = await client.query(
      `select public.send_beta_synthetic_profile_message_v2(
         $1::uuid, $2::text, 'text'::text, null::uuid, null::text, null::uuid,
         null::text, null::uuid, null::text, null::text, null::text, $3::uuid
       ) as value`,
      [profileId, `${marker} message`, transactionalClientMessageId],
    );
    assert(
      duplicateMessage.rows[0]?.value?.id === messageId
        && duplicateMessage.rows[0]?.value?.text === `${marker} message`,
      'Synthetic profile message idempotency failed',
    );
    await client.query('savepoint synthetic_message_conflict');
    let conflictRejected = false;
    try {
      await client.query(`select public.send_beta_synthetic_profile_message_v2(
        profile_id_value => $1::uuid, body_value => $2::text, client_message_id_value => $3::uuid
      )`, [profileId, `${marker} different content`, transactionalClientMessageId]);
    } catch (error) {
      conflictRejected = error.code === '22023' && /different content/.test(error.message);
    } finally { await client.query('rollback to savepoint synthetic_message_conflict'); }
    assert(conflictRejected, 'Synthetic conflicting attempt was not rejected');
    const messages = await client.query(
      `select * from public.beta_synthetic_profile_messages($1::uuid, 200)`,
      [profileId],
    );
    assert(messages.rows.some((row) => row.message?.id === messageId), 'Synthetic profile message was not returned');
    const conversations = await client.query('select * from public.beta_synthetic_conversations()');
    assert(conversations.rows.some((row) => row.conversation?.id === `ai-chat:${profileId}`), 'Synthetic conversation was not returned');

    const savedItems = await client.query('select * from public.beta_synthetic_saved_items(100)');
    const savedItemsText = JSON.stringify(savedItems.rows);
    for (const savedId of [postId, questionId, eventId, serviceId, profileId]) {
      assert(savedItemsText.includes(savedId), `Saved AI test item ${savedId} was not returned`);
    }

    const report = await client.query(
      `insert into public.reports (
         reporter_id, target_user_id, target_type, target_id, category, reason,
         details, evidence_media_asset_ids, severity
       ) values (
         auth.uid(), null, 'event', $1::uuid, 'other',
         'Automated interaction smoke test', $2::text, '{}'::uuid[], 'low'
       ) returning id`,
      [eventId, marker],
    );
    assert(report.rows[0]?.id, 'Authenticated member could not report AI test event content');

    const deletedAnswer = await client.query(
      `select public.delete_beta_synthetic_question_answer($1::uuid, $2::uuid) as deleted`,
      [questionId, answerId],
    );
    assert(deletedAnswer.rows[0]?.deleted, 'Question answer could not be deleted by its author');
    const deletedReview = await client.query(
      `select public.delete_beta_synthetic_service_review($1::uuid, $2::uuid) as deleted`,
      [serviceId, reviewId],
    );
    assert(deletedReview.rows[0]?.deleted, 'Service review could not be deleted by its author');
  } finally {
    await client.query('rollback');
  }

  const residue = await client.query(
    `select
       (select count(*) from public.reports where details = $1)::int as reports,
       (select count(*) from public.beta_synthetic_service_contacts where message = $2)::int as contacts,
       (select count(*) from public.beta_synthetic_profile_messages where client_message_id = $3::uuid)::int as messages,
       (select count(*) from public.beta_synthetic_question_answers where body = $4)::int as answers,
       (select count(*) from public.beta_synthetic_service_reviews where body = $5)::int as reviews`,
    [marker, `${marker} contact`, transactionalClientMessageId, `${marker} answer`, `${marker} review`],
  );
  assert(Object.values(residue.rows[0] ?? {}).every((count) => count === 0), 'Transactional smoke test left rows behind');

  return {
    mode: 'transactional-authenticated-role',
    anonymousWriteRejected,
  };
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });

  const createdIds = {
    answer: null,
    contact: null,
    message: null,
    report: null,
    review: null,
  };
  const targets = { activities: {}, profile: null };
  let session = null;
  let cleanupVerified = false;

  await client.connect();
  try {
    session = await chooseActiveSession(client).catch(() => null);
    if (!session) {
      const transactionResult = await runTransactionalAuthenticatedSmoke(client);
      cleanupVerified = true;
      console.log(JSON.stringify({
        ok: true,
        projectRef,
        account: null,
        ...transactionResult,
        rolledBack: true,
        verified: [
          'post reactions/save/hide',
          'seeded comment like',
          'story view/like',
          'question save/answer/delete',
          'event save/RSVP/report',
          'service save/review/contact',
          'profile follow/save/hide/block/photo-request/swipe',
          'one-way profile message/idempotency/conversation',
          'saved items',
        ],
      }));
      return;
    }
    targets.profile = await chooseSyntheticProfile(client, session.id);
    for (const activityType of ['post', 'post_comment', 'story', 'question', 'event', 'service']) {
      targets.activities[activityType] = await chooseSyntheticActivity(client, session.id, activityType);
    }

    const anonymousWrite = await request('/rest/v1/rpc/set_beta_synthetic_profile_interaction', {
      method: 'POST',
      body: JSON.stringify({
        profile_id_value: targets.profile,
        interaction_type_value: 'follow',
        enabled_value: true,
      }),
      allowFailure: true,
    });
    assert(!anonymousWrite.ok && [401, 403, 404].includes(anonymousWrite.status), 'Anonymous AI profile write was not rejected');

    const postId = targets.activities.post.id;
    const commentId = targets.activities.post_comment.id;
    const storyId = targets.activities.story.id;
    const questionId = targets.activities.question.id;
    const eventId = targets.activities.event.id;
    const serviceId = targets.activities.service.id;

    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: postId,
      interaction_type_value: 'like',
      enabled_value: true,
      reaction_value: 'love',
    });
    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: postId,
      interaction_type_value: 'save',
      enabled_value: true,
      reaction_value: null,
    });
    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: postId,
      interaction_type_value: 'hide',
      enabled_value: true,
      reaction_value: null,
    });
    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: commentId,
      interaction_type_value: 'like',
      enabled_value: true,
      reaction_value: 'like',
    });
    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: storyId,
      interaction_type_value: 'view',
      enabled_value: true,
      reaction_value: null,
    });
    await rpc(session, 'set_beta_synthetic_activity_interaction', {
      activity_id_value: storyId,
      interaction_type_value: 'like',
      enabled_value: true,
      reaction_value: 'love',
    });
    for (const [activityId, interactionType] of [
      [questionId, 'save'],
      [eventId, 'save'],
      [eventId, 'rsvp'],
      [serviceId, 'save'],
    ]) {
      await rpc(session, 'set_beta_synthetic_activity_interaction', {
        activity_id_value: activityId,
        interaction_type_value: interactionType,
        enabled_value: true,
        reaction_value: null,
      });
    }

    const activityEngagement = await rpc(session, 'beta_synthetic_activity_engagement', {
      activity_ids: [postId, commentId, storyId, questionId, eventId, serviceId],
    });
    const postEngagement = activityEngagement.find((row) => row.activity_id === postId);
    const storyEngagement = activityEngagement.find((row) => row.activity_id === storyId);
    const eventEngagement = activityEngagement.find((row) => row.activity_id === eventId);
    assert(postEngagement?.liked && postEngagement?.reaction === 'love' && postEngagement?.saved && postEngagement?.hidden, 'Post interactions were not persisted');
    assert(storyEngagement?.liked && storyEngagement?.viewed, 'Story interactions were not persisted');
    assert(eventEngagement?.saved && eventEngagement?.rsvp, 'Event save and RSVP were not persisted');

    for (const interactionType of ['follow', 'save', 'hide', 'block', 'photo_request', 'superlike']) {
      await rpc(session, 'set_beta_synthetic_profile_interaction', {
        profile_id_value: targets.profile,
        interaction_type_value: interactionType,
        enabled_value: true,
      });
    }
    const profileEngagement = await rpc(session, 'beta_synthetic_profile_engagement', {
      profile_ids: [targets.profile],
    });
    assert(
      profileEngagement[0]?.followed
        && profileEngagement[0]?.saved
        && profileEngagement[0]?.hidden
        && profileEngagement[0]?.blocked
        && profileEngagement[0]?.photo_access_requested
        && profileEngagement[0]?.dating_action === 'superlike',
      'Profile interactions were not persisted',
    );

    const datingActions = await rpc(session, 'beta_synthetic_dating_actions');
    assert(datingActions.some((row) => row.profile_id === targets.profile && row.action === 'superlike'), 'Synthetic swipe action was not returned');

    const answer = await rpc(session, 'create_beta_synthetic_question_answer', {
      question_activity_id_value: questionId,
      body_value: `${marker} answer`,
    });
    createdIds.answer = answer?.id;
    assert(createdIds.answer, 'Question answer did not return an id');
    const answers = unwrapJsonRows(await rpc(session, 'beta_synthetic_question_answers', {
      question_activity_id_value: questionId,
      result_limit: 100,
    }), 'answer');
    assert(answers.some((item) => item.id === createdIds.answer), 'Question answer was not readable');

    const review = await rpc(session, 'upsert_beta_synthetic_service_review', {
      service_activity_id_value: serviceId,
      body_value: `${marker} review`,
      rating_value: 5,
    });
    createdIds.review = review?.id;
    assert(createdIds.review, 'Service review did not return an id');
    const reviews = unwrapJsonRows(await rpc(session, 'beta_synthetic_service_reviews', {
      service_activity_id_value: serviceId,
      result_limit: 100,
    }), 'review');
    assert(reviews.some((item) => item.id === createdIds.review && item.rating === 5), 'Service review was not readable');

    const contact = await rpc(session, 'create_beta_synthetic_service_contact', {
      service_activity_id_value: serviceId,
      service_name_value: 'Smoke test service',
      message_value: `${marker} contact`,
    });
    createdIds.contact = contact?.id;
    assert(createdIds.contact, 'Service contact did not return an id');

    const sentMessage = await rpc(session, 'send_beta_synthetic_profile_message_v2', {
      profile_id_value: targets.profile,
      body_value: `${marker} message`,
      message_type_value: 'text',
      media_asset_id_value: null,
      media_uri_value: null,
      source_activity_id_value: null,
      shared_entity_type_value: null,
      shared_entity_id_value: null,
      shared_entity_title_value: null,
      shared_entity_image_value: null,
      shared_entity_meta_value: null,
      client_message_id_value: clientMessageId,
    });
    createdIds.message = sentMessage?.id;
    assert(createdIds.message, 'Synthetic profile message did not return an id');
    assert(sentMessage?.clientMessageId === clientMessageId && sentMessage?.sourceActivityId === null, 'Synthetic receipt identity did not match');
    const duplicateMessage = await rpc(session, 'send_beta_synthetic_profile_message_v2', {
      profile_id_value: targets.profile,
      body_value: `${marker} message`,
      message_type_value: 'text',
      media_asset_id_value: null,
      media_uri_value: null,
      source_activity_id_value: null,
      shared_entity_type_value: null,
      shared_entity_id_value: null,
      shared_entity_title_value: null,
      shared_entity_image_value: null,
      shared_entity_meta_value: null,
      client_message_id_value: clientMessageId,
    });
    assert(duplicateMessage?.id === createdIds.message && duplicateMessage?.text === `${marker} message`, 'Synthetic message idempotency failed');
    let conflictRejected = false;
    try {
      await rpc(session, 'send_beta_synthetic_profile_message_v2', {
        profile_id_value: targets.profile, body_value: `${marker} different content`, client_message_id_value: clientMessageId,
      });
    } catch (error) { conflictRejected = /different content/.test(error.message); }
    assert(conflictRejected, 'Synthetic conflicting attempt was not rejected');
    const messages = unwrapJsonRows(await rpc(session, 'beta_synthetic_profile_messages', {
      profile_id_value: targets.profile,
      result_limit: 200,
    }), 'message');
    assert(messages.some((item) => item.id === createdIds.message), 'Synthetic message was not readable');
    const conversations = unwrapJsonRows(await rpc(session, 'beta_synthetic_conversations'), 'conversation');
    assert(conversations.some((item) => item.id === `ai-chat:${targets.profile}`), 'Synthetic conversation was not returned');

    const savedItems = unwrapJsonRows(await rpc(session, 'beta_synthetic_saved_items', { result_limit: 100 }), 'item');
    const savedItemsText = JSON.stringify(savedItems);
    for (const savedId of [postId, questionId, eventId, serviceId, targets.profile]) {
      assert(savedItemsText.includes(savedId), `Saved AI test item ${savedId} was not returned`);
    }

    const reportResponse = await request('/rest/v1/reports?select=id', {
      method: 'POST',
      accessToken: session.accessToken,
      headers: { prefer: 'return=representation' },
      body: JSON.stringify({
        reporter_id: session.id,
        target_user_id: null,
        target_type: 'event',
        target_id: eventId,
        category: 'other',
        reason: 'Automated interaction smoke test',
        details: marker,
        evidence_media_asset_ids: [],
        severity: 'low',
      }),
    });
    createdIds.report = reportResponse.body?.[0]?.id;
    assert(createdIds.report, 'Synthetic event report did not return an id');

    assert(await rpc(session, 'delete_beta_synthetic_question_answer', {
      question_activity_id_value: questionId,
      answer_id_value: createdIds.answer,
    }), 'Question answer could not be deleted by its author');
    assert(await rpc(session, 'delete_beta_synthetic_service_review', {
      service_activity_id_value: serviceId,
      review_id_value: createdIds.review,
    }), 'Service review could not be deleted by its author');

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      account: session.key,
      anonymousWriteRejected: true,
      verified: [
        'post reactions/save/hide',
        'seeded comment like',
        'story view/like',
        'question save/answer/delete',
        'event save/RSVP/report',
        'service save/review/contact',
        'profile follow/save/hide/block/photo-request/swipe',
        'one-way profile message/idempotency/conversation',
        'saved items',
      ],
    }));
  } finally {
    if (session) {
      const activityIds = Object.values(targets.activities).map((target) => target?.id).filter(Boolean);
      const profileIds = targets.profile ? [targets.profile] : [];
      await client.query(
        `delete from public.reports
         where reporter_id = $1 and (id = $2::uuid or details = $3)`,
        [session.id, createdIds.report, marker],
      );
      await client.query(
        `delete from public.beta_synthetic_service_contacts
         where requester_id = $1 and (id = $2::uuid or message = $3)`,
        [session.id, createdIds.contact, `${marker} contact`],
      );
      await client.query(
        `delete from public.beta_synthetic_profile_messages
         where sender_id = $1 and (id = $2::uuid or client_message_id = $3::uuid)`,
        [session.id, createdIds.message, clientMessageId],
      );
      await client.query(
        `delete from public.beta_synthetic_question_answers
         where author_id = $1 and (id = $2::uuid or body = $3)`,
        [session.id, createdIds.answer, `${marker} answer`],
      );
      await client.query(
        `delete from public.beta_synthetic_service_reviews
         where reviewer_id = $1 and (id = $2::uuid or body = $3)`,
        [session.id, createdIds.review, `${marker} review`],
      );
      await client.query(
        `delete from public.beta_synthetic_activity_interactions
         where user_id = $1 and activity_id = any($2::uuid[])`,
        [session.id, activityIds],
      );
      await client.query(
        `delete from public.beta_synthetic_profile_interactions
         where user_id = $1 and profile_id = any($2::uuid[])`,
        [session.id, profileIds],
      );
      const residue = await client.query(
        `select
           (select count(*) from public.reports where reporter_id = $1 and details = $2)::int as reports,
           (select count(*) from public.beta_synthetic_service_contacts where requester_id = $1 and message = $3)::int as contacts,
           (select count(*) from public.beta_synthetic_profile_messages where sender_id = $1 and client_message_id = $4::uuid)::int as messages,
           (select count(*) from public.beta_synthetic_question_answers where author_id = $1 and body = $5)::int as answers,
           (select count(*) from public.beta_synthetic_service_reviews where reviewer_id = $1 and body = $6)::int as reviews`,
        [session.id, marker, `${marker} contact`, clientMessageId, `${marker} answer`, `${marker} review`],
      );
      cleanupVerified = Object.values(residue.rows[0] ?? {}).every((count) => count === 0);
    }
    await client.end();
    if (session && !cleanupVerified) throw new Error('Synthetic interaction smoke cleanup left test rows behind');
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
