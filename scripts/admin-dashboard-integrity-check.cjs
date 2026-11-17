const fs = require("node:fs");
const path = require("node:path");

const forbiddenPaths = [
  "apps/web/app/admin/ai-studio",
  "apps/web/app/admin/autopilot",
  "apps/web/app/admin/characters",
  "apps/web/app/api/admin/ai-studio",
  "apps/web/app/api/admin/autopilot",
  "apps/web/components/architecture-section.tsx",
  "apps/web/components/data.ts",
  "apps/web/components/hero-section.tsx",
  "apps/web/components/product-showcase.tsx",
];

const guardedFiles = [
  "apps/web/app/admin/page.tsx",
  "apps/web/app/admin/AdminRoles.tsx",
  "apps/web/app/admin/LaunchCenter.tsx",
  "apps/web/app/admin/ReleaseSettings.tsx",
  "apps/web/app/admin/error.tsx",
  "apps/web/app/page.tsx",
  "apps/web/app/globals.css",
  "scripts/start-admin-dev.ps1",
  "scripts/start-admin-dev.cjs",
  "scripts/admin-live-check.cjs",
  "scripts/admin-authenticated-browser-scan.cjs",
  "scripts/admin-status-check.cjs",
  "scripts/admin-doctor.cjs",
  "scripts/stop-admin-dev.cjs",
  "scripts/admin-web-smoke-check.cjs",
  "scripts/admin-next-build-lock.cjs",
  "scripts/admin-pages-export.cjs",
  "apps/web/next.config.mjs",
  "scripts/production-readiness-status.cjs",
  "supabase/migrations/202608150002_real_tester_launch_operations.sql",
];

const forbiddenAdminPatterns = [
  { name: "AI Studio route/content", pattern: /\bAI Studio\b|ai-studio/ },
  { name: "AI autopilot content", pattern: /\bAI autopilot\b|\bAutopilot\b/ },
  { name: "console logging", pattern: /console\.(log|debug|warn|error)\s*\(/ },
  { name: "hardcoded mock data marker", pattern: /\bmock(Admin|User|Payment|Report|Profile|Service)|mockData\b/ },
  { name: "demo-like admin sample copy", pattern: /Loaded sample/i },
  { name: "unfinished production copy", pattern: /\bnot implemented\b|\bcoming soon\b|\bTODO\b|\bFIXME\b/i },
];

const requiredAdminSourceMarkers = [
  { name: "Supabase client import", marker: "getSupabaseClient" },
  { name: "Supabase env guard", marker: "hasSupabaseConfig" },
  { name: "isolated admin shell", marker: 'import Workspace from "./overview/Workspace"' },
  { name: "persistent launch center", marker: 'import LaunchCenter from "./LaunchCenter"' },
  { name: "launch center navigation", marker: '{ key: "launch-center", label: "Launch Center" }' },
  { name: "release settings component", marker: 'import ReleaseSettings from "./ReleaseSettings"' },
  { name: "release settings navigation", marker: '{ key: "release-settings", label: "Release Settings" }' },
  { name: "role management component", marker: 'import AdminRoles from "./AdminRoles"' },
  { name: "role management navigation", marker: '{ key: "roles", label: "Roles & Access" }' },
  { name: "admin login card", marker: "admin-login-card" },
  { name: "admin verified identity", marker: "adminSupabase.auth.getUser()" },
  { name: "admin password sign-in", marker: "adminSupabase.auth.signInWithPassword" },
  { name: "admin eligible profile guard", marker: "if (!isEligibleAdmin)" },
  { name: "KurdLove login title", marker: "KurdLove Command" },
  { name: "dashboard load timeout", marker: "withAdminLoadTimeout" },
  { name: "real geographic data adapter", marker: "geographyProfileDates" },
  { name: "admin action log query", marker: "admin_actions" },
  { name: "moderation reports query", marker: "reports" },
  { name: "report evidence media query", marker: "evidence_media_asset_ids" },
  { name: "report evidence media preview", marker: "ReportEvidenceMediaSection" },
  { name: "report target detail opener", marker: "getReportTargetOpenAction" },
  { name: "report target context loader", marker: "fetchReportTargetContext" },
  { name: "full readiness pending message requests", marker: "Pending message requests" },
  { name: "full readiness service contacts", marker: "Service contacts" },
  { name: "full readiness profile option groups", marker: "Active profile option groups" },
  { name: "full readiness app content blocks", marker: "Active app content blocks" },
  { name: "launch-ready human profile summary", marker: "humanProfiles.profiles" },
  { name: "secure human launch profile summary", marker: "admin_human_launch_profile_summary" },
  { name: "launch-ready profile photo count", marker: "launch_ready_profiles_with_approved_photo" },
  { name: "readiness section action routing", marker: "actionSection" },
  { name: "readiness section action labels", marker: "actionLabel" },
  { name: "readiness grouped launch categories", marker: "ProductionReadinessCategory" },
  { name: "readiness category summaries", marker: "categorySummaries" },
  { name: "guided launch blocker panel", marker: "admin-production-launch-guide" },
  { name: "guided launch steps", marker: "admin-production-launch-steps" },
  { name: "beta launch round panel", marker: "BetaLaunchRoundPanel" },
  { name: "real tester requirements RPC", marker: "admin_real_tester_launch_requirements" },
  { name: "real tester enrollment RPC", marker: "admin_enroll_real_beta_tester" },
  { name: "internal QA excluded from tester candidates", marker: "&& !candidate.is_internal_test_account" },
  { name: "public beta tester instructions", marker: "Complete tester instructions copied." },
  { name: "eleven-requirement operator board", marker: "11 real-tester requirements" },
  { name: "beta assigned baseline gate", marker: "isBetaAssignedBaselineDone" },
  { name: "users query", marker: "profiles" },
  { name: "server-side users search", marker: "searchAdminUsers" },
  { name: "server-side users status/type filter", marker: "Server-side Supabase profile search/filter." },
  { name: "schema-based status filters", marker: "getStatusFilterOptions" },
  { name: "active boolean status filter support", marker: "rowStatusText(section, row)" },
  { name: "schema-based user role filters", marker: '"service_provider", "event_organizer", "admin", "super_admin"' },
  { name: "paginated synthetic readiness search", marker: "synthetic_user_readiness_search" },
  { name: "payments query", marker: "payment_transactions" },
  { name: "service review query", marker: "service_providers" },
  { name: "clean dashboard component", marker: "AdminCleanDashboard" },
  { name: "isolated dashboard composition", marker: 'import Overview from "./overview/Overview"' },
  { name: "clean theme state", marker: "adminTheme" },
  { name: "live refresh loading state", marker: "admin-v2-live-loading" },
  { name: "section totals", marker: "sectionTotals" },
  { name: "dashboard stats", marker: "dashboardStats" },
  { name: "ops checks", marker: "opsChecks" },
  { name: "server-side user pagination", marker: "fetchAdminUsersPage" },
  { name: "fast storage preview URLs", marker: "getAdminStoragePreviewUrl" },
  { name: "profile stale-load guard", marker: "profileLoadVersionRef" },
  { name: "dashboard stale-load guard", marker: "dashboardLoadVersionRef" },
  { name: "user search stale-load guard", marker: "userSearchVersionRef" },
  { name: "dismissible admin status banner", marker: "AdminStatusBanner" },
  { name: "synthetic user pagination", marker: "loadMoreSyntheticUsers" },
  { name: "server-side synthetic search", marker: "loadSyntheticSearch" },
  { name: "synthetic search stale-load guard", marker: "syntheticSearchVersionRef" },
  { name: "synthetic mutation search refresh", marker: "refreshSyntheticServerSearchIfActive" },
  { name: "forced mutation dashboard refresh", marker: "loadDashboard({ force: true })" },
  { name: "admin detail state reset", marker: "clearAdminDetailState" },
  { name: "admin detail stale-load guard", marker: "prepareAdminDetailOpen" },
  { name: "admin detail close stale invalidation", marker: "function closeUserDetail()" },
  { name: "admin profile load error boundary", marker: "Could not load admin profile." },
  { name: "admin profile private read RPC", marker: '.rpc("admin_profiles", { target_user_id: user.id, row_limit: 1 })' },
  { name: "admin push health private read RPC", marker: '.rpc("admin_push_delivery_health_rows", { row_limit: 100 })' },
  { name: "admin signout local cleanup fallback", marker: "local admin state was cleared" },
  { name: "message attachment moderation context", marker: ".from(\"message_attachments\")" },
  { name: "message media asset moderation context", marker: "media_preview_url: messagePreviewUrl" },
  { name: "user detail message media fields", marker: "media_asset_id,media_uri,shared_entity_type" },
  { name: "service listing moderation target", marker: '| "service_listing"' },
  { name: "service listing custom moderation actions", marker: 'actions?: Array<{ label: string; status: ContentModerationStatus }>' },
  { name: "service listing activate action", marker: '{ label: "Activate", status: "active" }' },
  { name: "report/content moderation status split", marker: "type ReportModerationStatus = \"approved\" | \"rejected\" | \"hidden\";" },
];

const requiredCssMarkers = [
  "Admin layout authority",
  "Admin sidebar hard reset",
  "Admin content hard reset",
  ".admin-v2-shell.admin-theme-clean-light",
  ".admin-theme-clean-light .admin-v2-sidebar",
  ".admin-theme-clean-light .admin-v2-main",
  "Admin Dashboard V1 authority",
  "Admin Section Workspace V1 authority",
  "Admin Unified Shell V1 authority",
  ".admin-theme-clean-light .admin-v2-live-loading",
  ".admin-theme-clean-light .admin-launch-center",
  ".admin-theme-clean-light .admin-launch-release-rule",
  ".admin-theme-clean-light .admin-launch-timing-filter",
  ".admin-theme-clean-light .admin-launch-guide",
  ".admin-theme-clean-light .admin-launch-task-actions",
  ".admin-theme-clean-light .admin-launch-task",
  ".admin-theme-clean-light .admin-release-settings",
  ".admin-theme-clean-light .admin-role-management",
  ".admin-theme-clean-light .admin-release-form",
  ".admin-theme-clean-light .admin-release-checklist",
  ".admin-theme-clean-light .admin-clean-command-strip",
  ".admin-theme-clean-light .admin-clean-chart-grid",
  ".admin-theme-clean-light .admin-v2-drawer",
  ".admin-theme-clean-light .admin-v2-toolbar",
  ".admin-theme-clean-light .admin-v2-status-banner",
  ".admin-theme-clean-light .admin-v2-report-evidence-grid",
  ".admin-theme-clean-light .admin-production-readiness-action",
  ".admin-theme-clean-light .admin-production-readiness-groups",
  ".admin-theme-clean-light .admin-production-launch-guide",
  ".admin-theme-clean-light .admin-production-launch-steps",
  ".admin-theme-clean-light .admin-beta-launch-panel",
  ".admin-theme-clean-light .admin-beta-launch-steps",
  ".admin-theme-clean-light .admin-real-tester-requirements-grid",
  ".admin-theme-clean-light .admin-real-tester-enroll",
  "Admin final polish authority",
  "--admin-production-micro-polish",
  "Admin final surface polish authority",
  "--admin-final-surface-polish",
  "Admin final interaction polish authority",
  "--admin-final-interaction-polish",
  "--admin-login-micro-polish",
  "--admin-toolbar-stability-polish",
  "--admin-mobile-shell-polish",
  "Admin accessibility authority",
  "--admin-readability-polish",
  "--admin-theme-chip-polish",
  "--admin-2026-finish-polish",
  "--admin-compact-record-polish",
  "--admin-compact-dashboard-polish",
  "--admin-main-content-icons-polish",
  "--admin-record-icons-polish",
  "--admin-dense-table-icons-polish",
  "--admin-ultra-compact-icons-polish",
  "--admin-command-center-2030-polish",
  "--admin-guided-editor-collapse-polish",
  "prefers-reduced-motion",
  "scrollbar-gutter",
];

const failures = [];

for (const relativePath of forbiddenPaths) {
  const absolutePath = path.resolve(relativePath);
  if (fs.existsSync(absolutePath)) {
    failures.push(`${relativePath} must not exist in the KurdLove dating admin app.`);
  }
}

for (const relativePath of guardedFiles) {
  if (!fs.existsSync(relativePath)) {
    failures.push(`${relativePath} is missing.`);
  }
}

if (fs.existsSync("apps/web/app/admin/page.tsx")) {
  const adminSource = fs.readFileSync("apps/web/app/admin/page.tsx", "utf8");

  for (const { name, marker } of requiredAdminSourceMarkers) {
    if (!adminSource.includes(marker)) {
      failures.push(`apps/web/app/admin/page.tsx is missing required ${name} marker: ${marker}`);
    }
  }

  for (const { name, pattern } of forbiddenAdminPatterns) {
    if (pattern.test(adminSource)) {
      failures.push(`apps/web/app/admin/page.tsx contains forbidden ${name}.`);
    }
  }

  if (adminSource.includes("fallbackPoints") || adminSource.includes("fallbackTitle")) {
    failures.push("apps/web/app/admin/page.tsx must not substitute one dashboard distribution for another; empty live data should stay visibly empty.");
  }

  if (fs.existsSync("scripts/admin-authenticated-browser-scan.cjs")) {
    const browserScanSource = fs.readFileSync("scripts/admin-authenticated-browser-scan.cjs", "utf8");
    for (const marker of [
      "process.env.SUPABASE_TARGET_CONFIRM !== projectRef",
      "SUPABASE_TARGET_CONFIRM must exactly match the target project ref",
      "Disposable admin cleanup failed",
    ]) {
      if (!browserScanSource.includes(marker)) {
        failures.push(`Authenticated admin browser scan is missing target-write safety marker: ${marker}`);
      }
    }
    const menuBlock = adminSource.match(/const menuGroups: MenuGroup\[\] = \[([\s\S]*?)\n\];/);
    const scanBlock = browserScanSource.match(/const sectionLabels = \[([\s\S]*?)\n\];/);
    if (!menuBlock || !scanBlock) {
      failures.push("Admin navigation coverage could not be compared with the authenticated browser scan.");
    } else {
      const menuLabels = Array.from(menuBlock[1].matchAll(/\{\s*key:\s*"[^"]+",\s*label:\s*"([^"]+)"\s*\}/g), (match) => match[1]);
      const scanLabels = Array.from(scanBlock[1].matchAll(/['"]([^'"]+)['"]/g), (match) => match[1]);
      const missingFromScan = menuLabels.filter((label) => !scanLabels.includes(label));
      const staleScanLabels = scanLabels.filter((label) => !menuLabels.includes(label));
      if (new Set(menuLabels).size !== menuLabels.length) failures.push("Admin navigation contains duplicate section labels.");
      if (new Set(scanLabels).size !== scanLabels.length) failures.push("Authenticated admin browser scan contains duplicate section labels.");
      if (missingFromScan.length) failures.push(`Authenticated admin browser scan is missing navigation sections: ${missingFromScan.join(", ")}.`);
      if (staleScanLabels.length) failures.push(`Authenticated admin browser scan contains stale navigation sections: ${staleScanLabels.join(", ")}.`);
    }
  }
}

if (fs.existsSync("apps/web/app/admin/LaunchCenter.tsx")) {
  const launchCenterSource = fs.readFileSync("apps/web/app/admin/LaunchCenter.tsx", "utf8");
  for (const marker of [
    "admin_launch_tasks",
    "LaunchOwner",
    "LaunchStatus",
    "next_action",
    "due_date",
    "evidence",
    "Export saved history",
    "Saved on this device",
    "Verify languages and accessibility",
    "English LTR and Sorani RTL",
    "Admin can complete",
    "Provider required",
    "Historical guidance",
    "Saved admin history and notes",
    "<LaunchPlanOverview",
    "Completion evidence required",
    "Open App Store Connect",
    "Open Play Console",
  ]) {
    if (!launchCenterSource.includes(marker)) {
      failures.push(`apps/web/app/admin/LaunchCenter.tsx is missing launch operations marker: ${marker}`);
    }
  }
  for (const { name, pattern } of forbiddenAdminPatterns) {
    if (name === "unfinished production copy") continue;
    if (pattern.test(launchCenterSource)) {
      failures.push(`apps/web/app/admin/LaunchCenter.tsx contains forbidden ${name}.`);
    }
  }
}

const planOverviewPath = "apps/web/app/admin/LaunchPlanOverview.tsx";
if (fs.existsSync(planOverviewPath)) {
  const planOverviewSource = fs.readFileSync(planOverviewPath, "utf8");
  for (const marker of ["launch-status.generated.json", "Canonical plan status", "Export status", "Acceptance criteria", "Remaining work", "Recorded evidence", "snapshot.environment", "snapshot.candidate", "snapshot.nextTask", "snapshot.sourceSha256"]) {
    if (!planOverviewSource.includes(marker)) failures.push(`${planOverviewPath} is missing canonical plan marker: ${marker}`);
  }
} else {
  failures.push(`${planOverviewPath} is missing.`);
}

if (fs.existsSync("apps/web/app/admin/ReleaseSettings.tsx")) {
  const releaseSettingsSource = fs.readFileSync("apps/web/app/admin/ReleaseSettings.tsx", "utf8");
  for (const marker of [
    "release_settings",
    "admin_update_release_settings",
    "Only an active real super admin",
    "English (United States)",
    "Copy deployment summary",
    "Save audited settings",
    "Production is database-blocked",
    "payments_enabled",
    "push_delivery_enabled",
    "ios_build_status",
    "android_build_status",
    "Open Android build in Expo",
    "iOS build finished",
    "Android build finished",
  ]) {
    if (!releaseSettingsSource.includes(marker)) {
      failures.push(`apps/web/app/admin/ReleaseSettings.tsx is missing release control marker: ${marker}`);
    }
  }
  for (const { name, pattern } of forbiddenAdminPatterns) {
    if (name === "unfinished production copy") continue;
    if (pattern.test(releaseSettingsSource)) {
      failures.push(`apps/web/app/admin/ReleaseSettings.tsx contains forbidden ${name}.`);
    }
  }
}

if (fs.existsSync("apps/web/app/admin/ProviderIntegrations.tsx")) {
  const providerIntegrationSource = fs.readFileSync("apps/web/app/admin/ProviderIntegrations.tsx", "utf8");
  for (const marker of [
    "release_provider_settings",
    "admin_update_release_provider_settings",
    "Google sign-in",
    "Apple sign-in",
    "RevenueCat and stores",
    "Copy non-secret build values",
    "Never paste Apple private keys",
    "receipt_lifecycle_verified",
  ]) {
    if (!providerIntegrationSource.includes(marker)) {
      failures.push(`apps/web/app/admin/ProviderIntegrations.tsx is missing provider setup marker: ${marker}`);
    }
  }
} else {
  failures.push("apps/web/app/admin/ProviderIntegrations.tsx is missing.");
}

if (fs.existsSync("apps/web/app/admin/AdminMfaGate.tsx") || /AdminMfaGate|pendingMfaProfile|auth\.mfa\./u.test(fs.readFileSync("apps/web/app/admin/page.tsx", "utf8"))) {
  failures.push("Owner-disabled authenticator enrollment or challenge remains in admin login.");
}

if (fs.existsSync("apps/web/app/admin/AdminRoles.tsx")) {
  const roleSource = fs.readFileSync("apps/web/app/admin/AdminRoles.tsx", "utf8");
  for (const marker of [
    "admin_role_permissions",
    "admin_assign_profile_role",
    "Only a super admin can save role changes",
    "Every change needs a reason",
    "Save role assignment",
  ]) {
    if (!roleSource.includes(marker)) {
      failures.push(`Admin role management is missing required marker: ${marker}`);
    }
  }
}

if (fs.existsSync("supabase/migrations/202607310001_admin_launch_center.sql")) {
  const launchMigrationSource = fs.readFileSync("supabase/migrations/202607310001_admin_launch_center.sql", "utf8");
  for (const marker of ["admin_launch_tasks", "enable row level security", "public.is_admin()", "audit_admin_launch_task_change", "admin_actions"]) {
    if (!launchMigrationSource.includes(marker)) {
      failures.push(`admin launch migration is missing security marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202607310001_admin_launch_center.sql is missing.");
}

if (fs.existsSync("supabase/migrations/202608020022_admin_release_settings.sql")) {
  const releaseMigrationSource = fs.readFileSync("supabase/migrations/202608020022_admin_release_settings.sql", "utf8");
  for (const marker of ["release_settings", "enable row level security", "current_user_role()", "super_admin", "admin_update_release_settings", "admin_actions", "open critical launch task(s)"]) {
    if (!releaseMigrationSource.includes(marker)) {
      failures.push(`admin release settings migration is missing security marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202608020022_admin_release_settings.sql is missing.");
}

if (fs.existsSync("supabase/migrations/202608150001_admin_release_provider_settings.sql")) {
  const providerSettingsMigration = fs.readFileSync("supabase/migrations/202608150001_admin_release_provider_settings.sql", "utf8");
  for (const marker of [
    "release_provider_settings",
    "enable row level security",
    "Only an active real super admin",
    "admin_update_release_provider_settings",
    "release_provider_settings_updated",
    "Private keys, webhook secrets, and service-role credentials are forbidden",
  ]) {
    if (!providerSettingsMigration.includes(marker)) {
      failures.push(`provider settings migration is missing security marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202608150001_admin_release_provider_settings.sql is missing.");
}

if (fs.existsSync("supabase/migrations/202608100001_admin_role_assignment.sql")) {
  const roleMigrationSource = fs.readFileSync("supabase/migrations/202608100001_admin_role_assignment.sql", "utf8");
  for (const marker of [
    "admin_assign_profile_role",
    "Only an active real super admin can assign roles",
    "The final active super admin cannot be removed",
    "A super admin cannot remove their own super admin role",
    "profile_role_changed",
    "admin_role_permissions_super_admin_update",
  ]) {
    if (!roleMigrationSource.includes(marker)) {
      failures.push(`admin role assignment migration is missing security marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202608100001_admin_role_assignment.sql is missing.");
}

if (fs.existsSync("supabase/migrations/202608040002_release_build_status_gate.sql")) {
  const buildStatusMigrationSource = fs.readFileSync("supabase/migrations/202608040002_release_build_status_gate.sql", "utf8");
  for (const marker of ["ios_build_status", "android_build_status", "ios_build_status_finished", "android_build_status_finished", "admin_update_release_settings", "admin_actions"]) {
    if (!buildStatusMigrationSource.includes(marker)) {
      failures.push(`release build status migration is missing guard marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202608040002_release_build_status_gate.sql is missing.");
}

if (fs.existsSync("supabase/migrations/202608040004_launch_task_public_signup_sync.sql")) {
  const publicSignupTaskMigration = fs.readFileSync("supabase/migrations/202608040004_launch_task_public_signup_sync.sql", "utf8");
  for (const marker of ["phase between 1 and 10", "public-signup-cutover", "Keep beta invite enforcement active", "on conflict (slug) do update"]) {
    if (!publicSignupTaskMigration.includes(marker)) {
      failures.push(`public signup launch-task migration is missing marker: ${marker}`);
    }
  }
} else {
  failures.push("supabase/migrations/202608040004_launch_task_public_signup_sync.sql is missing.");
}

if (fs.existsSync("apps/web/app/admin/error.tsx")) {
  const adminErrorSource = fs.readFileSync("apps/web/app/admin/error.tsx", "utf8");
  for (const { name, pattern } of forbiddenAdminPatterns) {
    if (pattern.test(adminErrorSource)) {
      failures.push(`apps/web/app/admin/error.tsx contains forbidden ${name}.`);
    }
  }
  if (!adminErrorSource.includes("Admin reload needed")) {
    failures.push("apps/web/app/admin/error.tsx must keep the readable admin runtime fallback.");
  }
}

if (fs.existsSync("apps/web/app/globals.css")) {
  const cssSource = fs.readFileSync("apps/web/app/globals.css", "utf8");
  for (const marker of requiredCssMarkers) {
    if (!cssSource.includes(marker)) {
      failures.push(`apps/web/app/globals.css is missing admin style guard marker: ${marker}`);
    }
  }
}

if (fs.existsSync("apps/web/app/page.tsx")) {
  const rootSource = fs.readFileSync("apps/web/app/page.tsx", "utf8");
  if (!rootSource.includes('redirect("/admin")')) {
    failures.push('apps/web/app/page.tsx must redirect to "/admin" for the dating admin web app.');
  }
}

if (fs.existsSync("scripts/start-admin-dev.ps1")) {
  const adminStartSource = fs.readFileSync("scripts/start-admin-dev.ps1", "utf8");
  for (const marker of ["Enter-AdminBuildLock", "Exit-AdminBuildLock", "Remove-Item -LiteralPath $nextCache -Recurse -Force", "pnpm exec next build", "pnpm exec next start --hostname 127.0.0.1 --port 3000"]) {
    if (!adminStartSource.includes(marker)) {
      failures.push(`scripts/start-admin-dev.ps1 is missing stable admin start marker: ${marker}`);
    }
  }
  if (adminStartSource.includes("next dev")) {
    failures.push("scripts/start-admin-dev.ps1 must not use next dev; it triggers intermittent Next devtools manifest 500s for /admin.");
  }
}

if (fs.existsSync("scripts/start-admin-dev.cjs")) {
  const adminStartNodeSource = fs.readFileSync("scripts/start-admin-dev.cjs", "utf8");
  for (const marker of ["verifyAdmin", "getMissingAdminCssMarkers", "KurdLove dating admin is verified", "assertPortSafeToClean", "Refusing to stop port", "looksLikeKurdLoveDatingAdmin", "cleanupPort(port)", "ADMIN_LIVE_DIST_DIR", ".next-admin-live", "fs.rmSync(path.join(webRoot, liveDistDir)", "admin-login-card", "KurdLove Command", "Admin reload needed", "\"next\"", "\"start\""]) {
    if (!adminStartNodeSource.includes(marker)) {
      failures.push(`scripts/start-admin-dev.cjs is missing stable admin start marker: ${marker}`);
    }
  }
  if (adminStartNodeSource.includes("next dev")) {
    failures.push("scripts/start-admin-dev.cjs must not use next dev; it must serve the production build for stable admin previews.");
  }
}

if (fs.existsSync("scripts/admin-live-check.cjs")) {
  const adminLiveCheckSource = fs.readFileSync("scripts/admin-live-check.cjs", "utf8");
  for (const marker of ["Admin live check passed", "getMissingAdminCssMarkers", "looksLikeKurdLoveDatingAdmin", "does not look like KurdLove dating admin", "admin-login-card", "KurdLove Command", "Admin reload needed", "root did not redirect to /admin"]) {
    if (!adminLiveCheckSource.includes(marker)) {
      failures.push(`scripts/admin-live-check.cjs is missing live admin verification marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/admin-status-check.cjs")) {
  const adminStatusCheckSource = fs.readFileSync("scripts/admin-status-check.cjs", "utf8");
  for (const marker of ["admin:guard", "admin:live-check", "waitForAdminServer", "Start it with: pnpm admin:dev", "Admin status passed"]) {
    if (!adminStatusCheckSource.includes(marker)) {
      failures.push(`scripts/admin-status-check.cjs is missing admin status marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/admin-doctor.cjs")) {
  const adminDoctorSource = fs.readFileSync("scripts/admin-doctor.cjs", "utf8");
  for (const marker of ["KurdLove admin doctor", "admin:guard", "admin:live-check", "Port", "HTTP REACHABLE (listener owner unavailable)", "UNKNOWN (listener check unavailable)", "Dating admin markers", "pnpm admin:dev", "--strict", "Strict mode: BLOCKED", "live.ok && liveCheck?.ok === false"]) {
    if (!adminDoctorSource.includes(marker)) {
      failures.push(`scripts/admin-doctor.cjs is missing admin doctor marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/stop-admin-dev.cjs")) {
  const adminStopSource = fs.readFileSync("scripts/stop-admin-dev.cjs", "utf8");
  for (const marker of ["KurdLove Command", "looksLikeKurdLoveDatingAdmin", "No verified KurdLove dating admin server", "Refusing to stop port", "Admin server stopped", "Get-NetTCPConnection", "lsof -ti tcp"]) {
    if (!adminStopSource.includes(marker)) {
      failures.push(`scripts/stop-admin-dev.cjs is missing admin stop marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/admin-web-smoke-check.cjs")) {
  const adminSmokeSource = fs.readFileSync("scripts/admin-web-smoke-check.cjs", "utf8");
  for (const marker of ["@kurdlove/web", "\"next\"", "\"start\"", "cleanupPort(port)", ".next-admin-smoke", "fs.rmSync(path.join(webRoot, smokeDistDir)", "admin-login-card", "KurdLove Command", "Admin reload needed", "extractStylesheetHrefs", "getMissingAdminCssMarkers", "critical KurdLove admin CSS markers", "root route did not redirect to /admin"]) {
    if (!adminSmokeSource.includes(marker)) {
      failures.push(`scripts/admin-web-smoke-check.cjs is missing admin smoke marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/admin-next-build-lock.cjs")) {
  const adminBuildLockSource = fs.readFileSync("scripts/admin-next-build-lock.cjs", "utf8");
  for (const marker of [".admin-next-build.lock", "Timed out waiting for admin Next build lock.", "fs.rmSync(lockDir", "spawnSync(command, args"]) {
    if (!adminBuildLockSource.includes(marker)) {
      failures.push(`scripts/admin-next-build-lock.cjs is missing build lock marker: ${marker}`);
    }
  }
}

if (fs.existsSync("apps/web/next.config.mjs")) {
  const nextConfigSource = fs.readFileSync("apps/web/next.config.mjs", "utf8");
  for (const marker of ["ADMIN_STATIC_EXPORT", 'output: "export"', "trailingSlash: true"]) {
    if (!nextConfigSource.includes(marker)) {
      failures.push(`apps/web/next.config.mjs is missing static admin export marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/admin-pages-export.cjs")) {
  const exportSource = fs.readFileSync("scripts/admin-pages-export.cjs", "utf8");
  for (const marker of [".next-admin-pages", "Admin Pages export passed", "SUPABASE_SERVICE_ROLE_KEY", "PRIVATE KEY"]) {
    if (!exportSource.includes(marker)) {
      failures.push(`scripts/admin-pages-export.cjs is missing deployment safety marker: ${marker}`);
    }
  }
}

if (fs.existsSync("scripts/production-readiness-status.cjs")) {
  const productionStatusSource = fs.readFileSync("scripts/production-readiness-status.cjs", "utf8");
  if (!productionStatusSource.includes("admin release gate") || !productionStatusSource.includes("admin:release-check")) {
    failures.push("scripts/production-readiness-status.cjs must include the unified admin release production gate.");
  }
}

if (fs.existsSync("package.json")) {
  const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const checkScript = String(packageJson.scripts?.check ?? "");
  const guardScript = String(packageJson.scripts?.["admin:guard"] ?? "");
  const adminDoctorScript = String(packageJson.scripts?.["admin:doctor"] ?? "");
  const adminDoctorStrictScript = String(packageJson.scripts?.["admin:doctor:strict"] ?? "");
  const adminStatusScript = String(packageJson.scripts?.["admin:status"] ?? "");
  const adminDevScript = String(packageJson.scripts?.["admin:dev"] ?? "");
  const adminStopScript = String(packageJson.scripts?.["admin:stop"] ?? "");
  const adminLiveCheckScript = String(packageJson.scripts?.["admin:live-check"] ?? "");
  const adminSmokeScript = String(packageJson.scripts?.["admin:smoke"] ?? "");
  const adminReleaseCheckScript = String(packageJson.scripts?.["admin:release-check"] ?? "");
  const productionCheckScript = String(packageJson.scripts?.["production:check"] ?? "");
  const productionAppStatusScript = String(packageJson.scripts?.["production:app-status"] ?? "");
  const productionStatusScript = String(packageJson.scripts?.["production:status"] ?? "");
  const productionLegacyStatusScript = String(packageJson.scripts?.["production:legacy-status"] ?? "");
  if (!guardScript.includes("scripts/admin-dashboard-integrity-check.cjs")) {
    failures.push('package.json script "admin:guard" must run scripts/admin-dashboard-integrity-check.cjs.');
  }
  if (!adminDoctorScript.includes("scripts/admin-doctor.cjs")) {
    failures.push('package.json script "admin:doctor" must run scripts/admin-doctor.cjs.');
  }
  if (!adminDoctorStrictScript.includes("scripts/admin-doctor.cjs --strict")) {
    failures.push('package.json script "admin:doctor:strict" must run scripts/admin-doctor.cjs --strict.');
  }
  if (!adminStatusScript.includes("scripts/admin-status-check.cjs")) {
    failures.push('package.json script "admin:status" must run scripts/admin-status-check.cjs.');
  }
  if (!adminDevScript.includes("scripts/start-admin-dev.cjs")) {
    failures.push('package.json script "admin:dev" must run scripts/start-admin-dev.cjs.');
  }
  if (!adminStopScript.includes("scripts/stop-admin-dev.cjs")) {
    failures.push('package.json script "admin:stop" must run scripts/stop-admin-dev.cjs.');
  }
  if (!adminLiveCheckScript.includes("scripts/admin-live-check.cjs")) {
    failures.push('package.json script "admin:live-check" must run scripts/admin-live-check.cjs.');
  }
  if (!adminSmokeScript.includes("scripts/admin-web-smoke-check.cjs")) {
    failures.push('package.json script "admin:smoke" must run scripts/admin-web-smoke-check.cjs.');
  }
  for (const marker of ["pnpm admin:guard", "pnpm admin:doctor", "pnpm admin:smoke"]) {
    if (!adminReleaseCheckScript.includes(marker)) {
      failures.push(`package.json script "admin:release-check" must include ${marker}.`);
    }
  }
  if (!productionStatusScript.includes("pnpm production:app-status")) {
    failures.push('package.json script "production:status" must run the active Supabase-native app/admin launch status.');
  }
  if (!productionLegacyStatusScript.includes("scripts/production-readiness-status.cjs")) {
    failures.push('package.json script "production:legacy-status" must run scripts/production-readiness-status.cjs.');
  }
  if (!productionCheckScript.includes("pnpm production:app-status")) {
    failures.push('package.json script "production:check" must run the active Supabase-native app/admin launch gate.');
  }
  if (!productionAppStatusScript.includes("scripts/production-app-readiness-status.cjs")) {
    failures.push('package.json script "production:app-status" must run scripts/production-app-readiness-status.cjs.');
  }
  if (!checkScript.includes("pnpm admin:guard")) {
    failures.push('package.json script "check" must include pnpm admin:guard.');
  }
}

if (fs.existsSync("apps/web/package.json")) {
  const webPackageJson = JSON.parse(fs.readFileSync("apps/web/package.json", "utf8"));
  const webBuildScript = String(webPackageJson.scripts?.build ?? "");
  if (!webBuildScript.includes("scripts/admin-next-build-lock.cjs")) {
    failures.push('apps/web/package.json script "build" must use scripts/admin-next-build-lock.cjs so admin builds cannot race.');
  }
}

if (failures.length > 0) {
  console.error("Admin dashboard integrity check failed.");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Admin dashboard integrity check passed: KurdLove dating admin is isolated from other project routes.");
