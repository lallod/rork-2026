#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");

const root = process.cwd();
const expectedActivityCounts = {
  post: 25,
  post_comment: 50,
  post_reaction: 75,
  story: 20,
  story_reaction: 40,
  question: 10,
  answer: 20,
  answer_reaction: 40,
  event: 8,
  event_rsvp: 24,
  service: 8,
  service_contact: 16,
  service_review: 16,
  follow: 50,
  dating_swipe: 100,
  dating_match: 20,
  dating_message: 100,
};
const publicTypes = new Set(["post", "post_comment", "story", "question", "answer", "event", "service", "service_review"]);

function loadTargetContext() {
  const envPath = path.join(root, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const allowed = new Set(["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"]);
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/u)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(rawLine.trim());
    if (!match || !allowed.has(match[1]) || process.env[match[1]]) continue;
    let value = match[2].trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) value = value.slice(1, -1);
    process.env[match[1]] = value;
  }
}

async function main() {
  loadTargetContext();
  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF || "";
  const host = process.env.SUPABASE_TARGET_DB_HOST || "";
  if (!/^[a-z0-9]{20}$/u.test(projectRef) || !host.endsWith(".pooler.supabase.com")) {
    throw new Error("Supabase target context is incomplete");
  }
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!password) throw new Error("Supabase database credential is missing");
  const client = new Client({ host, port: 5432, user: `postgres.${projectRef}`, password, database: "postgres", ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000 });
  await client.connect();

  try {
    const [profileResult, photoResult, activityResult, profileSettingsResult, activitySettingsResult, authCollisionResult, batchResult, batchFunctionResult] = await Promise.all([
      client.query(
        `select count(*)::integer as profiles,
                count(*) filter (where status = 'available')::integer as available,
                count(*) filter (where status = 'paused')::integer as paused,
                count(*) filter (where gender = 'female')::integer as female,
                count(*) filter (where gender = 'male')::integer as male,
                count(distinct city)::integer as cities
         from public.beta_synthetic_profiles where identity_key like 'B50-%'`,
      ),
      client.query(
        `select count(*)::integer as photos,
                count(distinct identity_key)::integer as identities,
                count(distinct identity_key) filter (where slot_count = 4)::integer as complete_identities,
                count(*) filter (where external_url like 'https://kurdlove-synthetic-photo-pool.autoviken.chatgpt.site/synthetic-pool-bashur50/%')::integer as correct_host_urls
         from (
           select photo.*, count(*) over (partition by identity_key)::integer as slot_count
           from public.synthetic_photo_pool photo
           where identity_key like 'B50-%' and image_slot between 0 and 3
             and status = 'available' and deleted_at is null
         ) hosted`,
      ),
      client.query(
        `select activity_type,
                count(*)::integer as item_count,
                count(*) filter (where visible_to_users)::integer as visible_count
         from public.beta_synthetic_activities
         where seed_key like 'bashur50-%' and status = 'available'
         group by activity_type order by activity_type`,
      ),
      client.query(
        `select settings.enabled, settings.max_profiles,
                length(trim(settings.disclosure))::integer as disclosure_length,
                count(profile.id) filter (where profile.status = 'available')::integer as all_available_profiles
         from public.beta_synthetic_pool_settings settings
         left join public.beta_synthetic_profiles profile on true
         where settings.singleton = true
         group by settings.enabled, settings.max_profiles, settings.disclosure`,
      ),
      client.query(
        `select enabled, max_items_per_surface, length(trim(disclosure))::integer as disclosure_length
         from public.beta_synthetic_activity_settings where singleton = true`,
      ),
      client.query(
        `select count(*)::integer as collisions
         from auth.users auth_user
         join public.beta_synthetic_profiles beta on beta.id = auth_user.id
         where beta.identity_key like 'B50-%'`,
      ),
      client.query(
        `select batch_key,
                count(*)::integer as profiles,
                count(*) filter (where status = 'available')::integer as available,
                count(*) filter (where status = 'paused')::integer as paused
         from public.beta_synthetic_profiles
         group by batch_key
         order by batch_key`,
      ),
      client.query(
        `select count(*)::integer as installed
         from pg_proc procedure
         join pg_namespace namespace on namespace.oid = procedure.pronamespace
         where namespace.nspname = 'public'
           and procedure.proname in (
             'admin_get_beta_synthetic_batch_status',
             'admin_set_beta_synthetic_batch_status'
           )`,
      ),
    ]);

    const profiles = profileResult.rows[0];
    const photos = photoResult.rows[0];
    const profileSettings = profileSettingsResult.rows[0];
    const activitySettings = activitySettingsResult.rows[0];
    const authCollisions = authCollisionResult.rows[0].collisions;
    const batches = batchResult.rows;
    const batchFunctionsInstalled = batchFunctionResult.rows[0].installed;
    const activityCounts = Object.fromEntries(activityResult.rows.map((row) => [row.activity_type, row.item_count]));
    const visibleCounts = Object.fromEntries(activityResult.rows.map((row) => [row.activity_type, row.visible_count]));
    const failures = [];
    const viewerResult = await client.query(
      `select profile.user_id::text as user_id
       from public.profiles profile
       join auth.users auth_user on auth_user.id = profile.user_id
       where profile.deleted_at is null
         and profile.status = 'active'
         and coalesce(profile.is_synthetic_user, false) = false
         and coalesce(profile.is_internal_test_account, false) = false
       order by profile.created_at
       limit 1`,
    );
    const viewerId = viewerResult.rows[0]?.user_id || "";
    let appSurface = null;

    if (viewerId) {
      await client.query("begin");
      try {
        await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: viewerId, role: "authenticated" })]);
        await client.query("set local role authenticated");
        const servedProfilesResult = await client.query(
          `select
             count(*)::integer as profiles,
             count(*) filter (where coalesce((profile ->> 'isSynthetic')::boolean, false))::integer as disclosed_profiles,
             count(*) filter (where char_length(trim(coalesce(profile ->> 'syntheticDisclosure', ''))) >= 12)::integer as profiles_with_disclosure,
             count(*) filter (where jsonb_array_length(coalesce(profile -> 'photos', '[]'::jsonb)) = 4)::integer as four_photo_profiles
           from public.beta_synthetic_dating_profiles(null, 200)`,
        );
        const servedActivityResult = await client.query(
          `select requested.activity_type,
                  count(result.activity)::integer as item_count,
                  count(result.activity) filter (
                    where coalesce((result.activity ->> 'isSynthetic')::boolean, false)
                      and char_length(trim(coalesce(result.activity ->> 'syntheticDisclosure', ''))) >= 12
                  )::integer as disclosed_count
           from unnest($1::text[]) requested(activity_type)
           left join lateral public.beta_synthetic_public_activities(requested.activity_type, null, null, 100) result on true
           group by requested.activity_type
           order by requested.activity_type`,
          [[...publicTypes]],
        );
        appSurface = {
          viewerPresent: true,
          profiles: servedProfilesResult.rows[0],
          publicActivityByType: Object.fromEntries(servedActivityResult.rows.map((row) => [row.activity_type, {
            items: row.item_count,
            disclosed: row.disclosed_count,
          }])),
        };
      } finally {
        await client.query("rollback");
      }
    } else {
      appSurface = { viewerPresent: false, profiles: null, publicActivityByType: {} };
    }

    if (profiles.profiles !== 50 || profiles.available !== 50 || profiles.paused !== 0) failures.push(`profile status ${JSON.stringify(profiles)}`);
    if (profiles.female !== 25 || profiles.male !== 25 || profiles.cities !== 15) failures.push(`profile distribution ${JSON.stringify(profiles)}`);
    if (photos.photos !== 200 || photos.identities !== 50 || photos.complete_identities !== 50 || photos.correct_host_urls !== 200) failures.push(`photo status ${JSON.stringify(photos)}`);
    for (const [type, expected] of Object.entries(expectedActivityCounts)) {
      if (activityCounts[type] !== expected) failures.push(`${type} count ${activityCounts[type] || 0}/${expected}`);
      const visible = visibleCounts[type] || 0;
      if (publicTypes.has(type) && visible !== expected) failures.push(`${type} public visibility ${visible}/${expected}`);
      if (!publicTypes.has(type) && visible !== 0) failures.push(`${type} must remain private (${visible} visible)`);
    }
    if (!profileSettings.enabled || profileSettings.all_available_profiles !== 200 || profileSettings.max_profiles !== 200) failures.push(`profile capacity ${JSON.stringify(profileSettings)}`);
    if (!activitySettings.enabled || activitySettings.max_items_per_surface < 100) failures.push(`activity settings ${JSON.stringify(activitySettings)}`);
    if (profileSettings.disclosure_length < 12 || activitySettings.disclosure_length < 12) failures.push("disclosure text is missing");
    if (authCollisions !== 0) failures.push(`${authCollisions} BASHUR_50 profiles collide with Auth users`);
    const bashurBatch = batches.find((batch) => batch.batch_key === "BASHUR_50");
    const legacyBatch = batches.find((batch) => batch.batch_key === "LEGACY_PRESENTATION");
    if (!bashurBatch || bashurBatch.profiles !== 50 || bashurBatch.available !== 50 || bashurBatch.paused !== 0) failures.push(`BASHUR_50 batch status ${JSON.stringify(bashurBatch || null)}`);
    if (!legacyBatch || legacyBatch.available !== 150 || legacyBatch.paused !== legacyBatch.profiles - 150) failures.push(`legacy batch status ${JSON.stringify(legacyBatch || null)}`);
    if (batchFunctionsInstalled !== 2) failures.push(`batch admin functions installed ${batchFunctionsInstalled}/2`);
    if (!appSurface.viewerPresent) failures.push("no real active viewer was available for the authenticated app-surface check");
    if (appSurface.profiles && (
      appSurface.profiles.profiles !== 200
      || appSurface.profiles.disclosed_profiles !== 200
      || appSurface.profiles.profiles_with_disclosure !== 200
      || appSurface.profiles.four_photo_profiles !== 200
    )) failures.push(`authenticated profile surface ${JSON.stringify(appSurface.profiles)}`);
    for (const type of publicTypes) {
      const served = appSurface.publicActivityByType[type];
      const expected = expectedActivityCounts[type];
      if (!served || served.items < expected || served.disclosed !== served.items) failures.push(`authenticated ${type} surface ${JSON.stringify(served || null)}/minimum ${expected}`);
    }
    if (failures.length) throw new Error(failures.join("\n"));

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      profiles,
      photos,
      activities: {
        total: Object.values(activityCounts).reduce((sum, count) => sum + count, 0),
        byType: activityCounts,
        publicTypes: [...publicTypes],
        privateTypes: Object.keys(activityCounts).filter((type) => !publicTypes.has(type)),
      },
      profilePool: profileSettings,
      activityPool: activitySettings,
      batches,
      batchAdminFunctionsInstalled: batchFunctionsInstalled,
      appSurface,
      authUserCollisions: authCollisions,
    }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
