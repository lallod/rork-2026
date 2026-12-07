const crypto = require("node:crypto");
const { Entry } = require("@napi-rs/keyring");
const { loadLocalTargetContext } = require("./lib/load-local-target-context.cjs");

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error("SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref");
if (process.env.SUPABASE_TARGET_CONFIRM !== projectRef) {
  throw new Error("SUPABASE_TARGET_CONFIRM must exactly match the target project ref before the payment lifecycle smoke can create disposable data");
}
const baseUrl = `https://${projectRef}.supabase.co`;
const serviceRoleKey = new Entry("kurdlove-supabase-service-role", projectRef).getPassword();
if (!serviceRoleKey) throw new Error("Supabase service-role credential was not found in Windows Credential Manager");

async function request(pathname, { expectedStatuses, ...init } = {}) {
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
  if (expectedStatuses?.includes(response.status)) return { response, body };
  if (!response.ok) throw new Error(`${pathname} failed (${response.status}): ${body?.message || body?.error || text || "unknown error"}${body?.details ? ` | ${body.details}` : ""}${body?.hint ? ` | ${body.hint}` : ""}`);
  return { response, body };
}

async function removeRows(table, column, value) {
  await request(`/rest/v1/${table}?${column}=eq.${encodeURIComponent(value)}`, {
    method: "DELETE",
    headers: { prefer: "return=minimal" },
    expectedStatuses: [200, 204],
  });
}

async function getRows(table, select, column, value) {
  const result = await request(`/rest/v1/${table}?select=${encodeURIComponent(select)}&${column}=eq.${encodeURIComponent(value)}`);
  return Array.isArray(result.body) ? result.body : [];
}

async function recordStoreEvent(input) {
  const result = await request("/rest/v1/rpc/service_record_revenuecat_transaction", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return result.body;
}

async function main() {
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const email = `payment-lifecycle-${nonce}@qa.invalid`;
  const productId = `com.kurdlove.qa.premium.${nonce}`;
  const transactionId = `qa-transaction-${nonce}`;
  const originalTransactionId = `qa-original-${nonce}`;
  const initialEventId = `qa-initial-${nonce}`;
  const expirationEventId = `qa-expiration-${nonce}`;
  const staleEventId = `qa-stale-renewal-${nonce}`;
  const baseTimestamp = Date.now();
  const purchasedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  let userId = null;

  const cleanup = async () => {
    for (const eventId of [initialEventId, expirationEventId, staleEventId]) {
      await removeRows("payment_events", "provider_event_id", eventId).catch(() => undefined);
    }
    await removeRows("payment_receipts", "product_id", productId).catch(() => undefined);
    await removeRows("subscription_entitlements", "product_id", productId).catch(() => undefined);
    await removeRows("payment_transactions", "product_id", productId).catch(() => undefined);
    await removeRows("store_products", "product_id", productId).catch(() => undefined);
    if (userId) {
      await removeRows("memberships", "user_id", userId).catch(() => undefined);
      await removeRows("profiles", "user_id", userId).catch(() => undefined);
      await request(`/auth/v1/admin/users/${userId}?should_soft_delete=false`, { method: "DELETE", expectedStatuses: [200, 204, 404] }).catch(() => undefined);
    }
  };

  try {
    const created = await request("/auth/v1/admin/users", {
      method: "POST",
      body: JSON.stringify({
        email,
        password: `Pay-${crypto.randomBytes(20).toString("base64url")}!9`,
        email_confirm: true,
        user_metadata: { purpose: "payment_lifecycle_smoke" },
      }),
    });
    userId = created.body?.id;
    if (!userId) throw new Error("Disposable payment user was not created");

    const profiles = await getRows("profiles", "user_id", "user_id", userId);
    if (profiles.length) {
      await request(`/rest/v1/profiles?user_id=eq.${userId}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ email, display_name: "Payment Lifecycle QA", status: "active", deleted_at: null, is_synthetic_user: false, profile_completed_at: new Date().toISOString(), completion_score: 100 }),
      });
    } else {
      await request("/rest/v1/profiles", {
        method: "POST",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ user_id: userId, email, display_name: "Payment Lifecycle QA", status: "active", is_synthetic_user: false, profile_completed_at: new Date().toISOString(), completion_score: 100 }),
      });
    }

    await request("/rest/v1/store_products", {
      method: "POST",
      headers: { prefer: "return=minimal" },
      body: JSON.stringify({ provider: "apple", product_id: productId, tier: "premium", billing_period: "monthly", active: true, metadata: { qa_nonce: nonce } }),
    });

    const baseEvent = {
      target_user_id: userId,
      store_provider: "apple",
      store_product_id: productId,
      store_transaction_id: transactionId,
      store_original_transaction_id: originalTransactionId,
      transaction_amount_cents: 9900,
      transaction_currency: "NOK",
      transaction_purchased_at: purchasedAt,
      transaction_expires_at: expiresAt,
      transaction_environment: "sandbox",
      transaction_auto_renews: true,
    };
    const initial = await recordStoreEvent({
      ...baseEvent,
      transaction_status: "succeeded",
      provider_event_id: initialEventId,
      provider_event_type: "INITIAL_PURCHASE",
      provider_event_timestamp_ms: baseTimestamp,
      provider_metadata: { revenuecat_event_timestamp_ms: baseTimestamp, original_transaction_id: originalTransactionId },
    });
    if (initial?.ignored !== false || initial?.duplicate !== false) throw new Error("Initial store purchase was not processed normally");

    const duplicate = await recordStoreEvent({
      ...baseEvent,
      transaction_status: "succeeded",
      provider_event_id: initialEventId,
      provider_event_type: "INITIAL_PURCHASE",
      provider_event_timestamp_ms: baseTimestamp,
      provider_metadata: { revenuecat_event_timestamp_ms: baseTimestamp, original_transaction_id: originalTransactionId },
    });
    if (duplicate?.duplicate !== true) throw new Error("Duplicate provider event was not identified");

    const expired = await recordStoreEvent({
      ...baseEvent,
      transaction_status: "expired",
      transaction_auto_renews: false,
      provider_event_id: expirationEventId,
      provider_event_type: "EXPIRATION",
      provider_event_timestamp_ms: baseTimestamp + 200,
      provider_metadata: { revenuecat_event_timestamp_ms: baseTimestamp + 200, original_transaction_id: originalTransactionId },
    });
    if (expired?.ignored !== false) throw new Error("Newer expiration event was not processed");

    const stale = await recordStoreEvent({
      ...baseEvent,
      store_transaction_id: `${transactionId}-stale`,
      transaction_status: "succeeded",
      provider_event_id: staleEventId,
      provider_event_type: "RENEWAL",
      provider_event_timestamp_ms: baseTimestamp + 100,
      provider_metadata: { revenuecat_event_timestamp_ms: baseTimestamp + 100, original_transaction_id: originalTransactionId },
    });
    if (stale?.ignored !== true || stale?.reason !== "stale_event") throw new Error("Older renewal event was allowed to overwrite expiration");

    const [memberships, entitlements, payments, receipts, staleEvents] = await Promise.all([
      getRows("memberships", "tier,status,current_period_end", "user_id", userId),
      getRows("subscription_entitlements", "status,product_id,metadata", "product_id", productId),
      getRows("payment_transactions", "id,status,product_id", "product_id", productId),
      getRows("payment_receipts", "id,status,product_id", "product_id", productId),
      getRows("payment_events", "provider_event_id,payload,processed_at", "provider_event_id", staleEventId),
    ]);
    if (memberships.length !== 1 || memberships[0].status !== "inactive") throw new Error("Expired membership did not remain inactive after stale renewal");
    if (entitlements.length !== 1 || entitlements[0].status !== "expired") throw new Error("Entitlement did not remain expired");
    if (payments.length !== 1 || payments[0].status !== "expired") throw new Error("Stale event created or reactivated a payment transaction");
    if (receipts.length !== 1 || receipts[0].status !== "issued") throw new Error("Initial payment receipt was not retained exactly once");
    if (staleEvents.length !== 1 || staleEvents[0].payload?.ignored_reason !== "stale_event") throw new Error("Ignored stale event was not retained for admin reconciliation");

    const deletedUserId = userId;
    await cleanup();
    userId = null;
    const residue = await Promise.all([
      getRows("store_products", "id", "product_id", productId),
      getRows("payment_transactions", "id", "product_id", productId),
      getRows("payment_receipts", "id", "product_id", productId),
      getRows("subscription_entitlements", "id", "product_id", productId),
      getRows("profiles", "user_id", "user_id", deletedUserId),
      getRows("payment_events", "id", "provider_event_id", initialEventId),
      getRows("payment_events", "id", "provider_event_id", expirationEventId),
      getRows("payment_events", "id", "provider_event_id", staleEventId),
    ]);
    if (residue.some((rows) => rows.length > 0)) throw new Error("Disposable payment lifecycle rows remain after cleanup");
    const deletedAuthUser = await request(`/auth/v1/admin/users/${deletedUserId}`, { method: "GET", expectedStatuses: [404] });
    if (deletedAuthUser.response.status !== 404) throw new Error("Disposable payment Auth user remains after cleanup");

    console.log(JSON.stringify({
      ok: true,
      projectRef,
      checks: {
        initialPurchase: true,
        duplicateIdempotency: true,
        newerExpiration: true,
        staleRenewalRejected: true,
        receiptIssuedOnce: true,
        adminReconciliationEvidence: true,
      },
      cleanup: { authUserDeleted: true, paymentRowsDeleted: true, storeProductDeleted: true },
    }));
  } finally {
    await cleanup();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
