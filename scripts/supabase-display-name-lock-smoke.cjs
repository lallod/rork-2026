const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext({
  allowedKeys: ["SUPABASE_TARGET_PROJECT_REF", "SUPABASE_TARGET_DB_HOST"],
});

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
}
if (!host || !host.endsWith(".pooler.supabase.com")) {
  throw new Error("SUPABASE_TARGET_DB_HOST must be a Supabase pooler host");
}

const password = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!password) {
  throw new Error("Target database password is unavailable");
}

const client = new Client({
  host,
  port: 5432,
  user: `postgres.${projectRef}`,
  password,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
});

async function expectLockedUpdate(field, value, userId) {
  const savepoint = `before_${field}`;
  await client.query(`savepoint ${savepoint}`);
  try {
    const result = await client.query(
      `update public.profiles set ${field} = $1 where user_id = $2 returning user_id`,
      [value, userId],
    );
    await client.query(`rollback to savepoint ${savepoint}`);
    if (result.rowCount === 0) {
      throw new Error(`The member could not reach the ${field} row through RLS; lock trigger was not exercised`);
    }
    throw new Error(`A member could still change ${field}`);
  } catch (error) {
    await client.query(`rollback to savepoint ${savepoint}`);
    if (error?.code !== "42501") {
      throw error;
    }
  }
}

async function main() {
  await client.connect();
  await client.query("begin");

  try {
    const candidateResult = await client.query(`
      select user_id, display_name, birthday::text, gender, bio
      from public.profiles
      where role = 'member'
        and deleted_at is null
        and (profile_completed_at is not null or status = 'active')
        and nullif(trim(display_name), '') is not null
        and birthday is not null
        and gender in ('female', 'male')
      order by updated_at desc nulls last
      limit 1
    `);
    const profile = candidateResult.rows[0];
    if (!profile) {
      throw new Error("No complete member profile is available for the identity-lock smoke test");
    }

    await client.query("set local role authenticated");
    await client.query(
      "select set_config('request.jwt.claims', $1, true)",
      [JSON.stringify({ sub: profile.user_id, role: "authenticated" })],
    );

    const ordinaryUpdate = await client.query(
      "update public.profiles set bio = bio where user_id = $1 returning user_id",
      [profile.user_id],
    );
    if (ordinaryUpdate.rowCount !== 1) {
      throw new Error("Ordinary member profile updates are not reaching the member row");
    }

    await expectLockedUpdate("display_name", `${profile.display_name} `, profile.user_id);
    await expectLockedUpdate(
      "birthday",
      profile.birthday === "1990-01-01" ? "1990-01-02" : "1990-01-01",
      profile.user_id,
    );
    await expectLockedUpdate("gender", profile.gender === "female" ? "male" : "female", profile.user_id);

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      lockedMemberFields: ["display_name", "birthday", "gender"],
      ordinaryProfileUpdateAllowed: true,
      persistedChanges: false,
    }));
  } finally {
    await client.query("rollback");
    await client.end();
  }
}

main().catch(async (error) => {
  try {
    if (!client.ended) await client.end();
  } catch {}
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
