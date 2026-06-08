const { chromium } = require("@playwright/test");
const { spawnSync } = require("node:child_process");
const { createReadStream, existsSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join, normalize } = require("node:path");

let baseUrl = process.env.RORK_ROUTE_SMOKE_BASE_URL ?? "http://127.0.0.1:8095";
let parsedBaseUrl = new URL(baseUrl);
const distDir = join(__dirname, "..", "dist");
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

async function isBaseUrlReachable() {
  try {
    const response = await fetch(baseUrl);
    return response.ok;
  } catch {
    return false;
  }
}

function assertDistReady() {
  if (existsSync(join(distDir, "index.html"))) {
    return;
  }

  console.warn("rork-2026-main/expo/dist/index.html is missing; building web dist before route smoke...");
  const result = spawnSync(process.execPath, [join(__dirname, "web-smoke.cjs")], {
    cwd: join(__dirname, ".."),
    stdio: "inherit",
    env: process.env,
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
  "/create-post",
  "/create-event",
  "/create-question",
  "/create-service-profile",
  "/events",
  "/service-map",
  "/service-profile?providerId=p1",
  "/swipe",
  "/swipe-filters",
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
    const text = body.textContent?.replace(/\s+/g, " ").trim() ?? "";
    return {
      htmlLength: body.innerHTML.length,
      text,
      buttonCount: body.querySelectorAll("[role='button'],button,a").length,
      inputCount: body.querySelectorAll("input,textarea,[contenteditable='true']").length,
    };
  });
}

async function seedSmokeSession(page) {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "kurdlove_access_state",
      JSON.stringify({ role: "super_admin", dataSourceMode: "demo" })
    );
    window.localStorage.removeItem("kurdlove.authToken");
  });
}

(async () => {
  let server = null;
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await seedSmokeSession(page);
  const failures = [];
  const results = [];

  for (const route of routes) {
    const url = new URL(route, baseUrl).toString();
    const consoleErrors = [];
    const onConsole = (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    };
    page.on("console", onConsole);

    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await page.waitForTimeout(1_500);
      const health = await readPageHealth(page);
      const blockingErrors = consoleErrors.filter((message) => blockedConsolePatterns.some((pattern) => pattern.test(message)));
      const isBlank = health.htmlLength < 1_000 || health.text.length < 20;
      const hasExpoNotFound = /unmatched route|route not found|this screen does not exist/i.test(health.text);
      const isUnexpectedAuthGate = route !== "/auth" && /Create your account|Welcome back|Sign in to continue/i.test(health.text);

      results.push({
        route,
        title: await page.title(),
        textPreview: health.text.slice(0, 140),
        buttonCount: health.buttonCount,
        inputCount: health.inputCount,
        consoleErrors: blockingErrors.length,
      });

      if (isBlank || hasExpoNotFound || isUnexpectedAuthGate || blockingErrors.length > 0) {
        failures.push({
          route,
          isBlank,
          hasExpoNotFound,
          isUnexpectedAuthGate,
          consoleErrors: blockingErrors.slice(0, 5),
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
    }
  }

  await browser.close();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log(JSON.stringify({ status: failures.length ? "failed" : "ok", baseUrl, results, failures }, null, 2));

  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
