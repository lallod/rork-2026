const fs = require("node:fs");
const path = require("node:path");

const roots = ["apps/mobile", "rork-2026-main/expo", "apps/api/src"];
const extensions = new Set([".ts", ".tsx"]);
const ignoredDirectories = new Set([".expo", ".next", "dist", "node_modules", "scripts"]);
const ignoredFiles = new Set([
  path.normalize("apps/api/src/smoke.ts"),
  path.normalize("apps/api/src/production-smoke.ts"),
  path.normalize("apps/api/src/seed.ts"),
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

function requireSourceIncludes(file, expected, message) {
  const source = fs.readFileSync(file, "utf8");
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

function collectObjectIds(file) {
  const source = fs.readFileSync(file, "utf8");
  return new Set([...source.matchAll(/\bid:\s*["']([^"']+)["']/g)].map((match) => match[1]));
}

function checkRorkMockNotificationEntityRefs() {
  const mocksRoot = path.join("rork-2026-main", "expo", "mocks");
  const idsByType = {
    post: collectObjectIds(path.join(mocksRoot, "posts.ts")),
    event: collectObjectIds(path.join(mocksRoot, "events.ts")),
    question: collectObjectIds(path.join(mocksRoot, "questions.ts")),
    service: collectObjectIds(path.join(mocksRoot, "services.ts")),
    profile: collectObjectIds(path.join(mocksRoot, "users.ts")),
  };
  const notificationsFile = path.join(mocksRoot, "notifications.ts");
  const source = fs.readFileSync(notificationsFile, "utf8");
  const notificationBlocks = source.match(/\{[\s\S]*?\bid:\s*["']n[^"']+["'][\s\S]*?\}/g) ?? [];

  for (const block of notificationBlocks) {
    const id = block.match(/\bid:\s*["']([^"']+)["']/)?.[1];
    const entityType = block.match(/\bentityType:\s*["']([^"']+)["']/)?.[1];
    const entityId = block.match(/\bentityId:\s*["']([^"']+)["']/)?.[1];
    if (!id || !entityType || !entityId) {
      continue;
    }

    const validIds = idsByType[entityType];
    if (validIds && !validIds.has(entityId)) {
      failures.push({
        file: notificationsFile,
        line: lineNumberForIndex(source, source.indexOf(block)),
        name: "invalid mock notification entity ref",
        value: `${id} points to missing ${entityType}:${entityId}`,
      });
    }
  }
}

for (const root of roots) {
  for (const file of walk(root)) {
    if (ignoredFiles.has(path.normalize(file))) {
      continue;
    }

    const source = fs.readFileSync(file, "utf8");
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

checkRorkMockNotificationEntityRefs();

requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "(feed)", "index.tsx"),
  "<StoriesRow localStories={localDraftStoriesQuery.data ?? []} showDemoStories={!usingLiveFeed} />",
  "Feed stories must pass showDemoStories={!usingLiveFeed} so live feed does not show demo stories.",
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
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "story-viewer.tsx"),
  "...(isLiveMode ? [] : mockStories.filter((s) => !s.isOwn).filter(canShowStory)),",
  "Story viewer must not append mockStories while dataSourceMode is live.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "story-viewer.tsx"),
  "enabled: !isLiveMode && !isProfilePhotoStory && Boolean(storyId),",
  "Story viewer must not fetch local story detail while dataSourceMode is live.",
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
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  "const profileTargetUserId = notification.entityType === \"profile\" && notification.entityId",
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
  path.join("rork-2026-main", "expo", "app", "(tabs)", "notifications", "index.tsx"),
  "if (notification.type === \"service\" || notification.entityType === \"service\")",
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
  path.join("rork-2026-main", "expo", "app", "create-service-profile.tsx"),
  "listingStatus: \"pending_payment\",",
  "Local service listing previews must show payment-pending status until listing billing is connected.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "create-event.tsx"),
  "function PickerField({ label, value, onChangeText, placeholder, mode, testID, disabled = false }",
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
  path.join("apps", "api", "src", "smoke.ts"),
  "Past event date did not return 400",
  "API smoke must verify that past event dates are rejected.",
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
  "return subscribeToAuthSessionExpired(() => {",
  "Rork access context must subscribe to expired-session events so 401 responses leave live mode immediately.",
);
requireSourceIncludes(
  path.join("apps", "mobile", "store", "auth-store.ts"),
  "await clearStoredPushRegistration(currentUserId);",
  "Mobile sign out must clear the user's stored push registration.",
);
requireSourceIncludes(
  path.join("rork-2026-main", "expo", "app", "(tabs)", "profile", "settings.tsx"),
  "await clearStoredPushRegistration(liveCurrentUserId).catch(() => null);",
  "Rork sign out must clear the user's stored push registration.",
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
