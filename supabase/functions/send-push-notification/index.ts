import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient, requireActiveAdmin } from "../_shared/supabase.ts";

type ClaimedQueueRow = {
  queue_id: string;
  notification_id: string;
  user_id: string;
  attempt_count: number;
};

type ClaimedReceiptRow = {
  attempt_id: number;
  queue_id: string;
  device_id: string | null;
  provider_ticket_id: string;
  attempted_at: string;
  receipt_attempt_count: number;
};

type PushDeviceRow = {
  id: string;
  expo_push_token: string;
};

type DeliveryAttemptRow = {
  device_id: string | null;
  status: string;
  retryable: boolean;
  receipt_checked_at: string | null;
};

type ExpoResult = {
  status?: string;
  id?: string;
  message?: string;
  details?: { error?: string };
};

const EXPO_SEND_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
const MAX_DELIVERY_ATTEMPTS = 5;
const PROVIDER_TIMEOUT_MS = 15_000;
const TRANSIENT_ERROR_CODES = new Set([
  "TOO_MANY_REQUESTS",
  "MessageRateExceeded",
  "provider_request_failed",
  "provider_response_missing",
]);

function retryAt(attemptCount: number) {
  const minutes = Math.min(2 ** Math.max(attemptCount - 1, 0), 60);
  const jitterSeconds = Math.floor(Math.random() * 20);
  return new Date(Date.now() + minutes * 60_000 + jitterSeconds * 1_000).toISOString();
}

function receiptRetryAt(attemptCount: number) {
  const minutes = Math.min(5 * 2 ** Math.max(attemptCount - 1, 0), 60);
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

function safeText(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function isExpoPushToken(value: string) {
  return /^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(value);
}

function isTransientProviderFailure(responseStatus: number, errorCode?: string | null) {
  return responseStatus === 429 || responseStatus >= 500 || TRANSIENT_ERROR_CODES.has(errorCode ?? "");
}

function isDeliveryEnabled() {
  return (Deno.env.get("PUSH_DELIVERY_ENABLED") ?? "false").trim().toLowerCase() === "true";
}

async function fetchExpo(url: string, body: unknown, accessToken: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        ...(accessToken ? { "Authorization": `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function publicNotificationContent(notification: Record<string, unknown>) {
  const data = notification.data && typeof notification.data === "object"
    ? notification.data as Record<string, unknown>
    : {};
  const isPrivateMessage = Boolean(data.conversationId);
  return {
    title: isPrivateMessage ? "New message" : safeText(notification.title, 120) || "KurdLove",
    body: isPrivateMessage ? "You have a new message in KurdLove." : safeText(notification.body, 240),
    data: {
      notificationId: notification.id,
      recipientId: safeText(notification.user_id, 80) || undefined,
      type: notification.type,
      entityType: safeText(data.entityType, 40) || undefined,
      entityId: safeText(data.entityId, 80) || undefined,
      actorId: safeText(data.actorId, 80) || undefined,
      conversationId: safeText(data.conversationId, 80) || undefined,
    },
  };
}

async function updateQueueForRetry(supabase: ReturnType<typeof createServiceClient>, queue: ClaimedQueueRow, message: string) {
  const exhausted = queue.attempt_count >= MAX_DELIVERY_ATTEMPTS;
  await supabase.from("push_delivery_queue").update(exhausted ? {
    status: "dead_letter",
    last_error: safeText(message, 500),
    claim_expires_at: null,
    completed_at: new Date().toISOString(),
    dead_lettered_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  } : {
    status: "retry",
    last_error: safeText(message, 500),
    claim_expires_at: null,
    next_attempt_at: retryAt(queue.attempt_count),
    updated_at: new Date().toISOString(),
  }).eq("id", queue.queue_id);
}

async function finalizeQueue(supabase: ReturnType<typeof createServiceClient>, queueId: string) {
  const [{ data: queue }, { data: attempts }] = await Promise.all([
    supabase.from("push_delivery_queue").select("id,attempt_count").eq("id", queueId).maybeSingle(),
    supabase.from("push_delivery_attempts").select("device_id,status,retryable,receipt_checked_at").eq("queue_id", queueId),
  ]);
  if (!queue) return;

  const rows = (attempts ?? []) as DeliveryAttemptRow[];
  const hasPendingReceipt = rows.some((attempt) =>
    (attempt.status === "accepted" || attempt.status === "sent") && !attempt.receipt_checked_at
  );
  const hasRetryableFailure = rows.some((attempt) => attempt.status === "failed" && attempt.retryable);
  const hasDelivered = rows.some((attempt) => attempt.status === "delivered");
  const now = new Date().toISOString();

  if (hasPendingReceipt) {
    await supabase.from("push_delivery_queue").update({
      status: "awaiting_receipt",
      claim_expires_at: null,
      updated_at: now,
    }).eq("id", queueId);
    return;
  }

  if (hasRetryableFailure && Number(queue.attempt_count) < MAX_DELIVERY_ATTEMPTS) {
    await supabase.from("push_delivery_queue").update({
      status: "retry",
      claim_expires_at: null,
      next_attempt_at: retryAt(Number(queue.attempt_count)),
      last_error: "A retryable push delivery error remains",
      updated_at: now,
    }).eq("id", queueId);
    return;
  }

  if (hasDelivered) {
    await supabase.from("push_delivery_queue").update({
      status: "sent",
      sent_at: now,
      completed_at: now,
      claim_expires_at: null,
      last_error: null,
      updated_at: now,
    }).eq("id", queueId);
    return;
  }

  const hasAttempts = rows.length > 0;
  await supabase.from("push_delivery_queue").update({
    status: hasAttempts ? "dead_letter" : "skipped",
    completed_at: now,
    dead_lettered_at: hasAttempts ? now : null,
    claim_expires_at: null,
    last_error: hasAttempts ? "No device delivery succeeded" : "No eligible push devices",
    updated_at: now,
  }).eq("id", queueId);
}

async function sendQueuedNotifications(
  supabase: ReturnType<typeof createServiceClient>,
  notificationId: string | null,
  requestedLimit: number,
  accessToken: string,
) {
  const { data: claimedData, error: claimError } = await supabase.rpc("service_claim_push_delivery_queue", {
    requested_limit: requestedLimit,
    requested_notification_id: notificationId || null,
  });
  if (claimError) throw claimError;

  const claimed = (claimedData ?? []) as ClaimedQueueRow[];
  const summary = { claimed: claimed.length, accepted: 0, retrying: 0, deadLettered: 0, skipped: 0 };

  for (const queue of claimed) {
    const [notificationResult, devicesResult, previousAttemptsResult] = await Promise.all([
      supabase.from("notifications").select("id,user_id,type,title,body,data,deleted_at").eq("id", queue.notification_id).eq("user_id", queue.user_id).maybeSingle(),
      supabase.from("push_devices").select("id,expo_push_token").eq("user_id", queue.user_id).is("disabled_at", null).in("permission_status", ["granted", "provisional"]).limit(100),
      supabase.from("push_delivery_attempts").select("device_id,status,retryable,receipt_checked_at,attempted_at").eq("queue_id", queue.queue_id).order("attempted_at", { ascending: false }),
    ]);

    const notification = notificationResult.data as Record<string, unknown> | null;
    if (notificationResult.error || devicesResult.error || previousAttemptsResult.error) {
      const message = notificationResult.error?.message || devicesResult.error?.message || previousAttemptsResult.error?.message || "Push data lookup failed";
      await updateQueueForRetry(supabase, queue, message);
      if (queue.attempt_count >= MAX_DELIVERY_ATTEMPTS) summary.deadLettered += 1;
      else summary.retrying += 1;
      continue;
    }

    if (!notification || notification.deleted_at) {
      const now = new Date().toISOString();
      await supabase.from("push_delivery_queue").update({
        status: "skipped",
        last_error: "Notification is no longer available",
        claim_expires_at: null,
        completed_at: now,
        updated_at: now,
      }).eq("id", queue.queue_id);
      summary.skipped += 1;
      continue;
    }

    const latestByDevice = new Map<string, DeliveryAttemptRow>();
    for (const attempt of (previousAttemptsResult.data ?? []) as Array<DeliveryAttemptRow & { attempted_at: string }>) {
      if (attempt.device_id && !latestByDevice.has(attempt.device_id)) latestByDevice.set(attempt.device_id, attempt);
    }
    const availableDevices = (devicesResult.data ?? []) as PushDeviceRow[];
    const malformedDeviceIds = availableDevices.filter((device) => !isExpoPushToken(device.expo_push_token)).map((device) => device.id);
    if (malformedDeviceIds.length > 0) {
      await supabase.from("push_devices").update({ disabled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).in("id", malformedDeviceIds);
    }
    const activeDevices = availableDevices.filter((device) => {
      if (malformedDeviceIds.includes(device.id)) return false;
      const previous = latestByDevice.get(device.id);
      if (!previous) return true;
      if (previous.status === "delivered" || previous.status === "accepted" || previous.status === "sent") return false;
      return previous.status === "failed" && previous.retryable;
    });

    if (activeDevices.length === 0) {
      await finalizeQueue(supabase, queue.queue_id);
      summary.skipped += 1;
      continue;
    }

    try {
      const content = publicNotificationContent(notification);
      const response = await fetchExpo(EXPO_SEND_URL, activeDevices.map((device) => ({
        to: device.expo_push_token,
        title: content.title,
        body: content.body,
        sound: "default",
        channelId: "default",
        data: content.data,
      })), accessToken);
      const providerPayload = await response.json().catch(() => ({}));
      const rawTickets = Array.isArray(providerPayload?.data) ? providerPayload.data : [providerPayload?.data].filter(Boolean);
      const attempts = activeDevices.map((device, index) => {
        const ticket = (rawTickets[index] ?? {}) as ExpoResult;
        const errorCode = safeText(ticket.details?.error, 120) || (!ticket.status ? "provider_response_missing" : null);
        const accepted = response.ok && ticket.status === "ok" && Boolean(ticket.id);
        return {
          queue_id: queue.queue_id,
          notification_id: queue.notification_id,
          user_id: queue.user_id,
          device_id: device.id,
          status: accepted ? "accepted" : "failed",
          retryable: !accepted && isTransientProviderFailure(response.status, errorCode),
          provider_ticket_id: accepted ? safeText(ticket.id, 200) : null,
          error_code: accepted ? null : errorCode,
          error_message: accepted ? null : safeText(ticket.message || (!response.ok ? `Expo push returned ${response.status}` : "Expo did not return a valid push ticket"), 500),
        };
      });
      const { error: attemptError } = await supabase.from("push_delivery_attempts").insert(attempts);
      if (attemptError) throw attemptError;

      const invalidDeviceIds = attempts
        .filter((attempt) => attempt.error_code === "DeviceNotRegistered")
        .map((attempt) => attempt.device_id);
      if (invalidDeviceIds.length > 0) {
        await supabase.from("push_devices").update({ disabled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).in("id", invalidDeviceIds);
      }

      await finalizeQueue(supabase, queue.queue_id);
      if (attempts.some((attempt) => attempt.status === "accepted")) summary.accepted += 1;
      else if (attempts.some((attempt) => attempt.retryable) && queue.attempt_count < MAX_DELIVERY_ATTEMPTS) summary.retrying += 1;
      else summary.deadLettered += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Push provider request failed";
      await supabase.from("push_delivery_attempts").insert(activeDevices.map((device) => ({
        queue_id: queue.queue_id,
        notification_id: queue.notification_id,
        user_id: queue.user_id,
        device_id: device.id,
        status: "failed",
        retryable: true,
        error_code: "provider_request_failed",
        error_message: safeText(message, 500),
      })));
      await updateQueueForRetry(supabase, queue, message);
      if (queue.attempt_count >= MAX_DELIVERY_ATTEMPTS) summary.deadLettered += 1;
      else summary.retrying += 1;
    }
  }

  return summary;
}

async function checkDeliveryReceipts(
  supabase: ReturnType<typeof createServiceClient>,
  requestedLimit: number,
  accessToken: string,
) {
  const { data, error } = await supabase.rpc("service_claim_push_receipts", { requested_limit: Math.min(requestedLimit, 1000) });
  if (error) throw error;
  const claimed = (data ?? []) as ClaimedReceiptRow[];
  const summary = { claimed: claimed.length, delivered: 0, failed: 0, pending: 0, disabledDevices: 0 };
  if (claimed.length === 0) return summary;

  let response: Response;
  try {
    response = await fetchExpo(EXPO_RECEIPTS_URL, { ids: claimed.map((row) => row.provider_ticket_id) }, accessToken);
  } catch (error) {
    await supabase.from("push_delivery_attempts").update({ receipt_claim_expires_at: null }).in("id", claimed.map((row) => row.attempt_id));
    throw error;
  }

  const payload = await response.json().catch(() => ({}));
  const receipts = payload?.data && typeof payload.data === "object" ? payload.data as Record<string, ExpoResult> : {};
  const affectedQueueIds = new Set<string>();

  for (const row of claimed) {
    const receipt = receipts[row.provider_ticket_id];
    affectedQueueIds.add(row.queue_id);
    if (!receipt) {
      const expired = Date.now() - new Date(row.attempted_at).getTime() >= 23 * 60 * 60_000;
      await supabase.from("push_delivery_attempts").update(expired ? {
        status: "failed",
        retryable: true,
        receipt_status: "expired",
        receipt_error_code: "provider_response_missing",
        receipt_error_message: "Expo receipt was unavailable before the 24-hour expiry window",
        receipt_checked_at: new Date().toISOString(),
        receipt_claim_expires_at: null,
      } : {
        receipt_claim_expires_at: receiptRetryAt(row.receipt_attempt_count),
      }).eq("id", row.attempt_id);
      summary.pending += expired ? 0 : 1;
      summary.failed += expired ? 1 : 0;
      continue;
    }

    const errorCode = safeText(receipt.details?.error, 120) || null;
    const delivered = response.ok && receipt.status === "ok";
    const retryable = !delivered && isTransientProviderFailure(response.status, errorCode);
    await supabase.from("push_delivery_attempts").update({
      status: delivered ? "delivered" : "failed",
      retryable,
      receipt_status: delivered ? "ok" : "error",
      receipt_error_code: delivered ? null : errorCode,
      receipt_error_message: delivered ? null : safeText(receipt.message || `Expo receipt returned ${response.status}`, 500),
      receipt_checked_at: new Date().toISOString(),
      receipt_claim_expires_at: null,
    }).eq("id", row.attempt_id);

    if (!delivered && errorCode === "DeviceNotRegistered" && row.device_id) {
      await supabase.from("push_devices").update({ disabled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", row.device_id);
      summary.disabledDevices += 1;
    }
    if (delivered) summary.delivered += 1;
    else summary.failed += 1;
  }

  for (const queueId of affectedQueueIds) await finalizeQueue(supabase, queueId);
  return summary;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const configuredSecret = Deno.env.get("PUSH_DELIVERY_SECRET") ?? "";
  const suppliedSecret = request.headers.get("x-kurdlove-push-secret") ?? "";
  const isInternalRequest = configuredSecret.length >= 32 && suppliedSecret === configuredSecret;
  if (!isInternalRequest) {
    const auth = await requireActiveAdmin(request);
    if (auth.error) return jsonResponse({ message: auth.error.message }, { status: auth.error.status });
  }

  if (!isDeliveryEnabled()) {
    return jsonResponse({ message: "Push delivery is disabled until native provider verification is complete" }, { status: 503 });
  }

  const supabase = createServiceClient();
  const { data: flag, error: flagError } = await supabase.from("feature_flags").select("enabled,metadata").eq("key", "push_delivery_enabled").maybeSingle();
  if (flagError) return jsonResponse({ message: flagError.message }, { status: 500 });
  const productionReady = flag?.metadata?.production_ready === true || flag?.metadata?.production_ready === "true";
  if (!flag?.enabled || !productionReady) {
    return jsonResponse({ message: "Push delivery database gate is disabled" }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const action = body.action === "receipts" ? "receipts" : "send";
  const notificationId = typeof body.notificationId === "string" ? body.notificationId.trim() : null;
  const requestedLimit = Number.isFinite(Number(body.limit))
    ? Math.min(Math.max(Number(body.limit), 1), action === "receipts" ? 1000 : 50)
    : action === "receipts" ? 500 : 20;
  const accessToken = Deno.env.get("EXPO_PUSH_ACCESS_TOKEN") ?? "";

  try {
    const summary = action === "receipts"
      ? await checkDeliveryReceipts(supabase, requestedLimit, accessToken)
      : await sendQueuedNotifications(supabase, notificationId, requestedLimit, accessToken);
    return jsonResponse({ data: { action, ...summary } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Push delivery operation failed";
    return jsonResponse({ message: safeText(message, 500) }, { status: 500 });
  }
});
