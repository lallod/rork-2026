const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const args = new Set(process.argv.slice(2));
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
if (confirmedProjectRef !== projectRef) throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
if (!args.has('--apply') || !args.has('--confirm-cleanup')) throw new Error('Full lifecycle writes require --apply and --confirm-cleanup');

const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
const serviceRoleKey = new Entry('kurdlove-supabase-service-role', projectRef).getPassword();
const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
const adminEmail = 'kurdish.designer@gmail.com';
const adminPassword = new Entry(`kurdlove-super-admin-${projectRef}`, adminEmail).getPassword();
if (!anonKey || !serviceRoleKey || !databasePassword || !adminPassword) throw new Error('One or more required Supabase credentials are missing from Windows Credential Manager');

const baseUrl = `https://${projectRef}.supabase.co`;
const runId = `${new Date().toISOString().replace(/[-:.TZ]/gu, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
const marker = `[KurdLove full lifecycle ${runId}]`;
const legalPolicyVersion = '2026-08-02';
const legalPolicyVersions = {
  terms: legalPolicyVersion,
  privacy: legalPolicyVersion,
  community_guidelines: legalPolicyVersion,
  safety: legalPolicyVersion,
  sensitive_data: legalPolicyVersion,
};
const startedAt = new Date().toISOString();
let currentPhase = 'initialization';
const sharedPassword = `Kl!${crypto.randomBytes(18).toString('base64url')}9a`;
const capacityContenderCount = 12;
const capacityPlaces = 5;
const users = [
  { key: 'LIFE-A', email: `kurdish.designer+life-a-${runId}@gmail.com`, name: 'Lifecycle A', gender: 'female', birthday: '1997-04-12' },
  { key: 'LIFE-B', email: `kurdish.designer+life-b-${runId}@gmail.com`, name: 'Lifecycle B', gender: 'male', birthday: '1995-09-21' },
];
const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function expectFailure(action, message, acceptedStatuses = [400, 401, 403, 409]) {
  try {
    await action();
  } catch (error) {
    assert(acceptedStatuses.includes(error.status), `${message}: unexpected status ${error.status ?? 'unknown'}`);
    return;
  }
  throw new Error(`${message}: request unexpectedly succeeded`);
}

async function observeBoundary(action) {
  try {
    return { allowed: true, value: await action() };
  } catch (error) {
    return { allowed: false, status: error.status ?? null };
  }
}

function errorDetail(body) {
  return body?.message || body?.error_description || body?.hint || body?.details || body?.error || body?.raw || 'unknown error';
}

function messageRpcPayload(recipientId, clientMessageId, body, overrides = {}) {
  return {
    target_user_id: recipientId,
    message_client_id: clientMessageId,
    message_body: body,
    message_kind_value: 'text',
    message_media_asset_id: null,
    message_media_uri: null,
    shared_entity_type_value: null,
    shared_entity_id_value: null,
    shared_entity_title_value: null,
    shared_entity_image_value: null,
    shared_entity_meta_value: {},
    attachment_storage_path: null,
    attachment_media_url: null,
    attachment_media_type: 'image',
    ...overrides,
  };
}

function rpcMessageRow(value) {
  return Array.isArray(value) ? value[0] : value;
}

async function apiRequest(path, { token, key = anonKey, headers, expectedStatus, rawBody, ...init } = {}) {
  const hasJsonBody = rawBody === undefined && init.body !== undefined;
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: key,
      authorization: `Bearer ${token || key}`,
      ...(hasJsonBody ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    ...(rawBody === undefined ? {} : { body: rawBody }),
  });
  const text = await response.text();
  let body = {};
  if (text) {
    try { body = JSON.parse(text); } catch { body = { raw: text }; }
  }
  const accepted = expectedStatus ? response.status === expectedStatus : response.ok;
  if (!accepted) {
    const error = new Error(`${path} failed (${response.status}): ${errorDetail(body)}`);
    error.status = response.status;
    error.retryAfter = response.headers.get('retry-after');
    throw error;
  }
  return body;
}

async function signIn(email, password) {
  const session = await apiRequest('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  assert(session.access_token && session.user?.id, `Sign-in failed for ${email}`);
  return session;
}

async function refreshSession(refreshToken, expectedUserId) {
  const session = await apiRequest('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  assert(session.access_token && session.refresh_token && session.user?.id === expectedUserId, 'Session refresh returned an invalid identity');
  return session;
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function registerDisposableUser(definition) {
  let signup;
  let registrationMode = 'public_signup';
  try {
    signup = await apiRequest('/auth/v1/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: definition.email,
        password: sharedPassword,
        data: { display_name: definition.name, qa_run_id: runId },
      }),
    });
  } catch (error) {
    if (error.status !== 429) throw error;
    registrationMode = 'admin_fallback_after_email_rate_limit';
    signup = await apiRequest('/auth/v1/admin/users', {
      method: 'POST', key: serviceRoleKey, token: serviceRoleKey,
      body: JSON.stringify({
        email: definition.email,
        password: sharedPassword,
        email_confirm: true,
        user_metadata: { display_name: definition.name, qa_run_id: runId },
      }),
    });
  }
  const id = signup.user?.id || signup.id;
  assert(id, `Public signup did not create ${definition.key}; response fields: ${Object.keys(signup).sort().join(', ') || 'none'}`);
  const signupAccessToken = signup.access_token || signup.session?.access_token;
  if (!signupAccessToken) {
    await apiRequest(`/auth/v1/admin/users/${id}`, {
      method: 'PUT',
      key: serviceRoleKey,
      token: serviceRoleKey,
      body: JSON.stringify({ email_confirm: true }),
    });
  }
  const session = signupAccessToken ? { ...signup, access_token: signupAccessToken } : await signIn(definition.email, sharedPassword);
  return { ...definition, id, accessToken: session.access_token, refreshToken: session.refresh_token, registrationMode };
}

async function registerCapacityContender(index, sessions, adminSession, cleanup) {
  const sequence = String(index + 1).padStart(2, '0');
  const definition = {
    key: `CAPACITY-${sequence}`,
    email: `kurdish.designer+life-capacity-${sequence}-${runId}@gmail.com`,
    name: `Capacity Attendee ${sequence}`,
    gender: index % 2 === 0 ? 'female' : 'male',
    birthday: index % 2 === 0 ? '1998-06-15' : '1996-11-08',
  };
  const signup = await apiRequest('/auth/v1/admin/users', {
    method: 'POST', key: serviceRoleKey, token: serviceRoleKey,
    body: JSON.stringify({
      email: definition.email,
      password: sharedPassword,
      email_confirm: true,
      user_metadata: { display_name: definition.name, qa_run_id: runId, qa_role: 'event_capacity_contender' },
    }),
  });
  const id = signup.user?.id || signup.id;
  assert(id, `Admin registration did not create ${definition.key}`);

  // Track the account before sign-in so cleanup still owns it if a later step fails.
  const contender = { ...definition, id, accessToken: null, refreshToken: null, registrationMode: 'admin_capacity_contender' };
  sessions.push(contender);
  const session = await signIn(definition.email, sharedPassword);
  contender.accessToken = session.access_token;
  contender.refreshToken = session.refresh_token;

  await acceptLegalPolicies(contender);
  await prepareProfile(contender, adminSession, cleanup);
  return contender;
}

async function purgeLifecyclePublicData(client, userIds) {
  if (!userIds.length) return;
  const conversationRows = await client.query(
    `select distinct conversation_id from public.conversation_members where user_id = any($1::uuid[])`,
    [userIds],
  );
  const conversationIds = conversationRows.rows.map((row) => row.conversation_id);
  await client.query(`delete from public.account_deletion_requests where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.reports where reporter_id = any($1::uuid[]) or target_user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.service_contacts where requester_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.service_reviews where reviewer_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.service_providers where owner_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.event_rsvps where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.events where organizer_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.answer_reactions where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.answers where author_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.questions where author_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.saved_items where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.story_reactions where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.story_views where viewer_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.stories where author_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.post_comment_reactions where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.post_reactions where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.post_hides where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.post_comments where author_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.posts where author_id = any($1::uuid[])`, [userIds]);
  if (conversationIds.length) {
    await client.query(`delete from public.conversations where id = any($1::uuid[])`, [conversationIds]);
  }
  await client.query(`delete from public.message_requests where sender_id = any($1::uuid[]) or receiver_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.matches where user_a_id = any($1::uuid[]) or user_b_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.dating_actions where actor_id = any($1::uuid[]) or target_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.dating_action_events where actor_id = any($1::uuid[]) or target_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.profile_follows where follower_id = any($1::uuid[]) or followed_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.profile_connections where requester_id = any($1::uuid[]) or receiver_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.profile_hides where viewer_id = any($1::uuid[]) or hidden_user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.blocks where blocker_id = any($1::uuid[]) or blocked_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.push_devices where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.notifications where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.profile_photos where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.media_assets where owner_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.user_legal_consents where user_id = any($1::uuid[])`, [userIds]);
  await client.query(`delete from public.profiles where user_id = any($1::uuid[])`, [userIds]);
}

async function deleteMarkedAuthUsers(client, qaRunId) {
  const result = await client.query(
    `select id
     from auth.users
     where email like 'kurdish.designer+life-%@gmail.com'
       and raw_user_meta_data->>'qa_run_id' = $1`,
    [qaRunId],
  );
  const ids = result.rows.map((row) => row.id);
  if (ids.length) {
    await purgeLifecyclePublicData(client, ids);
  }
  for (const row of result.rows) {
    await apiRequest(`/auth/v1/admin/users/${row.id}?should_soft_delete=false`, {
      method: 'DELETE', key: serviceRoleKey, token: serviceRoleKey,
    }).catch(() => undefined);
  }
  return result.rows.length;
}

async function cleanupStaleLifecycleUsers(client) {
  const result = await client.query(
    `select id
     from auth.users
     where email like 'kurdish.designer+life-%@gmail.com'
       and nullif(raw_user_meta_data->>'qa_run_id', '') is not null`,
  );
  const ids = result.rows.map((row) => row.id);
  if (ids.length) {
    await purgeLifecyclePublicData(client, ids);
  }
  for (const row of result.rows) {
    await apiRequest(`/auth/v1/admin/users/${row.id}?should_soft_delete=false`, {
      method: 'DELETE', key: serviceRoleKey, token: serviceRoleKey,
    });
  }
  return result.rows.length;
}

async function cleanupOrphanedLifecycleStorage(client) {
  const objects = await client.query(`
    select o.bucket_id, o.name
    from storage.objects o
    where o.name ~ '^[0-9a-f-]{36}/[0-9]{14}-[0-9a-f]{8}/'
      and not exists (select 1 from auth.users u where u.id::text = o.owner_id)
    order by o.created_at
  `);

  for (const object of objects.rows) {
    await apiRequest(`/storage/v1/object/${object.bucket_id}/${object.name}`, {
      method: 'DELETE', key: serviceRoleKey, token: serviceRoleKey,
    });
  }

  if (objects.rowCount) {
    const remaining = await client.query(
      'select count(*)::integer as count from storage.objects where name = any($1::text[])',
      [objects.rows.map((object) => object.name)],
    );
    assert(remaining.rows[0].count === 0, 'Orphaned lifecycle storage objects remain after cleanup');
  }
  return objects.rowCount;
}

async function restInsert(session, table, row, select = '*') {
  const data = await apiRequest(`/rest/v1/${table}?select=${encodeURIComponent(select)}`, {
    method: 'POST', token: session.accessToken, headers: { prefer: 'return=representation' }, body: JSON.stringify(row),
  });
  assert(Array.isArray(data) && data.length === 1, `${table} insert returned an invalid response`);
  return data[0];
}

async function restUpsert(session, table, row, select = '*') {
  const data = await apiRequest(`/rest/v1/${table}?select=${encodeURIComponent(select)}`, {
    method: 'POST', token: session.accessToken,
    headers: { prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(row),
  });
  assert(Array.isArray(data) && data.length === 1, `${table} upsert returned an invalid response`);
  return data[0];
}

async function restPatch(session, table, filters, changes, select = '*') {
  const data = await apiRequest(`/rest/v1/${table}?${filters}&select=${encodeURIComponent(select)}`, {
    method: 'PATCH', token: session.accessToken, headers: { prefer: 'return=representation' }, body: JSON.stringify(changes),
  });
  assert(Array.isArray(data), `${table} update returned an invalid response`);
  return data;
}

async function restDelete(session, table, filters) {
  await apiRequest(`/rest/v1/${table}?${filters}`, {
    method: 'DELETE', token: session.accessToken, headers: { prefer: 'return=minimal' },
  });
}

async function restRead(session, path) {
  const data = await apiRequest(`/rest/v1/${path}`, { token: session.accessToken });
  assert(Array.isArray(data), `${path} read returned an invalid response`);
  return data;
}

async function mediaFeatureEnabled(session, featureKey) {
  const enabled = await apiRequest('/rest/v1/rpc/media_feature_enabled', {
    method: 'POST',
    token: session.accessToken,
    body: JSON.stringify({ target_key: featureKey }),
  });
  assert(typeof enabled === 'boolean', `Media feature ${featureKey} returned an invalid response`);
  return enabled;
}

async function adminModerate(adminSession, targetType, targetId, status) {
  const result = await apiRequest('/functions/v1/admin-moderate-content', {
    method: 'POST', token: adminSession.access_token,
    body: JSON.stringify({ targetType, targetId, status, reason: `${marker} automated moderation verification` }),
  });
  assert(result.data?.moderated === true, `Admin moderation failed for ${targetType}`);
}

async function uploadObject(session, bucket, fileName, cleanup, status = 'pending') {
  const path = `${session.id}/${runId}/${fileName}.png`;
  await apiRequest(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST', token: session.accessToken, rawBody: tinyPng,
    headers: { 'content-type': 'image/png', 'x-upsert': 'false' },
  });
  cleanup.storage.push({ bucket, path });
  const asset = await restInsert(session, 'media_assets', {
    owner_id: session.id,
    bucket,
    storage_path: path,
    mime_type: 'image/png',
    byte_size: tinyPng.length,
    status,
  }, 'id,owner_id,bucket,storage_path,status');
  cleanup.targetIds.add(asset.id);
  return asset;
}

async function verifyInterruptedUploadRecoveryPolicy(client, session, cleanup) {
  const bucket = 'post-media';
  const path = `${session.id}/${runId}/interrupted-upload-recovery.png`;
  const cleanupRecord = { bucket, path };
  await apiRequest(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST', token: session.accessToken, rawBody: tinyPng,
    headers: { 'content-type': 'image/png', 'x-upsert': 'false' },
  });
  cleanup.storage.push(cleanupRecord);

  const beforeRecovery = await client.query(
    `select
       exists(select 1 from storage.objects where bucket_id = $1 and name = $2) as object_exists,
       exists(select 1 from public.media_assets where bucket::text = $1 and storage_path = $2 and deleted_at is null) as metadata_exists`,
    [bucket, path],
  );
  assert(beforeRecovery.rows[0]?.object_exists === true && beforeRecovery.rows[0]?.metadata_exists === false, 'Interrupted upload fixture was not an orphaned storage object');

  await apiRequest(`/storage/v1/object/${bucket}/${path}`, {
    method: 'DELETE', token: session.accessToken,
  });
  const afterRecovery = await client.query(
    `select count(*)::integer as count from storage.objects where bucket_id = $1 and name = $2`,
    [bucket, path],
  );
  assert(afterRecovery.rows[0].count === 0, 'Authenticated upload recovery could not remove its orphaned storage object');
  cleanup.storage = cleanup.storage.filter((item) => item !== cleanupRecord);
  return { orphanDetected: true, ownerDeletePolicy: true, orphanRemoved: true };
}

async function prepareProfile(session, adminSession, cleanup) {
  const activeInterestRows = await restRead(
    session,
    'profile_options?select=label&active=eq.true&group_slug=like.interest_*&order=group_slug.asc,sort_order.asc&limit=3',
  );
  const activeInterests = activeInterestRows.map((row) => row.label).filter(Boolean);
  assert(activeInterests.length === 3, 'Active profile interest catalogue did not provide three choices');

  const updatedProfiles = await restPatch(session, 'profiles', `user_id=eq.${session.id}`, {
    email: session.email,
    display_name: session.name,
    gender: session.gender,
    birthday: session.birthday,
    bio: `${marker} profile bio`,
    about: `${marker} complete onboarding profile used for a controlled production lifecycle test.`,
    interests: activeInterests,
    status: 'active',
    profile_completed_at: new Date().toISOString(),
    profile_visibility: 'everyone',
    completion_score: 100,
    is_synthetic_user: false,
  }, 'user_id,status,profile_visibility,completion_score');
  assert(updatedProfiles.length === 1, 'Signup did not create the profile row required for onboarding');
  await restUpsert(session, 'user_locations', {
    user_id: session.id, city: 'Oslo', country: 'Norway', latitude: 59.9139, longitude: 10.7522, source: 'qa_lifecycle',
  }, 'user_id,city,country');
  await restUpsert(session, 'dating_preferences', {
    user_id: session.id, min_age: 23, max_age: 45, max_distance_km: 80,
    gender_preferences: session.gender === 'male' ? ['female'] : ['male'],
    relationship_intent: 'serious', lifestyle_interests: ['Culture', 'Family', 'Travel'],
  }, 'user_id,relationship_intent');
  await restUpsert(session, 'user_settings', {
    user_id: session.id, city: 'Oslo', country: 'Norway', profile_visibility: 'everyone',
    message_permission: 'public_complete', show_online_status: true, show_read_receipts: true,
    app_language: 'en',
    notification_preferences: { Push: true, Email: false, Sounds: true, 'Read receipts': true, 'Online status': true },
    privacy_preferences: { discoverable: true, precise_location: false },
  }, 'user_id,profile_visibility,message_permission');

  const moderationPending = await mediaFeatureEnabled(session, 'media_moderation_pending');
  const initialPhotoStatus = moderationPending ? 'pending' : 'approved';
  const photoAsset = await uploadObject(
    session,
    'profile-photos',
    'primary-profile',
    cleanup,
    initialPhotoStatus,
  );
  const photo = await restInsert(session, 'profile_photos', {
    user_id: session.id, media_asset_id: photoAsset.id, storage_path: photoAsset.storage_path,
    sort_order: 0, is_primary: true, status: initialPhotoStatus,
  }, 'id,user_id,status,is_primary');
  cleanup.targetIds.add(photo.id);
  if (moderationPending) {
    await adminModerate(adminSession, 'profile_photo', photo.id, 'approved');
  }
  return { photoAsset, photo, moderationPending };
}

async function acceptLegalPolicies(session) {
  await apiRequest('/rest/v1/rpc/accept_current_legal_policies', {
    method: 'POST',
    token: session.accessToken,
    body: JSON.stringify({
      accepted_policy_versions: legalPolicyVersions,
      acceptance_locale: 'en',
      acceptance_source: 'email_registration',
      client_platform: 'qa_lifecycle',
      client_app_version: 'automated-smoke',
    }),
  });
  const status = await apiRequest('/rest/v1/rpc/my_legal_consent_status', {
    method: 'POST',
    token: session.accessToken,
    body: '{}',
  });
  const row = Array.isArray(status) ? status[0] : status;
  assert(row?.requires_consent === false, `Current legal consent was not recorded for ${session.key}`);
}

async function assertProfilesReady(client, sessions) {
  const result = await client.query(
    `select user_id, public.is_real_active_profile(user_id) as real_active,
            public.profile_meets_minimum_completion(user_id) as complete,
            public.has_current_legal_consents(user_id) as has_current_consent
     from public.profiles where user_id = any($1::uuid[])`,
    [sessions.map((session) => session.id)],
  );
  assert(
    result.rows.length === sessions.length
      && result.rows.every((row) => row.real_active && row.complete && row.has_current_consent),
    `Registered users did not pass launch-ready profile and consent gates: ${JSON.stringify(result.rows)}`,
  );
}

async function runMultiUserEventCapacity(client, sessions, adminSession, organizer, cleanup) {
  const event = await restInsert(organizer, 'events', {
    organizer_id: organizer.id,
    title: `${marker} multi-user capacity event`,
    description: `${marker} authenticated RSVP contention with more users than places.`,
    starts_at: new Date(Date.now() + 8 * 86400000).toISOString(),
    ends_at: new Date(Date.now() + 8 * 86400000 + 7200000).toISOString(),
    city: 'Oslo', country: 'Norway', category: 'Community', language: 'Kurdish',
    venue_name: 'QA capacity venue', address: 'QA capacity address',
    capacity: capacityPlaces, visibility: 'public', status: 'pending',
  }, 'id,organizer_id,status,capacity');
  cleanup.targetIds.add(event.id);
  await adminModerate(adminSession, 'event', event.id, 'approved');

  const contenders = [];
  for (let index = 0; index < capacityContenderCount; index += 1) {
    contenders.push(await registerCapacityContender(index, sessions, adminSession, cleanup));
  }
  assert(new Set(contenders.map((contender) => contender.id)).size === capacityContenderCount, 'Capacity contenders are not distinct authenticated users');
  await assertProfilesReady(client, contenders);

  const initialAttempts = await Promise.allSettled(contenders.map((contender) => restUpsert(
    contender,
    'event_rsvps',
    { event_id: event.id, user_id: contender.id, status: 'going' },
    'event_id,user_id,status',
  )));
  const initialAcceptedIndexes = initialAttempts
    .map((entry, index) => entry.status === 'fulfilled' ? index : -1)
    .filter((index) => index >= 0);
  const initialRejectedIndexes = initialAttempts
    .map((entry, index) => entry.status === 'rejected' ? index : -1)
    .filter((index) => index >= 0);
  assert(initialAcceptedIndexes.length === capacityPlaces, 'Multi-user RSVP contention did not fill exactly the available places');
  assert(initialRejectedIndexes.length === capacityContenderCount - capacityPlaces, 'Multi-user RSVP contention returned an unexpected rejection count');
  assert(initialRejectedIndexes.every((index) => initialAttempts[index].reason?.status === 400), 'A full multi-user event returned an unexpected RSVP rejection status');

  const fullRetries = await Promise.allSettled(initialRejectedIndexes.map((index) => restUpsert(
    contenders[index],
    'event_rsvps',
    { event_id: event.id, user_id: contenders[index].id, status: 'going' },
    'event_id,user_id,status',
  )));
  assert(fullRetries.every((entry) => entry.status === 'rejected' && entry.reason?.status === 400), 'A retry entered an event that was already full');

  const cancelled = contenders[initialAcceptedIndexes[0]];
  await restDelete(cancelled, 'event_rsvps', `event_id=eq.${event.id}&user_id=eq.${cancelled.id}`);
  const refillAttempts = await Promise.allSettled(initialRejectedIndexes.map((index) => restUpsert(
    contenders[index],
    'event_rsvps',
    { event_id: event.id, user_id: contenders[index].id, status: 'going' },
    'event_id,user_id,status',
  )));
  const refillAccepted = refillAttempts.filter((entry) => entry.status === 'fulfilled');
  const refillRejected = refillAttempts.filter((entry) => entry.status === 'rejected');
  assert(refillAccepted.length === 1 && refillRejected.length === initialRejectedIndexes.length - 1, 'One freed event place was not assigned exactly once');
  assert(refillRejected.every((entry) => entry.reason?.status === 400), 'Refill contention returned an unexpected rejection status');

  const finalRows = await client.query(
    `select user_id from public.event_rsvps where event_id = $1 and status = 'going' order by user_id`,
    [event.id],
  );
  assert(finalRows.rowCount === capacityPlaces, 'Multi-user RSVP contention overbooked or underfilled the event');
  assert(new Set(finalRows.rows.map((row) => row.user_id)).size === capacityPlaces, 'Multi-user RSVP contention persisted duplicate attendees');

  const revokedContender = contenders[contenders.length - 1];
  await apiRequest('/auth/v1/logout?scope=global', {
    method: 'POST', key: serviceRoleKey, token: revokedContender.accessToken,
  });
  let revokedRefreshTokenRejected = false;
  try {
    await apiRequest('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: revokedContender.refreshToken }),
    });
  } catch (error) {
    revokedRefreshTokenRejected = [400, 401, 403].includes(error.status);
  }
  assert(revokedRefreshTokenRejected, 'Revoked Supabase refresh token was still accepted');

  return {
    contenders: capacityContenderCount,
    capacity: capacityPlaces,
    initialAccepted: initialAcceptedIndexes.length,
    initialRejected: initialRejectedIndexes.length,
    fullRetryRejected: fullRetries.length,
    cancelledPlaces: 1,
    refillAccepted: refillAccepted.length,
    refillRejected: refillRejected.length,
    finalGoing: finalRows.rowCount,
    revokedRefreshTokenRejected,
  };
}

async function runMutualLifecycle(client, sessions, adminSession, cleanup) {
  const [a, b] = sessions;
  const result = {};

  currentPhase = 'profiles, settings, privacy, and safety relationships';
  await restInsert(a, 'profile_follows', { follower_id: a.id, followed_id: b.id }, 'follower_id,followed_id');
  await restInsert(a, 'profile_connections', { requester_id: a.id, receiver_id: b.id, status: 'pending' }, 'requester_id,receiver_id,status');
  const acceptedConnection = await restPatch(b, 'profile_connections', `requester_id=eq.${a.id}&receiver_id=eq.${b.id}`, { status: 'accepted' }, 'status');
  assert(acceptedConnection[0]?.status === 'accepted', 'Connection acceptance failed');
  const unfollowed = await restPatch(a, 'profile_follows', `follower_id=eq.${a.id}&followed_id=eq.${b.id}`, { deleted_at: new Date().toISOString() }, 'deleted_at');
  assert(unfollowed[0]?.deleted_at, 'Unfollow did not hide the follow relationship');
  await restUpsert(a, 'profile_follows', { follower_id: a.id, followed_id: b.id, deleted_at: null }, 'follower_id,followed_id,deleted_at');
  const connectionPairFilter = `or=(and(requester_id.eq.${b.id},receiver_id.eq.${a.id}),and(requester_id.eq.${a.id},receiver_id.eq.${b.id}))`;
  const disconnected = await restPatch(b, 'profile_connections', connectionPairFilter, {
    status: 'removed', deleted_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, 'status,deleted_at');
  assert(disconnected[0]?.status === 'removed' && disconnected[0]?.deleted_at, 'Receiver-side connection removal failed');
  const reconnected = await restPatch(b, 'profile_connections', connectionPairFilter, {
    status: 'accepted', deleted_at: null, updated_at: new Date().toISOString(),
  }, 'requester_id,receiver_id,status,deleted_at');
  assert(reconnected[0]?.status === 'accepted' && !reconnected[0]?.deleted_at, 'Receiver-side reconnection failed');
  result.profilesAndConnections = { follow: true, accept: true, unfollowRefollow: true, receiverDisconnectReconnect: true };

  const settings = await restRead(a, `user_settings?select=app_language,notification_preferences,privacy_preferences&user_id=eq.${a.id}`);
  assert(settings[0]?.app_language === 'en' && settings[0]?.notification_preferences?.Push === true, 'Privacy and notification settings did not persist');
  for (const lockedIdentityChange of [
    { display_name: `${a.name} Edited` },
    { birthday: '1990-01-01' },
    { gender: a.gender === 'female' ? 'male' : 'female' },
  ]) {
    await expectFailure(
      () => restPatch(a, 'profiles', `user_id=eq.${a.id}`, lockedIdentityChange, 'user_id'),
      `Locked identity field changed: ${Object.keys(lockedIdentityChange)[0]}`,
      [400, 403],
    );
  }
  const originalBio = `${marker} profile bio`;
  const editedBio = `${originalBio} edited`;
  const editedProfile = await restPatch(a, 'profiles', `user_id=eq.${a.id}`, { bio: editedBio }, 'bio');
  assert(editedProfile[0]?.bio === editedBio, 'Editable profile field did not persist');
  await restPatch(a, 'profiles', `user_id=eq.${a.id}`, { bio: originalBio }, 'bio');
  const unauthorizedProfileEdit = await restPatch(b, 'profiles', `user_id=eq.${a.id}`, { bio: `${marker} unauthorized profile edit` }, 'user_id');
  const unauthorizedSettingsEdit = await restPatch(b, 'user_settings', `user_id=eq.${a.id}`, { app_language: 'no' }, 'user_id');
  assert(unauthorizedProfileEdit.length === 0 && unauthorizedSettingsEdit.length === 0, 'Another user could change private profile settings');
  result.settingsAndPrivacy = {
    persisted: true,
    identityFieldsLocked: true,
    editableProfileFieldAndRestore: true,
    crossUserEditDenied: true,
  };

  await restInsert(a, 'profile_hides', { viewer_id: a.id, hidden_user_id: b.id }, 'viewer_id,hidden_user_id');
  await restDelete(a, 'profile_hides', `viewer_id=eq.${a.id}&hidden_user_id=eq.${b.id}`);
  result.profileHideAndRestore = true;

  result.interruptedMediaUploadRecovery = await verifyInterruptedUploadRecoveryPolicy(client, a, cleanup);

  await restInsert(a, 'blocks', { blocker_id: a.id, blocked_id: b.id, reason: marker }, 'id,blocker_id,blocked_id');
  const blockedVisibility = await restRead(b, `profiles?select=user_id&user_id=eq.${a.id}`);
  assert(blockedVisibility.length === 0, 'Blocked profile remained visible');
  await restDelete(a, 'blocks', `blocker_id=eq.${a.id}&blocked_id=eq.${b.id}`);
  result.blockAndUnblock = true;

  const verificationAsset = await uploadObject(a, 'verification-media', 'verification-selfie', cleanup);
  const verification = await restInsert(a, 'profile_verifications', {
    user_id: a.id, selfie_media_asset_id: verificationAsset.id, status: 'pending',
  }, 'id,user_id,status');
  cleanup.targetIds.add(verification.id);
  await restPatch(a, 'profiles', `user_id=eq.${a.id}`, { verification_status: 'pending', verified_at: null }, 'user_id,verification_status');
  await adminModerate(adminSession, 'profile_verification', verification.id, 'approved');
  const verifiedProfile = await restRead(a, `profiles?select=verification_status,verified_at&user_id=eq.${a.id}`);
  assert(verifiedProfile[0]?.verification_status === 'verified' && verifiedProfile[0]?.verified_at, 'Profile verification approval did not update the profile');
  const verificationMetadataLeak = await restRead(b, `media_assets?select=id&id=eq.${verificationAsset.id}`);
  assert(verificationMetadataLeak.length === 0, 'Verification media metadata leaked to another user');
  await expectFailure(
    () => apiRequest(`/storage/v1/object/authenticated/verification-media/${verificationAsset.storage_path}`, { token: b.accessToken }),
    'Verification image privacy failed',
    [400, 403, 404],
  );
  result.profileVerification = { upload: true, submit: true, adminApprove: true, privateFromOtherUsers: true };

  currentPhase = 'community posts, comments, reactions, and saved items';
  const postAsset = await uploadObject(a, 'post-media', 'post', cleanup);
  await client.query(`update public.media_assets set status = 'approved' where id = $1`, [postAsset.id]);
  const post = await restInsert(a, 'posts', {
    author_id: a.id, body: `${marker} community post`, hashtags: ['qa-lifecycle'], status: 'approved',
  }, 'id,author_id,body,status');
  cleanup.targetIds.add(post.id);
  await restInsert(a, 'post_media', { post_id: post.id, media_asset_id: postAsset.id, sort_order: 0 }, 'post_id,media_asset_id');
  const comment = await restInsert(b, 'post_comments', { post_id: post.id, author_id: b.id, body: `${marker} comment`, status: 'approved' }, 'id,post_id,author_id');
  cleanup.targetIds.add(comment.id);
  const concurrentCommentCount = 8;
  await Promise.all(Array.from({ length: concurrentCommentCount }, (_, index) => restInsert(b, 'post_comments', {
    post_id: post.id,
    author_id: b.id,
    body: `${marker} concurrent comment ${index}`,
    status: 'approved',
  }, 'id,post_id,author_id')));
  const concurrentComments = await client.query(
    `select count(*)::integer as count from public.post_comments where post_id = $1 and body like $2 and deleted_at is null`,
    [post.id, `${marker} concurrent comment %`],
  );
  assert(concurrentComments.rows[0].count === concurrentCommentCount, 'Concurrent comments were lost or duplicated');
  const concurrentPostReactionCount = 12;
  await Promise.all(Array.from({ length: concurrentPostReactionCount }, () => restUpsert(b, 'post_reactions', {
    post_id: post.id,
    user_id: b.id,
    reaction: 'like',
  }, 'post_id,user_id,reaction')));
  const concurrentPostReactions = await client.query(
    `select count(*)::integer as count from public.post_reactions where post_id = $1 and user_id = $2`,
    [post.id, b.id],
  );
  assert(concurrentPostReactions.rows[0].count === 1, 'Concurrent post reactions created duplicate rows');
  await restInsert(a, 'post_comment_reactions', { comment_id: comment.id, user_id: a.id, reaction: 'like' }, 'comment_id,user_id');
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'post', item_id: post.id }, 'user_id,item_type,item_id');
  await restDelete(b, 'post_reactions', `post_id=eq.${post.id}&user_id=eq.${b.id}`);
  await restInsert(b, 'post_reactions', { post_id: post.id, user_id: b.id, reaction: 'like' }, 'post_id,user_id');
  await restDelete(a, 'post_comment_reactions', `comment_id=eq.${comment.id}&user_id=eq.${a.id}`);
  await restInsert(a, 'post_comment_reactions', { comment_id: comment.id, user_id: a.id, reaction: 'like' }, 'comment_id,user_id');
  await restDelete(b, 'saved_items', `user_id=eq.${b.id}&item_type=eq.post&item_id=eq.${post.id}`);
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'post', item_id: post.id }, 'user_id,item_type,item_id');
  await restInsert(b, 'post_hides', { post_id: post.id, user_id: b.id }, 'post_id,user_id');
  await restDelete(b, 'post_hides', `post_id=eq.${post.id}&user_id=eq.${b.id}`);
  result.community = {
    post: true, media: true, comment: true, reactions: 2, unlikeRelike: true, saveUnsave: true, hideUnhide: true,
    concurrentComments: concurrentCommentCount, concurrentReactionWrites: concurrentPostReactionCount,
  };

  currentPhase = 'stories, views, and reactions';
  const storyAsset = await uploadObject(a, 'story-media', 'story', cleanup);
  await client.query(`update public.media_assets set status = 'approved' where id = $1`, [storyAsset.id]);
  const story = await restInsert(a, 'stories', {
    author_id: a.id, media_asset_id: storyAsset.id, caption: `${marker} story`, status: 'approved',
  }, 'id,author_id,status');
  cleanup.targetIds.add(story.id);
  await restInsert(b, 'story_views', { story_id: story.id, viewer_id: b.id }, 'story_id,viewer_id');
  const concurrentStoryReactionCount = 12;
  await Promise.all(Array.from({ length: concurrentStoryReactionCount }, () => restUpsert(b, 'story_reactions', {
    story_id: story.id,
    user_id: b.id,
    reaction: 'like',
  }, 'story_id,user_id,reaction')));
  const concurrentStoryReactions = await client.query(
    `select count(*)::integer as count from public.story_reactions where story_id = $1 and user_id = $2`,
    [story.id, b.id],
  );
  assert(concurrentStoryReactions.rows[0].count === 1, 'Concurrent story reactions created duplicate rows');
  await restDelete(b, 'story_reactions', `story_id=eq.${story.id}&user_id=eq.${b.id}`);
  await restInsert(b, 'story_reactions', { story_id: story.id, user_id: b.id, reaction: 'like' }, 'story_id,user_id');
  result.stories = { create: true, view: true, reaction: true, unlikeRelike: true, concurrentReactionWrites: concurrentStoryReactionCount };

  currentPhase = 'questions, answers, and reactions';
  const question = await restInsert(a, 'questions', {
    author_id: a.id, title: `${marker} question`, body: `${marker} question body`, category: 'Community', city: 'Oslo', status: 'pending',
  }, 'id,author_id,status');
  cleanup.targetIds.add(question.id);
  await adminModerate(adminSession, 'question', question.id, 'approved');
  const answer = await restInsert(b, 'answers', { question_id: question.id, author_id: b.id, body: `${marker} answer`, status: 'pending' }, 'id,question_id,author_id');
  cleanup.targetIds.add(answer.id);
  await adminModerate(adminSession, 'answer', answer.id, 'approved');
  await restInsert(a, 'answer_reactions', { answer_id: answer.id, user_id: a.id, reaction: 'like' }, 'answer_id,user_id');
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'question', item_id: question.id }, 'user_id,item_type,item_id');
  await restDelete(a, 'answer_reactions', `answer_id=eq.${answer.id}&user_id=eq.${a.id}`);
  await restInsert(a, 'answer_reactions', { answer_id: answer.id, user_id: a.id, reaction: 'like' }, 'answer_id,user_id');
  await restDelete(b, 'saved_items', `user_id=eq.${b.id}&item_type=eq.question&item_id=eq.${question.id}`);
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'question', item_id: question.id }, 'user_id,item_type,item_id');
  result.questions = { question: true, answer: true, reaction: true, unlikeRelike: true, saveUnsave: true };

  currentPhase = 'events, moderation, and RSVP capacity';
  const eventAsset = await uploadObject(a, 'event-media', 'event', cleanup);
  await client.query(`update public.media_assets set status = 'approved' where id = $1`, [eventAsset.id]);
  const event = await restInsert(a, 'events', {
    organizer_id: a.id, title: `${marker} event`, description: `${marker} event description`,
    starts_at: new Date(Date.now() + 7 * 86400000).toISOString(), ends_at: new Date(Date.now() + 7 * 86400000 + 7200000).toISOString(),
    city: 'Oslo', country: 'Norway', latitude: 59.9139, longitude: 10.7522,
    category: 'Community', language: 'Kurdish', venue_name: 'QA venue', address: 'QA address',
    cover_media_asset_id: eventAsset.id, capacity: 1, visibility: 'public', status: 'pending',
  }, 'id,organizer_id,status');
  cleanup.targetIds.add(event.id);
  await adminModerate(adminSession, 'event', event.id, 'approved');
  const concurrentRsvpResults = await Promise.allSettled([
    restUpsert(a, 'event_rsvps', { event_id: event.id, user_id: a.id, status: 'going' }, 'event_id,user_id,status'),
    restUpsert(b, 'event_rsvps', { event_id: event.id, user_id: b.id, status: 'going' }, 'event_id,user_id,status'),
  ]);
  const acceptedRsvps = concurrentRsvpResults.filter((entry) => entry.status === 'fulfilled');
  const rejectedRsvps = concurrentRsvpResults.filter((entry) => entry.status === 'rejected');
  assert(acceptedRsvps.length === 1 && rejectedRsvps.length === 1, 'Concurrent RSVP capacity did not accept exactly one attendee');
  assert(rejectedRsvps[0].reason?.status === 400, 'Full event RSVP did not return the expected conflict response');
  const capacityState = await client.query(
    `select count(*)::integer as count from public.event_rsvps where event_id = $1 and status = 'going'`,
    [event.id],
  );
  assert(capacityState.rows[0].count === 1, 'Concurrent RSVP writes overbooked the event');
  await restDelete(a, 'event_rsvps', `event_id=eq.${event.id}&user_id=eq.${a.id}`);
  await restDelete(b, 'event_rsvps', `event_id=eq.${event.id}&user_id=eq.${b.id}`);
  await restInsert(b, 'event_rsvps', { event_id: event.id, user_id: b.id, status: 'going' }, 'event_id,user_id,status');
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'event', item_id: event.id }, 'user_id,item_type,item_id');
  await restDelete(b, 'event_rsvps', `event_id=eq.${event.id}&user_id=eq.${b.id}`);
  await restInsert(b, 'event_rsvps', { event_id: event.id, user_id: b.id, status: 'going' }, 'event_id,user_id,status');
  await restDelete(b, 'saved_items', `user_id=eq.${b.id}&item_type=eq.event&item_id=eq.${event.id}`);
  await restInsert(b, 'saved_items', { user_id: b.id, item_type: 'event', item_id: event.id }, 'user_id,item_type,item_id');
  result.events = {
    create: true,
    adminApprove: true,
    rsvpCancelRestore: true,
    saveUnsave: true,
    media: true,
    concurrentCapacityGuard: true,
    multiUserCapacityContention: await runMultiUserEventCapacity(client, sessions, adminSession, a, cleanup),
  };

  currentPhase = 'services, moderation, contacts, and reviews';
  const serviceAsset = await uploadObject(a, 'service-media', 'service-gallery', cleanup);
  await client.query(`update public.media_assets set status = 'approved' where id = $1`, [serviceAsset.id]);
  const createdServiceRows = await apiRequest('/rest/v1/rpc/create_service_profile_with_offerings', {
    method: 'POST',
    token: a.accessToken,
    body: JSON.stringify({
      p_business_name: 'QA Lifecycle Service',
      p_bio: `${marker} provider bio`,
      p_category: 'Other',
      p_subcategories: ['Other'],
      p_location: 'Oslo, Norway',
      p_price_indication: '100 NOK',
      p_tags: ['qa'],
      p_profile_media_asset_id: null,
      p_cover_media_asset_id: null,
      p_offerings: [{ name: `${marker} offering`, price: '100 NOK', duration: '60 min' }],
      p_gallery_media_asset_ids: [serviceAsset.id],
      p_listing_period: 'week',
    }),
  });
  const createdService = Array.isArray(createdServiceRows) ? createdServiceRows[0] : createdServiceRows;
  assert(createdService?.provider_id && createdService?.service_id, 'Atomic service profile creation returned invalid IDs');
  const provider = { id: createdService.provider_id };
  const service = { id: createdService.service_id };
  cleanup.targetIds.add(provider.id);
  cleanup.targetIds.add(service.id);
  const offeringResult = await client.query(
    `select id from public.service_offerings where provider_id = $1 and service_id = $2 order by sort_order limit 1`,
    [provider.id, service.id],
  );
  const offering = offeringResult.rows[0];
  assert(offering?.id, 'Atomic service profile creation did not create an offering');
  cleanup.targetIds.add(offering.id);
  await adminModerate(adminSession, 'service_provider', provider.id, 'approved');
  await adminModerate(adminSession, 'service', service.id, 'approved');
  await adminModerate(adminSession, 'service_offering', offering.id, 'approved');
  await restInsert(b, 'service_contacts', { service_id: service.id, requester_id: b.id, message: `${marker} contact request` }, 'id,service_id,requester_id');
  const review = await restInsert(b, 'service_reviews', { service_id: service.id, reviewer_id: b.id, rating: 5, body: `${marker} review`, status: 'pending' }, 'id,service_id,reviewer_id,status');
  cleanup.targetIds.add(review.id);
  await adminModerate(adminSession, 'service_review', review.id, 'approved');
  result.services = { provider: true, service: true, offering: true, galleryMedia: true, adminApprove: true, contact: true, review: true };

  currentPhase = 'message requests, conversations, messages, and attachments';
  const declinedRequest = await restInsert(a, 'message_requests', { sender_id: a.id, receiver_id: b.id, status: 'pending' }, 'id,sender_id,receiver_id,status');
  cleanup.targetIds.add(declinedRequest.id);
  const declined = await restPatch(b, 'message_requests', `id=eq.${declinedRequest.id}`, { status: 'declined', updated_at: new Date().toISOString() }, 'id,status');
  assert(declined[0]?.status === 'declined', 'Message request decline failed');
  const request = await restInsert(b, 'message_requests', { sender_id: b.id, receiver_id: a.id, status: 'pending' }, 'id,sender_id,receiver_id,status');
  cleanup.targetIds.add(request.id);
  const acceptedRequest = await restPatch(a, 'message_requests', `id=eq.${request.id}`, { status: 'accepted' }, 'id,status');
  assert(acceptedRequest[0]?.status === 'accepted', 'Message request acceptance failed');
  const concurrentConversationCount = 12;
  const conversationIds = await Promise.all(Array.from({ length: concurrentConversationCount }, (_, index) => apiRequest('/rest/v1/rpc/create_dating_conversation', {
    method: 'POST', token: index % 2 === 0 ? a.accessToken : b.accessToken,
    body: JSON.stringify({ target_user_id: index % 2 === 0 ? b.id : a.id }),
  })));
  const uniqueConversationIds = [...new Set(conversationIds)];
  assert(uniqueConversationIds.length === 1, 'Concurrent conversation creation returned multiple conversation IDs');
  const conversationId = uniqueConversationIds[0];
  assert(typeof conversationId === 'string' && conversationId, 'Accepted message request did not create a conversation');
  cleanup.targetIds.add(conversationId);
  const directConversations = await client.query(
    `select count(*)::integer as count
     from public.conversations c
     where c.deleted_at is null
       and exists (select 1 from public.conversation_members cm where cm.conversation_id = c.id and cm.user_id = $1)
       and exists (select 1 from public.conversation_members cm where cm.conversation_id = c.id and cm.user_id = $2)
       and (select count(*) from public.conversation_members cm where cm.conversation_id = c.id) = 2`,
    [a.id, b.id],
  );
  assert(directConversations.rows[0].count === 1, 'Concurrent conversation creation persisted duplicate direct conversations');
  const messageA = await restInsert(a, 'messages', { conversation_id: conversationId, sender_id: a.id, body: `${marker} message A` }, 'id,conversation_id,sender_id');
  const messageB = await restInsert(b, 'messages', { conversation_id: conversationId, sender_id: b.id, body: `${marker} message B` }, 'id,conversation_id,sender_id');
  cleanup.targetIds.add(messageA.id);
  cleanup.targetIds.add(messageB.id);
  const concurrentMessageCount = 16;
  await Promise.all(Array.from({ length: concurrentMessageCount }, (_, index) => {
    const sender = index % 2 === 0 ? a : b;
    return restInsert(sender, 'messages', {
      conversation_id: conversationId,
      sender_id: sender.id,
      body: `${marker} concurrent message ${index}`,
    }, 'id,conversation_id,sender_id');
  }));
  const concurrentMessages = await client.query(
    `select count(*)::integer as count from public.messages where conversation_id = $1 and body like $2 and deleted_at is null`,
    [conversationId, `${marker} concurrent message %`],
  );
  assert(concurrentMessages.rows[0].count === concurrentMessageCount, 'Concurrent messages were lost or duplicated');
  const idempotentRetryCount = 12;
  const idempotentClientMessageId = crypto.randomUUID();
  const idempotentBody = `${marker} idempotent retry message`;
  const idempotentResponses = await Promise.all(Array.from({ length: idempotentRetryCount }, () => apiRequest('/rest/v1/rpc/send_message_idempotent', {
    method: 'POST', token: a.accessToken,
    body: JSON.stringify(messageRpcPayload(b.id, idempotentClientMessageId, idempotentBody)),
  })));
  const idempotentMessageIds = [...new Set(idempotentResponses.map((response) => rpcMessageRow(response)?.id).filter(Boolean))];
  assert(idempotentMessageIds.length === 1, 'Concurrent retries returned different message IDs');
  cleanup.targetIds.add(idempotentMessageIds[0]);
  const persistedIdempotentMessages = await client.query(
    `select count(*)::integer as count from public.messages where sender_id = $1 and client_message_id = $2`,
    [a.id, idempotentClientMessageId],
  );
  assert(persistedIdempotentMessages.rows[0].count === 1, 'Concurrent retries persisted duplicate messages');
  await expectFailure(() => apiRequest('/rest/v1/rpc/send_message_idempotent', {
    method: 'POST', token: a.accessToken,
    body: JSON.stringify(messageRpcPayload(b.id, idempotentClientMessageId, `${idempotentBody} changed`)),
  }), 'Reusing a client message id with changed content was allowed');
  let deviceASession = await signIn(a.email, sharedPassword);
  let deviceBSession = await signIn(b.email, sharedPassword);
  assert(deviceASession.user?.id === a.id && deviceBSession.user?.id === b.id, 'Secondary device sessions did not preserve user identity');
  const reconnectWaveCount = 8;
  const reconnectMessagesPerWave = 3;
  const reconnectAttemptsPerMessage = 3;
  const reconnectMessageIds = new Set();
  for (let wave = 0; wave < reconnectWaveCount; wave += 1) {
    if (wave > 0 && wave % 2 === 0) {
      [deviceASession, deviceBSession] = await Promise.all([
        refreshSession(deviceASession.refresh_token, a.id),
        refreshSession(deviceBSession.refresh_token, b.id),
      ]);
    }

    const waveResults = await Promise.all(Array.from({ length: reconnectMessagesPerWave }, async (_, messageIndex) => {
      const sender = (wave + messageIndex) % 2 === 0 ? a : b;
      const recipient = sender.id === a.id ? b : a;
      const deviceSession = sender.id === a.id ? deviceASession : deviceBSession;
      const clientMessageId = crypto.randomUUID();
      const body = `${marker} reconnect wave ${wave} message ${messageIndex}`;
      const attempts = await Promise.all(Array.from({ length: reconnectAttemptsPerMessage }, async (__, attemptIndex) => {
        await delay(attemptIndex * 20 + wave * 5);
        return apiRequest('/rest/v1/rpc/send_message_idempotent', {
          method: 'POST', token: attemptIndex === 0 ? sender.accessToken : deviceSession.access_token,
          body: JSON.stringify(messageRpcPayload(recipient.id, clientMessageId, body)),
        });
      }));
      const ids = [...new Set(attempts.map((response) => rpcMessageRow(response)?.id).filter(Boolean))];
      assert(ids.length === 1, `Reconnect wave ${wave} message ${messageIndex} returned duplicate IDs`);
      return ids[0];
    }));
    waveResults.forEach((id) => {
      reconnectMessageIds.add(id);
      cleanup.targetIds.add(id);
    });
    await delay(40 + wave * 10);
  }
  const expectedReconnectMessages = reconnectWaveCount * reconnectMessagesPerWave;
  const persistedReconnectMessages = await client.query(
    `select count(*)::integer as count
     from public.messages
     where sender_id = any($1::uuid[])
       and body like $2
       and client_message_id is not null`,
    [[a.id, b.id], `${marker} reconnect wave %`],
  );
  assert(reconnectMessageIds.size === expectedReconnectMessages && persistedReconnectMessages.rows[0].count === expectedReconnectMessages, 'Multi-session reconnect soak did not persist exactly one row per logical message');
  const messageAsset = await uploadObject(a, 'message-media', 'message-attachment', cleanup);
  await client.query(`update public.media_assets set status = 'approved' where id = $1`, [messageAsset.id]);
  await apiRequest(`/storage/v1/object/message-media/${messageAsset.storage_path}`, {
    method: 'POST', token: deviceASession.access_token, rawBody: tinyPng,
    headers: { 'content-type': 'image/png', 'x-upsert': 'true' },
  });
  const retriedStorageObject = await client.query(
    `select count(*)::integer as count
     from storage.objects
     where bucket_id = 'message-media' and name = $1`,
    [messageAsset.storage_path],
  );
  assert(retriedStorageObject.rows[0].count === 1, 'A repeated media upload created duplicate storage objects');
  await expectFailure(() => restInsert(b, 'message_attachments', {
    message_id: messageB.id, media_asset_id: messageAsset.id, storage_path: messageAsset.storage_path, media_type: 'image',
  }, 'id,message_id,media_asset_id'), 'A message sender could attach media owned by another user');
  const attachmentRetryCount = 8;
  const attachmentClientMessageId = crypto.randomUUID();
  const attachmentResponses = await Promise.all(Array.from({ length: attachmentRetryCount }, () => apiRequest('/rest/v1/rpc/send_message_idempotent', {
    method: 'POST', token: a.accessToken,
    body: JSON.stringify(messageRpcPayload(b.id, attachmentClientMessageId, `${marker} idempotent attachment`, {
      message_kind_value: 'image',
      message_media_asset_id: messageAsset.id,
      attachment_storage_path: messageAsset.storage_path,
      attachment_media_type: 'image',
    })),
  })));
  const attachmentMessageIds = [...new Set(attachmentResponses.map((response) => rpcMessageRow(response)?.id).filter(Boolean))];
  assert(attachmentMessageIds.length === 1, 'Concurrent attachment retries returned different message IDs');
  cleanup.targetIds.add(attachmentMessageIds[0]);
  const persistedAttachmentState = await client.query(
    `select
       (select count(*) from public.messages where sender_id = $1 and client_message_id = $2)::integer as messages,
       (select count(*) from public.message_attachments where message_id = $3)::integer as attachments`,
    [a.id, attachmentClientMessageId, attachmentMessageIds[0]],
  );
  assert(persistedAttachmentState.rows[0].messages === 1 && persistedAttachmentState.rows[0].attachments === 1, 'Attachment retries did not persist exactly one message and one attachment');
  await apiRequest(`/storage/v1/object/authenticated/message-media/${messageAsset.storage_path}`, { token: a.accessToken });
  await apiRequest(`/storage/v1/object/authenticated/message-media/${messageAsset.storage_path}`, { token: b.accessToken });
  await restInsert(a, 'message_read_receipts', { message_id: messageB.id, user_id: a.id }, 'message_id,user_id');
  result.messageRequestsAndChat = {
    request: true, decline: true, accept: true, conversation: true, messages: 2,
    concurrentConversationRequests: concurrentConversationCount, concurrentMessages: concurrentMessageCount,
    idempotentMessageRetries: idempotentRetryCount, changedRetryPayloadRejected: true,
    multiSessionReconnectSoak: {
      waves: reconnectWaveCount,
      logicalMessages: expectedReconnectMessages,
      totalAttempts: expectedReconnectMessages * reconnectAttemptsPerMessage,
      sessionRefreshes: 6,
    },
    idempotentAttachmentRetries: attachmentRetryCount, crossOwnerAttachmentRejected: true,
    repeatedMediaUploadSingleObject: true, mediaAttachment: true, participantMediaAccess: true, readReceipt: true,
  };

  currentPhase = 'dating actions, matches, and unmatch lifecycle';
  const pass = await apiRequest('/functions/v1/dating-action', { method: 'POST', token: a.accessToken, body: JSON.stringify({ profileId: b.id, action: 'pass' }) });
  assert(pass.data?.action === 'pass', 'Dating pass action failed');
  const undo = await apiRequest('/functions/v1/dating-action', { method: 'POST', token: a.accessToken, body: JSON.stringify({ profileId: b.id, action: 'undo' }) });
  assert(undo.data?.action === 'undo', 'Dating undo action failed');
  const concurrentDatingActionCount = 12;
  const reciprocalDatingResults = await Promise.all([
    ...Array.from({ length: concurrentDatingActionCount }, () => apiRequest('/functions/v1/dating-action', {
      method: 'POST', token: a.accessToken, body: JSON.stringify({ profileId: b.id, action: 'like' }),
    })),
    ...Array.from({ length: concurrentDatingActionCount }, () => apiRequest('/functions/v1/dating-action', {
      method: 'POST', token: b.accessToken, body: JSON.stringify({ profileId: a.id, action: 'superlike' }),
    })),
  ]);
  const swipeAResults = reciprocalDatingResults.slice(0, concurrentDatingActionCount);
  const swipeBResults = reciprocalDatingResults.slice(concurrentDatingActionCount);
  assert(swipeAResults.every((entry) => entry.data?.action === 'like'), 'Concurrent likes returned an invalid action');
  assert(swipeAResults.filter((entry) => entry.data?.idempotent === true).length === concurrentDatingActionCount - 1, 'Concurrent likes were not idempotent');
  assert(swipeBResults.every((entry) => entry.data?.action === 'superlike'), 'Concurrent Super Likes returned an invalid action');
  assert(swipeBResults.filter((entry) => entry.data?.idempotent === true).length === concurrentDatingActionCount - 1, 'Concurrent Super Likes were not idempotent');
  assert(reciprocalDatingResults.some((entry) => entry.data?.matched === true), 'Simultaneous reciprocal dating actions did not create a match');
  const datingState = await client.query(
    `select
       (select count(*) from public.dating_actions where actor_id = $1 and target_id = $2)::integer as actor_actions,
       (select count(*) from public.dating_actions where actor_id = $2 and target_id = $1)::integer as target_actions,
       (select count(*) from public.matches where unmatched_at is null and ((user_a_id = $1 and user_b_id = $2) or (user_a_id = $2 and user_b_id = $1)))::integer as active_matches`,
    [a.id, b.id],
  );
  assert(datingState.rows[0].actor_actions === 1 && datingState.rows[0].target_actions === 1 && datingState.rows[0].active_matches === 1, 'Concurrent dating actions persisted duplicate state');
  const matchedResult = swipeBResults.find((entry) => entry.data?.matchId);
  if (matchedResult?.data?.matchId) cleanup.targetIds.add(matchedResult.data.matchId);
  await expectFailure(
    () => apiRequest('/functions/v1/dating-action', { method: 'POST', token: a.accessToken, body: JSON.stringify({ profileId: a.id, action: 'like' }) }),
    'Self-swipe protection failed',
    [400, 403],
  );
  result.dating = {
    pass: true, undo: true, like: true, duplicateLikeIdempotent: true, superlike: true, match: true,
    concurrentActionsPerUser: concurrentDatingActionCount, singleActionPerPair: true, singleActiveMatch: true,
    selfSwipeRejected: true,
  };

  const mixedSurfaceWaveCount = 12;
  const mixedWritesPerWave = 10;
  const mixedReadsPerWave = 6;
  let mixedSessionRefreshes = 0;
  for (let wave = 0; wave < mixedSurfaceWaveCount; wave += 1) {
    if (wave > 0 && wave % 3 === 0) {
      [deviceASession, deviceBSession] = await Promise.all([
        refreshSession(deviceASession.refresh_token, a.id),
        refreshSession(deviceBSession.refresh_token, b.id),
      ]);
      mixedSessionRefreshes += 2;
    }

    const deviceA = { ...a, accessToken: deviceASession.access_token };
    const deviceB = { ...b, accessToken: deviceBSession.access_token };
    const messageSender = wave % 2 === 0 ? deviceA : deviceB;
    const messageRecipient = wave % 2 === 0 ? b : a;
    const mixedMessageClientId = crypto.randomUUID();
    const mixedMessageBody = `${marker} mixed message ${wave}`;
    const writes = await Promise.all([
      restInsert(deviceB, 'post_comments', {
        post_id: post.id, author_id: b.id, body: `${marker} mixed comment ${wave}`, status: 'approved',
      }, 'id,post_id,author_id'),
      restUpsert(deviceB, 'post_reactions', { post_id: post.id, user_id: b.id, reaction: 'like' }, 'post_id,user_id,reaction'),
      restUpsert(deviceB, 'story_views', { story_id: story.id, viewer_id: b.id }, 'story_id,viewer_id'),
      restUpsert(deviceB, 'story_reactions', { story_id: story.id, user_id: b.id, reaction: 'like' }, 'story_id,user_id,reaction'),
      restUpsert(deviceA, 'answer_reactions', { answer_id: answer.id, user_id: a.id, reaction: 'like' }, 'answer_id,user_id,reaction'),
      restUpsert(deviceB, 'event_rsvps', { event_id: event.id, user_id: b.id, status: 'going' }, 'event_id,user_id,status'),
      restInsert(deviceB, 'service_contacts', {
        service_id: service.id, requester_id: b.id, message: `${marker} mixed service contact ${wave}`,
      }, 'id,service_id,requester_id'),
      restUpsert(deviceB, 'saved_items', { user_id: b.id, item_type: 'post', item_id: post.id }, 'user_id,item_type,item_id'),
      apiRequest('/rest/v1/rpc/send_message_idempotent', {
        method: 'POST', token: messageSender.accessToken,
        body: JSON.stringify(messageRpcPayload(messageRecipient.id, mixedMessageClientId, mixedMessageBody)),
      }),
      apiRequest('/functions/v1/dating-action', {
        method: 'POST', token: deviceASession.access_token,
        body: JSON.stringify({ profileId: b.id, action: 'like' }),
      }),
    ]);
    const mixedMessage = rpcMessageRow(writes[8]);
    assert(mixedMessage?.id && writes[9]?.data?.action === 'like', `Mixed surface wave ${wave} returned an invalid write result`);
    cleanup.targetIds.add(writes[0].id);
    cleanup.targetIds.add(mixedMessage.id);

    const reads = await Promise.all([
      restRead(deviceA, `posts?select=id&id=eq.${post.id}&status=eq.approved`),
      restRead(deviceB, `stories?select=id&id=eq.${story.id}&status=eq.approved`),
      restRead(deviceA, `questions?select=id&id=eq.${question.id}&status=eq.approved`),
      restRead(deviceB, `events?select=id&id=eq.${event.id}&status=eq.approved`),
      restRead(deviceA, `services?select=id&id=eq.${service.id}&status=eq.approved`),
      restRead(messageSender, `messages?select=id&client_message_id=eq.${mixedMessageClientId}`),
    ]);
    assert(reads.every((rows) => rows.length === 1), `Mixed surface wave ${wave} did not read back every canonical target`);
    await delay(60 + wave * 10);
  }

  const mixedSurfaceState = await client.query(
    `select
       (select count(*) from public.post_comments where post_id = $1 and body like $7 and deleted_at is null)::integer as comments,
       (select count(*) from public.service_contacts where service_id = $2 and message like $8)::integer as service_contacts,
       (select count(*) from public.messages where conversation_id = $3 and body like $9 and deleted_at is null)::integer as messages,
       (select count(*) from public.post_reactions where post_id = $1 and user_id = $4)::integer as post_reactions,
       (select count(*) from public.story_reactions where story_id = $5 and user_id = $4)::integer as story_reactions,
       (select count(*) from public.answer_reactions where answer_id = $6 and user_id = $10)::integer as answer_reactions,
       (select count(*) from public.event_rsvps where event_id = $11 and user_id = $4 and status = 'going')::integer as event_rsvps,
       (select count(*) from public.dating_actions where actor_id = $10 and target_id = $4)::integer as dating_actions`,
    [
      post.id, service.id, conversationId, b.id, story.id, answer.id,
      `${marker} mixed comment %`, `${marker} mixed service contact %`, `${marker} mixed message %`, a.id, event.id,
    ],
  );
  const mixedState = mixedSurfaceState.rows[0];
  assert(
    mixedState.comments === mixedSurfaceWaveCount
      && mixedState.service_contacts === mixedSurfaceWaveCount
      && mixedState.messages === mixedSurfaceWaveCount
      && mixedState.post_reactions === 1
      && mixedState.story_reactions === 1
      && mixedState.answer_reactions === 1
      && mixedState.event_rsvps === 1
      && mixedState.dating_actions === 1,
    'Mixed all-surface soak persisted missing or duplicate final state',
  );
  result.mixedAllSurfaceSoak = {
    waves: mixedSurfaceWaveCount,
    writes: mixedSurfaceWaveCount * mixedWritesPerWave,
    reads: mixedSurfaceWaveCount * mixedReadsPerWave,
    sessionRefreshes: mixedSessionRefreshes,
    exactFinalState: true,
  };

  currentPhase = 'push device RPC registration, removal, and privacy';
  const pushToken = `ExponentPushToken[qa-${runId}]`;
  const pushRegistration = await apiRequest('/rest/v1/rpc/register_push_device', {
    method: 'POST', token: b.accessToken,
    body: JSON.stringify({
      push_token: pushToken,
      push_platform: 'qa',
      push_installation_id: `qa-${runId}-b`,
      push_device_name: 'Lifecycle QA B',
      push_app_version: 'qa',
      push_project_id: 'd0416f74-338a-46dc-a15d-b5488aee30a3',
      push_permission_status: 'granted',
    }),
  });
  assert(Array.isArray(pushRegistration) && pushRegistration[0]?.updated_at, 'Push device RPC registration failed');
  const registeredPush = await restRead(b, `push_devices?select=id,user_id,platform&expo_push_token=eq.${encodeURIComponent(pushToken)}`);
  assert(registeredPush.length === 1 && registeredPush[0].user_id === b.id, 'Registered push device was not visible to its owner');
  await expectFailure(
    () => restInsert(a, 'push_devices', { user_id: a.id, expo_push_token: `ExponentPushToken[qa-direct-${runId}]`, platform: 'qa' }, 'id'),
    'Direct push device table writes were allowed',
    [401, 403],
  );

  const removablePushToken = `ExponentPushToken[qa-remove-${runId}]`;
  const removableRegistration = await apiRequest('/rest/v1/rpc/register_push_device', {
    method: 'POST', token: a.accessToken,
    body: JSON.stringify({
      push_token: removablePushToken,
      push_platform: 'qa',
      push_installation_id: `qa-${runId}-a`,
      push_device_name: 'Lifecycle QA A',
      push_app_version: 'qa',
      push_project_id: 'd0416f74-338a-46dc-a15d-b5488aee30a3',
      push_permission_status: 'granted',
    }),
  });
  assert(Array.isArray(removableRegistration) && removableRegistration[0]?.updated_at, 'Removable push device RPC registration failed');
  const disabledPush = await apiRequest('/rest/v1/rpc/disable_push_device', {
    method: 'POST', token: a.accessToken,
    body: JSON.stringify({ push_token: removablePushToken, push_installation_id: null }),
  });
  assert(disabledPush === true, 'Push device RPC removal failed');
  const activeRemovedPush = await restRead(a, `push_devices?select=id&expo_push_token=eq.${encodeURIComponent(removablePushToken)}&disabled_at=is.null`);
  assert(activeRemovedPush.length === 0, 'Disabled push device remained active');
  const pushTokenLeak = await restRead(a, `push_devices?select=id&expo_push_token=eq.${encodeURIComponent(pushToken)}`);
  assert(pushTokenLeak.length === 0, 'Another user could read a private push token');
  result.pushDeviceLifecycle = { registerRpc: true, directWriteDenied: true, removeRpc: true, privateFromOtherUsers: true };

  currentPhase = 'reports, adversarial boundaries, deletion, and notifications';
  const reportAsset = await uploadObject(b, 'reports-media', 'report-evidence', cleanup);
  const report = await restInsert(b, 'reports', {
    reporter_id: b.id, target_user_id: null, target_type: 'post', target_id: post.id,
    category: 'other', severity: 'medium', reason: 'Controlled QA lifecycle report',
    details: `${marker} controlled report`, evidence_media_asset_ids: [reportAsset.id], status: 'pending',
  }, 'id,reporter_id,target_type,target_id,status');
  cleanup.targetIds.add(report.id);
  const reportMetadataLeak = await restRead(a, `media_assets?select=id&id=eq.${reportAsset.id}`);
  assert(reportMetadataLeak.length === 0, 'Private report evidence metadata leaked to the reported user');
  await expectFailure(
    () => apiRequest(`/storage/v1/object/authenticated/reports-media/${reportAsset.storage_path}`, { token: a.accessToken }),
    'Report evidence image privacy failed',
    [400, 403, 404],
  );
  result.reporting = { submit: true, evidenceMedia: true, privateFromReportedUser: true };

  const deletionTime = new Date().toISOString();
  const disposablePost = await restInsert(a, 'posts', {
    author_id: a.id, body: `${marker} disposable post`, hashtags: ['qa-delete'], status: 'approved',
  }, 'id,author_id,status');
  cleanup.targetIds.add(disposablePost.id);
  const unauthorizedPostDelete = await restPatch(b, 'posts', `id=eq.${disposablePost.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(unauthorizedPostDelete.length === 0, 'A non-owner was able to delete another user\'s post');
  const ownerPostDelete = await restPatch(a, 'posts', `id=eq.${disposablePost.id}&author_id=eq.${a.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerPostDelete[0]?.deleted_at, 'Post owner deletion failed');

  const rejectedPost = await restInsert(a, 'posts', {
    author_id: a.id, body: `${marker} moderation rejection post`, hashtags: ['qa-reject'], status: 'approved',
  }, 'id,author_id,status');
  cleanup.targetIds.add(rejectedPost.id);
  await adminModerate(adminSession, 'post', rejectedPost.id, 'rejected');
  const rejectedPostState = await restRead(a, `posts?select=id,status&id=eq.${rejectedPost.id}`);
  assert(rejectedPostState[0]?.status === 'rejected', 'Admin moderation rejection did not persist');

  const anonymousProfileRead = await observeBoundary(() => apiRequest(
    `/rest/v1/profiles?select=user_id,email,birthday,display_name&user_id=eq.${a.id}`,
  ));
  const anonymousLocationRead = await observeBoundary(() => apiRequest(
    `/rest/v1/user_locations?select=user_id,latitude,longitude&user_id=eq.${a.id}`,
  ));
  const crossUserLocationRead = await observeBoundary(() => restRead(
    b,
    `user_locations?select=user_id,latitude,longitude&user_id=eq.${a.id}`,
  ));
  const crossUserSensitiveProfileRead = await observeBoundary(() => restRead(
    b,
    `profiles?select=user_id,email,birthday&user_id=eq.${a.id}`,
  ));
  const ownPrivateProfile = await apiRequest('/rest/v1/rpc/get_my_private_profile', {
    method: 'POST', token: a.accessToken, body: '{}',
  });
  assert(
    Array.isArray(ownPrivateProfile)
      && ownPrivateProfile[0]?.user_id === a.id
      && ownPrivateProfile[0]?.email === a.email
      && ownPrivateProfile[0]?.birthday,
    'Private current-user profile RPC did not return the owner private fields',
  );
  const publicLocation = await apiRequest('/rest/v1/rpc/public_profile_locations', {
    method: 'POST', token: b.accessToken, body: JSON.stringify({ target_user_ids: [a.id] }),
  });
  const publicLocationRow = Array.isArray(publicLocation) ? publicLocation[0] : null;
  assert(publicLocationRow?.user_id === a.id, 'Public profile location RPC did not return the visible profile');
  assert(
    [publicLocationRow.latitude, publicLocationRow.longitude]
      .filter((coordinate) => coordinate != null)
      .every((coordinate) => Math.abs((coordinate * 10) - Math.round(coordinate * 10)) < 0.000001),
    'Public profile location RPC returned coordinates more precise than one decimal place',
  );
  const anonymousNotification = await observeBoundary(() => apiRequest('/rest/v1/rpc/create_real_activity_notification', {
    method: 'POST',
    body: JSON.stringify({
      recipient_user_id: a.id,
      notification_type: 'qa_security_probe',
      notification_title: `${marker} anonymous RPC probe`,
      notification_body: 'Controlled security scan',
      notification_data: { qaRunId: runId },
    }),
  }));
  const ownerReapproval = await observeBoundary(() => restPatch(
    a,
    'posts',
    `id=eq.${rejectedPost.id}&author_id=eq.${a.id}`,
    { status: 'approved' },
    'id,status',
  ));
  const ownerReapproved = ownerReapproval.allowed
    && Array.isArray(ownerReapproval.value)
    && ownerReapproval.value[0]?.status === 'approved';
  if (ownerReapproved) await adminModerate(adminSession, 'post', rejectedPost.id, 'rejected');

  result.adversarialSecurity = {
    anonymousSensitiveProfileReadable: anonymousProfileRead.allowed
      && Array.isArray(anonymousProfileRead.value)
      && anonymousProfileRead.value.length > 0,
    anonymousExactLocationReadable: anonymousLocationRead.allowed
      && Array.isArray(anonymousLocationRead.value)
      && anonymousLocationRead.value.some((row) => row.latitude != null || row.longitude != null),
    authenticatedCrossUserExactLocationReadable: crossUserLocationRead.allowed
      && Array.isArray(crossUserLocationRead.value)
      && crossUserLocationRead.value.some((row) => row.latitude != null || row.longitude != null),
    authenticatedCrossUserPrivateProfileReadable: crossUserSensitiveProfileRead.allowed
      && Array.isArray(crossUserSensitiveProfileRead.value)
      && crossUserSensitiveProfileRead.value.length > 0,
    anonymousNotificationRpcExecutable: anonymousNotification.allowed && Boolean(anonymousNotification.value),
    rejectedOwnerCouldReapprove: ownerReapproved,
  };
  result.profilePrivacyBoundary = {
    ownerPrivateProfileAvailable: true,
    publicLocationAvailable: true,
    publicLocationMaximumPrecisionDecimals: 1,
  };

  const disposableComment = await restInsert(b, 'post_comments', {
    post_id: post.id, author_id: b.id, body: `${marker} disposable comment`, status: 'approved',
  }, 'id,post_id,author_id');
  cleanup.targetIds.add(disposableComment.id);
  const ownerCommentDelete = await restPatch(b, 'post_comments', `id=eq.${disposableComment.id}&author_id=eq.${b.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerCommentDelete[0]?.deleted_at, 'Comment owner deletion failed');

  const disposableStory = await restInsert(a, 'stories', {
    author_id: a.id, media_asset_id: storyAsset.id, caption: `${marker} disposable story`, status: 'approved',
  }, 'id,author_id,status');
  cleanup.targetIds.add(disposableStory.id);
  const ownerStoryDelete = await restPatch(a, 'stories', `id=eq.${disposableStory.id}&author_id=eq.${a.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerStoryDelete[0]?.deleted_at, 'Story owner deletion failed');

  const disposableQuestion = await restInsert(a, 'questions', {
    author_id: a.id, title: `${marker} disposable question`, body: `${marker} disposable question body`, category: 'Community', city: 'Oslo', status: 'pending',
  }, 'id,author_id,status');
  cleanup.targetIds.add(disposableQuestion.id);
  await adminModerate(adminSession, 'question', disposableQuestion.id, 'approved');
  const disposableAnswer = await restInsert(b, 'answers', {
    question_id: disposableQuestion.id, author_id: b.id, body: `${marker} disposable answer`, status: 'pending',
  }, 'id,question_id,author_id');
  cleanup.targetIds.add(disposableAnswer.id);
  const ownerAnswerDelete = await restPatch(b, 'answers', `id=eq.${disposableAnswer.id}&author_id=eq.${b.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerAnswerDelete[0]?.deleted_at, 'Answer owner deletion failed');
  const ownerQuestionDelete = await restPatch(a, 'questions', `id=eq.${disposableQuestion.id}&author_id=eq.${a.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerQuestionDelete[0]?.deleted_at, 'Question owner deletion failed');

  const disposableEvent = await restInsert(a, 'events', {
    organizer_id: a.id, title: `${marker} disposable event`, description: `${marker} disposable event description`,
    starts_at: new Date(Date.now() + 14 * 86400000).toISOString(), city: 'Oslo', country: 'Norway',
    category: 'Community', visibility: 'public', status: 'pending',
  }, 'id,organizer_id,status');
  cleanup.targetIds.add(disposableEvent.id);
  await adminModerate(adminSession, 'event', disposableEvent.id, 'approved');
  const unauthorizedEventDelete = await restPatch(b, 'events', `id=eq.${disposableEvent.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(unauthorizedEventDelete.length === 0, 'A non-owner was able to delete another user\'s event');
  const ownerEventDelete = await restPatch(a, 'events', `id=eq.${disposableEvent.id}&organizer_id=eq.${a.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerEventDelete[0]?.deleted_at, 'Event owner deletion failed');

  const disposableProvider = await restInsert(a, 'service_providers', {
    owner_id: a.id, display_name: `${marker} disposable provider`, business_name: 'Disposable QA Service',
    bio: `${marker} disposable provider bio`, category: 'Other', city: 'Oslo', country: 'Norway', status: 'pending',
  }, 'id,owner_id,status');
  cleanup.targetIds.add(disposableProvider.id);
  await adminModerate(adminSession, 'service_provider', disposableProvider.id, 'approved');
  const unauthorizedProviderDelete = await restPatch(b, 'service_providers', `id=eq.${disposableProvider.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(unauthorizedProviderDelete.length === 0, 'A non-owner was able to delete another user\'s service provider');
  const ownerProviderDelete = await restPatch(a, 'service_providers', `id=eq.${disposableProvider.id}&owner_id=eq.${a.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerProviderDelete[0]?.deleted_at, 'Service provider owner deletion failed');

  const ownerReviewDelete = await restPatch(b, 'service_reviews', `id=eq.${review.id}&reviewer_id=eq.${b.id}`, { deleted_at: deletionTime }, 'id,deleted_at');
  assert(ownerReviewDelete[0]?.deleted_at, 'Service review owner deletion failed');
  result.deletionAndOwnership = {
    post: true, comment: true, story: true, answer: true, question: true, event: true,
    serviceProvider: true, serviceReview: true, nonOwnerDenied: 3, adminRejection: true,
  };

  const notifications = await restRead(a, `notifications?select=id,type,read_at&created_at=gte.${encodeURIComponent(startedAt)}&order=created_at.asc`);
  assert(notifications.length > 0, 'No lifecycle notifications were generated');
  const unauthorizedNotificationRead = await restPatch(b, 'notifications', `id=eq.${notifications[0].id}`, { read_at: new Date().toISOString() }, 'id');
  assert(unauthorizedNotificationRead.length === 0, 'Another user could mark a private notification as read');
  await restPatch(a, 'notifications', `id=eq.${notifications[0].id}`, { read_at: new Date().toISOString() }, 'id,read_at');
  result.notifications = { generated: notifications.length, markRead: true, crossUserUpdateDenied: true };

  const dbCounts = await client.query(
    `select
      (select count(*) from public.posts where author_id = $1)::int posts,
      (select count(*) from public.stories where author_id = $1)::int stories,
      (select count(*) from public.questions where author_id = $1)::int questions,
      (select count(*) from public.events where organizer_id = $1)::int events,
      (select count(*) from public.service_providers where owner_id = $1)::int providers,
      (select count(*) from public.messages where sender_id = any($2::uuid[]))::int messages,
      (select count(*) from public.notifications where user_id = any($2::uuid[]) and created_at >= $3::timestamptz)::int notifications`,
    [a.id, sessions.map((session) => session.id), startedAt],
  );
  result.databaseVerification = dbCounts.rows[0];

  const deletion = await apiRequest('/functions/v1/delete-account-soft', {
    method: 'POST', token: b.accessToken, body: JSON.stringify({}),
  });
  assert(deletion.data?.deleted === true && deletion.data?.requestId, 'Self-service account deletion did not create a deletion request');
  const deletionState = await client.query(
    `select p.status, p.profile_visibility, p.deleted_at, d.status deletion_status,
            exists(select 1 from public.push_devices pd where pd.user_id = p.user_id and pd.disabled_at is not null) push_disabled
     from public.profiles p
     join public.account_deletion_requests d on d.user_id = p.user_id
     where p.user_id = $1`,
    [b.id],
  );
  const deleted = deletionState.rows[0];
  assert(deleted?.status === 'deleted' && deleted?.profile_visibility === 'none' && deleted?.deleted_at, 'Account deletion did not close the profile immediately');
  assert(deleted?.deletion_status === 'requested' && deleted?.push_disabled === true, 'Account deletion queue or push-device shutdown is incomplete');
  result.accountDeletion = { immediateProfileClosure: true, durableQueue: true, pushDisabled: true };
  return result;
}

async function cleanupRun(client, sessions, cleanup) {
  const userIds = sessions.map((session) => session.id).filter(Boolean);
  const targetIds = [...cleanup.targetIds];
  if (targetIds.length) {
    await client.query(`delete from public.content_moderation_queue where target_id = any($1::uuid[])`, [targetIds]).catch(() => undefined);
    await client.query(`delete from public.moderation_status_events where target_id = any($1::uuid[])`, [targetIds]).catch(() => undefined);
    await client.query(`delete from public.admin_actions where target_id = any($1::uuid[])`, [targetIds]).catch(() => undefined);
  }
  if (userIds.length) {
    await client.query(`delete from public.reports where reporter_id = any($1::uuid[]) or target_user_id = any($1::uuid[])`, [userIds]).catch(() => undefined);
    await client.query(`delete from public.dating_action_events where actor_id = any($1::uuid[]) or target_id = any($1::uuid[])`, [userIds]).catch(() => undefined);
    await client.query(`delete from public.notifications where user_id = any($1::uuid[])`, [userIds]).catch(() => undefined);
  }
  for (const object of cleanup.storage) {
    await apiRequest(`/storage/v1/object/${object.bucket}/${object.path}`, {
      method: 'DELETE', key: serviceRoleKey, token: serviceRoleKey,
    });
  }
  if (cleanup.storage.length) {
    const remainingStorage = await client.query(
      'select count(*)::integer as count from storage.objects where name = any($1::text[])',
      [cleanup.storage.map((object) => object.path)],
    );
    assert(remainingStorage.rows[0].count === 0, 'Current lifecycle storage objects remain after cleanup');
  }
  if (userIds.length) {
    await purgeLifecyclePublicData(client, userIds);
  }
  for (const session of sessions) {
    if (!session.id) continue;
    await apiRequest(`/auth/v1/admin/users/${session.id}?should_soft_delete=false`, {
      method: 'DELETE', key: serviceRoleKey, token: serviceRoleKey,
    }).catch(() => undefined);
  }
  await deleteMarkedAuthUsers(client, runId);
  if (userIds.length) {
    const remaining = await client.query(
      `select
         (select count(*) from public.profiles where user_id = any($1::uuid[]))::int as profiles,
         (select count(*) from auth.users where id = any($1::uuid[]))::int as auth_users`,
      [userIds],
    );
    assert(remaining.rows[0].profiles === 0 && remaining.rows[0].auth_users === 0, 'Disposable lifecycle accounts remain after cleanup');
  }
}

async function main() {
  const client = new Client({
    host, port: 5432, user: `postgres.${projectRef}`, password: databasePassword,
    database: 'postgres', ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000,
  });
  const cleanup = { storage: [], targetIds: new Set() };
  const sessions = [];
  let lifecycle = null;
  let primaryError = null;
  let cleanupError = null;
  let staleStorageObjectsDeleted = 0;
  await client.connect();
  try {
    currentPhase = 'stale lifecycle cleanup';
    await cleanupStaleLifecycleUsers(client);
    staleStorageObjectsDeleted = await cleanupOrphanedLifecycleStorage(client);
    currentPhase = 'admin authentication';
    const adminSession = await signIn(adminEmail, adminPassword);
    currentPhase = 'disposable user registration';
    for (const definition of users) sessions.push(await registerDisposableUser(definition));
    assert(new Set(sessions.map((session) => session.id)).size === 2, 'Disposable users are not distinct');
    currentPhase = 'legal consent';
    for (const session of sessions) await acceptLegalPolicies(session);
    currentPhase = 'profile onboarding, photo upload, and admin approval';
    for (const session of sessions) await prepareProfile(session, adminSession, cleanup);
    await assertProfilesReady(client, sessions);
    lifecycle = await runMutualLifecycle(client, sessions, adminSession, cleanup);
  } catch (error) {
    primaryError = new Error(`[${currentPhase}] ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    currentPhase = 'final cleanup';
    try { await cleanupRun(client, sessions, cleanup); } catch (error) { cleanupError = error; }
    await client.end();
  }
  if (primaryError || cleanupError) {
    const messages = [primaryError && `test: ${primaryError.message}`, cleanupError && `cleanup: ${cleanupError.message}`].filter(Boolean);
    throw new Error(messages.join('; '));
  }
  const securityFailures = Object.entries(lifecycle?.adversarialSecurity ?? {})
    .filter(([, exposed]) => exposed)
    .map(([boundary]) => boundary);
  console.log(JSON.stringify({
    ok: securityFailures.length === 0, projectRef, runId,
    registration: {
      publicSignup: sessions.filter((session) => session.registrationMode === 'public_signup').length,
      adminFallbackAfterEmailRateLimit: sessions.filter((session) => session.registrationMode === 'admin_fallback_after_email_rate_limit').length,
      adminCapacityContenders: sessions.filter((session) => session.registrationMode === 'admin_capacity_contender').length,
      emailConfirmationBoundary: true,
      login: sessions.length,
    },
    onboarding: {
      currentLegalConsents: sessions.length,
      completeProfiles: sessions.length,
      profilePhotosUploaded: sessions.length,
      adminPhotoApprovals: sessions.length,
    },
    lifecycle,
    securityFailures,
    cleanup: { authUsersDeleted: sessions.length, storageObjectsDeleted: cleanup.storage.length, staleStorageObjectsDeleted, testDataRemoved: true },
  }));
  if (securityFailures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
