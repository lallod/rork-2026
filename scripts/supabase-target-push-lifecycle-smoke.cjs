const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { Client } = require("pg");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const host = process.env.SUPABASE_TARGET_DB_HOST;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
if (!host || !host.endsWith(".pooler.supabase.com")) throw new Error("SUPABASE_TARGET_DB_HOST must be a Supabase pooler host");
if (process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error("SUPABASE_TARGET_CONFIRM must exactly match the target project ref before the push lifecycle smoke can create disposable data");
}
const password = new Entry("kurdlove-supabase", projectRef).getPassword();
if (!password) throw new Error("Target database password was not found in Windows Credential Manager");
const serviceRoleKey = new Entry("kurdlove-supabase-service-role", projectRef).getPassword();
if (!serviceRoleKey) throw new Error("Supabase service-role credential was not found in Windows Credential Manager");
const baseUrl = `https://${projectRef}.supabase.co`;

async function serviceRequest(pathname, init = {}) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(`${pathname} failed (${response.status}): ${body?.message || body?.error || text || "unknown error"}`);
  return body;
}

async function userRequest(pathname, accessToken, init = {}, expectedStatuses = []) {
  const response = await fetch(`${baseUrl}${pathname}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (response.ok || expectedStatuses.includes(response.status)) return { status: response.status, body };
  throw new Error(`${pathname} failed (${response.status}): ${body?.message || body?.error || text || "unknown error"}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const email = `push-lifecycle-${nonce}@qa.invalid`;
  const userPassword = `Push-${crypto.randomBytes(20).toString("base64url")}!7`;
  const createdUser = await serviceRequest("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password: userPassword,
      email_confirm: true,
      user_metadata: { purpose: "push_lifecycle_smoke" },
    }),
  });
  const userId = createdUser?.id;
  if (!userId) throw new Error("Disposable push lifecycle user was not created");
  const existingProfiles = await serviceRequest(`/rest/v1/profiles?select=user_id&user_id=eq.${userId}`);
  const profilePayload = {
    email,
    display_name: "Push Lifecycle QA",
    status: "active",
    deleted_at: null,
    is_synthetic_user: false,
    profile_completed_at: new Date().toISOString(),
    completion_score: 100,
  };
  if (Array.isArray(existingProfiles) && existingProfiles.length) {
    await serviceRequest(`/rest/v1/profiles?user_id=eq.${userId}`, { method: "PATCH", body: JSON.stringify(profilePayload) });
  } else {
    await serviceRequest("/rest/v1/profiles", { method: "POST", body: JSON.stringify({ user_id: userId, ...profilePayload }) });
  }
  const session = await serviceRequest("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password: userPassword }),
  });
  const accessToken = session?.access_token;
  if (!accessToken) throw new Error("Disposable push user could not sign in");
  const registeredToken = `ExponentPushToken[push-lifecycle-${nonce}]`;
  const installationId = `push-lifecycle-${nonce}`;
  const registration = await userRequest("/rest/v1/rpc/register_push_device", accessToken, {
    method: "POST",
    body: JSON.stringify({
      push_token: registeredToken,
      push_platform: "qa",
      push_installation_id: installationId,
      push_device_name: "Transactional QA",
      push_app_version: "qa",
      push_project_id: "d0416f74-338a-46dc-a15d-b5488aee30a3",
      push_permission_status: "granted",
    }),
  });
  assert(Array.isArray(registration.body) && registration.body[0]?.updated_at, "Authenticated push registration RPC did not return evidence");
  const directWrite = await userRequest("/rest/v1/push_devices", accessToken, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, expo_push_token: `ExponentPushToken[push-bypass-${nonce}]`, platform: "qa" }),
  }, [401, 403]);
  assert([401, 403].includes(directWrite.status), "Ordinary user retained direct push_devices write access");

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
    await client.query("set local statement_timeout = '30s'");
    const flag = await client.query("select enabled, metadata->>'production_ready' production_ready from public.feature_flags where key = 'push_delivery_enabled'");
    assert(flag.rowCount === 1, "push_delivery_enabled feature flag is missing");
    assert(flag.rows[0].enabled === false, "Push feature flag must remain disabled during pre-activation testing");

    const profile = await client.query("select public.is_real_active_profile($1) ready", [userId]);
    assert(profile.rows[0]?.ready === true, "Disposable profile did not pass the real active profile gate");
    const device = await client.query("select id from public.push_devices where user_id = $1 and expo_push_token = $2", [userId, registeredToken]);
    assert(device.rowCount === 1, "Registered push token was not persisted exactly once");
    const notification = await client.query(`
      insert into public.notifications(user_id, type, title, body, data)
      values ($1, 'post', 'Push lifecycle QA', 'Transactional only', '{"entityType":"post"}'::jsonb)
      returning id
    `, [userId]);
    const notificationId = notification.rows[0].id;

    const autoQueue = await client.query("select count(*)::int count from public.push_delivery_queue where notification_id = $1", [notificationId]);
    assert(autoQueue.rows[0].count === 0, "Disabled feature flag still auto-enqueued a push notification");
    const queue = await client.query(`
      insert into public.push_delivery_queue(notification_id, user_id)
      values ($1, $2) returning id
    `, [notificationId, userId]);
    const queueId = queue.rows[0].id;

    const firstClaim = await client.query("select * from public.service_claim_push_delivery_queue(1, $1)", [notificationId]);
    assert(firstClaim.rowCount === 1 && firstClaim.rows[0].attempt_count === 1, "Initial queue claim did not increment attempt count");
    const processing = await client.query("select status, claim_expires_at from public.push_delivery_queue where id = $1", [queueId]);
    assert(processing.rows[0].status === "processing" && processing.rows[0].claim_expires_at, "Queue claim did not receive a processing lease");

    await client.query("update public.push_delivery_queue set status = 'retry', attempt_count = 4, next_attempt_at = now(), claim_expires_at = null where id = $1", [queueId]);
    const finalClaim = await client.query("select * from public.service_claim_push_delivery_queue(1, $1)", [notificationId]);
    assert(finalClaim.rowCount === 1 && finalClaim.rows[0].attempt_count === 5, "Fifth delivery attempt was not claimed exactly once");
    await client.query("update public.push_delivery_queue set status = 'retry', next_attempt_at = now(), claim_expires_at = null where id = $1", [queueId]);
    const exhaustedClaim = await client.query("select * from public.service_claim_push_delivery_queue(1, $1)", [notificationId]);
    assert(exhaustedClaim.rowCount === 0, "Exhausted queue was claimed after the fifth attempt");
    const deadLetter = await client.query("select status, dead_lettered_at, completed_at from public.push_delivery_queue where id = $1", [queueId]);
    assert(deadLetter.rows[0].status === "dead_letter" && deadLetter.rows[0].dead_lettered_at && deadLetter.rows[0].completed_at, "Exhausted queue did not become a completed dead letter");

    const notification2 = await client.query(`
      insert into public.notifications(user_id, type, title, body, data)
      values ($1, 'event', 'Receipt QA', 'Transactional only', '{"entityType":"event"}'::jsonb)
      returning id
    `, [userId]);
    const queue2 = await client.query(`
      insert into public.push_delivery_queue(notification_id, user_id, status, attempt_count)
      values ($1, $2, 'awaiting_receipt', 1) returning id
    `, [notification2.rows[0].id, userId]);
    const ticketId = `qa-ticket-${nonce}`;
    const attempt = await client.query(`
      insert into public.push_delivery_attempts(queue_id, notification_id, user_id, device_id, status, provider_ticket_id, attempted_at)
      values ($1, $2, $3, $4, 'accepted', $5, now() - interval '16 minutes') returning id
    `, [queue2.rows[0].id, notification2.rows[0].id, userId, device.rows[0].id, ticketId]);
    const receiptClaim = await client.query("select * from public.service_claim_push_receipts(1)");
    assert(receiptClaim.rows.some((row) => String(row.attempt_id) === String(attempt.rows[0].id)), "Eligible Expo ticket was not claimed for receipt lookup");
    const claimedAttempt = await client.query("select receipt_attempt_count, receipt_claim_expires_at from public.push_delivery_attempts where id = $1", [attempt.rows[0].id]);
    assert(claimedAttempt.rows[0].receipt_attempt_count === 1 && claimedAttempt.rows[0].receipt_claim_expires_at, "Receipt claim did not record its bounded lease and attempt count");

    const adminView = await client.query("select status, pending_receipt_count from public.admin_push_delivery_health where id = $1", [queue2.rows[0].id]);
    assert(adminView.rowCount === 1 && Number(adminView.rows[0].pending_receipt_count) === 1, "Admin Push Health view did not expose the pending receipt");

    console.log(JSON.stringify({
      projectRef,
      featureFlagEnabled: false,
      authenticatedRegistration: true,
      directTableWriteDenied: true,
      initialClaimAttempt: 1,
      exhaustedAtAttempt: 5,
      deadLettered: true,
      receiptClaimed: true,
      adminViewVisible: true,
      externalExpoRequests: 0,
      cleanup: "transaction rolled back",
    }, null, 2));
  } finally {
    await client.query("rollback").catch(() => undefined);
    await client.end();
    await serviceRequest(`/auth/v1/admin/users/${userId}?should_soft_delete=false`, { method: "DELETE" }).catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
