import { jsonResponse, optionsResponse } from "../_shared/cors.ts";
import { createServiceClient } from "../_shared/supabase.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_EVENT_TYPES = new Set(["INITIAL_PURCHASE", "RENEWAL", "UNCANCELLATION", "SUBSCRIPTION_EXTENDED", "NON_RENEWING_PURCHASE", "REFUND_REVERSED"]);
const WEBHOOK_SIGNATURE_MAX_AGE_SECONDS = 5 * 60;
const MAX_TRANSACTION_AMOUNT_CENTS = 2_147_483_647;

type RevenueCatEvent = Record<string, unknown> & {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  store?: string;
  product_id?: string;
  transaction_id?: string;
  original_transaction_id?: string;
  environment?: string;
  purchased_at_ms?: number;
  expiration_at_ms?: number | null;
  price_in_purchased_currency?: number | null;
  currency?: string;
  entitlement_ids?: string[];
  app_id?: string;
  country_code?: string;
  period_type?: string;
  cancel_reason?: string;
  expiration_reason?: string;
  event_timestamp_ms?: number;
};

function configuredValues(name: string) {
  return new Set((Deno.env.get(name) ?? "").split(",").map((value) => value.trim()).filter(Boolean));
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function verifyRevenueCatSignature(rawBody: string, signatureHeader: string | null, signingSecret: string) {
  if (!signatureHeader) return false;
  const parts = signatureHeader.split(",").map((part) => part.trim());
  const timestampText = parts.find((part) => part.startsWith("t="))?.slice(2) ?? "";
  const signatures = parts.filter((part) => part.startsWith("v1=")).map((part) => part.slice(3).toLowerCase());
  const timestamp = Number(timestampText);
  if (!Number.isInteger(timestamp) || signatures.length === 0) return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > WEBHOOK_SIGNATURE_MAX_AGE_SECONDS) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestampText}.${rawBody}`));
  const expected = Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return signatures.some((signature) => /^[0-9a-f]{64}$/.test(signature) && constantTimeEqual(signature, expected));
}

function toIsoDate(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function getTargetUserId(event: RevenueCatEvent) {
  return [event.app_user_id, event.original_app_user_id, ...(Array.isArray(event.aliases) ? event.aliases : [])]
    .find((value): value is string => typeof value === "string" && UUID_PATTERN.test(value));
}

function getStoreProvider(store: unknown) {
  if (store === "APP_STORE" || store === "MAC_APP_STORE") return "apple";
  if (store === "PLAY_STORE") return "google";
  return null;
}

function getTransactionStatus(event: RevenueCatEvent) {
  const eventType = String(event.type ?? "").trim().toUpperCase();
  if (ACTIVE_EVENT_TYPES.has(eventType)) return "succeeded";
  if (eventType === "BILLING_ISSUE") return "billing_retry";
  if (eventType === "SUBSCRIPTION_PAUSED") return "cancelled";
  if (eventType === "EXPIRATION") return "expired";
  if (eventType === "CANCELLATION") {
    return event.cancel_reason === "CUSTOMER_SUPPORT" ? "refunded" : "cancelled";
  }
  return null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return jsonResponse({ message: "Method not allowed" }, { status: 405 });

  const expectedAuthorization = Deno.env.get("REVENUECAT_WEBHOOK_AUTHORIZATION")?.trim();
  const signingSecret = Deno.env.get("REVENUECAT_WEBHOOK_SIGNING_SECRET")?.trim();
  const allowedAppIds = configuredValues("REVENUECAT_ALLOWED_APP_IDS");
  const allowedEnvironments = configuredValues("REVENUECAT_ALLOWED_ENVIRONMENTS");
  if (!expectedAuthorization || expectedAuthorization.length < 32 || !signingSecret || signingSecret.length < 32
    || allowedAppIds.size === 0 || allowedEnvironments.size === 0
    || [...allowedEnvironments].some((value) => value !== "SANDBOX" && value !== "PRODUCTION")) {
    return jsonResponse({ message: "RevenueCat webhook security is not fully configured" }, { status: 503 });
  }
  if (!constantTimeEqual(request.headers.get("Authorization") ?? "", expectedAuthorization)) {
    return jsonResponse({ message: "Unauthorized" }, { status: 401 });
  }

  const rawBody = await request.text();
  if (!await verifyRevenueCatSignature(rawBody, request.headers.get("X-RevenueCat-Webhook-Signature"), signingSecret)) {
    return jsonResponse({ message: "Invalid webhook signature" }, { status: 401 });
  }
  const body = (() => {
    try {
      return JSON.parse(rawBody) as { api_version?: string; event?: RevenueCatEvent };
    } catch {
      return null;
    }
  })();
  const event = body?.event;
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return jsonResponse({ message: "Invalid RevenueCat webhook payload" }, { status: 400 });
  }

  const eventId = typeof event.id === "string" ? event.id : "";
  const eventType = typeof event.type === "string" ? event.type.trim().toUpperCase() : "";
  if (!eventType) {
    return jsonResponse({ message: "Invalid RevenueCat webhook payload" }, { status: 400 });
  }
  const status = getTransactionStatus(event);
  if (!status) {
    return jsonResponse({ data: { accepted: true, ignored: true, eventId, eventType } });
  }
  const appId = typeof event.app_id === "string" ? event.app_id : "";
  const rawEnvironment = typeof event.environment === "string" ? event.environment.toUpperCase() : "";
  if (!appId || !allowedAppIds.has(appId) || !rawEnvironment || !allowedEnvironments.has(rawEnvironment)) {
    return jsonResponse({ message: "RevenueCat event is outside the configured app or environment boundary" }, { status: 403 });
  }
  const targetUserId = getTargetUserId(event);
  const provider = getStoreProvider(event.store);

  const productId = typeof event.product_id === "string" ? event.product_id : "";
  const transactionId = typeof event.transaction_id === "string" ? event.transaction_id : "";
  const originalTransactionId = typeof event.original_transaction_id === "string" ? event.original_transaction_id : "";
  const eventTimestampMs = event.event_timestamp_ms;
  if (!eventId.trim() || !targetUserId || !provider || !productId.trim() || !transactionId.trim()
    || !originalTransactionId.trim() || !toIsoDate(eventTimestampMs)) {
    return jsonResponse({ message: "RevenueCat billing event is missing required identity fields" }, { status: 400 });
  }

  const price = event.price_in_purchased_currency;
  if (price != null && (typeof price !== "number" || !Number.isFinite(price) || (price < 0 && status !== "refunded"))) {
    return jsonResponse({ message: "Invalid RevenueCat webhook payload" }, { status: 400 });
  }
  // Refund records store a positive magnitude; the status records the direction.
  const amountCents = typeof price === "number" ? Math.round(Math.abs(price) * 100) : null;
  if (amountCents !== null && (!Number.isSafeInteger(amountCents) || amountCents > MAX_TRANSACTION_AMOUNT_CENTS)) {
    return jsonResponse({ message: "Invalid RevenueCat webhook payload" }, { status: 400 });
  }
  const purchasedAt = toIsoDate(event.purchased_at_ms);
  const expiresAt = toIsoDate(event.expiration_at_ms);
  if (!purchasedAt || (event.expiration_at_ms !== null && !expiresAt)) {
    return jsonResponse({ message: "Invalid RevenueCat webhook payload" }, { status: 400 });
  }
  const environment = rawEnvironment === "SANDBOX" ? "sandbox" : "production";
  const autoRenews = eventType !== "NON_RENEWING_PURCHASE"
    && eventType !== "CANCELLATION"
    && eventType !== "SUBSCRIPTION_PAUSED"
    && eventType !== "EXPIRATION";
  const metadata = {
    revenuecat_event_id: eventId,
    revenuecat_event_type: eventType,
    revenuecat_app_id: event.app_id ?? null,
    country_code: event.country_code ?? null,
    entitlement_ids: Array.isArray(event.entitlement_ids) ? event.entitlement_ids : [],
    period_type: event.period_type ?? null,
    cancel_reason: event.cancel_reason ?? null,
    expiration_reason: event.expiration_reason ?? null,
    revenuecat_event_timestamp_ms: eventTimestampMs,
    revenuecat_price_in_purchased_currency: price ?? null,
    original_transaction_id: originalTransactionId,
  };

  const supabase = createServiceClient();
  const { data, error } = await supabase.rpc("service_record_revenuecat_transaction", {
    target_user_id: targetUserId,
    store_provider: provider,
    store_product_id: productId,
    store_transaction_id: transactionId,
    store_original_transaction_id: originalTransactionId,
    transaction_status: status,
    transaction_amount_cents: amountCents,
    transaction_currency: typeof event.currency === "string" ? event.currency : null,
    transaction_purchased_at: purchasedAt,
    transaction_expires_at: expiresAt,
    transaction_environment: environment,
    transaction_auto_renews: autoRenews,
    provider_event_id: eventId,
    provider_event_type: eventType,
    provider_event_timestamp_ms: eventTimestampMs,
    provider_metadata: metadata,
  });

  if (error) {
    console.error("RevenueCat billing event failed", { eventId, eventType, code: error.code, message: error.message });
    return jsonResponse({ message: "Could not record verified store event" }, { status: 500 });
  }

  return jsonResponse({ data: { accepted: true, eventId, eventType, result: data } });
});
