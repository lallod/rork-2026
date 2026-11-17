const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function setClaims(client, userId, role) {
  await client.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role })]);
}

async function main() {
  if (!projectRef || !host) throw new Error("Supabase target context is missing");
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
    const userResult = await client.query(`
      select user_id
      from public.profiles
      where deleted_at is null
        and status <> 'deleted'
        and coalesce(is_synthetic_user, false) = false
        and not exists (
          select 1 from public.data_export_requests export_request
          where export_request.user_id = profiles.user_id
            and export_request.requested_at > now() - interval '15 minutes'
        )
      order by created_at asc
      limit 1
    `);
    assert(userResult.rowCount === 1, "No active real account is available for the rolled-back export test");
    const userId = userResult.rows[0].user_id;

    await setClaims(client, userId, "authenticated");
    await client.query("set local role authenticated");
    const exportResult = await client.query("select public.export_my_data() as payload");
    const payload = exportResult.rows[0]?.payload;
    assert(payload?.schemaVersion === 1, "Export schema version is missing");
    assert(payload?.account?.user_id === userId, "Export does not belong to the authenticated account");
    assert(!Object.hasOwn(payload.account, "role"), "Internal account role leaked into the export");
    assert(!Object.hasOwn(payload.account, "synthetic_metadata"), "Synthetic metadata leaked into the export");
    assert(Array.isArray(payload?.community?.posts), "Community export is malformed");
    assert(Array.isArray(payload?.messages?.sentMessages), "Message export is malformed");
    assert(Array.isArray(payload?.billingAndLegal?.legalConsents), "Legal export is malformed");

    await client.query("savepoint export_rate_limit");
    let rateLimited = false;
    try {
      await client.query("select public.export_my_data()");
    } catch (error) {
      rateLimited = String(error.message).includes("15 minutes");
      await client.query("rollback to savepoint export_rate_limit");
    }
    assert(rateLimited, "Repeated export was not rate-limited");

    await client.query("reset role");
    const ledgerResult = await client.query(
      "select status, completed_at from public.data_export_requests where id = $1",
      [payload.exportId],
    );
    assert(ledgerResult.rows[0]?.status === "completed", "Export ledger did not complete");
    assert(ledgerResult.rows[0]?.completed_at, "Export completion timestamp is missing");

    await setClaims(client, userId, "service_role");
    await client.query("set local role service_role");
    await client.query(
      "select public.service_record_operation_heartbeat($1, $2, $3::jsonb, $4)",
      ["account_deletion_worker", "succeeded", JSON.stringify({ smoke: true }), null],
    );
    await client.query("reset role");

    const adminResult = await client.query(`
      select user_id from public.profiles
      where role in ('admin', 'super_admin')
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by case when role = 'super_admin' then 0 else 1 end, created_at asc
      limit 1
    `);
    assert(adminResult.rowCount === 1, "No active real admin is available for the governance test");
    await setClaims(client, adminResult.rows[0].user_id, "authenticated");
    await client.query("set local role authenticated");
    const overviewResult = await client.query("select public.admin_data_governance_overview() as overview");
    const overview = overviewResult.rows[0]?.overview;
    assert(overview?.worker?.status === "healthy", "Admin did not receive the worker heartbeat");
    assert(Number(overview?.retention?.draft) >= 1, "Admin retention draft count is missing");
    assert(Number(overview?.exports?.completed24Hours) >= 1, "Admin export count is missing");
    const workerStatusResult = await client.query("select public.admin_account_deletion_worker_status() as status");
    const workerStatus = workerStatusResult.rows[0]?.status;
    assert(typeof workerStatus?.deploymentVerified === "boolean", "Admin worker deployment status is missing");
    assert(typeof workerStatus?.schedule?.configured === "boolean", "Admin worker schedule status is missing");

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      rolledBack: true,
      checks: ["self_export", "field_minimization", "rate_limit", "export_ledger", "worker_heartbeat", "admin_overview", "activation_status", "schedule_status"],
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
