const { chromium } = require("@playwright/test");
const { spawnSync } = require("node:child_process");
const { createReadStream, existsSync, readFileSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join, normalize } = require("node:path");
const { inspectAuthBoundary } = require("./web-auth-boundary.cjs");
const { createOnboardingFixturePage } = require("./web-onboarding-fixture.cjs");

let baseUrl = process.env.RORK_ROUTE_SMOKE_BASE_URL ?? "http://127.0.0.1:8095";
let parsedBaseUrl = new URL(baseUrl);
const routeSmokeAccessMode = process.env.RORK_ROUTE_SMOKE_ACCESS ?? "signed-out";
const expectAuthGate = process.env.RORK_ROUTE_SMOKE_EXPECT_AUTH_GATE === "true" || routeSmokeAccessMode === "signed-out";
const shouldStartMockApi = process.env.RORK_ROUTE_SMOKE_MOCK_API === "true";
const mockApiBaseUrl = process.env.RORK_ROUTE_SMOKE_MOCK_API_BASE_URL ?? "http://127.0.0.1:8195";
const mockApiMode = process.env.RORK_ROUTE_SMOKE_MOCK_API_MODE ?? "empty";
const routeSmokeLanguage = process.env.RORK_ROUTE_SMOKE_LANGUAGE ?? "";
const routeFilter = (process.env.RORK_ROUTE_SMOKE_ROUTES ?? "").split(",").map((route) => route.trim()).filter(Boolean);
const viewportWidth = readPositiveInteger("RORK_ROUTE_SMOKE_VIEWPORT_WIDTH", 390);
const viewportHeight = readPositiveInteger("RORK_ROUTE_SMOKE_VIEWPORT_HEIGHT", 844);
const distDir = join(__dirname, "..", "dist");
const i18nDir = join(__dirname, "..", "lib", "i18n");
const localSmokeHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const contentTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function normalizeTranslationLookup(value) {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("en")
    .replace(/[’‘]/g, "'")
    .replace(/\.{3}|…/g, "")
    .replace(/[^\p{L}\p{N}{}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTranslatedSources(filePath) {
  const source = readFileSync(filePath, "utf8");
  const translated = new Set();
  const pairPattern = /"((?:\\.|[^"\\])*)"\s*:\s*"((?:\\.|[^"\\])*)"\s*,?/g;
  let match;
  while ((match = pairPattern.exec(source)) !== null) {
    const english = JSON.parse(`"${match[1]}"`);
    const localized = JSON.parse(`"${match[2]}"`);
    if (/[\u0600-\u06ff\u0750-\u077f]/u.test(localized)) {
      translated.add(normalizeTranslationLookup(english));
    }
  }
  return translated;
}

function extractDynamicPatterns(filePath) {
  const source = readFileSync(filePath, "utf8");
  const patterns = [];
  const pattern = /\[\s*(\/(?:\\.|[^/\n])+\/[dgimsuvy]*)\s*,/g;
  let match;
  while ((match = pattern.exec(source)) !== null) {
    patterns.push(Function(`"use strict"; return (${match[1]});`)());
  }
  return patterns;
}

const translatedSources = new Set([
  ...extractTranslatedSources(join(i18nDir, "soraniLegacy.generated.ts")),
  ...extractTranslatedSources(join(i18nDir, "soraniManual.ts")),
]);
const dynamicTranslationPatterns = extractDynamicPatterns(join(i18nDir, "soraniDynamic.ts"));

function findUntranslatedUiFragments(fragments) {
  const untranslated = new Set();
  for (const rawFragment of fragments) {
    const fragment = rawFragment.replace(/\s+/g, " ").trim();
    if (!/[A-Za-z]{2,}/.test(fragment)) continue;
    const normalizedFragment = normalizeTranslationLookup(fragment);
    const exactLeak = translatedSources.has(normalizedFragment);
    const embeddedLeaks = [];
    if (!exactLeak) {
      const paddedFragment = ` ${normalizedFragment} `;
      for (const translatedSource of translatedSources) {
        if (translatedSource.length < 10) continue;
        if (paddedFragment.includes(` ${translatedSource} `)) embeddedLeaks.push(translatedSource);
      }
    }
    const dynamicLeak = dynamicTranslationPatterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(fragment);
    });
    if (exactLeak || dynamicLeak || embeddedLeaks.length > 0) untranslated.add(fragment);
  }
  return [...untranslated].sort();
}

function readPositiveInteger(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function isBaseUrlReachable() {
  try {
    const response = await fetch(baseUrl);
    return response.ok;
  } catch {
    return false;
  }
}

function assertDistReady() {
  if (process.env.RORK_ROUTE_SMOKE_SKIP_BUILD === "true" && existsSync(join(distDir, "index.html"))) {
    return;
  }
  console.warn("Building web dist before route smoke to avoid stale route output...");
  const result = spawnSync(process.execPath, [join(__dirname, "web-smoke.cjs")], {
    cwd: join(__dirname, ".."),
    stdio: "inherit",
    env: {
      ...process.env,
      ...(routeSmokeAccessMode === "local" ? {
        RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS: "true",
        RORK_WEB_SMOKE_ENABLE_E2E_AUTH: "true",
        RORK_WEB_SMOKE_REQUIRE_AUTH: "false",
      } : {}),
    },
  });

  if ((result.status ?? 1) !== 0 || !existsSync(join(distDir, "index.html"))) {
    throw new Error("rork-2026-main/expo/dist/index.html is missing after web dist build.");
  }
}

function createStaticServerIfNeeded() {
  const hostname = parsedBaseUrl.hostname.replace(/^\[|\]$/g, "");
  if (!localSmokeHosts.has(hostname)) {
    throw new Error(`RORK_ROUTE_SMOKE_BASE_URL is not reachable and cannot be auto-started for non-local host: ${baseUrl}`);
  }
  assertDistReady();

  const port = Number(parsedBaseUrl.port || (parsedBaseUrl.protocol === "https:" ? 443 : 80));
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", baseUrl);
    const pathname = decodeURIComponent(url.pathname);
    const safePath = normalize(pathname).replace(/^(\.\.(\\|\/|$))+/, "");
    let filePath = join(distDir, safePath);

    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(distDir, "index.html");
    }

    const ext = extname(filePath);
    res.writeHead(200, { "Content-Type": contentTypes[ext] ?? "application/octet-stream" });
    const stream = createReadStream(filePath);
    stream.once("error", () => {
      if (!res.headersSent) {
        res.writeHead(503, { "Content-Type": "text/plain" });
      }
      res.end("Static smoke asset is not available. Rebuild dist and retry.");
    });
    stream.pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, hostname, () => resolve(server));
  });
}

async function createStaticServerOnAvailableLocalPort() {
  const configuredBaseUrl = new URL(baseUrl);
  const configuredPort = Number(configuredBaseUrl.port || (configuredBaseUrl.protocol === "https:" ? 443 : 80));
  const host = configuredBaseUrl.hostname;
  const protocol = configuredBaseUrl.protocol;
  const firstFallbackPort = configuredPort + 1;

  for (let port = firstFallbackPort; port < firstFallbackPort + 20; port += 1) {
    baseUrl = `${protocol}//${host}:${port}`;
    parsedBaseUrl = new URL(baseUrl);
    try {
      return await createStaticServerIfNeeded();
    } catch (error) {
      if (!(error && error.code === "EADDRINUSE")) {
        throw error;
      }
    }
  }

  throw new Error(`Could not find a free local port for Rork route smoke after ${configuredPort}.`);
}
const routes = [
  "/welcome",
  "/auth",
  "/legal-consent",
  "/onboarding-profile",
  "/",
  "/feed",
  "/discover",
  "/services",
  "/dating",
  "/alerts",
  "/search",
  "/notifications?filter=unread",
  "/settings",
  "/profile",
  "/profile/settings",
  "/settings/notifications",
  "/settings/privacy",
  "/settings/legal",
  "/settings/guidelines",
  "/settings/help",
  "/settings-detail?section=subscription",
  "/settings-detail?section=verification",
  "/settings-detail?section=notifications",
  "/settings-detail?section=language",
  "/settings-detail?section=location",
  "/settings-detail?section=dating",
  "/settings-detail?section=display",
  "/settings-detail?section=safety",
  "/settings-detail?section=blocked",
  "/settings-detail?section=safety-center",
  "/settings-detail?section=legal",
  "/settings-detail?section=privacy",
  "/settings-detail?section=terms",
  "/settings-detail?section=delete-account",
  "/photo-access",
  "/safety",
  "/create-post",
  "/create-event",
  "/create-question",
  "/create-service-profile",
  "/edit-service-profile?providerId=55555555-5555-4555-8555-000000000002",
  "/edit-service-catalogue?providerId=55555555-5555-4555-8555-000000000002",
  "/edit-service-images?providerId=55555555-5555-4555-8555-000000000002",
  "/prepare-service-edit?providerId=55555555-5555-4555-8555-000000000002",
  "/service-listing?providerId=55555555-5555-4555-8555-000000000002",
  "/event-attendance?eventId=55555555-5555-4555-8555-000000000002",
  "/event-waitlist?eventId=55555555-5555-4555-8555-000000000002",
  "/event-updates?eventId=55555555-5555-4555-8555-000000000002",
  "/events",
  "/my-events",
  "/my-services",
  "/service-map",
  "/service-profile?providerId=p1",
  "/swipe",
  "/swipe-filters",
  "/incoming-likes",
  "/message-requests",
  "/messages",
  "/messages/chat?userId=2",
  "/messages/requests",
  "/chat?userId=2&userName=Naz",
  "/premium",
  "/modal",
  "/edit-profile",
  "/questions",
  "/social-list?mode=followers&userId=1",
  "/social-list?mode=following&userId=1",
  "/social-list?mode=posts&userId=1",
  "/story-viewer?storyId=s1",
  "/chat-detail?userId=2&userName=Naz",
  "/report?type=post&id=p1",
  "/post-detail?postId=p1",
  "/event-detail?eventId=e1",
  "/question-detail?questionId=q1",
  "/user-profile?userId=1",
  "/admin-dashboard",
  "/admin/services",
  "/admin/events",
  "/admin/users",
  "/admin/moderation",
];

const signedOutRoutes = [
  "/welcome",
  "/auth",
  "/admin-dashboard",
  "/admin/services",
  "/admin/events",
  "/admin/users",
  "/admin/moderation",
];

const defaultRoutes = routeSmokeAccessMode === "signed-out" ? signedOutRoutes : routes;
const routesToCheck = routeFilter.length > 0 ? routes.filter((route) => routeFilter.includes(route)) : defaultRoutes;
if (routeFilter.length > 0 && routesToCheck.length !== routeFilter.length) {
  const unknownRoutes = routeFilter.filter((route) => !routes.includes(route));
  throw new Error(`RORK_ROUTE_SMOKE_ROUTES contains unknown routes: ${unknownRoutes.join(", ")}`);
}

const blockedConsolePatterns = [
  /Cannot read properties/i,
  /ReferenceError/i,
  /TypeError/i,
  /Unhandled/i,
  /Invariant Violation/i,
  /Route .* does not exist/i,
  /404Page Not Found/i,
];

async function readPageHealth(page) {
  return page.locator("body").evaluate((body) => {
    const text = body.innerText?.replace(/\s+/g, " ").trim() ?? "";
    const textFragments = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let textNode = walker.nextNode();
    while (textNode) {
      const element = textNode.parentElement;
      const tag = element?.tagName;
      if (element && !["SCRIPT", "STYLE", "NOSCRIPT"].includes(tag ?? "")) {
        const style = window.getComputedStyle(element);
        if (style.display !== "none" && style.visibility !== "hidden" && !element.closest("[aria-hidden='true']")) {
          const value = textNode.nodeValue?.replace(/\s+/g, " ").trim();
          if (value) textFragments.push(value);
        }
      }
      textNode = walker.nextNode();
    }
    return {
      htmlLength: body.innerHTML.length,
      text,
      buttonCount: body.querySelectorAll("[role='button'],button,a").length,
      inputCount: body.querySelectorAll("input,textarea,[contenteditable='true']").length,
      horizontalOverflow: Math.max(
        body.scrollWidth,
        document.documentElement.scrollWidth
      ) > window.innerWidth + 2,
      scrollWidth: Math.max(body.scrollWidth, document.documentElement.scrollWidth),
      viewportWidth: window.innerWidth,
      documentDirection: document.documentElement.dir,
      documentLanguage: document.documentElement.lang,
      textFragments,
    };
  });
}

async function seedSmokeSession(page) {
  await page.addInitScript(({ accessMode, language }) => {
    if (language) {
      window.localStorage.setItem("app_language", language);
    }
    if (accessMode === "local") {
      window.localStorage.setItem(
        "kurdlove_access_state",
        JSON.stringify({ role: "member", dataSourceMode: "local" })
      );
      window.localStorage.removeItem("kurdlove.authToken");
    } else if (accessMode === "live") {
      window.localStorage.setItem(
        "kurdlove_access_state",
        JSON.stringify({ role: "member", dataSourceMode: "live" })
      );
      window.localStorage.setItem("kurdlove.authToken", "header.payload.signature");
    } else {
      window.localStorage.removeItem("kurdlove_access_state");
      window.localStorage.removeItem("kurdlove.authToken");
    }
  }, { accessMode: routeSmokeAccessMode, language: routeSmokeLanguage });
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
    "Content-Type": "application/json",
  });
  res.end(JSON.stringify(payload));
}

function createLiveApiServer() {
  const apiUrl = new URL(mockApiBaseUrl);
  const hostname = apiUrl.hostname.replace(/^\[|\]$/g, "");
  const port = Number(apiUrl.port || 80);
  const now = new Date().toISOString();
  const currentUser = {
    id: "u1",
    name: "Live Empty User",
    username: "live.empty",
    age: 29,
    location: "Oslo, Norway",
    bio: "Live empty-state QA profile.",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=200&q=80",
    photos: ["https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=600&q=80"],
    occupation: "QA Reviewer",
    interests: ["Kurdish culture"],
    gender: "female",
    verified: true,
    role: "member",
  };
  const freeMembership = {
    membership: {
      id: "membership-empty-u1",
      userId: "u1",
      plan: "free",
      status: "inactive",
      createdAt: now,
      updatedAt: now,
    },
  };
  const preferences = {
    data: {
      userId: "u1",
      language: "English",
      city: "Oslo, Norway",
      profileVisibility: "everyone",
      ageRange: "24-34",
      distance: "25 km",
      genderPreference: "Women",
      intent: "Serious relationship",
      notifications: {},
      hiddenProfileIds: [],
      blockedProfileIds: [],
      updatedAt: now,
    },
  };

  const server = createServer((req, res) => {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? "/", mockApiBaseUrl);
    const path = url.pathname;

    if (path === "/api/auth/me") return sendJson(res, 200, { user: { id: "u1", email: "empty@example.com", displayName: "Live Empty User", onboardingComplete: true, role: "member" } });
    if (mockApiMode === "error") {
      return sendJson(res, 500, { message: "Mock API forced server error" });
    }

    if (path === "/api/current-user") return sendJson(res, 200, { user: currentUser });
    if (path === "/api/profiles") return sendJson(res, 200, { profiles: [] });
    if (path === "/api/settings/preferences") return sendJson(res, 200, preferences);
    if (path === "/api/membership") return sendJson(res, 200, freeMembership);
    if (path === "/api/notifications" || path === "/api/notifications/read") return sendJson(res, 200, { data: [] });
    if (path === "/api/feed") return sendJson(res, 200, { data: [] });
    if (path === "/api/services/categories") return sendJson(res, 200, { categories: [] });
    if (path === "/api/services/providers") return sendJson(res, 200, { providers: [] });
    if (path === "/api/events") return sendJson(res, 200, { events: [] });
    if (path === "/api/questions") return sendJson(res, 200, { data: [] });
    if (path === "/api/messages/conversations") return sendJson(res, 200, { data: [] });
    if (path === "/api/message-requests") return sendJson(res, 200, { data: [] });
    if (path === "/api/saved") return sendJson(res, 200, { data: [] });
    if (path === "/api/dating-actions") return sendJson(res, 200, { data: [] });
    if (path === "/api/reports") return sendJson(res, 200, { data: [] });

    if (/^\/api\/profiles\/[^/]+\/social$/.test(path)) return sendJson(res, 200, { data: [] });
    if (/^\/api\/services\/providers\/[^/]+\/reviews$/.test(path)) return sendJson(res, 200, { reviews: [] });
    if (/^\/api\/messages\/[^/]+$/.test(path)) return sendJson(res, 200, { data: [] });
    if (/^\/api\/feed\/[^/]+\/comments$/.test(path)) return sendJson(res, 200, { data: [] });
    if (/^\/api\/questions\/[^/]+\/answers$/.test(path)) return sendJson(res, 200, { data: [] });

    return sendJson(res, 404, { message: "Mock API empty-state route not found" });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, hostname, () => resolve(server));
  });
}

(async () => {
  let server = null;
  let apiServer = null;
  if (shouldStartMockApi) {
    process.env.EXPO_PUBLIC_RORK_API_BASE_URL = mockApiBaseUrl;
    apiServer = await createLiveApiServer();
  }
  if (!await isBaseUrlReachable()) {
    try {
      server = await createStaticServerIfNeeded();
    } catch (error) {
      if (error && error.code === "EADDRINUSE") {
        server = await createStaticServerOnAvailableLocalPort();
      } else {
        throw error;
      }
    }
  }
  const browser = await chromium.launch({ headless: true });
  const defaultPage = await browser.newPage({ viewport: { width: viewportWidth, height: viewportHeight } });
  await seedSmokeSession(defaultPage);
  const failures = [];
  const results = [];

  for (const route of routesToCheck) {
    const onboarding = routeSmokeAccessMode === "local" && route === "/onboarding-profile"
      ? await createOnboardingFixturePage(browser, baseUrl, {
        viewport: { width: viewportWidth, height: viewportHeight }, language: routeSmokeLanguage,
      }) : null;
    const page = onboarding?.page || defaultPage;
    const url = new URL(route, baseUrl).toString();
    const consoleErrors = [];
    const pageErrors = [];
    const onConsole = (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    };
    const onPageError = (error) => {
      pageErrors.push(error instanceof Error ? error.message : String(error));
    };
    page.on("console", onConsole);
    page.on("pageerror", onPageError);

    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      if (onboarding) await onboarding.ready();
      else await page.waitForTimeout(700);
      const health = await readPageHealth(page);
      const blockingErrors = [...consoleErrors, ...pageErrors].filter((message) => blockedConsolePatterns.some((pattern) => pattern.test(message)));
      const isBlank = health.htmlLength < 1_000 || health.text.length < 20;
      const hasExpoNotFound = /unmatched route|route not found|this screen does not exist|404\s*Page Not Found|Page Not Found/i.test(health.text);
      const boundary = inspectAuthBoundary({ requestedUrl: url, renderedUrl: page.url(), expectAuthGate });
      const isUnexpectedAuthGate = boundary.unexpectedAuthGate;
      const isUnexpectedWelcomeGate = isUnexpectedAuthGate && boundary.welcomeGate;
      const hasIncorrectDirection = routeSmokeLanguage === "ckb" && health.documentDirection !== "rtl";
      const hasIncorrectLanguage = routeSmokeLanguage === "ckb" && health.documentLanguage !== "ckb";
      const untranslatedUiFragments = routeSmokeLanguage === "ckb"
        ? findUntranslatedUiFragments(health.textFragments)
        : [];

      results.push({
        route,
        title: await page.title(),
        textPreview: health.text.slice(0, 140),
        buttonCount: health.buttonCount,
        inputCount: health.inputCount,
        consoleErrors: blockingErrors.length,
        pageErrors,
        authGate: boundary.authGate,
        welcomeGate: boundary.welcomeGate,
        renderedPath: boundary.renderedPath,
        missingAuthGate: boundary.missingAuthGate,
        unexpectedOrigin: boundary.unexpectedOrigin,
        horizontalOverflow: health.horizontalOverflow,
        scrollWidth: health.scrollWidth,
        viewportWidth: health.viewportWidth,
        documentDirection: health.documentDirection,
        documentLanguage: health.documentLanguage,
        untranslatedUiFragments,
      });

      if (isBlank || hasExpoNotFound || isUnexpectedAuthGate || boundary.missingAuthGate || boundary.unexpectedOrigin || blockingErrors.length > 0 || health.horizontalOverflow || hasIncorrectDirection || hasIncorrectLanguage || untranslatedUiFragments.length > 0) {
        failures.push({
          route,
          isBlank,
          hasExpoNotFound,
          isUnexpectedAuthGate,
          isUnexpectedWelcomeGate,
          missingAuthGate: boundary.missingAuthGate,
          unexpectedOrigin: boundary.unexpectedOrigin,
          renderedPath: boundary.renderedPath,
          consoleErrors: blockingErrors.slice(0, 5),
          pageErrors,
          horizontalOverflow: health.horizontalOverflow,
          scrollWidth: health.scrollWidth,
          viewportWidth: health.viewportWidth,
          documentDirection: health.documentDirection,
          documentLanguage: health.documentLanguage,
          hasIncorrectDirection,
          hasIncorrectLanguage,
          untranslatedUiFragments,
          textPreview: health.text.slice(0, 240),
        });
      }
    } catch (error) {
      failures.push({
        route,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      if (onboarding) await onboarding.close();
    }
  }

  await browser.close();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (apiServer) {
    await new Promise((resolve) => apiServer.close(resolve));
  }

  console.log(JSON.stringify({
    status: failures.length ? "failed" : "ok",
    baseUrl,
    viewport: { width: viewportWidth, height: viewportHeight },
    results,
    failures,
  }, null, 2));

  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
