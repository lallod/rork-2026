const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const failures = [];

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    failures.push(`Missing required file: ${relativePath}`);
    return "";
  }

  return fs.readFileSync(absolutePath, "utf8");
}

function requireText(source, pattern, label) {
  if (!pattern.test(source)) {
    failures.push(`${label} must mention ${pattern}`);
  }
}

function requireLiteral(source, value, label) {
  if (!source.includes(value)) {
    failures.push(`${label} must include ${value}`);
  }
}

const storeBoundary = read("docs/app-store-google-play-boundary.md");
const nativeBoundary = read("docs/native-ios-android-readiness.md");
const environmentDocs = read("docs/environment-and-deployment.md");
const settingsScreen = read("rork-2026-main/expo/app/settings-detail.tsx");
const publicDocuments = read("rork-2026-main/expo/lib/legal/publicDocuments.ts");
const safetyScreen = read("rork-2026-main/expo/app/safety.tsx");
const reportScreen = read("rork-2026-main/expo/app/report.tsx");
const profileScreen = read("rork-2026-main/expo/app/user-profile.tsx");
const routeSmoke = read("rork-2026-main/expo/scripts/web-route-smoke.cjs");
const interactionSmoke = read("rork-2026-main/expo/scripts/web-interaction-smoke.cjs");
const deleteAccountFunction = read("supabase/functions/delete-account-soft/index.ts");
const accountDeletionMigration = read("supabase/migrations/202607270004_account_deletion_queue.sql");
const accountDeletionWorker = read("supabase/functions/process-account-deletions/index.ts");
const accountDeletionProcessorMigration = read("supabase/migrations/202607300004_account_deletion_processor.sql");
const envExample = read(".env.example");
const publicSiteConfig = read("apps/web/lib/public-site.ts");
const publicChrome = read("apps/web/components/public/PublicSiteChrome.tsx");
const publicLegalHub = read("apps/web/app/(public)/legal/page.tsx");
const publicPrivacy = read("apps/web/app/(public)/privacy/page.tsx");
const publicTerms = read("apps/web/app/(public)/terms/page.tsx");
const publicGuidelines = read("apps/web/app/(public)/community-guidelines/page.tsx");
const publicSupport = read("apps/web/app/(public)/support/page.tsx");
const publicDeletion = read("apps/web/app/(public)/account-deletion/page.tsx");
const launchCenter = read("apps/web/app/admin/LaunchCenter.tsx");

for (const [label, source] of [
  ["Store boundary doc", storeBoundary],
  ["Native boundary doc", nativeBoundary],
  ["Environment deployment doc", environmentDocs],
]) {
  requireText(source, /App Store/i, label);
  requireText(source, /Google Play/i, label);
}

for (const [label, source] of [
  ["Store boundary doc", storeBoundary],
  ["Active mobile settings screen", settingsScreen],
  ["Active mobile safety center", safetyScreen],
]) {
  requireText(source, /privacy/i, label);
}

for (const [label, source] of [
  ["Store boundary doc", storeBoundary],
  ["Active mobile settings screen", settingsScreen],
]) {
  requireText(source, /terms|platform expectations|account/i, label);
}

for (const [label, source] of [
  ["Store boundary doc", storeBoundary],
  ["Active mobile safety center", safetyScreen],
  ["Active mobile report screen", reportScreen],
]) {
  requireText(source, /safety|report|block|moderation/i, label);
}

for (const topic of [
  /account deletion|delete account/i,
  /data safety/i,
  /photos|photo upload/i,
  /location/i,
  /push notification|notifications/i,
  /user generated content|UGC|community content/i,
]) {
  requireText(storeBoundary, topic, "Store boundary doc");
}

for (const route of [
  "/settings-detail?section=privacy",
  "/settings-detail?section=terms",
  "/settings-detail?section=delete-account",
  "/safety",
  "/report",
]) {
  requireLiteral(routeSmoke, route, "Active mobile route smoke");
}

for (const screenText of [
  /Privacy Policy|visibility/i,
  /Safety Center|privacy|moderation/i,
  /Terms of Service|Delete Account/i,
]) {
  requireText(`${interactionSmoke}\n${settingsScreen}\n${safetyScreen}`, screenText, "Active mobile release surface");
}

requireText(settingsScreen, /Delete Account/i, "Active mobile account deletion screen");
requireText(settingsScreen, /deactivat|hidden immediately|retention|retained/i, "Active mobile account deletion explanation");
requireText(deleteAccountFunction, /service_begin_account_deletion/i, "Account deletion function");
requireText(deleteAccountFunction, /signOut\(authToken,\s*["']global["']\)/i, "Account deletion function");
requireText(accountDeletionMigration, /profile_visibility\s*=\s*'none'/i, "Account deletion service boundary");
requireText(accountDeletionMigration, /account_deletion_requests/i, "Account deletion service boundary");
requireText(accountDeletionWorker, /ACCOUNT_DELETION_WORKER_SECRET/i, "Scheduled account deletion worker");
requireText(accountDeletionWorker, /deleteUser\(deletion\.target_user_id,\s*false\)/i, "Scheduled account deletion worker");
requireText(accountDeletionProcessorMigration, /for update skip locked/i, "Scheduled account deletion queue claim");
requireText(accountDeletionProcessorMigration, /legal_hold_reason is null/i, "Scheduled account deletion legal hold boundary");
requireText(profileScreen, /block|blocked/i, "Active mobile profile safety actions");
requireText(reportScreen, /createLiveReport/i, "Active mobile live report action");

for (const [route, source] of [
  ["/legal", publicLegalHub],
  ["/privacy", publicPrivacy],
  ["/terms", publicTerms],
  ["/community-guidelines", publicGuidelines],
  ["/support", publicSupport],
  ["/account-deletion", publicDeletion],
]) {
  requireText(source, /export const metadata/i, `Public route ${route}`);
}

for (const route of ["/privacy", "/terms", "/community-guidelines", "/support", "/account-deletion"]) {
  requireLiteral(publicLegalHub, route, "Public legal hub");
  requireLiteral(publicChrome, route, "Public legal navigation");
}

for (const key of [
  "NEXT_PUBLIC_KURDLOVE_PUBLIC_ORIGIN",
  "NEXT_PUBLIC_KURDLOVE_SUPPORT_EMAIL",
  "NEXT_PUBLIC_KURDLOVE_LEGAL_ENTITY",
  "NEXT_PUBLIC_KURDLOVE_LEGAL_COUNTRY",
  "EXPO_PUBLIC_PUBLIC_SITE_URL",
]) {
  requireLiteral(envExample, key, "Environment template");
}

requireText(publicSiteConfig, /https:/i, "Public legal configuration");
requireText(publicPrivacy, /Kurdish identity/i, "Public privacy policy sensitive-data disclosure");
requireText(publicPrivacy, /explicit consent/i, "Public privacy policy consent disclosure");
requireText(publicPrivacy, /location|coordinates/i, "Public privacy policy location disclosure");
requireText(publicPrivacy, /messages|user content/i, "Public privacy policy user-content disclosure");
requireText(publicPrivacy, /payment|transaction/i, "Public privacy policy payment disclosure");
requireText(publicPrivacy, /push tokens|device push/i, "Public privacy policy push disclosure");
requireText(publicPrivacy, /does not sell/i, "Public privacy policy sale boundary");
requireText(publicTerms, /18 years old/i, "Public terms adult eligibility");
requireText(publicTerms, /Apple App Store|Google Play/i, "Public terms store-payment boundary");
requireText(publicTerms, /User content/i, "Public terms UGC boundary");
requireText(publicGuidelines, /report/i, "Public community reporting guidance");
requireText(publicGuidelines, /block/i, "Public community blocking guidance");
requireText(publicGuidelines, /dating|messages|stories|events|services/i, "Public community feature coverage");
requireText(publicSupport, /emergency services/i, "Public support emergency boundary");
requireText(publicSupport, /privacy|data request/i, "Public support data-rights path");
requireText(publicDeletion, /30 days/i, "Public account-deletion timing");
requireText(publicDeletion, /profile is hidden/i, "Public account-deletion immediate closure");
requireText(publicDeletion, /sessions are revoked/i, "Public account-deletion session revocation");
requireText(publicDeletion, /push devices are disabled/i, "Public account-deletion push removal");
requireText(publicDeletion, /legal hold/i, "Public account-deletion legal-hold boundary");
requireText(publicDocuments, /EXPO_PUBLIC_PUBLIC_SITE_URL/i, "Active mobile public policy origin");
requireText(settingsScreen, /openPublicDocument\(publicPolicyDocument\)/, "Active mobile public policy link");
requireText(settingsScreen, /getSettingsPublicDocument\(sectionKey\)/, "Known settings public document mapping");
requireText(settingsScreen, /getPublicDocumentUrl\(publicPolicyDocument\)/, "Validated settings public document address");
requireText(launchCenter, /Open public legal hub/i, "Admin public-policy launch action");

if (failures.length > 0) {
  console.error("Store release readiness check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Store release readiness check passed: public legal routes, mobile/admin links, privacy, safety, deletion, and store submission boundaries are documented and source-covered.");
