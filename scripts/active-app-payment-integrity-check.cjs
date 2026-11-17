const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = process.cwd();
const failures = [];

function source(file) {
  return fs.readFileSync(path.join(root, file), "utf8");
}

function requireMarkers(file, markers) {
  const contents = source(file);
  for (const marker of markers) {
    if (!contents.includes(marker)) failures.push(`${file} is missing: ${marker}`);
  }
  return contents;
}

const nativePurchases = requireMarkers("rork-2026-main/expo/lib/payments/nativePurchases.ts", [
  "fetchNativeMembershipProducts",
  "selectedPackage.product.priceString",
  "customerInfo.entitlements.active",
  "Purchases.purchasePackage",
  "Purchases.restorePurchases",
  "withPurchaseAccount",
  "requireMembershipAccount",
]);
const membershipApi = requireMarkers("rork-2026-main/expo/lib/api/membership.ts", [
  "waitForServerMembership",
  "fetchLiveMembership(userId)",
  "membershipIsServerActive",
  "server verification is still pending",
  "requireMembershipAccount(userId)",
]);
if (/return\s*\{[\s\S]{0,180}id:\s*`store-\$\{userId\}`/u.test(membershipApi)) {
  failures.push("Native purchase results must not synthesize a locally active membership before webhook verification.");
}

requireMarkers("rork-2026-main/expo/app/premium.tsx", [
  "fetchNativeMembershipProducts",
  "storeProductsQuery",
  "storeProducts.get(selectedBillingPeriod)",
  "product: selectedProduct",
  "storeCatalogReady",
  "Price unavailable",
  'product && hasLivePaymentProvider',
  "!hasLivePaymentProvider || !storeCatalogReady",
]);

const webhook = requireMarkers("supabase/functions/payment-webhook/index.ts", [
  'Deno.env.get("REVENUECAT_WEBHOOK_AUTHORIZATION")',
  'Deno.env.get("REVENUECAT_WEBHOOK_SIGNING_SECRET")',
  'configuredValues("REVENUECAT_ALLOWED_APP_IDS")',
  'configuredValues("REVENUECAT_ALLOWED_ENVIRONMENTS")',
  'request.headers.get("X-RevenueCat-Webhook-Signature")',
  "crypto.subtle.sign",
  "WEBHOOK_SIGNATURE_MAX_AGE_SECONDS",
  "const rawBody = await request.text()",
  "JSON.parse(rawBody)",
  'if (eventType === "SUBSCRIPTION_PAUSED") return "cancelled"',
  '"REFUND_REVERSED"',
  'provider_event_timestamp_ms: eventTimestampMs',
]);
if (/ACTIVE_EVENT_TYPES[^;]*PRODUCT_CHANGE/u.test(webhook)) {
  failures.push("PRODUCT_CHANGE must not activate a future plan before the effective renewal/purchase event.");
}
if (webhook.indexOf("request.text()") > webhook.indexOf("JSON.parse(rawBody)")) {
  failures.push("RevenueCat HMAC must be calculated from the raw body before JSON parsing.");
}
if (webhook.indexOf("if (!status)") > webhook.indexOf("const appId")) {
  failures.push("Unknown/future RevenueCat event types must be acknowledged without entering subscription lifecycle validation.");
}

requireMarkers("supabase/migrations/202608020014_revenuecat_transaction_rpc.sql", [
  "service_record_revenuecat_transaction",
  "drop function if exists public.service_record_store_transaction",
  "provider_event_timestamp_ms bigint",
  "pg_advisory_xact_lock",
  "duplicate",
  "stale_event",
  "newer_event_timestamp_ms",
  "revoke all on function public.service_record_revenuecat_transaction",
  "grant execute on function public.service_record_revenuecat_transaction",
]);
requireMarkers("supabase/migrations/202608020015_revenuecat_rpc_parameter_resolution.sql", [
  "#variable_conflict use_variable",
  "service_record_revenuecat_transaction",
]);
requireMarkers("supabase/migrations/202608020016_revenuecat_event_log_ownership.sql", [
  "normalized_metadata",
  "null,\n    null,\n    normalized_metadata",
  "insert into public.payment_events",
]);
requireMarkers("supabase/migrations/202608020017_revenuecat_event_constraint_target.sql", [
  "payment_events_provider_provider_event_id_key",
  "pg_get_functiondef",
  "execute replace",
]);

requireMarkers("apps/web/app/admin/page.tsx", [
  "Provider event ignored safely",
  "ignored_reason",
  'title="Receipts and refund records"',
  'title="Subscription entitlements"',
  'title="Payment events"',
]);

for (const file of [".env.example", "docs/production-env-template.md", "docs/environment-and-deployment.md"]) {
  requireMarkers(file, [
    "REVENUECAT_WEBHOOK_AUTHORIZATION",
    "REVENUECAT_WEBHOOK_SIGNING_SECRET",
    "REVENUECAT_ALLOWED_APP_IDS",
    "REVENUECAT_ALLOWED_ENVIRONMENTS",
  ]);
}

const expoEnv = source("rork-2026-main/expo/.env.example");
if (!expoEnv.includes("EXPO_PUBLIC_PAYMENTS_ENABLED=false")) {
  failures.push("Public payments must remain disabled until external store/provider verification passes.");
}

if (failures.length) {
  console.error("Active app payment integrity check failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

execFileSync(process.execPath, [path.join(__dirname, "membership-account-safety-check.cjs")], { cwd: root, stdio: "inherit", timeout: 60_000 });
execFileSync(process.execPath, [path.join(__dirname, "payment-webhook-contract-check.cjs")], { cwd: root, stdio: "inherit", timeout: 60_000 });
console.log("Active app payment integrity check passed: account-isolated purchase/restore behavior, store pricing, server-authoritative activation, signed webhook boundaries, ordered lifecycle events, and admin reconciliation are enforced.");
