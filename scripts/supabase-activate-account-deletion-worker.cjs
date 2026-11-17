const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

const root = path.resolve(__dirname, "..");
loadLocalTargetContext({ root });

const apply = process.argv.includes("--apply");
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const functionSlug = "process-account-deletions";
const scheduleName = "kurdlove-account-deletion-daily";
const scheduleExpression = "17 3 * * *";
const projectUrl = `https://${projectRef}.supabase.co`;
const secretNames = {
  url: "kurdlove_account_deletion_project_url",
  anon: "kurdlove_account_deletion_anon_key",
  worker: "kurdlove_account_deletion_worker_secret",
};

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function credential(service, required = true) {
  const value = new Entry(service, projectRef).getPassword() || "";
  if (!value && required) throw new Error(`Missing Windows credential: ${service}`);
  return value;
}

function managementToken() {
  return String(process.env.SUPABASE_ACCESS_TOKEN || credential("kurdlove-supabase-cli", false)).trim();
}

function commandFailure(result, label) {
  if (result.status === 0) return;
  const output = `${result.stderr || ""}\n${result.stdout || ""}`.trim().split(/\r?\n/u).slice(-1)[0] || "unknown error";
  throw new Error(`${label} failed: ${output.slice(0, 300)}`);
}

function supabaseCommand() {
  if (process.env.SUPABASE_CLI_BIN) {
    return { executable: process.env.SUPABASE_CLI_BIN, prefix: [] };
  }
  if (process.platform === "win32" && process.env.APPDATA) {
    const architecture = process.arch === "arm64" ? "arm64" : "x64";
    const executable = path.join(
      process.env.APPDATA,
      "npm",
      "node_modules",
      "supabase",
      "node_modules",
      `@supabase/cli-windows-${architecture}`,
      "bin",
      "supabase.exe",
    );
    if (fs.existsSync(executable)) return { executable, prefix: [] };
  }
  return {
    executable: process.platform === "win32" ? "npx.cmd" : "npx",
    prefix: ["--yes", "supabase"],
  };
}

function runSupabase(args, token) {
  const { executable, prefix } = supabaseCommand();
  const env = { ...process.env };
  if (token) env.SUPABASE_ACCESS_TOKEN = token;
  else delete env.SUPABASE_ACCESS_TOKEN;
  return spawnSync(executable, [...prefix, ...args], {
    cwd: root,
    env,
    encoding: "utf8",
    windowsHide: true,
    timeout: 180_000,
  });
}

async function createDatabaseClient() {
  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: credential("kurdlove-supabase"),
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();
  return client;
}

async function probeFunction() {
  const response = await fetch(`${projectUrl}/functions/v1/${functionSlug}`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://activation-check.invalid",
      "Access-Control-Request-Method": "POST",
    },
  });
  return { deployed: response.status !== 404, status: response.status };
}

async function readDatabaseStatus(client) {
  const result = await client.query(`
    select
      to_regclass('public.account_deletion_worker_activations') is not null as activation_table,
      to_regclass('cron.job') is not null as cron_available,
      to_regclass('net._http_response') is not null as net_available,
      exists (
        select 1 from pg_extension where extname = 'supabase_vault'
      ) as vault_available,
      case when to_regclass('cron.job') is null then false else exists (
        select 1 from cron.job where jobname = $1 and active
      ) end as schedule_active
  `, [scheduleName]);
  return result.rows[0];
}

async function resolveManagementAccess(token) {
  if (token) {
    const response = await fetch(`https://api.supabase.com/v1/projects/${projectRef}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (response.ok) return token;
  }

  const result = runSupabase(["--agent", "no", "projects", "list", "--output", "json"], "");
  if (result.status !== 0) return null;
  try {
    const projects = JSON.parse(result.stdout || "[]");
    return projects.some((project) => project?.id === projectRef || project?.ref === projectRef) ? "" : null;
  } catch {
    return null;
  }
}

async function authAdminRequest(serviceRoleKey, pathname, init = {}) {
  return fetch(`${projectUrl}/auth/v1/admin${pathname}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

async function signInDisposable(anonKey, email, password) {
  const response = await fetch(`${projectUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Disposable sign-in returned ${response.status}`);
  assert(payload?.access_token && payload?.refresh_token, "Disposable sign-in did not return a complete session");
  return payload;
}

async function requestSelfServiceDeletion(anonKey, accessToken) {
  const response = await fetch(`${projectUrl}/functions/v1/delete-account-soft`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Self-service account deletion returned ${response.status}`);
  assert(payload?.data?.deleted === true, "Self-service account deletion did not report success");
  assert(payload?.data?.requestId, "Self-service account deletion did not return a queue request id");
  assert(payload?.data?.authSessionRevoked === true, "Self-service account deletion did not revoke the active session");
  return payload.data;
}

async function assertRefreshTokenRevoked(anonKey, refreshToken) {
  const response = await fetch(`${projectUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  assert([400, 401, 403].includes(response.status), `Deleted account refresh token was still accepted (${response.status})`);
}

async function uploadProbeFile(serviceRoleKey, storagePath) {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  const response = await fetch(`${projectUrl}/storage/v1/object/profile-photos/${storagePath}`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "image/png",
      "x-upsert": "false",
    },
    body: png,
  });
  if (!response.ok) throw new Error(`Disposable storage upload returned ${response.status}`);
}

async function deleteProbeFile(serviceRoleKey, storagePath) {
  await fetch(`${projectUrl}/storage/v1/object/profile-photos/${storagePath}`, {
    method: "DELETE",
    headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
  }).catch(() => undefined);
}

async function createDisposableSubject(client, serviceRoleKey, anonKey) {
  const nonce = crypto.randomUUID();
  const email = `deletion-worker-${nonce}@qa.invalid`;
  const password = crypto.randomBytes(24).toString("base64url");
  const response = await authAdminRequest(serviceRoleKey, "/users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { purpose: "account_deletion_worker_activation" },
    }),
  });
  if (!response.ok) throw new Error(`Disposable Auth creation returned ${response.status}`);
  const authUser = await response.json();
  assert(authUser?.id, "Disposable Auth response did not contain an id");

  const storagePath = `worker-activation/${authUser.id}/probe.png`;
  try {
    await client.query(`
      insert into public.profiles(
        user_id,
        email,
        display_name,
        role,
        status,
        is_synthetic_user,
        profile_completed_at,
        completion_score
      )
      values ($1, $2, 'Deletion worker QA', 'member', 'active', false, now(), 100)
      on conflict (user_id) do update set
        status = 'active',
        deleted_at = null,
        is_synthetic_user = false,
        profile_completed_at = now(),
        completion_score = 100
    `, [authUser.id, email]);
    await uploadProbeFile(serviceRoleKey, storagePath);
    const media = await client.query(`
      insert into public.media_assets(owner_id, bucket, storage_path, mime_type, byte_size, status)
      values ($1, 'profile-photos', $2, 'image/png', 68, 'approved')
      returning id
    `, [authUser.id, storagePath]);
    const push = await client.query(`
      insert into public.push_devices(user_id, expo_push_token, platform)
      values ($1, $2, 'activation-test')
      returning id
    `, [authUser.id, `ExponentPushToken[deletion-worker-${nonce}]`]);

    const session = await signInDisposable(anonKey, email, password);
    const deletion = await requestSelfServiceDeletion(anonKey, session.access_token);
    await assertRefreshTokenRevoked(anonKey, session.refresh_token);

    const immediate = await client.query(`
      select
        profile.status,
        profile.deleted_at,
        profile.profile_visibility,
        request.id as request_id,
        request.subject_hash,
        request.status as request_status,
        request.metadata,
        device.disabled_at
      from public.profiles profile
      join public.account_deletion_requests request on request.user_id = profile.user_id
      join public.push_devices device on device.user_id = profile.user_id
      where profile.user_id = $1 and request.id = $2 and device.id = $3
    `, [authUser.id, deletion.requestId, push.rows[0].id]);
    const immediateRow = immediate.rows[0];
    assert(immediateRow?.status === "deleted" && immediateRow?.deleted_at, "Self-service deletion did not close the profile immediately");
    assert(immediateRow?.profile_visibility === "none", "Self-service deletion did not remove public profile visibility");
    assert(immediateRow?.request_status === "requested", "Self-service deletion did not create the requested queue state");
    assert(immediateRow?.metadata?.source === "self_service", "Deletion queue was not created by the real self-service path");
    assert(immediateRow?.disabled_at, "Self-service deletion did not disable the push device");

    await client.query(`
      update public.account_deletion_requests
      set scheduled_for = '1900-01-01T00:00:00Z',
          metadata = metadata || jsonb_build_object('activation_due_override', true),
          updated_at = now()
      where id = $1
    `, [deletion.requestId]);

    return {
      userId: authUser.id,
      storagePath,
      requestId: deletion.requestId,
      subjectHash: immediateRow.subject_hash,
      mediaAssetId: media.rows[0].id,
      pushDeviceId: push.rows[0].id,
      selfServiceDeletion: true,
      sessionRevoked: true,
      immediateProfileClosure: true,
      pushDisabled: true,
    };
  } catch (error) {
    await deleteProbeFile(serviceRoleKey, storagePath);
    await authAdminRequest(serviceRoleKey, `/users/${authUser.id}`, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}

async function invokeWorker(anonKey, workerSecret) {
  const response = await fetch(`${projectUrl}/functions/v1/${functionSlug}`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      "Content-Type": "application/json",
      "x-kurdlove-deletion-secret": workerSecret,
    },
    body: JSON.stringify({ limit: 1 }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Deletion worker returned ${response.status}`);
  assert(payload?.data?.claimed === 1, "Deletion worker did not claim the disposable request");
  assert(payload?.data?.completed === 1, "Deletion worker did not complete the disposable request");
  assert(payload?.data?.failed === 0, "Deletion worker reported a disposable request failure");
  return payload.data;
}

async function verifyDisposableDeletion(client, serviceRoleKey, subject) {
  const queue = await client.query(`
    select status, user_id, completed_at, metadata
    from public.account_deletion_requests where id = $1
  `, [subject.requestId]);
  assert(queue.rows[0]?.status === "completed", "Disposable queue record is not completed");
  assert(queue.rows[0]?.user_id === null, "Disposable queue record still contains the user id");
  assert(queue.rows[0]?.completed_at, "Disposable queue completion timestamp is missing");

  const residue = await client.query(`
    select
      exists(select 1 from public.profiles where user_id = $1) as profile_exists,
      exists(select 1 from public.media_assets where id = $2 or owner_id = $1) as media_exists,
      exists(select 1 from public.push_devices where id = $3 or user_id = $1) as push_device_exists
  `, [subject.userId, subject.mediaAssetId, subject.pushDeviceId]);
  assert(residue.rows[0]?.profile_exists === false, "Disposable profile still exists");
  assert(residue.rows[0]?.media_exists === false, "Disposable media metadata still exists");
  assert(residue.rows[0]?.push_device_exists === false, "Disposable push device still exists");

  const authResponse = await authAdminRequest(serviceRoleKey, `/users/${subject.userId}`, { method: "GET" });
  assert(authResponse.status === 404, `Disposable Auth identity still exists (${authResponse.status})`);
  const storagePrefix = path.posix.dirname(subject.storagePath);
  const storageName = path.posix.basename(subject.storagePath);
  const storageResponse = await fetch(`${projectUrl}/storage/v1/object/list/profile-photos`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prefix: storagePrefix, search: storageName, limit: 100, offset: 0 }),
  });
  assert(storageResponse.ok, `Disposable storage residue listing failed (${storageResponse.status})`);
  const storageObjects = await storageResponse.json().catch(() => []);
  assert(
    Array.isArray(storageObjects)
      && !storageObjects.some((object) => object?.name === storageName || object?.name === subject.storagePath),
    "Disposable storage object still exists",
  );

  const heartbeat = await client.query(`
    select last_succeeded_at, last_summary
    from public.operations_heartbeats where operation_key = 'account_deletion_worker'
  `);
  assert(heartbeat.rows[0]?.last_succeeded_at, "Worker success heartbeat is missing");
  return {
    self_service_deletion: subject.selfServiceDeletion === true,
    session_revoked: subject.sessionRevoked === true,
    immediate_profile_closure: subject.immediateProfileClosure === true,
    push_disabled: subject.pushDisabled === true,
    auth_deleted: true,
    profile_deleted: true,
    media_metadata_deleted: true,
    push_device_deleted: true,
    storage_deleted: true,
    queue_completed: true,
    heartbeat_recorded: true,
  };
}

async function upsertVaultSecret(client, name, value, description) {
  const existing = await client.query("select id from vault.secrets where name = $1", [name]);
  if (existing.rowCount) {
    await client.query("select vault.update_secret($1, $2, $3, $4, null)", [existing.rows[0].id, value, name, description]);
  } else {
    await client.query("select vault.create_secret($1, $2, $3, null)", [value, name, description]);
  }
}

async function enableSchedule(client, anonKey, workerSecret) {
  const cronCommand = `
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = '${secretNames.url}') || '/functions/v1/${functionSlug}',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = '${secretNames.anon}'),
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = '${secretNames.anon}'),
        'x-kurdlove-deletion-secret', (select decrypted_secret from vault.decrypted_secrets where name = '${secretNames.worker}')
      ),
      body := '{"limit":20}'::jsonb,
      timeout_milliseconds := 30000
    );
  `;

  await client.query("begin");
  try {
    await upsertVaultSecret(client, secretNames.url, projectUrl, "KurdLove account deletion worker project URL");
    await upsertVaultSecret(client, secretNames.anon, anonKey, "KurdLove account deletion scheduler JWT");
    await upsertVaultSecret(client, secretNames.worker, workerSecret, "KurdLove account deletion worker shared secret");
    await client.query("select cron.unschedule(jobid) from cron.job where jobname = $1", [scheduleName]);
    await client.query("select cron.schedule($1, $2, $3)", [scheduleName, scheduleExpression, cronCommand]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

async function cleanupDisposable(client, serviceRoleKey, subject) {
  if (!subject) return;
  await client.query("delete from public.account_deletion_requests where id = $1", [subject.requestId]).catch(() => undefined);
  await deleteProbeFile(serviceRoleKey, subject.storagePath);
  await authAdminRequest(serviceRoleKey, `/users/${subject.userId}`, { method: "DELETE" }).catch(() => undefined);
}

async function main() {
  assert(projectRef && /^[a-z0-9]{20}$/u.test(projectRef), "SUPABASE_TARGET_PROJECT_REF is invalid");
  assert(host && host.endsWith(".pooler.supabase.com"), "SUPABASE_TARGET_DB_HOST is invalid");
  if (apply) assert(confirmedProjectRef === projectRef, "SUPABASE_TARGET_CONFIRM must exactly match the target project ref");

  const client = await createDatabaseClient();
  try {
    const [probe, database, managementAccessToken] = await Promise.all([
      probeFunction(),
      readDatabaseStatus(client),
      resolveManagementAccess(managementToken()),
    ]);
    const managementAccessValid = managementAccessToken !== null;

    if (!apply) {
      const ready = probe.deployed && database.schedule_active;
      console.log(JSON.stringify({
        ok: ready,
        mode: "plan",
        projectRef,
        function: probe,
        database,
        managementAccess: managementAccessValid ? "available" : "missing_or_invalid",
        nextAction: !managementAccessValid
          ? "Sign in with Supabase CLI or store a valid personal access token before --apply."
          : ready
            ? "No action required; deployment and schedule are active."
            : "Run with --apply and SUPABASE_TARGET_CONFIRM.",
      }, null, 2));
      if (!ready) process.exitCode = 1;
      return;
    }

    assert(database.activation_table && database.cron_available && database.net_available && database.vault_available, "Worker activation migration is not fully applied");
    assert(managementAccessValid, "Supabase CLI management access is missing or invalid");
    const token = managementAccessToken;
    const anonKey = credential("kurdlove-supabase-anon");
    const serviceRoleKey = credential("kurdlove-supabase-service-role");
    assert(anonKey.startsWith("eyJ"), "Stored Supabase anon key is invalid");
    assert(serviceRoleKey.startsWith("eyJ"), "Stored Supabase service role key is invalid");

    const workerEntry = new Entry("kurdlove-account-deletion-worker", projectRef);
    const workerSecret = workerEntry.getPassword() || crypto.randomBytes(48).toString("base64url");
    assert(workerSecret.length >= 32, "Worker secret is too short");
    workerEntry.setPassword(workerSecret);

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "kurdlove-worker-"));
    const envPath = path.join(tempDir, "worker.env");
    fs.writeFileSync(envPath, `ACCOUNT_DELETION_WORKER_SECRET=${workerSecret}\n`, { encoding: "utf8", mode: 0o600 });
    try {
      commandFailure(runSupabase(["secrets", "set", "--env-file", envPath, "--project-ref", projectRef], token), "Remote secret configuration");
      commandFailure(runSupabase(["functions", "deploy", functionSlug, "--project-ref", projectRef, "--use-api"], token), "Edge Function deployment");
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }

    const deployedProbe = await probeFunction();
    assert(deployedProbe.deployed, "Edge Function still returns 404 after deployment");

    const activation = await client.query(`
      insert into public.account_deletion_worker_activations(status, checks)
      values ('started', jsonb_build_object('function_deployed', true))
      returning id
    `);
    const activationId = activation.rows[0].id;
    let subject = null;
    try {
      subject = await createDisposableSubject(client, serviceRoleKey, anonKey);
      await client.query("update public.account_deletion_worker_activations set test_subject_hash = $2 where id = $1", [activationId, subject.subjectHash]);
      const summary = await invokeWorker(anonKey, workerSecret);
      const checks = await verifyDisposableDeletion(client, serviceRoleKey, subject);
      await enableSchedule(client, anonKey, workerSecret);
      await client.query(`
        update public.account_deletion_worker_activations
        set status = 'passed', completed_at = now(), checks = $2::jsonb, updated_at = now()
        where id = $1
      `, [activationId, JSON.stringify({ function_deployed: true, disposable_test: checks, worker_summary: summary, schedule_enabled: true })]);
    } catch (error) {
      await cleanupDisposable(client, serviceRoleKey, subject);
      await client.query(`
        update public.account_deletion_worker_activations
        set status = 'failed', completed_at = now(), error_code = 'activation_failed', updated_at = now()
        where id = $1
      `, [activationId]).catch(() => undefined);
      throw error;
    }

    const finalProbe = await probeFunction();
    const finalStatus = await readDatabaseStatus(client);
    console.log(JSON.stringify({
      ok: finalProbe.deployed && finalStatus.schedule_active,
      mode: "apply",
      projectRef,
      function: finalProbe,
      disposableVerification: "passed",
      schedule: { active: finalStatus.schedule_active, expression: scheduleExpression },
      secrets: "stored_without_output",
    }, null, 2));
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exitCode = 1;
});
