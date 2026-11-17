const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
}
if (!host || !host.endsWith(".pooler.supabase.com")) {
  throw new Error("SUPABASE_TARGET_DB_HOST must be a Supabase pooler host");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const password = new Entry("kurdlove-supabase", projectRef).getPassword();
  if (!password) throw new Error("Database password was not found in Windows Credential Manager");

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
  await client.query("begin");
  try {
    const profileResult = await client.query(`
      select profile.user_id
      from public.profiles profile
      left join public.account_deletion_requests request on request.user_id = profile.user_id
      where request.id is null
        and coalesce(profile.is_synthetic_user, false) = false
      order by profile.created_at asc
      limit 1
    `);
    assert(profileResult.rowCount === 1, "No eligible real profile is available for the rolled-back queue test");
    const userId = profileResult.rows[0].user_id;

    const inserted = await client.query(`
      insert into public.account_deletion_requests(
        user_id, subject_hash, status, requested_at, scheduled_for, metadata
      ) values (
        $1::uuid,
        encode(extensions.digest(($1::uuid)::text, 'sha256'), 'hex'),
        'requested',
        now(),
        '1970-01-01T00:00:00Z',
        '{"source":"rolled_back_queue_smoke"}'::jsonb
      ) returning id
    `, [userId]);
    const requestId = inserted.rows[0].id;

    const firstClaim = await client.query("select * from public.service_claim_account_deletions(1)");
    assert(firstClaim.rowCount === 1, "Due deletion request was not claimed");
    assert(firstClaim.rows[0].request_id === requestId, "Queue test did not claim its isolated earliest request");

    await client.query(
      "select public.service_fail_account_deletion($1, $2, '1970-01-01T00:00:00Z')",
      [requestId, "rolled-back expected failure"],
    );
    const failed = await client.query(
      "select status, failure_count, last_error from public.account_deletion_requests where id = $1",
      [requestId],
    );
    assert(failed.rows[0].status === "failed", "Failed deletion request did not return to failed state");
    assert(failed.rows[0].failure_count === 1, "Deletion failure counter did not increment");

    const secondClaim = await client.query("select * from public.service_claim_account_deletions(1)");
    assert(secondClaim.rowCount === 1 && secondClaim.rows[0].request_id === requestId, "Failed deletion request was not retryable");

    await client.query(
      "select public.service_complete_account_deletion($1, $2::jsonb)",
      [requestId, JSON.stringify({ smoke_completed: true })],
    );
    const completed = await client.query(
      "select status, completed_at, last_error, metadata from public.account_deletion_requests where id = $1",
      [requestId],
    );
    assert(completed.rows[0].status === "completed", "Deletion request did not complete");
    assert(completed.rows[0].completed_at, "Deletion completion timestamp is missing");
    assert(completed.rows[0].last_error === null, "Deletion completion did not clear the previous error");
    assert(completed.rows[0].metadata?.smoke_completed === true, "Deletion completion metadata was not preserved");

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      rolledBack: true,
      checks: ["claim", "failure", "retry", "completion", "metadata"],
    }));
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
