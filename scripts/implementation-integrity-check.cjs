const fs = require("node:fs");
const path = require("node:path");

const roots = ["apps/mobile", "rork-2026-main/expo", "apps/api/src"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", "dist", "node_modules", "scripts"]);
const ignoredFiles = new Set([
  path.normalize("apps/api/src/smoke.ts"),
  path.normalize("apps/api/src/production-smoke.ts"),
  path.normalize("apps/api/src/seed.ts"),
  path.normalize("rork-2026-main/expo/lib/i18n/soraniLegacy.generated.ts"),
]);
const unfinishedPatterns = [
  { name: "TODO", pattern: /\bTODO\b/gi },
  { name: "FIXME", pattern: /\bFIXME\b/gi },
  { name: "not implemented", pattern: /\bnot implemented\b/gi },
  { name: "coming soon", pattern: /\bcoming soon\b/gi },
  { name: "throw TODO", pattern: /throw new Error\s*\(\s*["'](?:TODO|Not implemented)/gi },
];

function walk(directory, files = []) {
  if (!fs.existsSync(directory)) {
    return files;
  }

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else if (extensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function lineNumberForIndex(source, index) {
  return source.slice(0, index).split(/\r?\n/).length;
}

const failures = [];
const forbiddenRuntimeFiles = [
  {
    file: path.join("rork-2026-main", "expo", "lib", "api", "admin.ts"),
    message: "Rork mobile must not keep a separate /api/admin client; production admin lives in the Supabase web dashboard.",
  },
  {
    file: path.join("rork-2026-main", "expo", "components", "AdminLockedView.tsx"),
    message: "Rork mobile must use AdminWebOnlyView as the single admin boundary component.",
  },
  {
    file: path.join("rork-2026-main", "expo", "lib", "profiles", "localAdminProfileState.ts"),
    message: "Rork mobile must not keep local profile admin overrides after admin moved to the Supabase web dashboard.",
  },
  {
    file: path.join("rork-2026-main", "expo", "lib", "events", "localEventAdminState.ts"),
    message: "Rork mobile local event status must use visibility naming, not admin-state naming.",
  },
  {
    file: path.join("rork-2026-main", "expo", "lib", "services", "localServiceAdminState.ts"),
    message: "Rork mobile local service state must use review naming, not admin-state naming.",
  },
  {
    file: path.join("rork-2026-main", "expo", "lib", "services", "publicServiceAdminState.ts"),
    message: "Rork mobile public service helpers must use review naming, not admin-state naming.",
  },
];

function requireSourceIncludes(file, expected, message) {
  const source = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  if (!source.includes(expected)) {
    failures.push({
      file,
      line: 1,
      name: "required implementation guard",
      value: message,
    });
  }
}

function requireSourceMatches(file, pattern, message) {
  const source = fs.readFileSync(file, "utf8");
  if (!pattern.test(source)) {
    failures.push({
      file,
      line: 1,
      name: "required implementation guard",
      value: message,
    });
  }
}

function requireFunctionIncludes(file, functionName, expected, message) {
  const source = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const functionStart = source.indexOf(`export async function ${functionName}`);
  if (functionStart === -1) {
    failures.push({
      file,
      line: 1,
      name: "required implementation guard",
      value: `${functionName} is missing. ${message}`,
    });
    return;
  }

  const nextFunctionStart = source.indexOf("\nexport async function ", functionStart + 1);
  const section = source.slice(functionStart, nextFunctionStart === -1 ? source.length : nextFunctionStart);
  if (!section.includes(expected)) {
    failures.push({
      file,
      line: lineNumberForIndex(source, functionStart),
      name: "required implementation guard",
      value: `${functionName}: ${message}`,
    });
  }
}

function requireSourceNotMatches(file, pattern, message) {
  const source = fs.readFileSync(file, "utf8");
  const match = source.match(pattern);
  if (match) {
    failures.push({
      file,
      line: lineNumberForIndex(source, match.index ?? 0),
      name: "forbidden implementation",
      value: message,
    });
  }
}

for (const root of roots) {
  for (const file of walk(root)) {
    if (ignoredFiles.has(path.normalize(file))) {
      continue;
    }

    const source = fs.readFileSync(file, "utf8");
    const normalizedFile = path.normalize(file);
    const isActiveRorkRuntimeFile = normalizedFile.startsWith(path.normalize("rork-2026-main/expo/app"))
      || normalizedFile.startsWith(path.normalize("rork-2026-main/expo/components"))
      || normalizedFile.startsWith(path.normalize("rork-2026-main/expo/constants"))
      || normalizedFile.startsWith(path.normalize("rork-2026-main/expo/contexts"))
      || normalizedFile.startsWith(path.normalize("rork-2026-main/expo/lib"))
      || normalizedFile.startsWith(path.normalize("rork-2026-main/expo/types"));
    if (isActiveRorkRuntimeFile && source.includes("@/mocks/")) {
      failures.push({
        file,
        line: lineNumberForIndex(source, source.indexOf("@/mocks/")),
        name: "forbidden mock import",
        value: "Active production app code must import shared domain types from @/types/domain, not @/mocks/*.",
      });
    }
    const mockSourceMatch = isActiveRorkRuntimeFile
      ? source.match(/source\??:\s*["'][^"']*mock|[|]\s*["']mock["']|={2,3}\s*["']mock["']/)
      : null;
    if (mockSourceMatch) {
      failures.push({
        file,
        line: lineNumberForIndex(source, mockSourceMatch.index ?? 0),
        name: "forbidden mock source",
        value: "Active production app code must use live/local data source labels only.",
      });
    }
    for (const { name, pattern } of unfinishedPatterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(source))) {
        failures.push({
          file,
          line: lineNumberForIndex(source, match.index),
          name,
          value: match[0],
        });
      }
    }
  }
}

for (const { file, message } of forbiddenRuntimeFiles) {
  if (fs.existsSync(file)) {
    failures.push({
      file,
      line: 1,
      name: "forbidden runtime file",
      value: message,
    });
  }
}

requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "index.tsx"),
  /\bshowDemoStories\b|\bmockStories\b/,
  "Feed stories must not expose demo/mock story sources in production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "_layout.tsx"),
  "tabBar={({ state }) => (",
  "Rork tab layout must use AppBottomNav as the single tab bar.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "_layout.tsx"),
  /\bAnimatedTabIcon\b|\btabBarIcon\b|\btabBarBackground\b|\btabBarActiveTintColor\b|\btabBarInactiveTintColor\b|\btabBarLabelStyle\b/,
  "Rork tab layout must not keep unused native tab-bar icon/style config when AppBottomNav replaces the tab bar.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "story-viewer.tsx"),
  /\bmockStories\b/,
  "Story viewer must not append mockStories in production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
  "mobile operator routes stay web-only",
  "Rork interaction smoke must verify that mobile admin/operator routes stay web-only.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
  "Admin is on web only",
  "Rork interaction smoke must assert the web-only admin boundary copy.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
  /admin-dashboard-preview-unlock|admin-dashboard-quick-services|admin-services-filter-|admin-event-hide-|admin-mod-resolve-|admin-user-role-|admin-users-reset-demo-overrides/,
  "Rork interaction smoke must not test removed mobile admin action controls.",
);
for (const filePath of [
  path.join("rork-2026-main", "expo", "scripts", "web-route-smoke.cjs"),
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
]) {
  requireSourceNotMatches(
    filePath,
    /\bsuper_admin\b|dataSourceMode:\s*["']demo["']|accessMode\s*={2,3}\s*["']demo["']|X-KurdLove-Preview-Role/,
    "Rork smoke scripts must not seed removed preview roles, demo data-source mode, or preview-role headers.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-smoke.cjs"),
  'EXPO_PUBLIC_ALLOW_DEMO_ACCESS: process.env.RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS ?? "false"',
  "Rork web smoke must default to production-style demo access disabled.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-route-smoke.cjs"),
  'const routeSmokeAccessMode = process.env.RORK_ROUTE_SMOKE_ACCESS ?? "signed-out";',
  "Rork route smoke must default to a signed-out production boundary check.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-route-smoke.cjs"),
  'const defaultRoutes = routeSmokeAccessMode === "signed-out" ? signedOutRoutes : routes;',
  "Rork route smoke must keep the default signed-out route set focused on public and admin-boundary routes.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
  'const interactionSmokeAccessMode = process.env.RORK_INTERACTION_SMOKE_ACCESS ?? "signed-out";',
  "Rork interaction smoke must default to signed-out production boundary checks.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "scripts", "web-interaction-smoke.cjs"),
  "Signed-out production smoke only checks auth and web-only operator boundaries.",
  "Rork interaction smoke must skip private app actions by default unless a real test mode is explicitly selected.",
);
requireSourceNotMatches(
  path.join(".env.example"),
  /RORK_(?:ROUTE|INTERACTION)_SMOKE_ACCESS=["']demo["']|RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS=true|RORK_WEB_SMOKE_REQUIRE_AUTH=false|RORK_INTERACTION_SMOKE_SKIP_MOBILE_ADMIN/,
  "Root env example must keep Rork smoke defaults production-oriented and must not document removed mobile-admin skip/demo flags.",
);
for (const marker of [
  'RORK_ROUTE_SMOKE_MOCK_API_BASE_URL="http://127.0.0.1:8195"',
  'RORK_ROUTE_SMOKE_MOCK_API_MODE="empty"',
  'RORK_INTERACTION_SMOKE_MOCK_API_BASE_URL="http://127.0.0.1:8295"',
]) {
  requireSourceIncludes(
    path.join(".env.example"),
    marker,
    "Root env example must match the Rork smoke script defaults.",
  );
}
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "docs", "backend-contracts.md"),
  /\/api\/admin|keeps showing demo data|demo data instead of crashing/i,
  "Rork backend contract docs must describe the Supabase-native production/admin boundary, not legacy API-admin or demo fallback behavior.",
);
for (const filePath of [
  path.join("PLAN.md"),
  path.join("docs", "db-production-readiness-status.md"),
  path.join("docs", "environment-and-deployment.md"),
  path.join("docs", "production-env-template.md"),
]) {
  requireSourceNotMatches(
    filePath,
    /Without a hosted API URL|hosted HTTPS API origins|EXPO_PUBLIC_RORK_API_BASE_URL=["']?https:\/\/your-api|Rork.*hosted API|Rork.*API origin/i,
    "Production docs must describe the active Rork launch path as Supabase-native, not Prisma/API-host dependent.",
  );
}
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "constants", "access-control.ts"),
  /ADMIN_PREVIEW_UNLOCK|EXPO_PUBLIC_ENABLE_ADMIN_PREVIEW_UNLOCK/,
  "Mobile admin preview unlock has been removed; runtime access-control must not expose the old flag.",
);
for (const marker of [
  '"EXPO_PUBLIC_AUTH_PROVIDER": "supabase"',
  '"EXPO_PUBLIC_SUPABASE_URL": "https://eauapgyhgzzasibwfxpp.supabase.co"',
  '"EXPO_PUBLIC_REQUIRE_AUTH": "true"',
]) {
  requireSourceIncludes(
    path.join("rork-2026-main", "expo", "eas.json"),
    marker,
    "Rork EAS preview/production profiles must stay Supabase-native.",
  );
}
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "eas.json"),
  /EXPO_PUBLIC_RORK_API_BASE_URL|EXPO_PUBLIC_API_URL|EXPO_PUBLIC_ALLOW_DEMO_ACCESS|EXPO_PUBLIC_ENABLE_DEMO_TOOLS/,
  "Rork EAS preview/production profiles must not use API-base or demo tooling env.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "client.ts"),
  /X-KurdLove-Preview-Role|\bsetApiAccessRole\b|\binMemoryAccessRole\b|\bpreviewRole\b/,
  "Mobile API client must not send preview admin-role headers; roles must come from real auth/user data.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  /\bsetApiAccessRole\b|X-KurdLove-Preview-Role/,
  "Mobile access context must not install preview admin roles in the API client.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  /ROLE_DEFINITIONS|availableRoles|cycleAdminRole|isSuperAdmin|CAN_PERSIST_PREVIEW_ACCESS|ACCESS_STATE_STORAGE_KEY/,
  "Mobile access context must not keep removed preview role-switching/persistence state.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  /\bsetDataSourceMode\b/,
  "Mobile access context must not expose a data-source mode switch in production-only live mode.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  /\bsetDataSourceMode\b/,
  "Auth must activate real live sessions directly without a data-source mode switch.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "auth.ts"),
  "const isLaunchReadyProfile = Boolean(profile?.profile_completed_at)",
  "Supabase auth routing must only treat launch-ready active profiles as onboarding-complete.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "auth.ts"),
  "&& completionScore >= 70",
  "Supabase auth routing must use the same 70% launch-ready completion threshold as public app surfaces.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "supabase", "auth.ts"),
  /\|\|\s*completionScore\s*>=\s*50/,
  "Supabase auth routing must not bypass onboarding with the old 50% completion shortcut.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "constants", "access-control.ts"),
  /\beditor\b|\bsuper_admin\b|ROLE_DEFINITIONS|ROLE_LABELS|DATA_SOURCE_LABELS/,
  "Mobile access constants must only expose production app roles needed by the mobile runtime.",
);
requireSourceIncludes(
  path.join("package.json"),
  "\"app:check\":",
  "Root scripts must expose a focused active app/admin check for the Supabase-native launch path.",
);
for (const marker of [
  "node scripts/button-integrity-check.cjs --active-app",
  "node scripts/route-integrity-check.cjs --active-app",
  "node scripts/config-integrity-check.cjs --active-app",
  "node scripts/env-example-integrity-check.cjs --active-app",
  "node scripts/secrets-integrity-check.cjs --active-app",
  "node scripts/network-integrity-check.cjs --active-app",
  "node scripts/runtime-integrity-check.cjs --active-app",
]) {
  requireSourceIncludes(
    path.join("package.json"),
    marker,
    "Focused active app/admin check must use active-app variants for shared frontend integrity checks.",
  );
}
requireSourceIncludes(
  path.join("scripts", "production-app-readiness-status.cjs"),
  'args: ["app:check"]',
  "Supabase-native app/admin launch status must use the focused app check, not the full monorepo check.",
);
requireSourceNotMatches(
  path.join("scripts", "production-app-readiness-status.cjs"),
  /args:\s*\["check"\]/,
  "Supabase-native app/admin launch status must not depend on the full monorepo check.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "queryKeys.ts"),
  /\badmin:\s*\{|\["admin",\s*"moderation"/,
  "Mobile query keys must not expose an admin namespace for user moderation/reporting queues.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "queryKeys.ts"),
  /\blocalAdminState\b|local-admin-state/,
  "Mobile query keys must name local visibility/review state without admin-state terminology.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "queryKeys.ts"),
  "localVisibilityState: [\"events\", \"local-visibility-state\"] as const,",
  "Event query keys must expose local visibility state for local/offline mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "queryKeys.ts"),
  "localReviewState: [\"service-providers\", \"local-review-state\"] as const,",
  "Service query keys must expose local review state for local/offline mode.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  /\bqueryKeys\.admin\b/,
  "Mobile report submission must use the moderation query namespace, not a removed admin namespace.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  /\bqueryKeys\.admin\b/,
  "Mobile verification/account deletion requests must use the moderation query namespace, not a removed admin namespace.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "profiles", "publicProfileVisibility.ts"),
  /\bLocalAdminProfileState\b|\bapplyLocalAdminProfileStateToProfiles\b/,
  "Public profile visibility must not depend on removed local profile admin overrides.",
);
for (const filePath of [
  path.join("rork-2026-main", "expo", "types", "domain.ts"),
  path.join("rork-2026-main", "expo", "lib", "messages", "localRequests.ts"),
  path.join("rork-2026-main", "expo", "app", "message-requests.tsx"),
]) {
  requireSourceNotMatches(
    filePath,
    /\bMockMessageRequest\b/,
    "Active message request code must use the production MessageRequest type name.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "story-viewer.tsx"),
  "enabled: !isLiveMode && !isProfilePhotoStory && Boolean(storyId),",
  "Story viewer must not fetch local story detail while dataSourceMode is live.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchLiveStories",
  '.from("story_views").select("story_id").eq("viewer_id", currentUserId).in("story_id", storyIds)',
  "Live stories must read story_views so seen/hasNew reflects real viewer state.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchLiveStory",
  '.from("story_views").select("story_id").eq("story_id", story.id).eq("viewer_id", currentUserId).maybeSingle()',
  "Live story detail must read story_views so the viewer does not reset seen state.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "markLiveStoryViewed",
  '.from("story_views").upsert({',
  "Story viewer must persist real story view activity in Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "story-viewer.tsx"),
  "void markLiveStoryViewed(storyToMark, liveCurrentUserId)",
  "Story viewer must mark live stories as viewed when a real user opens them.",
);
requireSourceMatches(
  path.join("rork-2026-main", "expo", "app", "search.tsx"),
  /const\s+fallbackPostSource\s*=\s*usingLiveData\s*\?\s*\[\]/,
  "Search must not merge mock/local posts into live search results.",
);
requireSourceMatches(
  path.join("rork-2026-main", "expo", "app", "search.tsx"),
  /const\s+eventsSource\s*=\s*usingLiveData\s*\?\s*\(liveEventsQuery\.data\s*\?\?\s*\[\]\)/,
  "Search must use live events only while dataSourceMode is live.",
);
requireSourceMatches(
  path.join("rork-2026-main", "expo", "app", "search.tsx"),
  /const\s+questionsSource\s*=\s*usingLiveData\s*\?\s*\(liveQuestionsQuery\.data\s*\?\?\s*\[\]\)\.filter\(canShowQuestion\)/,
  "Search must use live questions only while dataSourceMode is live.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "social-list.tsx"),
  "queryFn: () => fetchLiveMatches(liveCurrentUserId)",
  "Social matches list must load real Supabase matches while dataSourceMode is live.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "social-list.tsx"),
  "? (liveMatchesQuery.data ?? []).map(matchSummaryToSocialProfile)",
  "Social matches list must not use local compatibility profiles while dataSourceMode is live.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "social-list.tsx"),
  "mode === \"matches\" ? liveMatchesQuery.isLoading : socialProfilesQuery.isLoading",
  "Social matches list must use match-specific live loading state.",
);
for (const [filePath, marker, message] of [
  [
    path.join("rork-2026-main", "expo", "app", "post-detail.tsx"),
    "const hasLivePostBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "Post detail must allow Supabase-native live lookup without a Prisma API URL.",
  ],
  [
    path.join("rork-2026-main", "expo", "app", "question-detail.tsx"),
    "const hasLiveQuestionBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "Question detail must allow Supabase-native live lookup without a Prisma API URL.",
  ],
  [
    path.join("rork-2026-main", "expo", "app", "event-detail.tsx"),
    "const hasLiveEventBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "Event detail must allow Supabase-native live lookup without a Prisma API URL.",
  ],
  [
    path.join("rork-2026-main", "expo", "app", "user-profile.tsx"),
    "const hasLiveProfileBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "User profile detail must allow Supabase-native live lookup without a Prisma API URL.",
  ],
  [
    path.join("rork-2026-main", "expo", "app", "report.tsx"),
    "const hasLiveLookupBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "Report target lookup must allow Supabase-native live validation without a Prisma API URL.",
  ],
  [
    path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
    "const hasLiveBackend = hasApiBaseUrl || isSupabaseAuthEnabled();",
    "Chat shared-context lookup must allow Supabase-native live lookup without a Prisma API URL.",
  ],
]) {
  requireSourceIncludes(filePath, marker, message);
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "if (getApiBaseUrl() || isSupabaseAuthEnabled())",
  "Settings hidden-post summaries must allow Supabase-native live lookup without a Prisma API URL.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "const discoveryLocation = discoveryLocationToColumns(next.city);",
  "Rork live settings must persist the discovery city into Supabase user_settings.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  '...(changed("city") ? discoveryLocation : {}),',
  "Rork live settings must write the discovery city column when saving preferences.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "const nextNotifications = {",
  "Rork live settings must merge notification preference updates instead of replacing the full map.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "...(current.notifications ?? {}),",
  "Rork live settings must preserve existing notification preferences when one toggle changes.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  'const nextShowOnlineStatus = hasOwnKey(updates, "showOnlineStatus")',
  "Rork live settings must let explicit online-status saves update the Supabase show_online_status column.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  'hasOwnKey(notificationUpdates, "Online status")',
  "Rork live settings must let notification-map online-status saves update the Supabase show_online_status column.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "show_online_status: nextShowOnlineStatus",
  "Rork live settings must persist the resolved online-status value to Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "show_read_receipts: nextShowReadReceipts",
  "Rork live settings must persist the resolved read-receipts value to Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "languageExtras?: LiveLanguagePreferenceExtras;",
  "Rork live settings must model language extras as real user preferences.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "privacy_preferences: nextPrivacyPreferences",
  "Rork live settings must persist language extras into Supabase privacy_preferences.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "savePreference({ languageExtras: nextExtras }, onRollback, preferenceKey);",
  "Rork language extras must be saved through the production settings preference path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "APP_LANGUAGES.map((option) => {",
  "Rork app language settings must render every language from the shared language registry.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "i18n", "index.ts"),
  '{ code: "ckb", label: "Kurdish (Sorani)"',
  "Rork language registry must expose Kurdish Sorani as a complete RTL interface language.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  "app_language: next.language",
  "Rork live settings must persist the selected canonical app-language value.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "settings", "localPreferences.ts"),
  'if (typeof updates.language === "string") next.language = normalizeAppLanguage(updates.language);',
  "Rork local preferences must normalize explicitly submitted interface languages without rewriting untouched language IDs.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "settings", "localPreferences.ts"),
  "language: normalizeAppLanguage(preference.language),",
  "Rork local preference reads must resolve interface languages through the shared registry.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  /LANGUAGE_EXTRAS_STORAGE_KEY|saveLanguagePreferenceExtras|fetchLanguagePreferenceExtras/,
  "Rork language extras must not use a separate AsyncStorage-only preference store.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  "fetchLiveStory",
  "Report target lookup must validate live story targets instead of treating live stories as missing.",
);
requireSourceMatches(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  /if \(!isSupabaseAuthEnabled\(\)\) \{\s+let authToken: string \| null = null;/,
  "Rork live report submission must not require a legacy API auth token when Supabase auth is enabled.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  'targetType === "story" && liveStoryQuery.data?.id',
  "Live story reports must count a validated Supabase story as an existing report target.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  'import { createLiveReport } from "@/lib/api/reports";',
  "Rork live support requests must use the production moderation/report path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  'if (isLiveMode) {\n        supportAttempted.current = true;\n        await createLiveReport({',
  "Rork live support requests must not be saved only to local AsyncStorage.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  'reason: `Support request: ${supportTopic}`',
  "Rork live support requests must include the selected support topic in the moderation row.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "index.tsx"),
  "const isVisibleLiveChatProfile = useCallback",
  "Live inbox rows must not require a local profile copy after Supabase has returned launch-ready chat data.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "index.tsx"),
  "return isVisibleLiveChatProfile(conversation.userId);",
  "Live conversations must be filtered by hidden/blocked state, not by local profile cache presence.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "message-requests.tsx"),
  "if (isLiveMode) {",
  "Live message requests must have a live-mode visibility branch.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "message-requests.tsx"),
  "return !isProfileHiddenOrBlocked(requesterId, hiddenProfileIds, blockedProfileIds);",
  "Live message requests must not require a local requester profile copy.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "components", "AppBottomNav.tsx"),
  "if (isLiveMode) return !isProfileHiddenOrBlocked(requesterId, hiddenProfileIds, blockedProfileIds);",
  "Bottom nav live request badge must not require a local requester profile copy.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "if (isProfileHiddenOrBlocked(userId, hiddenProfileIds, blockedProfileIds))",
  "Live chat profile visibility must honor hidden/blocked preferences before trusting Supabase live rows.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "if (isLiveMode) {\n      return true;\n    }",
  "Live chat profile visibility must not require a local profile cache entry after Supabase returns a launch-ready profile.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "notifications", "visibility.ts"),
  "if (isLiveMode) {",
  "Live notification visibility must not require local profile cache after Supabase has returned launch-ready notifications.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "search.tsx"),
  "const canShowLiveProfileId = useCallback",
  "Live search results must filter hidden/blocked profiles without requiring local profile cache.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "index.tsx"),
  "if (dataSourceMode === \"live\") {",
  "Live stories row must not require local profile cache after Supabase returns launch-ready stories.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "components", "CommentsSheet.tsx"),
  "if (usingLiveComments) {",
  "Live comments must not require local profile cache after Supabase returns launch-ready comments.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "notifications", "navigation.ts"),
  "const profileId = entityType === \"profile\" ? entityId : actorId;",
  "Notifications must route profile/entity alerts to the actor/entity profile, not only the recipient userId.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  "const unreadCount = visibleNotifications.filter((n) => !n.read).length;",
  "Notifications badge must be derived from actual unread visible notifications.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  "title: \"No unread notifications\",",
  "Unread notification filter must show an explicit empty state.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  "title: \"No service notifications yet\",",
  "Services notification filter must show an explicit empty state.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "notifications", "navigation.ts"),
  "if (entityType === \"service\" && entityId)",
  "Service notifications must route to the relevant service/provider screen.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "lib", "expo-push.ts"),
  "signal: controller.signal,",
  "Expo push delivery must use a request timeout so notification fan-out cannot hang the API mutation.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "listingStatus: \"pending_payment\" as const,",
  "New service listings must stay payment-pending until a real listing payment provider is connected.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "status: \"pending_payment\",\n            startsAt: null,\n            expiresAt: null",
  "Service listing rows must stay inactive and unstarted until listing payment succeeds.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "providerRef: `preview-service-listing-${serviceListing.id}`,\n            purpose: \"service_listing\",\n            amountMinor: 0,\n            currency: \"NOK\",\n            status: \"pending\"",
  "Preview service-listing payment transactions must remain pending and must not imply paid activation.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "if (!isPreviewMembershipCheckoutAllowed())",
  "Membership checkout and restore must stay disabled until a real payment provider is connected.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "Membership checkout is not configured. Connect a payment provider before activating paid plans.",
  "Membership checkout must return a clear disabled-payment response when preview checkout is off.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "Membership restore is not configured. Connect a payment provider before restoring paid plans.",
  "Membership restore must return a clear disabled-payment response when preview checkout is off.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "purpose: \"membership_restore\",\n          amountMinor: 0,\n          currency: \"NOK\",\n          status: \"succeeded\"",
  "Membership restore payment transactions must use supported payment status values.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "production-preflight.ts"),
  'label: "ALLOW_PREVIEW_MEMBERSHIP_CHECKOUT"',
  "Production preflight must check the preview membership checkout flag.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "production-preflight.ts"),
  'env.allowPreviewMembershipCheckout ? "blocked" : "ok"',
  "Production preflight must block release when preview membership checkout is enabled.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-service-profile.tsx"),
  "listingStatus: \"pending_payment\",",
  "Local service listing previews must show payment-pending status until listing billing is connected.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  "function PickerField({ label, value, onChangeText, placeholder, mode, dateValue, testID, disabled = false }",
  "Rork create-event must use controlled date/time picker fields instead of free-text date and time inputs.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  "type: mode,",
  "Rork create-event web date/time fields must render native input types.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  "if (new Date(startsAt).getTime() <= Date.now())",
  "Rork create-event must block past event dates before publishing.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "if (!isFutureEventDate(startsAt))",
  "API event creation must reject past event dates.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "seed.ts"),
  "function getSeedEventStartsAt(index: number)",
  "API seed must generate future event dates instead of hardcoding aging demo dates.",
);
for (const datedMockFile of [
  path.join("apps", "api", "src", "lib", "mock-data.ts"),
  path.join("apps", "api", "src", "routes", "api.ts"),
  path.join("apps", "api", "src", "smoke.ts"),
  path.join("apps", "mobile", "constants", "mock-data.ts"),
  path.join("apps", "mobile", "services", "mock-api.ts"),
]) {
  requireSourceNotMatches(
    datedMockFile,
    /2026-(?:0[1-6])-\d{2}T|(?:Jun 21|Jun 5|Jun 15|Jul 5|Jul 12), 2026|29\.3\.2026/,
    "Demo/mock data timestamps must stay relative so the app does not show aging stale content.",
  );
}
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "publishedPastEvents",
  "Database readiness must detect published events whose startsAt date is already in the past.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "datingActions: 1,",
  "Database readiness must require seeded coverage for dating actions before the database is considered complete.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "seed.ts"),
  "await prisma.profileConnection.upsert",
  "API seed must include social graph rows so profile follow/connect flows are covered in database readiness.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "seed.ts"),
  "await prisma.story.upsert",
  "API seed must include story rows so stories can be rebuilt from a fresh database seed.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Past event date did not return 400",
  "API smoke must verify that past event dates are rejected.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "function isDevelopmentOnlyRequest(req: Request)",
  "API must keep an explicit development-only route classifier.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  'req.path === "/demo/reset"',
  "API demo reset route must stay classified as development-only.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  'process.env.NODE_ENV === "production" && isDevelopmentOnlyRequest(req)',
  "API must return 404 for development-only routes in production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "production-smoke.ts"),
  'request("/api/demo/reset", { method: "POST", body: JSON.stringify({}) })',
  "Production smoke must verify that demo reset is unavailable in production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "production-smoke.ts"),
  "Development-only routes should return 404 in production",
  "Production smoke must fail if any development-only route is exposed.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "store", "auth-store.ts"),
  "if (storedToken !== user.token) {",
  "Mobile auth bootstrap must expire sessions when persisted user.token and stored API token differ.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "services", "api.ts"),
  "notifyAuthSessionExpired();",
  "Mobile API client must notify auth state immediately when the backend rejects a stored token.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "lib", "demo-access.ts"),
  'export const ALLOW_LOCAL_DATA_FALLBACK =',
  "Mobile runtime must expose a single guard for local/mock data fallback.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "lib", "demo-access.ts"),
  'process.env.EXPO_PUBLIC_REQUIRE_AUTH !== "true"',
  "Mobile local/mock data fallback must be disabled when production auth is required.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "services", "mock-api.ts"),
  "ALLOW_LOCAL_DATA_FALLBACK && !(hasConfiguredApi() && Boolean(await getAuthToken()))",
  "Mobile mock-api fallback must respect EXPO_PUBLIC_REQUIRE_AUTH so production cannot silently show local data.",
);
for (const functionName of [
  "fetchFeedPostDetail",
  "fetchFeedPostComments",
  "fetchQuestionAnswers",
  "fetchQuestionDetail",
  "fetchServiceDetail",
  "fetchEventDetail",
  "fetchPersonDetail",
]) {
  requireFunctionIncludes(
    path.join("apps", "mobile", "services", "mock-api.ts"),
    functionName,
    "const allowLocalReadFallback = await shouldUseLocalReadFallback();",
    "detail/read functions must compute the local-read fallback gate before returning seeded or local data.",
  );
  requireFunctionIncludes(
    path.join("apps", "mobile", "services", "mock-api.ts"),
    functionName,
    'throw new Error("Missing authenticated API session");',
    "detail/read functions must throw without an authenticated API session when local fallback is disabled.",
  );
}
requireSourceIncludes(
  path.join("apps", "mobile", "store", "auth-store.ts"),
  "subscribeToAuthSessionExpired(handleExpiredAuthenticatedSession);",
  "Mobile auth store must subscribe to expired-session events so 401 responses clear the signed-in UI.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "client.ts"),
  "notifyAuthSessionExpired();",
  "Rork API client must notify app access state immediately when the backend rejects a stored token.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  "const unsubscribe = subscribeToAuthSessionExpired(() => {",
  "Rork access context must subscribe to expired-session events so 401 responses leave live mode immediately.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  "activateLiveSession: (role?: string | null, requiresLegalConsent?: boolean) => void;",
  "Rork access context must expose explicit live-session activation with legal-consent state after successful auth.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "contexts", "AppAccessContext.tsx"),
  "const activateLiveSession = useCallback((nextRole?: string | null, nextRequiresLegalConsent = false) => {",
  "Rork access context must activate live sessions only through validated auth responses and preserve consent state.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  "activateLiveSession(session.user.role, session.user.requiresLegalConsent === true);",
  "Rork auth screen must activate live sessions only after a validated auth session and consent state are returned.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  "acceptLegalPolicies: hasAcceptedLegal",
  "Rork registration must pass explicit core-policy consent.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  "acceptSensitiveData: hasAcceptedSensitiveData",
  "Rork registration must pass explicit sensitive-data consent separately.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "_layout.tsx"),
  "router.replace(\"/legal-consent\" as never);",
  "Rork must gate authenticated users whose legal consent is outdated.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202608020001_versioned_legal_consents.sql"),
  "create table if not exists public.user_legal_consents",
  "Supabase must persist versioned legal consent evidence.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202608020001_versioned_legal_consents.sql"),
  "and public.has_current_legal_consents(profile.user_id)",
  "Public dating profiles must require every current legal consent.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  /missing-google-client-id|GOOGLE_FALLBACK_CLIENT_ID/,
  "Rork auth screen must not initialize Google auth with a fake client ID.",
);
requireSourceMatches(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  /const GOOGLE_CLIENT_ID = Platform\.select\(\{\s*web: GOOGLE_WEB_CLIENT_ID,\s*ios: GOOGLE_IOS_CLIENT_ID,\s*android: GOOGLE_ANDROID_CLIENT_ID,\s*\}\) \|\| undefined;/,
  "Rork auth must use only the current platform's Google client ID, or leave it unset.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "auth.tsx"),
  "function ConfiguredGoogleSignInButton",
  "Rork auth screen must isolate the Google auth hook so it is mounted only when Google env is configured.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "supabase", "client.ts"),
  /missing-anon-key|createClient\(supabaseUrl\s*\?\?|EXPO_PUBLIC_AUTH_PROVIDER\s*!==\s*["']api["']/,
  "Rork Supabase client must not use fake env fallbacks or enable Supabase through a loose non-api provider check.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "client.ts"),
  'authProvider === "supabase"',
  "Rork Supabase auth must only enable when EXPO_PUBLIC_AUTH_PROVIDER is explicitly supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "client.ts"),
  "createMissingSupabaseClient",
  "Rork Supabase client must fail clearly when Supabase env is missing instead of using fake runtime credentials.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  'last_active_at, zodiac_sign, personality_type, is_synthetic_user, deleted_at";',
  "Rork dating profile list must select synthetic-user state before exposing profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  '.eq("is_synthetic_user", false)',
  "Rork dating profile list must reject synthetic profiles in the app layer.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'completion_score, is_synthetic_user").in("user_id", authorIds).eq("status", "active")',
  "Rork feed, stories, and comments must only map launch-ready real profile authors.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'completion_score, is_synthetic_user").eq("user_id", post.author_id)',
  "Rork feed detail must reject posts whose author is not a launch-ready real profile.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'completion_score, is_synthetic_user").eq("user_id", story.author_id)',
  "Rork story detail must reject stories whose author is not a launch-ready real profile.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'display_name,bio,profile_completed_at,completion_score,is_synthetic_user',
  "Rork saved profile items must only resolve launch-ready real profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "questions.ts"),
  'completion_score,is_synthetic_user").in("user_id", authorIds).eq("status", "active")',
  "Rork Q&A must only map launch-ready real authors.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "questions.ts"),
  '.from("question_categories")',
  "Rork Q&A category choices must read live admin-managed question categories in Supabase production mode.",
);
for (const questionCategoryScreen of [
  path.join("rork-2026-main", "expo", "app", "questions.tsx"),
  path.join("rork-2026-main", "expo", "app", "create-question.tsx"),
]) {
  requireSourceIncludes(
    questionCategoryScreen,
    "queryKeys.questions.categories",
    "Rork Q&A screens must use the shared live question-category query key instead of drifting from admin master data.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "events.ts"),
  '.gte("completion_score", 70).eq("is_synthetic_user", false)',
  "Rork public event reads must only map launch-ready real organizers.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "events.ts"),
  '.from("event_categories")',
  "Rork event category choices must read live admin-managed event categories in Supabase production mode.",
);
for (const eventCategoryScreen of [
  path.join("rork-2026-main", "expo", "app", "events.tsx"),
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
]) {
  requireSourceIncludes(
    eventCategoryScreen,
    "queryKeys.events.categories",
    "Rork event screens must use the shared live event-category query key instead of drifting from admin master data.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "services.ts"),
  '.select("user_id,status,profile_completed_at,completion_score,is_synthetic_user")',
  "Rork service contact/review flows must verify provider owners as launch-ready real profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "services.ts"),
  '.from("service_category_options")',
  "Rork service category choices must read live admin-managed service category options in Supabase production mode.",
);
for (const serviceCategoryScreen of [
  path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "discover.tsx"),
  path.join("rork-2026-main", "expo", "app", "create-service-profile.tsx"),
]) {
  requireSourceIncludes(
    serviceCategoryScreen,
    "queryKeys.services.categories",
    "Rork service screens must use the shared live service-category query key instead of drifting from admin master data.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "reports.ts"),
  '.from("report_categories")',
  "Rork report reason choices must read live admin-managed report categories in Supabase production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "reports.ts"),
  "const severity = payload.severity?.trim() || severityFromCategory(category)",
  "Rork live reports must persist the admin-managed report severity when a report category is selected.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  "queryKeys.reports.categories",
  "Rork report screen must use the shared live report-category query key instead of drifting from admin master data.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "report.tsx"),
  "category: selectedReportCategory?.slug",
  "Rork report submissions must send the admin-managed report category slug to Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "safety.ts"),
  '.from("safety_content_pages")',
  "Rork safety guidance must read live admin-managed safety content pages in Supabase production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "safety.tsx"),
  "queryKeys.safety.contentPages",
  "Rork safety screen must use the shared live safety-content query key instead of drifting from admin master data.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "membership.ts"),
  '.from("membership_plans")',
  "Rork membership plan copy must read live admin-managed membership plans in Supabase production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "premium.tsx"),
  "queryKeys.membership.plans",
  "Rork Premium screen must use the shared live membership-plan query key instead of hardcoded production plans.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "premium.tsx"),
  "No paid plans active",
  "Rork Premium screen must stay honest when no active paid membership plans are configured.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "premium.tsx"),
  /\$14\.99|\$29\.99/,
  "Rork Premium screen must not hardcode paid membership prices; prices must come from admin membership_plans.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "content.ts"),
  '.from("app_content_blocks")',
  "Rork product copy blocks must read live admin-managed app content blocks in Supabase production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "welcome.tsx"),
  'queryKeys.content.blocks("welcome")',
  "Rork welcome screen must use the shared live welcome content-block query key instead of drifting from admin master data.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "fetchLiveAppContentBlocks(settingsContentArea)",
  "Rork settings detail pages must read live admin-managed app content blocks when production content exists.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "queryKeys.content.blocks(settingsContentArea)",
  "Rork settings detail pages must use the shared live content-block query key instead of hardcoding all policy/help content.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "const settingsContentArea = useMemo(() => `settings-${sectionKey}`",
  "Rork settings detail content must map each settings section to its own admin-managed content-block area.",
);
requireSourceIncludes(
  path.join("scripts", "supabase-production-data-readiness-check.cjs"),
  "active_settings_policy_content_blocks",
  "Supabase production data readiness must require live settings policy/help content blocks.",
);
for (const launchMemberMarker of [
  "launch_members AS (",
  "role = 'member'",
  "public.has_current_legal_consents(user_id)",
  "da.actor_id IN (SELECT user_id FROM launch_members)",
  "m.user_a_id IN (SELECT user_id FROM launch_members)",
  "p.author_id IN (SELECT user_id FROM launch_members)",
  "sp.owner_id IN (SELECT user_id FROM launch_members)",
  "pd.user_id IN (SELECT user_id FROM launch_members)",
]) {
  requireSourceIncludes(
    path.join("scripts", "supabase-production-data-readiness-check.cjs"),
    launchMemberMarker,
    "Supabase launch-data minimums must count only completed, consented, real member activity.",
  );
}
for (const humanBetaMarker of [
  "human_verified_beta_sessions",
  "automated_launch_activity_markers",
  "human_session_verified_by",
]) {
  requireSourceIncludes(
    path.join("scripts", "supabase-production-data-readiness-check.cjs"),
    humanBetaMarker,
    "Supabase launch readiness must distinguish audited human beta sessions from automated QA activity.",
  );
}
requireSourceIncludes(
  path.join("supabase", "migrations", "202608040005_beta_human_session_attestation.sql"),
  "admin_record_beta_test_session",
  "Supabase must retain the audited admin boundary for human beta-session verification.",
);
requireSourceIncludes(
  path.join("apps", "web", "app", "admin", "page.tsx"),
  'client.rpc("admin_record_beta_test_session"',
  "Admin beta control must record audited device/build/session evidence through the protected RPC.",
);
requireSourceIncludes(
  path.join("scripts", "supabase-production-data-readiness-check.cjs"),
  "count(DISTINCT p.user_id)::text FROM profile_photos",
  "Launch photo readiness must count unique eligible profiles, not multiple photos from the same profile.",
);
for (const easPublicSiteMarker of [
  "EXPO_PUBLIC_PUBLIC_SITE_URL",
  "expectedPublicSiteUrl",
  "remotePublicSiteUrl",
  "profilePublicSiteUrl",
]) {
  requireSourceIncludes(
    path.join("scripts", "eas-production-environment-scan.cjs"),
    easPublicSiteMarker,
    "EAS production scanning must verify that the permanent public policy site is included in native builds.",
  );
}
for (const easEnvironmentIsolationMarker of [
  "productionExpectedRef",
  "previewExpectedRef",
  "evaluateEnvironmentPolicy",
]) {
  requireSourceIncludes(
    path.join("scripts", "eas-production-environment-scan.cjs"),
    easEnvironmentIsolationMarker,
    "EAS scanning must validate preview and production as separate Supabase targets.",
  );
}
requireSourceIncludes(
  path.join("scripts", "eas-environment-policy-test.cjs"),
  "build profiles must use different",
  "EAS target isolation must retain a negative regression for shared preview and production projects.",
);
for (const liveBetaReportMarker of [
  [path.join("scripts", "beta-launch-status.cjs"), 'source: "linked_supabase"'],
  [path.join("scripts", "beta-launch-status.cjs"), "humanSessionsVerified"],
  [path.join("scripts", "launch-operator-report.cjs"), "readLiveBetaStatus"],
  [path.join("scripts", "launch-operator-report.cjs"), "Unique receiving mailboxes"],
]) {
  requireSourceIncludes(
    liveBetaReportMarker[0],
    liveBetaReportMarker[1],
    "Launch operator reporting must prefer privacy-safe live Supabase status and distinguish aliases from human testers.",
  );
}
requireSourceIncludes(
  path.join("scripts", "supabase-production-data-readiness-check.cjs"),
  "'settings-help', 'settings-guidelines', 'settings-privacy', 'settings-terms', 'settings-legal'",
  "Supabase production data readiness must check every critical settings policy/help content area.",
);
requireSourceIncludes(
  path.join("apps", "web", "app", "admin", "page.tsx"),
  "Settings policy/help blocks",
  "Admin Real Data Readiness must show missing settings policy/help content blocks.",
);
for (const settingsContentSlug of [
  "settings-help-baseline",
  "settings-guidelines-baseline",
  "settings-privacy-baseline",
  "settings-terms-baseline",
  "settings-legal-baseline",
]) {
  requireSourceIncludes(
    path.join("supabase", "migrations", "202607100040_settings_policy_content_blocks.sql"),
    settingsContentSlug,
    "Supabase migrations must seed production baseline settings policy/help content blocks.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profileOptions.ts"),
  '.from("profile_option_groups")',
  "Rork profile option groups must read live admin-managed profile option groups in Supabase production mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profileOptions.ts"),
  '.from("profile_options")',
  "Rork profile choices must read live admin-managed profile options in Supabase production mode.",
);
for (const profileOptionScreen of [
  path.join("rork-2026-main", "expo", "app", "onboarding-profile.tsx"),
  path.join("rork-2026-main", "expo", "app", "edit-profile.tsx"),
]) {
  requireSourceIncludes(
    profileOptionScreen,
    "queryKeys.profileOptions.groups",
    "Rork profile editing screens must use the shared live profile-option query key instead of drifting from admin master data.",
  );
  requireSourceIncludes(
    profileOptionScreen,
    "profileOptionsForGroup",
    "Rork profile editing screens must derive choice lists from admin-managed profile option groups.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "edit-profile.tsx"),
  "replaceSupabaseProfilePhotos(currentUser.id, uniquePhotos, undefined, (retryPhotos) =>",
  "Rork live profile editing must upload profile photos through Supabase Storage on the Supabase-native launch path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  'uri: uploadUri, bucket: "event-media", isCurrent: account.isCurrent',
  "Rork live event cover uploads must use account-bound resumable Supabase media on the Supabase-native launch path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  "coverMediaAssetId: eventCoverMediaAssetId",
  "Rork live event creation must persist the uploaded cover media asset id.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "events.ts"),
  "cover_media_asset_id: payload.coverMediaAssetId ?? null",
  "Rork live event API must connect uploaded event media assets to created event rows.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "events.ts"),
  'cover: coverFromAsset || row.cover_image_url || ""',
  "Rork live event reads must prefer the uploaded signed cover media asset over legacy cover URLs.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100020_event_cover_media_guard.sql"),
  "before insert or update of organizer_id, cover_media_asset_id, status, deleted_at on public.events",
  "Supabase event guards must validate uploaded cover media assets on writes.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100020_event_cover_media_guard.sql"),
  "ma.owner_id = new.organizer_id",
  "Supabase event cover media assets must belong to the event organizer.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-post.tsx"),
  "postMediaAssetIds = uploadedPostImages.map((image) => image.id)",
  "Rork live post creation must keep uploaded post media asset ids alongside public URLs.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "media_asset_id: payload.mediaAssetIds?.[index] ?? null",
  "Rork live post media rows must connect uploaded post media assets to post_media rows.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "publicSupabaseMediaUrl(media.media_asset_id ? mediaAssetById.get(media.media_asset_id) : undefined)",
  "Rork live feed reads must use post_media media asset ids when direct media URLs are missing.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "if (params.likedOnly) {",
  "Rork live feed reads must honor liked-only profile filters instead of returning the general feed.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  '.from("post_reactions").select("post_id,user_id,reaction").in("post_id", postIds)',
  "Rork live feed reads must load real post reactions for counts and current-user liked state.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  '.from("post_comments").select("post_id").in("post_id", postIds).eq("status", "approved").is("deleted_at", null)',
  "Rork live feed reads must load real approved comment counts.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  '.from("saved_items").select("item_id").eq("user_id", currentUserId).eq("item_type", "post").in("item_id", postIds)',
  "Rork live feed reads must load current-user saved post state from Supabase.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchLiveSavedItems",
  'supabase.from("service_providers").select("id,display_name,business_name,category,city,country").in("id", serviceIds)',
  "Live saved items must hydrate service-provider titles instead of showing anonymous saved rows.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchLiveSavedItems",
  'supabase.from("services").select("id,provider_id,title,price_label,location_label,provider:service_providers(id,owner_id,status,deleted_at)").in("id", serviceIds).eq("status", "approved").is("deleted_at", null)',
  "Live saved items must resolve saved service ids to their provider profile route.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchLiveSavedItems",
  'supabase.from("events").select("id,organizer_id,title,city,country,starts_at").in("id", eventIds).eq("status", "approved").is("deleted_at", null)',
  "Live saved items must hydrate event titles and metadata.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "components", "PostCard.tsx"),
  'await likeLivePost(post.id, liveCurrentUserId, nextLiked, nextReaction ?? "like");',
  "Rork live post reaction picker must persist the selected reaction type.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "postMedia.ts"),
  "export async function uploadSupabasePostImageAssets",
  "Rork post media helper must expose uploaded media asset ids for feed post creation.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "stories", "directStory.ts"),
  "await resumeDirectStoryUpload(attempt.recovery, uri, isCurrent)",
  "Rork direct story creation must use the account-bound resumable upload boundary.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "stories", "directStory.ts"),
  "retainStoryPublication(liveCurrentUserId, attempt.requestId, attempt.uploadAssetId, 2)",
  "Rork direct story creation must retain planned upload IDs before uploading.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "stories", "storyUploadRecovery.ts"),
  'bucket: "story-media", path: storyUploadPath(record)',
  "Rork direct story media must keep the story-media bucket and deterministic owned path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "stories", "storyUploadRecovery.ts"),
  "resume: { assetId: record.mediaAssetId, client: account.client, assertCurrent",
  "Rork direct story media must resume with the retained asset and pinned account client.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "stories", "directStory.ts"),
  "createLiveStory({ userId: liveCurrentUserId, clientActionId: attempt.requestId, caption: \"\", mediaUrl, mediaAssetId })",
  "Rork direct story creation must pass the uploaded story media asset id into live story creation.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "media", "imagePicker.ts"),
  'mediaTypes: ["images"]',
  "Rork shared media picker must stay image-only while story video uploads are disabled for production launch.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202606280012_admin_dashboard_v2.sql"),
  "Product decision: stories are photo-only for launch.",
  "Supabase launch feature flags must keep story video uploads explicitly disabled until the product decision changes.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "eventMedia.ts"),
  "uploadMediaAsset({",
  "Rork event media helper must upload event covers through the recoverable provider-neutral media boundary.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "createPendingMessageImage(liveCurrentUserId)",
  "Rork live chat images must retain upload identity before saving the outbox and dispatching.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "createPendingMessageAudio(liveCurrentUserId, recordedUri)",
  "Rork live chat voice attachments must retain upload identity before saving the outbox and dispatching.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "mediaAssetId: pendingImage.id",
  "Rork live chat image attachments must persist their planned media asset ids before message sending.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "mediaAssetId: pendingAudio.id, mediaStoragePath: pendingAudio.path",
  "Rork live chat voice attachments must persist both planned asset ids and private paths before sending.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "const upload = pendingAudio ? uploadSupabaseMessageAudio : uploadSupabaseMessageImage",
  "Rork saved voice attempts must reach the Supabase upload boundary during message dispatch.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "messageMedia.ts"),
  "if (attempt) return resumeMessageMedia(account, uri, attempt, \"audio\")",
  "Rork retried voice uploads must reuse their saved private identity under the pinned publication account.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "media_asset_id: payload.mediaAssetId ?? null",
  "Rork live message sending must connect uploaded media assets to message rows.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "const SUPABASE_MESSAGE_SELECT = \"id, conversation_id, sender_id, body, created_at, read_at, message_type, media_asset_id, media_uri",
  "Rork live message reads must select media asset ids so chat media can be reconstructed from Supabase Storage.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "const mediaUrl = row.media_uri ?? publicSupabaseMediaUrl(row.media_asset_id ? mediaAssetById.get(row.media_asset_id) : undefined);",
  "Rork live message mapping must fall back to media_assets when media_uri is unavailable.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchSupabaseMessageMediaAssetMap(rows, readAccount)",
  "Rork live message thread reads must load media asset metadata for chat attachments.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'fetchSupabaseReadReceiptMessageIds(rows, recipientId, readAccount)',
  "Rork live message reads must use visible message_read_receipts for sender-side read state.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "requireHistoryReadReceipts(data, rows, account.userId, recipientId)",
  "Rork live history receipts must reference validated messages and their exact participants.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "fetchOwnReadReceiptMessageIds(incomingMessages.map((message) => message.id), readAccount)",
  "Rork live conversation unread counts must use the initiating account's private message_read_receipts.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  '.from("message_read_receipts").upsert',
  "Rork live chat must mark incoming Supabase conversation messages as read through message_read_receipts.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "markLiveConversationMessagesRead(activeConversationId, liveCurrentUserId, unreadMessageIds, isCurrent)",
  "Rork live chat must clear private unread state when a conversation is opened.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  'message.senderId !== "me" && !isSameLiveUserId(message.senderId, liveCurrentUserId)',
  "Rork live chat must not treat locally mapped outgoing messages as incoming unread messages.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100039_private_message_read_state.sql"),
  "message_read_receipts_private_or_visible",
  "Supabase message read receipts must separate private read state from optional public read receipt visibility.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100039_private_message_read_state.sql"),
  "public.allows_read_receipts(user_id)",
  "Supabase public read receipt visibility must respect the receipt owner's privacy setting.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  'rpc("send_message_idempotent"',
  "Rork live message sending must atomically create idempotent messages and chat-media attachments.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "sendLiveMessage",
  "const sharedId = shared ? rawSyntheticActivityId(shared.id)?.toLowerCase() : null;",
  "Rork live message sharing must normalize ordinary and disclosed AI references before validation.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "sendLiveMessage",
  "if (shared && (!sharedId || !isUuid(sharedId)",
  "Rork live message sharing must reject missing or non-UUID reference ids.",
);
requireFunctionIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "sendLiveMessage",
  "const visibleShared = shared && sharedId ? { ...shared, id: sharedId } : null;",
  "Rork live messages must persist the normalized validated UUID, not an AI-prefixed route id.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100022_message_shared_entity_visibility_guard.sql"),
  "if not public.is_visible_moderation_target(new.shared_entity_type, new.shared_entity_id) then",
  "Supabase messages must reject shared entities that do not point to visible production content.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100022_message_shared_entity_visibility_guard.sql"),
  "update public.messages m",
  "Supabase message shared-entity guard migration must clean existing invalid shared entity metadata.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100023_profile_media_moderation_target_visibility.sql"),
  "when report_target_type = 'profile_photo' then exists",
  "Supabase moderation target visibility must recognize profile-photo review targets.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100023_profile_media_moderation_target_visibility.sql"),
  "when report_target_type = 'profile_verification' then exists",
  "Supabase moderation target visibility must recognize selfie-verification review targets.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100023_profile_media_moderation_target_visibility.sql"),
  "when report_target_type = 'service_listing' then exists",
  "Supabase moderation target visibility must recognize service-listing review targets.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "_shared", "supabase.ts"),
  "export async function requireActiveAdmin(request: Request, options: AdminAuthOptions = {})",
  "Supabase Edge Functions must expose one shared active-admin authorization gate.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "_shared", "supabase.ts"),
  '.select("role,status,deleted_at,is_synthetic_user")',
  "Shared active-admin authorization must verify role, active status, deletion state, and synthetic-user state.",
);
for (const adminEdgeFunction of [
  path.join("supabase", "functions", "admin-auth-user-action", "index.ts"),
  path.join("supabase", "functions", "admin-create-synthetic-users", "index.ts"),
  path.join("supabase", "functions", "admin-generate-curated-synthetic-users", "index.ts"),
  path.join("supabase", "functions", "_shared", "moderation.ts"),
  path.join("supabase", "functions", "admin-synthetic-user-preflight", "index.ts"),
  path.join("supabase", "functions", "_shared", "admin-data-edit.ts"),
  path.join("supabase", "functions", "admin-update-user-status", "index.ts"),
  path.join("supabase", "functions", "admin-upload-synthetic-photo", "index.ts"),
]) {
  requireSourceIncludes(
    adminEdgeFunction,
    "requireActiveAdmin(request",
    "Admin Edge Functions must use the shared active-admin authorization gate.",
  );
  requireSourceNotMatches(
    adminEdgeFunction,
    /\.select\(["']role["']\)/,
    "Admin Edge Functions must not authorize admin access from role alone.",
  );
}
for (const [endpoint, operation] of [["admin-moderate-content", "content"], ["moderate-report", "report"], ["admin-update-safety-data", "safety"]]) {
  requireSourceIncludes(path.join("supabase", "functions", endpoint, "index.ts"),
    `Deno.serve(moderationHandler("${operation}"));`,
    "Each moderation endpoint must delegate its fixed operation to the shared authorized protocol.");
}
for (const [endpoint, operation] of [["admin-upsert-master-data", "master"], ["admin-update-profile-data", "profile"], ["admin-update-content-data", "content"]]) {
  const file = path.join("supabase", "functions", endpoint, "index.ts");
  requireSourceIncludes(file, `Deno.serve(adminDataEditHandler("${operation}",`, "Legacy data editors must use the fixed authorized atomic protocol.");
  requireSourceNotMatches(file, /\.from\(/, "Legacy editors must not split data and audit writes into separate calls.");
}
const dataEditSql = path.join("supabase", "candidates", "c03-data-edit-transactions", "operations.sql");
for (const guard of [
  "row_value.status::text is distinct from 'active' or row_value.deleted_at is not null or coalesce(row_value.is_synthetic_user,false)",
  "perform c03_data_edits.require_profile(target)",
  "perform c03_data_edits.require_content(key_value,target)",
  "perform c03_data_edits.require_profile((row_value->>owner_column)::uuid)",
  "public.is_visible_moderation_target(row_value->>'target_type',(row_value->>'target_id')::uuid) is distinct from true",
  "when 'profile_photo' then 'user_id' when 'profile_verification' then 'user_id'",
  "insert into public.admin_actions(admin_id,action,target_type,target_id,metadata)",
  "insert into c03_data_edits.receipts(actor_id,request_id,operation,request_hash,receipt)",
]) requireSourceIncludes(dataEditSql, guard, "Atomic editor target, owner, audit and receipt guards must remain present; runtime regressions are in admin-data-edit-check.cjs.");
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "Blocks can only be restored between active real profiles.",
  "Admin safety restore must not reactivate blocks involving unavailable profiles.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "Profile hides can only be restored between active real profiles.",
  "Admin safety restore must not reactivate profile hides involving unavailable profiles.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "Post hides can only be restored for visible production posts.",
  "Admin safety restore must not reactivate post hides for unavailable posts.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-auth-user-action", "index.ts"),
  "if (!userId) return jsonResponse({ message: \"Missing userId\" }",
  "Admin password reset must require a concrete target user id.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-upsert-master-data", "index.ts"),
  "adminRoles: [\"super_admin\"]",
  "Sensitive master-data tables such as membership plans and feature flags must require super-admin writes.",
);
requireSourceIncludes(
  dataEditSql,
  "if config ? 'adminRoles' and not (config->'adminRoles' ? actor.role::text)",
  "Admin master-data upserts must enforce configured table admin roles.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-upsert-master-data", "index.ts"),
  "throw new Error(\"Invalid integer value\")",
  "Admin master-data integer parsing must reject invalid values instead of silently storing zero.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-auth-user-action", "index.ts"),
  "Password reset emails can only be sent to active real users.",
  "Admin password reset must not send reset emails to deleted, inactive, or synthetic users.",
);
requireSourceNotMatches(
  path.join("supabase", "functions", "admin-auth-user-action", "index.ts"),
  /directEmail/,
  "Admin password reset must not send reset emails to arbitrary direct email addresses.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "if report_row.id is null then raise exception",
  "Report moderation must not log success for missing reports.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "select * into report_row from public.reports where id = report_id for update;",
  "Report moderation must verify that the report update actually touched a row.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "resolved_by = case decision when 'pending' then null else actor_id_value end",
  "Reopened pending reports must clear resolution metadata instead of looking resolved.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "queue_status := case decision when 'active' then 'approved' when 'cancelled' then 'hidden'",
  "Admin content moderation must map production content statuses back to moderation queue statuses.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "when 'expired' then 'hidden' else decision::public.moderation_status end;",
  "Admin service-listing cancel/expire must resolve pending moderation queue rows instead of leaving them pending.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "update public.content_moderation_queue q set status = queue_status",
  "Admin content moderation must resolve pending content moderation queue rows for the moderated target.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "_shared", "moderation.ts"),
  "supabase.rpc(\"admin_execute_moderation\"",
  "Admin moderation must use the versioned receipt transaction, never separate data/audit writes.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "replay.sql"),
  'public.admin_moderate_profile_photo_media',
  "Guarded profile-photo moderation must retain the actual transactional media RPC.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202608190005_profile_photo_moderation_transaction.sql"),
  "update public.profile_photo_reviews",
  "Transactional profile-photo moderation must resolve related profile photo review rows.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202608190005_profile_photo_moderation_transaction.sql"),
  "update public.content_moderation_queue",
  "Transactional profile-photo moderation must resolve the moderation queue in the same database transaction.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "if not found then raise exception using errcode",
  "Admin profile-verification moderation must not silently ignore profile verification status update failures.",
);
requireSourceIncludes(
  path.join("supabase", "candidates", "c03-moderation-transactions", "operations.sql"),
  "when 'expired' then ', expires_at = now()'",
  "Admin service-listing expiration must timestamp expires_at without erasing activation history.",
);
requireSourceNotMatches(
  path.join("supabase", "functions", "admin-moderate-content", "index.ts"),
  /activated_at:\s*status\s*={2,3}\s*["']active["']\s*\?\s*new Date\(\)\.toISOString\(\)\s*:\s*null/,
  "Admin service-listing moderation must not clear activated_at when rejecting, cancelling, or expiring a listing.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-update-user-status", "index.ts"),
  "Deleted profiles can only be restored by setting status to active.",
  "Admin user status updates must not accidentally restore soft-deleted profiles when setting hidden or suspended.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "admin-update-user-status", "index.ts"),
  "Synthetic profiles cannot be activated through production user status updates.",
  "Admin user status updates must not activate synthetic profiles in production.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "complete-onboarding", "index.ts"),
  "Legacy onboarding completion is disabled.",
  "Legacy Supabase onboarding completion must stay disabled so it cannot bypass launch-ready profile scoring.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "complete-onboarding", "index.ts"),
  "{ status: 410 }",
  "Legacy Supabase onboarding completion must return 410 instead of mutating production profiles.",
);
requireSourceNotMatches(
  path.join("supabase", "functions", "complete-onboarding", "index.ts"),
  /status:\s*["']active["']|profile_completed_at|completion_score|\.from\(["']profiles["']\)\s*\.\s*update/,
  "Legacy Supabase onboarding completion must not set active status, completion timestamps, scores, or update profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  "assertWritableOnboardingProfile(existingProfile);",
  "Rork live onboarding must verify the existing profile before writing active status.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  "Synthetic profiles cannot complete production onboarding.",
  "Rork live onboarding must not activate synthetic profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  "profile.is_synthetic_user === true",
  "Rork live profile detail must not show synthetic profiles in production.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100024_public_profile_real_user_gate.sql"),
  "and p.is_synthetic_user is not true",
  "Supabase public dating profile visibility must exclude synthetic users in production.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607270004_account_deletion_queue.sql"),
  "update public.push_devices",
  "Supabase soft account deletion must disable active push devices.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "delete-account-soft", "index.ts"),
  "profile.is_synthetic_user === true",
  "Supabase soft account deletion must reject synthetic profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607270004_account_deletion_queue.sql"),
  "profile_visibility = 'none'",
  "Supabase soft account deletion must close profile visibility immediately.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "delete-account-soft", "index.ts"),
  'rpc("service_begin_account_deletion"',
  "Supabase soft account deletion must be idempotent for already-deleted profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607270004_account_deletion_queue.sql"),
  "on conflict (user_id) do update",
  "Supabase account deletion must keep one durable, idempotent deletion request per profile.",
);
requireSourceIncludes(
  path.join("supabase", "functions", "delete-account-soft", "index.ts"),
  'auth.admin.signOut(authToken, "global")',
  "Supabase soft account deletion must revoke active auth sessions globally.",
);
for (const marker of [
  "service_claim_account_deletions",
  "service_complete_account_deletion",
  "service_fail_account_deletion",
  "for update skip locked",
  "failure_count < 5",
  "legal_hold_reason is null",
]) {
  requireSourceIncludes(
    path.join("supabase", "migrations", "202607300004_account_deletion_processor.sql"),
    marker,
    "Supabase scheduled account deletion must be bounded, retryable, and respect legal holds.",
  );
}
for (const marker of [
  'Deno.env.get("ACCOUNT_DELETION_WORKER_SECRET")',
  'superAdminOnly: true',
  '.from("media_assets")',
  '.deleteUser(deletion.target_user_id, false)',
  'rpc("service_fail_account_deletion"',
]) {
  requireSourceIncludes(
    path.join("supabase", "functions", "process-account-deletions", "index.ts"),
    marker,
    "Supabase account deletion worker must authenticate, remove owned files, hard-delete auth, and record failures.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "auth.ts"),
  '"delete-account-soft"',
  "Rork live account deletion must use the server-side soft-delete function.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  'throw new Error("Live account deletion must use the connected account service.")',
  "Rork live account deletion must not fall back to a local deletion request.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  /Review fallback|live account service is unavailable[\s\S]{0,180}local deletion request/i,
  "Rork live account deletion copy must not promise a local deletion fallback.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "auth.ts"),
  /status:\s*["']deleted["'][\s\S]{0,160}deleted_at:\s*new Date\(\)\.toISOString\(\)/,
  "Rork live account deletion must not write deleted profile status directly from the client.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100025_profile_self_lifecycle_guard.sql"),
  "Account deletion must use the server-side delete account flow.",
  "Supabase profiles must block direct client-side deleted_at changes.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100025_profile_self_lifecycle_guard.sql"),
  "Unavailable profiles can only be changed by admins.",
  "Supabase profiles must prevent stale client sessions from reviving unavailable profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "post-detail.tsx"),
  'confirmAppAction("Delete post?", "This removes your post from the live feed."',
  "Rork live post deletion must ask for confirmation before deleting from Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "my-events.tsx"),
  'eventRemoval.request(event,',
  "Rork own-event removal must use the guarded confirmation controller.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "event-detail.tsx"),
  'eventRemoval.request(event,',
  "Rork event-detail removal must use the guarded confirmation controller.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "events", "useEventRemoval.ts"),
  'confirmAppAction("Remove event?",',
  "Rork event removal controller must ask for confirmation before deleting.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "my-services.tsx"),
  'serviceRemoval.request(provider,',
  "Rork own-service removal must use the guarded confirmation controller.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "services", "useServiceRemoval.ts"),
  'confirmAppAction("Remove service profile?",',
  "Rork live service profile removal must ask for confirmation before deleting from Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "components", "CommentsSheet.tsx"),
  'confirmAppAction(\n      "Delete comment?",',
  "Rork live post comment deletion must ask for confirmation before deleting from Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "service-profile.tsx"),
  'confirmAppAction(\n      "Delete feedback?",',
  "Rork live service feedback deletion must ask for confirmation before deleting from Supabase.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "return savedRows.flatMap((item) => {",
  "Rork live saved-items must drop unresolved or no-longer-visible saved rows instead of rendering empty live items.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "if (!resolved) return [];",
  "Rork live saved-items must filter saved rows whose target did not resolve through the launch-ready public surface.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "post-detail.tsx"),
  /feed API is reachable/i,
  "Rork live post deletion error copy must not reference the legacy feed API.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-post.tsx"),
  "if (isPosting || isLiveMode) return;",
  "Rork live post creation must not offer a generic quick-draft autofill.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-post.tsx"),
  "...(!isStoryMode && !isLiveMode ? [{ icon: Sparkles",
  "Rork live post toolbar must hide generic quick-draft autofill.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  "const canUseQuickReplySuggestions = !isLiveMode || isServiceConversation;",
  "Rork live dating chat must not show generic quick replies; service chat may keep practical service prompts.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "messages", "chat.tsx"),
  /chat-insert-gift/,
  "Owner-deferred gifts must be absent from live and local chat in the first release.",
);
requireSourceNotMatches(
  path.join("apps", "web", "app", "admin", "page.tsx"),
  /until paginated migration is pushed/i,
  "Admin synthetic readiness copy must not claim an already-pushed migration is still pending.",
);
for (const liveScreen of [
  path.join("rork-2026-main", "expo", "app", "my-events.tsx"),
  path.join("rork-2026-main", "expo", "app", "my-services.tsx"),
]) {
  requireSourceNotMatches(
    liveScreen,
    /\b(?:events|service|feed) API is reachable\b/i,
    "Rork live production screens must not tell users to wait for the legacy API.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "my-events.tsx"),
  "Check your connection and try again.",
  "Rork live own-events screen must use backend-neutral recovery copy.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "my-services.tsx"),
  "Check your connection and try again.",
  "Rork live own-services screen must use backend-neutral recovery copy.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100026_push_device_active_profile_guard.sql"),
  "Push device registration",
  "Supabase push device registration must require an active real profile.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100027_launch_ready_active_profile_gate.sql"),
  "and p.profile_completed_at is not null",
  "Supabase active real profile gate must require completed production profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100027_launch_ready_active_profile_gate.sql"),
  "and coalesce(p.completion_score, 0) >= 70",
  "Supabase active real profile gate must require launch-ready completion score.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100027_launch_ready_active_profile_gate.sql"),
  "if not public.is_real_active_profile(recipient_user_id) then",
  "Supabase activity notifications must use the central active real profile gate.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100028_profile_connection_actor_boundary.sql"),
  "requester_id = (select auth.uid())",
  "Supabase profile connection inserts must be bound to the authenticated requester.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100028_profile_connection_actor_boundary.sql"),
  "Profile connection participants cannot be changed.",
  "Supabase profile connection updates must not let users swap participants.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "auth.ts"),
  '.select("display_name, role, status, deleted_at, is_synthetic_user, profile_completed_at, completion_score")',
  "Rork Supabase auth restore must read deletion and synthetic-user state before accepting a session.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "auth.ts"),
  'throw new Error("This account is unavailable.");',
  "Rork Supabase auth must reject unavailable production accounts.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "auth.ts"),
  'assertSupabaseProfileCanSignIn(existingProfile);',
  "Rork Google login must not update or accept unavailable profiles.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "auth.ts"),
  "clearRejectedSupabaseSession",
  "Rork login must clear rejected Supabase sessions after unavailable-account checks fail.",
);
requireSourceNotMatches(
  path.join("supabase", "functions", "admin-update-user-status", "index.ts"),
  /deleted_at:\s*status\s*={2,3}\s*["']deleted["']\s*\?\s*new Date\(\)\.toISOString\(\)\s*:\s*null/,
  "Admin user status updates must not clear deleted_at for every non-deleted status.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "export async function createLiveMessageRequest",
  "Rork live social API must be able to create real pending message requests.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607090001_create_match_from_dating_action.sql"),
  "actor_user_id uuid := auth.uid();",
  "Supabase dating match RPCs must use auth.uid() as the actor, not a caller-supplied requester id.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607090001_create_match_from_dating_action.sql"),
  "if requester_user_id is not null and requester_user_id <> actor_user_id then",
  "Supabase dating match RPCs must reject caller-supplied requester ids that do not match auth.uid().",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  /requester_user_id:\s*currentUserId/,
  "Rork live dating actions must not pass caller-controlled requester ids to security-definer match RPCs.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100021_service_contact_conversation_boundary.sql"),
  "select auth.uid() as actor_user_id",
  "Supabase conversation boundary RPC must use auth.uid() as the requester actor.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100021_service_contact_conversation_boundary.sql"),
  "(requester_user_id is null or requester_user_id = actor_user_id)",
  "Supabase conversation boundary RPC must reject caller-supplied requester ids that do not match auth.uid().",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  /can_start_dating_conversation[\s\S]*requester_user_id:/,
  "Rork live conversation checks must not pass caller-controlled requester ids to security-definer conversation RPCs.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "startLiveConversationOrCreateMessageRequest",
  "Rork live social API must route profile messaging through conversation-or-request logic.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "user-profile.tsx"),
  "startLiveConversationOrCreateMessageRequest(profile.id, liveCurrentUserId, attempt.isCurrent)",
  "Rork live profile message button must create a real message request when chat is not available.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "user-profile.tsx"),
  "Message request sent. You can plan the meet-up after they accept.",
  "Rork live first-meet planning must not open a chat before a conversation or accepted request exists.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "social-list.tsx"),
  "startLiveConversationOrCreateMessageRequest(profile.id, liveCurrentUserId, attempt.isCurrent)",
  "Rork live social-list message buttons must create a real message request when chat is not available.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  /notification\.type\s*={2,3}\s*["']match["'][\s\S]{0,120}notification\.type\s*={2,3}\s*["']superlike["'][\s\S]{0,160}openChat/,
  "Superlike notifications must open the profile instead of direct chat unless a conversation has been created.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "routing", "shareTarget.ts"),
  "allowedProfileIds?: string[]",
  "Share target selection must be able to restrict live sharing to real matches.",
);
for (const [filePath, marker] of [
  [path.join("rork-2026-main", "expo", "components", "PostCard.tsx"), "useLivePostInteractions ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
  [path.join("rork-2026-main", "expo", "app", "event-detail.tsx"), "usingLiveEvents ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
  [path.join("rork-2026-main", "expo", "app", "service-profile.tsx"), "usingLiveProviders ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
  [path.join("rork-2026-main", "expo", "app", "service-map.tsx"), "usingLiveProviders ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
  [path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "discover.tsx"), "isLiveMode ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
  [path.join("rork-2026-main", "expo", "app", "user-profile.tsx"), "isLiveMode ? (liveShareMatchesQuery.data ?? []).map((match) => match.id) : undefined"],
]) {
  requireSourceIncludes(
    filePath,
    marker,
    "Live content sharing must only pick a real match as the chat target.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "event-detail.tsx"),
  "startLiveConversationOrCreateMessageRequest(organizerUserId, liveCurrentUserId, attempt.isCurrent)",
  "Rork live event organizer messaging must create a real message request when chat is not available.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "event-detail.tsx"),
  "Message request sent to organizer.",
  "Rork live event organizer messaging must tell the user when a real request was created instead of opening unavailable chat.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100021_service_contact_conversation_boundary.sql"),
  "from public.service_contacts sc",
  "Supabase conversation boundary must allow service requester/provider chat after a real service contact exists.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100021_service_contact_conversation_boundary.sql"),
  "and public.is_real_active_profile(sp.owner_id)",
  "Supabase service-contact chat bridge must stay limited to real active provider owners.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "service-map.tsx"),
  "await createLiveServiceContact({",
  "Rork service map chat must wait for a real service contact before opening provider chat.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "discover.tsx"),
  "await createLiveServiceContact({",
  "Rork discover service chat must wait for a real service contact before opening provider chat.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "service-profile.tsx"),
  "Could not create a service request for this provider",
  "Rork service profile chat must not open provider chat when service contact creation fails.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "app", "service-profile.tsx"),
  /providerUsesLiveApi[\s\S]{0,1800}Feedback posted on this device/,
  "Rork live service reviews must not fall back to local-only feedback when production review submission fails.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "service-profile.tsx"),
  "Could not submit feedback for review. Try again.",
  "Rork live service review failures must be shown honestly instead of pretending local-only feedback was posted.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "messageMedia.ts"),
  "uploadMediaAsset({",
  "Rork message media helper must upload chat attachments through the recoverable provider-neutral media boundary.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "messageMedia.ts"),
  "export async function uploadSupabaseMessageAudio",
  "Rork message media helper must upload chat voice notes into the message-media Supabase bucket.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "messageMedia.ts"),
  'createSignedSupabaseMediaUrl("message-media", uploaded.path, account)',
  "Rork message media helper must return provider-aware signed URLs for private chat attachments.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "media", "storage.ts"),
  "client.storage.from(bucket).upload",
  "Rork media storage must upload only through the configured private Supabase bucket.",
);
requireSourceNotMatches(
  path.join("rork-2026-main", "expo", "lib", "media", "storage.ts"),
  /MEDIA_GATEWAY_URL|MEDIA_STORAGE_PROVIDER\s*===\s*["']r2["']|createR2MediaUrl/,
  "Rork production media storage must not retain the abandoned R2 gateway path.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100019_message_media_bucket.sql"),
  "alter type public.media_bucket add value if not exists 'message-media';",
  "Supabase migrations must create the message-media bucket enum value before app chat image uploads depend on it.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100019_message_media_bucket.sql"),
  "'audio/mp4'",
  "Supabase message-media bucket must allow voice message audio uploads.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100029_private_message_media_storage.sql"),
  "set public = false",
  "Supabase message-media bucket must be private.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100029_private_message_media_storage.sql"),
  "storage_message_media_read_conversation_member",
  "Supabase message-media storage objects must be readable only by conversation members.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100030_activity_identity_immutability_guards.sql"),
  "Activity identity fields cannot be changed.",
  "Supabase activity rows must not let users move an existing activity row to another actor or target.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202608040001_activity_identity_operator_bypass.sql"),
  "session_user in ('postgres', 'supabase_admin')",
  "Supabase activity identity guards must allow trusted database retention and cleanup operations.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100030_activity_identity_immutability_guards.sql"),
  "service_reviews_identity_immutable_guard",
  "Supabase service reviews must keep reviewer and service identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100030_activity_identity_immutability_guards.sql"),
  "reports_identity_immutable_guard",
  "Supabase reports must keep reporter and target identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100031_notification_write_boundary.sql"),
  "Notification content is system-controlled.",
  "Supabase notifications must not let users rewrite system-created notification content.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100031_notification_write_boundary.sql"),
  "notification_data->>'actorId'",
  "Supabase activity notification creation must validate actor profiles when actorId is present.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100031_notification_write_boundary.sql"),
  'drop policy if exists "notifications_manage_own"',
  "Supabase notifications must remove the broad user manage-own policy.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100032_core_activity_identity_immutability.sql"),
  "profile_follows_identity_immutable_guard",
  "Supabase profile follows must keep follower and followed identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100032_core_activity_identity_immutability.sql"),
  "dating_actions_identity_immutable_guard",
  "Supabase dating actions must keep actor and target identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100032_core_activity_identity_immutability.sql"),
  "post_comments_identity_immutable_guard",
  "Supabase post comments must keep post and author identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100032_core_activity_identity_immutability.sql"),
  "answers_identity_immutable_guard",
  "Supabase answers must keep question and author identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100033_content_owner_identity_immutability.sql"),
  "media_assets_identity_immutable_guard",
  "Supabase media assets must keep owner and storage identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100033_content_owner_identity_immutability.sql"),
  "events_identity_immutable_guard",
  "Supabase events must keep organizer and cover-media identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100033_content_owner_identity_immutability.sql"),
  "service_listings_identity_immutable_guard",
  "Supabase service listings must keep provider and payment identity immutable after creation.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100034_active_real_admin_gate.sql"),
  "and p.status = 'active'",
  "Supabase database admin gate must require active admin profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100034_active_real_admin_gate.sql"),
  "and p.deleted_at is null",
  "Supabase database admin gate must reject deleted admin profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100034_active_real_admin_gate.sql"),
  "and coalesce(p.is_synthetic_user, false) = false",
  "Supabase database admin gate must reject synthetic admin profiles.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  'drop policy if exists "service_providers_read_visible"',
  "Supabase public service provider reads must be narrowed by launch-ready real owners.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  "public.is_real_active_profile(owner_id)",
  "Supabase public service provider reads must require launch-ready real owners.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  'drop policy if exists "service_listings_select_visible_or_owner_or_admin"',
  "Supabase service listing reads must be replaced with launch-ready owner visibility.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  'drop policy if exists "events_read_visible"',
  "Supabase public event reads must be narrowed by launch-ready real organizers.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  "public.is_real_active_profile(organizer_id)",
  "Supabase public event reads must require launch-ready real organizers.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  'drop policy if exists "questions_read_visible"',
  "Supabase public question reads must be narrowed by launch-ready real authors.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100035_public_content_launch_ready_read_policies.sql"),
  'drop policy if exists "answers_read_visible"',
  "Supabase public answer reads must be narrowed by launch-ready real authors and visible questions.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100036_public_profile_launch_ready_gate.sql"),
  "public.is_real_active_profile(p.user_id)",
  "Supabase public dating profiles must inherit the launch-ready real profile boundary.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100036_public_profile_launch_ready_gate.sql"),
  "and p.profile_visibility = 'everyone'",
  "Supabase public dating profiles must still require public profile visibility.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100036_public_profile_launch_ready_gate.sql"),
  "select public.is_public_dating_profile(target_user_id);",
  "Supabase legacy active-profile helpers must keep pointing at the strict public dating profile gate.",
);
for (const privateMediaRuntimeFile of [
  path.join("rork-2026-main", "expo", "lib", "api", "events.ts"),
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  path.join("rork-2026-main", "expo", "lib", "api", "services.ts"),
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  path.join("rork-2026-main", "expo", "lib", "supabase", "eventMedia.ts"),
  path.join("rork-2026-main", "expo", "lib", "supabase", "postMedia.ts"),
  path.join("rork-2026-main", "expo", "lib", "supabase", "profilePhotos.ts"),
  path.join("rork-2026-main", "expo", "lib", "supabase", "serviceMedia.ts"),
  path.join("rork-2026-main", "expo", "lib", "supabase", "storyMedia.ts"),
]) {
  requireSourceNotMatches(
    privateMediaRuntimeFile,
    /getPublicUrl\(/,
    "Rork production media reads must use signed Supabase URLs, not permanent public storage URLs.",
  );
}
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "mediaUrls.ts"),
  "createSignedUrl(storagePath, ttlSeconds)",
  "Rork Supabase media helper must create signed URLs for private app media buckets.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "mediaUrls.ts"),
  "const PROFILE_PHOTO_URL_TTL_SECONDS = 5 * 60",
  "Rork profile photo signed URLs must keep the short privacy-sensitive lifetime.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "mediaUrls.ts"),
  "extractSupabaseStoragePathFromSignedUrl",
  "Rork Supabase media helper must be able to preserve existing private storage objects when signed URLs are edited.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "profilePhotos.ts"),
  "existingPaths.has(existingStoragePath)",
  "Rork profile photo replacement must preserve existing Supabase photos instead of re-uploading signed URLs.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "profilePhotos.ts"),
  'account.client.rpc("commit_profile_photo_replacement"',
  "Rork profile photo replacement must publish the final photo order atomically.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "supabase", "profilePhotos.ts"),
  "extractSupabaseStoragePathFromSignedUrl(PROFILE_PHOTOS_BUCKET",
  "Rork profile photo replacement must recognize existing private profile photo URLs by storage path.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "Local push preview sent",
  "Rork notification settings must label device-only push tests as local previews while production push delivery can remain disabled.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  'accessibilityLabel="Send local push preview"',
  "Rork notification settings must not describe the local notification preview as production push delivery.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100037_private_public_media_storage.sql"),
  "set public = false",
  "Supabase public app media buckets must be private for production.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100037_private_public_media_storage.sql"),
  'drop policy if exists "storage_public_read_app_media"',
  "Supabase storage public-read policy must be replaced with signed-url-compatible visibility rules.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100037_private_public_media_storage.sql"),
  "bucket_id in ('profile-photos', 'post-media', 'story-media', 'service-media', 'event-media')",
  "Supabase private media storage policy must cover all app media buckets.",
);
requireSourceIncludes(
  path.join("apps", "web", "app", "admin", "page.tsx"),
  "async function getAdminStoragePreviewUrl",
  "Admin storage previews must use signed URLs when app media buckets are private.",
);
requireSourceNotMatches(
  path.join("apps", "web", "app", "admin", "page.tsx"),
  /getPublicUrl\(/,
  "Admin storage previews must not rely on permanent public storage URLs when app media buckets are private.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "return fetchSupabaseMediaAssetMap(rows.map((row) => row.media_asset_id)",
  "Rork live message fetch must resolve private message media through the signed media asset map.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "social.ts"),
  "media_uri: payload.mediaAssetId ? null : payload.mediaUri ?? null",
  "Rork live message sends must not persist expiring signed URLs for private message media.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "store", "auth-store.ts"),
  "await clearStoredPushRegistration(currentUserId);",
  "Mobile sign out must clear the user's stored push registration.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "profile", "settings.tsx"),
  "await clearStoredPushRegistration(liveCurrentUserId, { registerDevice: isLiveMode }).catch(() => null);",
  "Rork sign out must clear the user's stored push registration in the captured live/local mode.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "swipe", "index.tsx"),
  "getDailyDatingLimits(membershipQuery.data, !isLiveMode && currentUser.premium)",
  "Rork live swipe limits must use real membership rows, not legacy local premium flags.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "user-profile.tsx"),
  "? hasActivePaidMembership(membershipQuery.data)",
  "Rork live premium profile access must use real membership rows, not legacy local premium flags.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "user-profile.tsx"),
  "getDailyDatingLimits(membershipQuery.data, !isLiveMode && currentUser.premium)",
  "Rork live user-profile dating limits must use real membership rows, not legacy local premium flags.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "profile", "index.tsx"),
  'dataSourceMode === "live"\n    ? hasActivePaidMembership(membershipQuery.data)',
  "Rork live own-profile premium badge must use real membership rows, not legacy local premium flags.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  "const connectionPairFilter = [",
  "Rork profile connections must treat requester and receiver as one symmetric connection pair.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "profiles.ts"),
  ".or(connectionPairFilter)",
  "Rork profile connection removal and reconnection must work for either participant.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  'supabase.from("profiles").update({ profile_visibility: next.profileVisibility ?? "everyone" }).eq("user_id", currentUserId)',
  "Rork live profile visibility settings must sync user_settings visibility to the public profiles gate.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "profile", "settings.tsx"),
  "const canSelectPremiumVisibility = !isLiveMode || hasActiveMembership;",
  "Rork live quick settings must not allow premium-only visibility without an active paid membership.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  "Premium visibility requires an active paid membership.",
  "Rork live detailed settings must not allow premium-only visibility without an active paid membership.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  'return "Everyone";',
  "Rork live settings must read an empty gender preference array as Everyone, not as Women.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "swipe-filters.tsx"),
  'const GENDER_OPTIONS = ["Everyone", "Women", "Men"];',
  "Rork swipe filters must expose the supported Everyone, Women, and Men filter values.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "settings-detail.tsx"),
  '["Everyone", "Women", "Men"]',
  "Rork settings detail dating preferences must expose the supported Everyone, Women, and Men filter values.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "lib", "api", "settings.ts"),
  'if (label === "Non-binary") return ["non-binary"];',
  "Rork live settings must persist the Non-binary gender filter into Supabase dating_preferences.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "swipe", "index.tsx"),
  'if (gender === "non-binary") return "Everyone";',
  "Rork swipe defaults for non-binary users must not force a binary dating preference.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100038_premium_visibility_membership_guard.sql"),
  "Premium profile visibility requires an active paid membership.",
  "Supabase must reject premium-only visibility without an active paid membership.",
);
requireSourceIncludes(
  path.join("supabase", "migrations", "202607100038_premium_visibility_membership_guard.sql"),
  "sync_profile_visibility_from_user_settings",
  "Supabase must sync user_settings profile visibility into profiles for the public profile gate.",
);
requireSourceIncludes(
  path.join("scripts", "supabase-production-data-readiness-check.cjs"),
  "premium_visibility_without_paid_membership",
  "Supabase data readiness must detect premium-only visibility without active paid membership.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "const removedPushDevices = await removePushDevicesForUser(authUser.userId);",
  "API account deletion must remove fallback push devices for deleted users.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Account deletion did not invalidate push-device listing for the deleted user",
  "API smoke must verify that deleted accounts cannot list push devices.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not load auth user",
  "API smoke must verify that deleted-account tokens cannot load auth user state.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not load current user",
  "API smoke must verify that deleted-account tokens cannot load current user state.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not update current user",
  "API smoke must verify that deleted-account tokens cannot update current user state.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account admin token should not read admin reports",
  "API smoke must verify that deleted-account admin tokens cannot read admin reports.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account admin token should not update admin services",
  "API smoke must verify that deleted-account admin tokens cannot mutate admin services.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "Admin user validation failed",
  "Admin request validation must check current backend user state, not only the JWT role.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not update settings preferences",
  "API smoke must verify that deleted-account tokens cannot keep mutating user-owned settings.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not register push devices",
  "API smoke must verify that deleted-account tokens cannot register push devices.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not remove push devices",
  "API smoke must verify that deleted-account tokens cannot remove push devices.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not upload media",
  "API smoke must verify that deleted-account tokens cannot upload media.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not save items",
  "API smoke must verify that deleted-account tokens cannot create saved items.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not load saved items",
  "API smoke must verify that deleted-account tokens cannot read saved items.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Service provider did not return pending payment listing status",
  "API smoke must verify that new service provider listings are not returned as paid/active.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Service provider detail did not persist pending payment listing status",
  "API smoke must verify that service provider detail preserves payment-pending listing status.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not start membership checkout",
  "API smoke must verify that deleted-account tokens cannot start membership checkout.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not restore membership",
  "API smoke must verify that deleted-account tokens cannot restore membership.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not load notifications",
  "API smoke must verify that deleted-account tokens cannot read notifications.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not mark notifications read",
  "API smoke must verify that deleted-account tokens cannot mutate notification read state.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not load conversations",
  "API smoke must verify that deleted-account tokens cannot read conversations.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not send messages",
  "API smoke must verify that deleted-account tokens cannot send messages.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not update message requests",
  "API smoke must verify that deleted-account tokens cannot update message requests.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Accepted message request created a message without conversationId",
  "API smoke must verify that accepted message requests create conversation-backed messages.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "routes", "api.ts"),
  "conversationId: conversation.id",
  "Cleanup smoke must recreate seed messages with conversationId values.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Cleanup smoke recreated seed messages without conversationId",
  "API smoke must verify cleanup smoke preserves seed message conversation links.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "emptyConversations",
  "Database readiness must detect empty chat conversations before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "invalidActiveMediaUrls",
  "Database readiness must detect published media assets with invalid URLs before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "orphanActiveMediaAssets",
  "Database readiness must detect published media assets that point to unavailable parent entities before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "orphanSavedItems",
  "Database readiness must detect saved items that point to unavailable entities before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "orphanOpenReports",
  "Database readiness must detect open reports that point to unavailable entities before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "orphanNotifications",
  "Database readiness must detect notifications that point to unavailable entities before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "socialEdgesWithHiddenAccounts",
  "Database readiness must detect social and dating rows that involve hidden accounts before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "publicContentOwnedByHiddenAccounts",
  "Database readiness must detect published content owned by hidden accounts before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "invalidActiveProfilePhotos",
  "Database readiness must detect invalid active profile photos before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "usersWithDuplicateActivePrimaryPhotos",
  "Database readiness must detect duplicate active primary profile photos before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "commercialRowsWithUnavailableOwners",
  "Database readiness must detect commercial rows tied to hidden accounts or hidden services before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "expiredCommercialRows",
  "Database readiness must detect expired active commercial rows before production.",
);
requireSourceNotMatches(
  path.join("scripts", "frontend-production-env-check.cjs"),
  /loadDotEnvFile\(path\.join\(process\.cwd\(\),\s*["']apps["'],\s*["']mobile["'],\s*["']\.env["']\)\)/,
  "Frontend production env check must not inherit legacy apps/mobile env for the active Rork launch path.",
);
requireSourceIncludes(
  path.join("scripts", "frontend-production-env-check.cjs"),
  "loadDotEnvFile(path.join(process.cwd(), \"rork-2026-main\", \"expo\", \".env\"))",
  "Frontend production env check must read the Rork Expo .env fallback before validating production settings.",
);
requireSourceNotMatches(
  path.join("scripts", "frontend-live-data-path-check.cjs"),
  /loadDotEnv\(path\.join\(root,\s*["']apps["'],\s*["']mobile["'],\s*["']\.env["']\)\)/,
  "Frontend live data path check must not inherit legacy apps/mobile env for the active Rork launch path.",
);
requireSourceIncludes(
  path.join("scripts", "frontend-live-data-path-check.cjs"),
  'loadDotEnv(path.join(root, "rork-2026-main", "expo", ".env"))',
  "Frontend live data path check must validate the active Rork Expo env.",
);
requireSourceIncludes(
  ".replit",
  "scripts/replit-api-start.sh",
  "Replit deployment must start the API from scripts/replit-api-start.sh, not the removed Expo start script.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "invalidServiceCategoryLinks",
  "Database readiness must detect services and categories linked to inactive service categories before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "engagementRowsWithUnavailableParents",
  "Database readiness must detect engagement rows tied to hidden content or hidden accounts before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "chatRowsWithHiddenAccounts",
  "Database readiness must detect chat rows that involve hidden accounts before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "db-readiness-check.ts"),
  "messagesWithUnavailableSharedEntities",
  "Database readiness must detect messages sharing unavailable entities before production.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not follow profiles",
  "API smoke must verify that deleted-account tokens cannot follow profiles.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not connect with profiles",
  "API smoke must verify that deleted-account tokens cannot connect with profiles.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create reports",
  "API smoke must verify that deleted-account tokens cannot create reports.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create feed posts",
  "API smoke must verify that deleted-account tokens cannot create feed posts.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not comment on feed posts",
  "API smoke must verify that deleted-account tokens cannot comment on feed posts.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not like feed posts",
  "API smoke must verify that deleted-account tokens cannot like feed posts.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create questions",
  "API smoke must verify that deleted-account tokens cannot create questions.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not answer questions",
  "API smoke must verify that deleted-account tokens cannot answer questions.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create services",
  "API smoke must verify that deleted-account tokens cannot create services.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create service provider profiles",
  "API smoke must verify that deleted-account tokens cannot create service provider profiles.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not create events",
  "API smoke must verify that deleted-account tokens cannot create events.",
);
requireSourceIncludes(
  path.join("apps", "api", "src", "smoke.ts"),
  "Deleted account token should not RSVP to events",
  "API smoke must verify that deleted-account tokens cannot RSVP to events.",
);

if (failures.length > 0) {
  console.error("Implementation integrity check failed.");
  for (const failure of failures) {
    console.error(`${failure.file}:${failure.line} ${failure.name}: ${failure.value}`);
  }
  process.exit(1);
}

console.log("Implementation integrity check passed: no unfinished markers or broken runtime guards found.");
