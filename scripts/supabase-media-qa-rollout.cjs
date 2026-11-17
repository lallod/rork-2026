const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const apply = process.argv.includes("--apply");
const disable = process.argv.includes("--disable");
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const qaEmails = [
  "kurdish.designer+qa01@gmail.com",
  "kurdish.designer+qa02@gmail.com",
];
const requiredPhrase = disable
  ? "DISABLE_QA_MEDIA_PIPELINE_V2"
  : "ENABLE_QA_MEDIA_PIPELINE_V2";

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid Supabase target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid Supabase target database host");
if (apply && process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error("SUPABASE_TARGET_CONFIRM must exactly match the target project ref");
}
if (apply && process.env.MEDIA_QA_ROLLOUT_CONFIRM !== requiredPhrase) {
  throw new Error(`MEDIA_QA_ROLLOUT_CONFIRM must equal ${requiredPhrase}`);
}

const databasePassword = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!databasePassword) throw new Error("Supabase database credential was not found");

async function setAuthenticatedUser(client, userId) {
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
}

async function featureEnabledFor(client, userId) {
  await setAuthenticatedUser(client, userId);
  const result = await client.query("select public.media_feature_enabled('media_pipeline_v2') as enabled");
  return result.rows[0]?.enabled === true;
}

async function loadQaCandidates(client) {
  return (await client.query(`
    select
      auth_user.id as user_id,
      lower(auth_user.email) as email,
      auth_user.email_confirmed_at is not null as email_confirmed,
      profile.display_name,
      profile.status::text as profile_status,
      profile.profile_visibility,
      profile.is_internal_test_account,
      profile.is_synthetic_user,
      count(photo.id)::integer as active_photo_count,
      count(photo.id) filter (
        where photo.media_asset_id is not null
          and (
            select count(distinct variant.kind)
            from public.media_variants variant
            where variant.media_asset_id = photo.media_asset_id
              and variant.deleted_at is null
          ) = 4
      )::integer as complete_v2_photo_count
    from auth.users auth_user
    join public.profiles profile on profile.user_id = auth_user.id
    left join public.profile_photos photo
      on photo.user_id = profile.user_id
     and photo.deleted_at is null
    where lower(auth_user.email) = any($1::text[])
      and profile.deleted_at is null
    group by
      auth_user.id,
      auth_user.email,
      auth_user.email_confirmed_at,
      profile.display_name,
      profile.status,
      profile.profile_visibility,
      profile.is_internal_test_account,
      profile.is_synthetic_user
    order by lower(auth_user.email)
  `, [qaEmails])).rows;
}

function assertQaCandidates(candidates) {
  if (candidates.length !== qaEmails.length) throw new Error("Both controlled QA accounts are required");
  for (const candidate of candidates) {
    if (!qaEmails.includes(candidate.email)) throw new Error("Unexpected QA account selected");
    if (!candidate.email_confirmed) throw new Error(`${candidate.email} is not email-confirmed`);
    if (candidate.profile_status !== "active") throw new Error(`${candidate.email} is not active`);
    if (candidate.is_internal_test_account !== true) throw new Error(`${candidate.email} is not an internal QA account`);
    if (candidate.is_synthetic_user === true) throw new Error(`${candidate.email} cannot be synthetic`);
    if (candidate.active_photo_count < 1 || candidate.complete_v2_photo_count !== candidate.active_photo_count) {
      throw new Error(`${candidate.email} does not have complete four-variant profile photos`);
    }
  }
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();

  try {
    const candidates = await loadQaCandidates(client);
    assertQaCandidates(candidates);
    const beforeResult = await client.query(`
      select enabled, audience, metadata
      from public.feature_flags
      where key = 'media_pipeline_v2'
    `);
    const before = beforeResult.rows[0];
    if (!before) throw new Error("media_pipeline_v2 feature flag was not found");

    const plan = {
      ok: true,
      mode: apply ? (disable ? "disable" : "enable") : "plan",
      projectRef,
      flag: "media_pipeline_v2",
      before,
      qaAccounts: candidates.map((candidate) => ({
        userId: candidate.user_id,
        email: candidate.email,
        displayName: candidate.display_name,
        activePhotos: candidate.active_photo_count,
        completeV2Photos: candidate.complete_v2_photo_count,
      })),
      intendedState: disable
        ? { enabled: false, rolloutPercentage: 0, qaUserCount: 0 }
        : { enabled: true, rolloutPercentage: 0, qaUserCount: candidates.length },
    };

    if (!apply) {
      console.log(JSON.stringify(plan));
      return;
    }

    await client.query("begin");
    if (disable) {
      await client.query(`
        update public.feature_flags
        set
          enabled = false,
          audience = 'authenticated',
          metadata = (coalesce(metadata, '{}'::jsonb) - 'qa_user_ids') || jsonb_build_object(
            'production_ready', false,
            'rollout_percentage', 0,
            'rollout_stage', 'disabled',
            'rollout_disabled_at', now()
          ),
          updated_at = now()
        where key = 'media_pipeline_v2'
      `);
    } else {
      const qaUserIds = candidates.map((candidate) => candidate.user_id);
      await client.query(`
        update public.feature_flags
        set
          enabled = true,
          audience = 'authenticated',
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
            'production_ready', true,
            'rollout_percentage', 0,
            'qa_user_ids', to_jsonb($1::text[]),
            'rollout_stage', 'qa_preview',
            'rollout_started_at', now()
          ),
          updated_at = now()
        where key = 'media_pipeline_v2'
      `, [qaUserIds]);
    }

    for (const candidate of candidates) {
      const enabled = await featureEnabledFor(client, candidate.user_id);
      if (enabled !== !disable) throw new Error(`Unexpected rollout result for ${candidate.email}`);
    }

    const controlUserId = crypto.randomUUID();
    const controlEnabled = await featureEnabledFor(client, controlUserId);
    if (controlEnabled) throw new Error("A non-allowlisted control user entered the QA rollout");

    const unsafeFlags = await client.query(`
      select key
      from public.feature_flags
      where key in ('photo_blur_enabled', 'media_moderation_pending', 'media_cleanup_enabled')
        and enabled = true
    `);
    if (unsafeFlags.rowCount > 0) throw new Error(`Unexpected media flags enabled: ${unsafeFlags.rows.map((row) => row.key).join(", ")}`);

    const afterResult = await client.query(`
      select enabled, audience, metadata
      from public.feature_flags
      where key = 'media_pipeline_v2'
    `);
    await client.query("commit");

    console.log(JSON.stringify({
      ...plan,
      applied: true,
      controlUserExcluded: true,
      unsafeMediaFlagsEnabled: 0,
      after: afterResult.rows[0],
    }));
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
