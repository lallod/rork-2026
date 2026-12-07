const crypto = require('node:crypto');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const args = new Set(process.argv.slice(2));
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
if (!args.has('--apply') || !args.has('--confirm-cleanup')) {
  throw new Error('Real writes require both --apply and --confirm-cleanup');
}

const baseUrl = `https://${projectRef}.supabase.co`;
const anonKey = new Entry('kurdlove-supabase-anon', projectRef).getPassword();
const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!anonKey) throw new Error('Supabase anon key was not found in Windows Credential Manager');
if (!databasePassword) throw new Error('Supabase database credential was not found');

const qaAccounts = [
  { key: 'QA-01', email: 'kurdish.designer+qa01@gmail.com', name: 'Sara', gender: 'female', birthday: '1997-04-12' },
  { key: 'QA-02', email: 'kurdish.designer+qa02@gmail.com', name: 'Baran', gender: 'male', birthday: '1995-09-21' },
  { key: 'QA-03', email: 'kurdish.designer+qa03@gmail.com', name: 'Dilan', gender: 'female', birthday: '1998-01-08' },
];

const runId = `${new Date().toISOString().replace(/[-:.TZ]/gu, '').slice(0, 14)}-${crypto.randomBytes(4).toString('hex')}`;
const marker = `[KurdLove QA write smoke ${runId}]`;
const startedAt = new Date().toISOString();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, { accessToken, expectedStatus, ...init } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: anonKey,
      'content-type': 'application/json',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      ...init.headers,
    },
  });
  const text = await response.text();
  let body = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
  }
  const accepted = expectedStatus ? response.status === expectedStatus : response.ok;
  if (!accepted) {
    const detail = body.message || body.error_description || body.hint || body.details || body.raw || 'unknown error';
    throw new Error(`${path} failed (${response.status}): ${detail}`);
  }
  return body;
}

async function signIn(account) {
  const password = new Entry(`kurdlove-qa-password-${projectRef}`, account.email).getPassword();
  if (!password) throw new Error(`Password credential missing for ${account.key}`);
  const session = await request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email: account.email, password }),
  });
  assert(session.access_token && session.user?.id, `Invalid sign-in response for ${account.key}`);
  return { ...account, id: session.user.id, accessToken: session.access_token };
}

async function restInsert(session, table, row, select = '*') {
  const body = await request(`/rest/v1/${table}?select=${encodeURIComponent(select)}`, {
    method: 'POST',
    accessToken: session.accessToken,
    headers: { prefer: 'return=representation' },
    body: JSON.stringify(row),
  });
  assert(Array.isArray(body) && body.length === 1, `${table} insert returned an invalid response`);
  return body[0];
}

async function restRead(session, path) {
  const body = await request(`/rest/v1/${path}`, { accessToken: session.accessToken });
  assert(Array.isArray(body), `${path} read returned an invalid response`);
  return body;
}

function rowByUser(rows, userId) {
  return rows.find((row) => row.user_id === userId) || null;
}

async function snapshotState(client, userIds) {
  const [profiles, settings, locations, preferences, photos] = await Promise.all([
    client.query(
      `select user_id, display_name, gender, birthday, bio, about, interests, status,
              profile_completed_at, profile_visibility, completion_score, deleted_at,
              is_synthetic_user, updated_at
       from public.profiles where user_id = any($1::uuid[])`,
      [userIds],
    ),
    client.query(
      `select user_id, profile_visibility, message_permission, city, country, updated_at
       from public.user_settings where user_id = any($1::uuid[])`,
      [userIds],
    ),
    client.query(
      `select user_id, city, country, latitude, longitude, source, updated_at
       from public.user_locations where user_id = any($1::uuid[])`,
      [userIds],
    ),
    client.query(
      `select user_id, min_age, max_age, max_distance_km, gender_preferences,
              region_preferences, relationship_intent, lifestyle_interests, updated_at
       from public.dating_preferences where user_id = any($1::uuid[])`,
      [userIds],
    ),
    client.query(
      `select id, user_id, is_primary, status, deleted_at
       from public.profile_photos where user_id = any($1::uuid[])`,
      [userIds],
    ),
  ]);
  return {
    profiles: profiles.rows,
    settings: settings.rows,
    locations: locations.rows,
    preferences: preferences.rows,
    photos: photos.rows,
  };
}

async function assertCleanQaState(client, userIds) {
  const result = await client.query(
    `select
       (select count(*) from public.posts where author_id = any($1::uuid[]))::int as posts,
       (select count(*) from public.post_comments where author_id = any($1::uuid[]))::int as comments,
       (select count(*) from public.post_reactions where user_id = any($1::uuid[]))::int as reactions,
       (select count(*) from public.dating_actions where actor_id = any($1::uuid[]) or target_id = any($1::uuid[]))::int as dating_actions,
       (select count(*) from public.matches where user_a_id = any($1::uuid[]) or user_b_id = any($1::uuid[]))::int as matches,
       (select count(*) from public.conversation_members where user_id = any($1::uuid[]))::int as conversation_members,
       (select count(*) from public.messages where sender_id = any($1::uuid[]))::int as messages,
       (select count(*) from public.message_requests where sender_id = any($1::uuid[]) or receiver_id = any($1::uuid[]))::int as message_requests`,
    [userIds],
  );
  const counts = result.rows[0];
  const occupied = Object.entries(counts).filter(([, count]) => count !== 0);
  if (occupied.length) {
    throw new Error(`QA preflight refused to overwrite existing activity: ${occupied.map(([key, count]) => `${key}=${count}`).join(', ')}`);
  }
  return counts;
}

async function prepareQaProfiles(client, sessions, snapshot, cleanup) {
  for (const session of sessions) {
    const originalProfile = rowByUser(snapshot.profiles, session.id);
    assert(originalProfile, `${session.key} profile is missing`);
    assert(originalProfile.is_synthetic_user === false, `${session.key} must be a real QA account`);

    await client.query(
      `update public.profiles
       set display_name = $2,
           gender = $3,
           birthday = $4::date,
           bio = $5,
           about = $6,
           interests = $7::text[],
           status = 'active',
           profile_completed_at = now(),
           profile_visibility = 'everyone',
           completion_score = 100,
           deleted_at = null,
           is_synthetic_user = false,
           updated_at = now()
       where user_id = $1`,
      [
        session.id,
        session.name,
        session.gender,
        session.birthday,
        `${marker} controlled profile`,
        `${marker} temporary complete profile used to validate authenticated production writes.`,
        ['Kurdish culture', 'Music', 'Travel'],
      ],
    );

    await client.query(
      `insert into public.user_settings(user_id, city, country, profile_visibility, message_permission, updated_at)
       values ($1, 'Oslo', 'Norway', 'everyone', 'public_complete', now())
       on conflict (user_id) do update set
         city = excluded.city,
         country = excluded.country,
         profile_visibility = excluded.profile_visibility,
         message_permission = excluded.message_permission,
         updated_at = excluded.updated_at`,
      [session.id],
    );

    await client.query(
      `insert into public.user_locations(user_id, city, country, latitude, longitude, source, updated_at)
       values ($1, 'Oslo', 'Norway', 59.9139, 10.7522, 'qa_write_smoke', now())
       on conflict (user_id) do update set
         city = excluded.city,
         country = excluded.country,
         latitude = excluded.latitude,
         longitude = excluded.longitude,
         source = excluded.source,
         updated_at = excluded.updated_at`,
      [session.id],
    );

    await client.query(
      `insert into public.dating_preferences(
         user_id, min_age, max_age, max_distance_km, gender_preferences,
         region_preferences, relationship_intent, lifestyle_interests, updated_at
       ) values ($1, 23, 45, 80, $2::text[], '{}'::public.kurdish_region[], 'serious', $3::text[], now())
       on conflict (user_id) do update set
         min_age = excluded.min_age,
         max_age = excluded.max_age,
         max_distance_km = excluded.max_distance_km,
         gender_preferences = excluded.gender_preferences,
         relationship_intent = excluded.relationship_intent,
         lifestyle_interests = excluded.lifestyle_interests,
         updated_at = excluded.updated_at`,
      [session.id, session.gender === 'male' ? ['female'] : ['male'], ['Culture', 'Family', 'Travel']],
    );

    const activePrimary = snapshot.photos.find(
      (photo) => photo.user_id === session.id && photo.is_primary && photo.deleted_at === null,
    );
    if (activePrimary) {
      await client.query(
        `update public.profile_photos set status = 'approved' where id = $1`,
        [activePrimary.id],
      );
      cleanup.modifiedPhotoIds.push(activePrimary.id);
    } else {
      const inserted = await client.query(
        `insert into public.profile_photos(user_id, storage_path, sort_order, is_primary, status)
         values ($1, $2, 0, true, 'approved') returning id`,
        [session.id, `qa-write-smoke/${runId}/${session.key.toLowerCase()}.webp`],
      );
      cleanup.insertedPhotoIds.push(inserted.rows[0].id);
    }
  }

  const ready = await client.query(
    `select user_id, public.is_real_active_profile(user_id) as real_active,
            public.profile_meets_minimum_completion(user_id) as complete
     from public.profiles where user_id = any($1::uuid[]) order by user_id`,
    [sessions.map((session) => session.id)],
  );
  assert(ready.rows.every((row) => row.real_active && row.complete), 'Temporary QA profiles did not pass production readiness gates');
  return ready.rows;
}

async function restoreQaProfiles(client, sessions, snapshot, cleanup) {
  if (cleanup.insertedPhotoIds.length) {
    await client.query('delete from public.profile_photos where id = any($1::uuid[])', [cleanup.insertedPhotoIds]);
  }
  for (const photoId of cleanup.modifiedPhotoIds) {
    const original = snapshot.photos.find((photo) => photo.id === photoId);
    if (original) {
      await client.query(
        `update public.profile_photos set is_primary = $2, status = $3, deleted_at = $4 where id = $1`,
        [photoId, original.is_primary, original.status, original.deleted_at],
      );
    }
  }

  for (const session of sessions) {
    const preference = rowByUser(snapshot.preferences, session.id);
    if (preference) {
      await client.query(
        `update public.dating_preferences set
           min_age = $2, max_age = $3, max_distance_km = $4,
           gender_preferences = $5, region_preferences = $6,
           relationship_intent = $7, lifestyle_interests = $8, updated_at = $9
         where user_id = $1`,
        [session.id, preference.min_age, preference.max_age, preference.max_distance_km,
          preference.gender_preferences, preference.region_preferences, preference.relationship_intent,
          preference.lifestyle_interests, preference.updated_at],
      );
    } else {
      await client.query('delete from public.dating_preferences where user_id = $1', [session.id]);
    }

    const location = rowByUser(snapshot.locations, session.id);
    if (location) {
      await client.query(
        `update public.user_locations set
           city = $2, country = $3, latitude = $4, longitude = $5, source = $6, updated_at = $7
         where user_id = $1`,
        [session.id, location.city, location.country, location.latitude, location.longitude, location.source, location.updated_at],
      );
    } else {
      await client.query('delete from public.user_locations where user_id = $1', [session.id]);
    }

    const setting = rowByUser(snapshot.settings, session.id);
    if (setting) {
      await client.query(
        `update public.user_settings set
           profile_visibility = $2, message_permission = $3, city = $4, country = $5, updated_at = $6
         where user_id = $1`,
        [session.id, setting.profile_visibility, setting.message_permission, setting.city, setting.country, setting.updated_at],
      );
    } else {
      await client.query('delete from public.user_settings where user_id = $1', [session.id]);
    }

    const profile = rowByUser(snapshot.profiles, session.id);
    await client.query(
      `update public.profiles set
         display_name = $2, gender = $3, birthday = $4, bio = $5, about = $6,
         interests = $7, status = $8, profile_completed_at = $9,
         profile_visibility = $10, completion_score = $11, deleted_at = $12,
         is_synthetic_user = $13, updated_at = $14
       where user_id = $1`,
      [session.id, profile.display_name, profile.gender, profile.birthday, profile.bio, profile.about,
        profile.interests, profile.status, profile.profile_completed_at, profile.profile_visibility,
        profile.completion_score, profile.deleted_at, profile.is_synthetic_user, profile.updated_at],
    );
  }
}

async function cleanActivity(client, sessions, cleanup) {
  const userIds = sessions.map((session) => session.id);
  if (cleanup.postId) await client.query('delete from public.posts where id = $1', [cleanup.postId]);
  if (cleanup.messageRequestId) await client.query('delete from public.message_requests where id = $1', [cleanup.messageRequestId]);
  if (cleanup.conversationId) await client.query('delete from public.conversations where id = $1', [cleanup.conversationId]);
  if (cleanup.matchId) await client.query('delete from public.matches where id = $1', [cleanup.matchId]);
  await client.query(
    `delete from public.dating_actions
     where (actor_id = $1 and target_id = $2) or (actor_id = $2 and target_id = $1)`,
    [sessions[0].id, sessions[1].id],
  );
  await client.query(
    `delete from public.dating_action_events
     where actor_id = any($1::uuid[]) and created_at >= $2::timestamptz`,
    [userIds, startedAt],
  );
  await client.query(
    `delete from public.notifications
     where user_id = any($1::uuid[]) and created_at >= $2::timestamptz`,
    [userIds, startedAt],
  );
}

async function verifyCleanup(client, userIds, snapshot) {
  const counts = await assertCleanQaState(client, userIds);
  const profiles = await client.query(
    `select user_id, status, profile_visibility, completion_score, profile_completed_at
     from public.profiles where user_id = any($1::uuid[])`,
    [userIds],
  );
  for (const current of profiles.rows) {
    const original = rowByUser(snapshot.profiles, current.user_id);
    assert(current.status === original.status, `Cleanup did not restore ${current.user_id} status`);
    assert(current.profile_visibility === original.profile_visibility, `Cleanup did not restore ${current.user_id} visibility`);
    assert(current.completion_score === original.completion_score, `Cleanup did not restore ${current.user_id} completion score`);
    assert(String(current.profile_completed_at) === String(original.profile_completed_at), `Cleanup did not restore ${current.user_id} completion timestamp`);
  }
  return counts;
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

  const cleanup = {
    insertedPhotoIds: [],
    modifiedPhotoIds: [],
    postId: null,
    messageRequestId: null,
    matchId: null,
    conversationId: null,
  };
  let sessions = [];
  let snapshot = null;
  let testResult = null;
  let primaryError = null;
  let cleanupError = null;

  await client.connect();
  try {
    sessions = await Promise.all(qaAccounts.map(signIn));
    const userIds = sessions.map((session) => session.id);
    assert(new Set(userIds).size === sessions.length, 'QA accounts must have distinct user IDs');
    await assertCleanQaState(client, userIds);
    snapshot = await snapshotState(client, userIds);
    assert(snapshot.profiles.length === sessions.length, 'Not all QA profiles exist in the target database');

    const readiness = await prepareQaProfiles(client, sessions, snapshot, cleanup);
    const [qa01, qa02, qa03] = sessions;

    const post = await restInsert(qa01, 'posts', {
      author_id: qa01.id,
      body: `${marker} authenticated post`,
      hashtags: ['qa-write-smoke'],
      status: 'approved',
    }, 'id,author_id,body,status');
    cleanup.postId = post.id;

    const comment = await restInsert(qa02, 'post_comments', {
      post_id: post.id,
      author_id: qa02.id,
      body: `${marker} authenticated comment`,
      status: 'approved',
    }, 'id,post_id,author_id,body,status');

    const reaction = await restInsert(qa02, 'post_reactions', {
      post_id: post.id,
      user_id: qa02.id,
      reaction: 'like',
    }, 'post_id,user_id,reaction');

    const messageRequest = await restInsert(qa03, 'message_requests', {
      sender_id: qa03.id,
      receiver_id: qa01.id,
      status: 'pending',
    }, 'id,sender_id,receiver_id,status');
    cleanup.messageRequestId = messageRequest.id;

    const firstSwipe = await request('/functions/v1/dating-action', {
      method: 'POST',
      accessToken: qa01.accessToken,
      body: JSON.stringify({ profileId: qa02.id, action: 'like' }),
    });
    const reciprocalSwipe = await request('/functions/v1/dating-action', {
      method: 'POST',
      accessToken: qa02.accessToken,
      body: JSON.stringify({ profileId: qa01.id, action: 'like' }),
    });
    assert(firstSwipe.data?.matched === false, 'First like unexpectedly created a match');
    assert(reciprocalSwipe.data?.matched === true && reciprocalSwipe.data?.matchId, 'Reciprocal like did not create a match');
    cleanup.matchId = reciprocalSwipe.data.matchId;

    const conversationId = await request('/rest/v1/rpc/create_dating_conversation', {
      method: 'POST',
      accessToken: qa01.accessToken,
      body: JSON.stringify({ target_user_id: qa02.id }),
    });
    assert(typeof conversationId === 'string' && conversationId, 'Conversation RPC did not return an ID');
    cleanup.conversationId = conversationId;

    const firstMessage = await restInsert(qa01, 'messages', {
      conversation_id: conversationId,
      sender_id: qa01.id,
      body: `${marker} authenticated message from QA-01`,
    }, 'id,conversation_id,sender_id,body');
    const reply = await restInsert(qa02, 'messages', {
      conversation_id: conversationId,
      sender_id: qa02.id,
      body: `${marker} authenticated reply from QA-02`,
    }, 'id,conversation_id,sender_id,body');

    const [postVisibleToQa02, messagesVisibleToQa01, messagesVisibleToQa02, requestVisibleToQa01] = await Promise.all([
      restRead(qa02, `posts?select=id,body&id=eq.${post.id}`),
      restRead(qa01, `messages?select=id,body&conversation_id=eq.${conversationId}&order=created_at.asc`),
      restRead(qa02, `messages?select=id,body&conversation_id=eq.${conversationId}&order=created_at.asc`),
      restRead(qa01, `message_requests?select=id,status&id=eq.${messageRequest.id}`),
    ]);
    assert(postVisibleToQa02.length === 1, 'QA-02 could not read QA-01 post through RLS');
    assert(messagesVisibleToQa01.length === 2 && messagesVisibleToQa02.length === 2, 'Conversation members could not read both messages');
    assert(requestVisibleToQa01.length === 1, 'Message request receiver could not read the request');

    const verified = await client.query(
      `select
         (select count(*) from public.posts where id = $1)::int as posts,
         (select count(*) from public.post_comments where id = $2)::int as comments,
         (select count(*) from public.post_reactions where post_id = $1 and user_id = $3)::int as reactions,
         (select count(*) from public.dating_actions where (actor_id = $4 and target_id = $3) or (actor_id = $3 and target_id = $4))::int as swipes,
         (select count(*) from public.matches where id = $5 and unmatched_at is null)::int as matches,
         (select count(*) from public.conversations where id = $6 and deleted_at is null)::int as conversations,
         (select count(*) from public.conversation_members where conversation_id = $6)::int as members,
         (select count(*) from public.messages where id = any($7::uuid[]))::int as messages,
         (select count(*) from public.message_requests where id = $8 and status = 'pending')::int as message_requests,
         (select count(*) from public.notifications where user_id = any($9::uuid[]) and created_at >= $10::timestamptz)::int as notifications`,
      [post.id, comment.id, qa02.id, qa01.id, cleanup.matchId, conversationId,
        [firstMessage.id, reply.id], messageRequest.id, userIds, startedAt],
    );
    const counts = verified.rows[0];
    assert(counts.posts === 1, 'Post write verification failed');
    assert(counts.comments === 1 && counts.reactions === 1, 'Community interaction verification failed');
    assert(counts.swipes === 2 && counts.matches === 1, 'Dating action verification failed');
    assert(counts.conversations === 1 && counts.members === 2 && counts.messages === 2, 'Messaging verification failed');
    assert(counts.message_requests === 1, 'Message request verification failed');
    assert(counts.notifications >= 1, 'No real activity notification was created');

    testResult = {
      authenticatedQaAccounts: sessions.length,
      readinessProfiles: readiness.length,
      writes: counts,
      rlsReads: {
        postVisibleToQa02: true,
        messagesVisibleToBothMembers: true,
        requestVisibleToReceiver: true,
      },
    };
  } catch (error) {
    primaryError = error;
  } finally {
    if (sessions.length && snapshot) {
      try {
        await cleanActivity(client, sessions, cleanup);
        await restoreQaProfiles(client, sessions, snapshot, cleanup);
        await verifyCleanup(client, sessions.map((session) => session.id), snapshot);
      } catch (error) {
        cleanupError = error;
      }
    }
    await Promise.all(sessions.map((session) => request('/auth/v1/logout', {
      method: 'POST',
      accessToken: session.accessToken,
    }).catch(() => null)));
    await client.end();
  }

  if (primaryError || cleanupError) {
    const parts = [];
    if (primaryError) parts.push(`test: ${primaryError.message}`);
    if (cleanupError) parts.push(`cleanup: ${cleanupError.message}`);
    throw new Error(parts.join('; '));
  }

  console.log(JSON.stringify({
    ok: true,
    projectRef,
    runId,
    testResult,
    cleanup: {
      activityRemoved: true,
      qaProfilesRestored: true,
      qaAccountsRemainPrivateAndIncomplete: true,
    },
  }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
