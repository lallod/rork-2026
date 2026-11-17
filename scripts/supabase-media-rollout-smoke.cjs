const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("Invalid Supabase target project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("Invalid Supabase target database host");

const password = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!password) throw new Error("Supabase database credential was not found");

async function setAuthenticatedUser(client, userId) {
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
  await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");
}

async function enabled(client, userId) {
  await setAuthenticatedUser(client, userId);
  const result = await client.query("select public.media_feature_enabled('photo_blur_enabled') as enabled");
  return result.rows[0]?.enabled === true;
}

async function main() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();
  try {
    await client.query("begin");
    const users = await client.query(`
      select user_id
      from public.profiles
      where deleted_at is null and is_synthetic_user = false
      order by created_at
      limit 2
    `);
    const firstUser = users.rows[0]?.user_id;
    const secondUser = users.rows[1]?.user_id;
    if (!firstUser || !secondUser) throw new Error("Two non-synthetic profiles are required for rollout verification");

    await client.query(`
      update public.feature_flags
      set enabled = true,
          metadata = metadata || jsonb_build_object(
            'production_ready', true,
            'rollout_percentage', 0,
            'qa_user_ids', jsonb_build_array($1::text)
          )
      where key = 'photo_blur_enabled'
    `, [firstUser]);
    const allowlisted = await enabled(client, firstUser);
    const notAllowlisted = await enabled(client, secondUser);
    if (!allowlisted || notAllowlisted) throw new Error("QA preview allowlist behavior is incorrect");

    await client.query(`
      update public.feature_flags
      set metadata = (metadata - 'qa_user_ids') || '{"rollout_percentage":100}'::jsonb
      where key = 'photo_blur_enabled'
    `);
    const fullRollout = await enabled(client, secondUser);
    if (!fullRollout) throw new Error("100 percent rollout did not include an active user");

    await client.query(`
      update public.feature_flags
      set metadata = metadata || '{"rollout_percentage":25}'::jsonb
      where key = 'photo_blur_enabled'
    `);
    const deterministicFirst = await enabled(client, firstUser);
    const deterministicSecond = await enabled(client, firstUser);
    if (deterministicFirst !== deterministicSecond) throw new Error("Percentage rollout is not deterministic");

    await client.query("rollback");
    console.log(JSON.stringify({
      ok: true,
      projectRef,
      transactionRolledBack: true,
      qaAllowlistVerified: true,
      zeroPercentExclusionVerified: true,
      fullRolloutVerified: true,
      deterministicRolloutVerified: true,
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
