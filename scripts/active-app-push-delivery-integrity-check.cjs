const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const failures = [];

function requireMarkers(relativePath, markers) {
  const source = read(relativePath);
  for (const marker of markers) {
    if (!source.includes(marker)) failures.push(`${relativePath} is missing ${marker}`);
  }
}

const appConfig = JSON.parse(read("rork-2026-main/expo/app.json"));
const plugins = appConfig.expo?.plugins ?? [];
if (!plugins.some((plugin) => plugin === "expo-notifications" || plugin?.[0] === "expo-notifications")) {
  failures.push("Active Expo app must configure the expo-notifications plugin.");
}
if (!appConfig.expo?.extra?.eas?.projectId) failures.push("Active Expo app must have an explicit EAS projectId for stable Expo push tokens.");

requireMarkers("rork-2026-main/expo/lib/notifications/pushNotifications.ts", [
  "setNotificationChannelAsync",
  "getPermissionsAsync",
  "getExpoPushTokenAsync({ projectId })",
  "getInstallationId",
  "registerLivePushDevice",
  "removeLivePushDevice",
]);
requireMarkers("rork-2026-main/expo/lib/notifications/navigation.ts", [
  "UUID_PATTERN",
  "openNotificationDestination",
  'router.navigate("/notifications")',
]);
requireMarkers("rork-2026-main/expo/lib/notifications/pushRuntime.ts", [
  "addNotificationResponseReceivedListener",
  "getLastNotificationResponseAsync",
  "clearLastNotificationResponseAsync",
  "markLiveNotificationRead",
]);
requireMarkers("supabase/functions/send-push-notification/index.ts", [
  'Deno.env.get("PUSH_DELIVERY_ENABLED")',
  'status: "awaiting_receipt"',
  'status: "dead_letter"',
  "service_claim_push_receipts",
  "DeviceNotRegistered",
  "AbortController",
  "PROVIDER_TIMEOUT_MS",
  "publicNotificationContent",
  "You have a new message in KurdLove.",
]);
requireMarkers("supabase/migrations/202608020018_push_delivery_hardening.sql", [
  "register_push_device",
  "push_devices_installation_id_key",
  "claim_expires_at",
  "receipt_checked_at",
  "receipt_attempt_count",
  "service_claim_push_receipts",
  "admin_push_delivery_health",
  "push_delivery_enabled",
]);
requireMarkers("supabase/migrations/202608020020_push_device_rpc_boundary.sql", [
  'drop policy if exists "push_devices_manage_own"',
  'create policy "push_devices_select_own"',
  "revoke insert, update, delete",
]);
requireMarkers("supabase/migrations/202608020021_admin_push_health_boundary.sql", [
  "admin_push_delivery_health_rows",
  "if not public.is_admin()",
  "security definer",
  "revoke select on public.admin_push_delivery_health from authenticated",
]);
requireMarkers("apps/web/app/admin/page.tsx", [
  '"push-health"',
  "admin_push_delivery_health_rows",
  "pending_receipt_count",
  "Delivery activation remains outside this screen.",
]);

const eas = JSON.parse(read("rork-2026-main/expo/eas.json"));
for (const profile of ["preview", "production"]) {
  const env = eas.build?.[profile]?.env ?? {};
  if (String(env.EXPO_PUBLIC_PUSH_DELIVERY_ENABLED ?? "false").toLowerCase() === "true") {
    failures.push(`EAS ${profile} must not publicly enable push delivery.`);
  }
}

if (failures.length) {
  console.error("Active app push delivery integrity check failed:");
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

console.log("Active app push delivery integrity check passed: native registration, safe routing, fail-closed delivery, receipt processing, dead-letter handling, and admin visibility are present.");
for (const script of ["notification-boundary-behavior-check.cjs", "notification-read-state-check.cjs", "push-registration-account-check.cjs", "push-installation-storage-check.cjs", "push-environment-scope-check.cjs", "push-recipient-runtime-check.cjs", "push-logout-reconciliation-check.cjs", "push-metadata-recovery-check.cjs"]) {
  execFileSync(process.execPath, [path.join(__dirname, script)], { stdio: "inherit" });
}
