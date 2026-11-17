const { createReadStream, existsSync, statSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { extname, join, normalize } = require("node:path");
const { createServer } = require("node:http");

function loadPlaywright() {
  try {
    return require("playwright");
  } catch {
    return require("../../../rork-2026-main/expo/node_modules/playwright");
  }
}

const { chromium } = loadPlaywright();

const distDir = join(__dirname, "..", "dist");
const requestedPort = Number(process.env.MOBILE_ROUTE_SMOKE_PORT ?? 0);
let baseUrl = process.env.MOBILE_ROUTE_SMOKE_BASE_URL ?? "";

const blockedConsolePatterns = [
  /Cannot read properties/i,
  /ReferenceError/i,
  /TypeError/i,
  /Unhandled/i,
  /Invariant Violation/i,
  /Route .* does not exist/i,
];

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

function assertDistReady() {
  if (!existsSync(join(distDir, "index.html"))) {
    console.warn("apps/mobile/dist/index.html is missing; building web dist before route smoke...");
    const result = spawnSync(process.execPath, [join(__dirname, "web-smoke.cjs")], {
      cwd: join(__dirname, ".."),
      stdio: "inherit",
      env: process.env,
    });

    if ((result.status ?? 1) !== 0 || !existsSync(join(distDir, "index.html"))) {
      throw new Error("apps/mobile/dist/index.html is missing after web dist build.");
    }
  }
}

function createStaticServer() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", baseUrl || "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname);
    const safePath = normalize(pathname)
      .replace(/^([/\\])+/, "")
      .replace(/^(\.\.(\\|\/|$))+/, "");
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
    server.listen(requestedPort, "127.0.0.1", () => {
      const address = server.address();
      if (!baseUrl && address && typeof address === "object") {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      resolve(server);
    });
  });
}

async function textPreview(page) {
  const text = await page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
  return text.slice(0, 260);
}

async function bodyText(page) {
  return page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
}

async function goto(page, route) {
  await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForTimeout(900);
}

async function assertText(page, pattern) {
  const text = await bodyText(page);
  if (/Unmatched Route|Page could not be found/i.test(text)) {
    throw new Error(`Route rendered Expo unmatched route page; got: ${text.slice(0, 260)}`);
  }
  if (/A softer personalized social home|Sign in or create an account/i.test(text)) {
    throw new Error(`Route is still auth-gated; got: ${text.slice(0, 260)}`);
  }
  if (!pattern.test(text)) {
    throw new Error(`Expected text to match ${pattern}; got: ${text.slice(0, 260)}`);
  }
}

async function assertAuthText(page, pattern) {
  const text = await bodyText(page);
  if (!pattern.test(text)) {
    throw new Error(`Expected auth text to match ${pattern}; got: ${text.slice(0, 260)}`);
  }
}

async function seedDemoSession(page) {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "KurdLove-auth-store",
      JSON.stringify({
        state: {
          user: {
            uid: "demo-user",
            email: "demo@kurdlove.app",
            displayName: "Roshna Amin",
            onboardingComplete: true,
          },
        },
        version: 0,
      })
    );
  });
}

async function startDemoSession(page) {
  await seedDemoSession(page);
  await goto(page, "/");
  const authText = await textPreview(page);
  if (!/A softer personalized social home|Login|Sign up/i.test(authText)) {
    return;
  }

  const demoCard = page
    .getByRole("button", {
      name: /Enter KurdLove|Community Tour|Events Tour|Services Tour|Start featured flow|Open featured start|Start presenter mode|Open presenter mode/i,
    })
    .first();
  if (await demoCard.count()) {
    const disabled = await demoCard.evaluate((node) => node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled"));
    if (!disabled) {
      await demoCard.click({ timeout: 15_000 });
    }
  } else {
    await page.getByText(/Enter KurdLove|Community Tour|Events Tour|Services Tour/i).first().click({ timeout: 15_000 });
  }
  const textAfterDemoClick = await textPreview(page);
  if (/Login|Sign up/i.test(textAfterDemoClick)) {
    await page.getByTestId("auth-email").fill("demo@kurdlove.app");
    await page.getByTestId("auth-password").fill("demo-password");
    await page.getByTestId("auth-submit").click({ timeout: 15_000 });
  }
  await page.waitForTimeout(1600);
  await assertText(page, /Feed|KurdLove Feed|Forum|Match|Events|Services/i);
}

async function assertUnauthenticatedDeepLinksRedirect(browser, results) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const protectedRoutes = [
    "/",
    "/profile",
    "/service/s1",
    "/person/1",
    "/post/1",
    "/settings",
    "/messages/service-contact?serviceId=s1",
  ];

  try {
    for (const route of protectedRoutes) {
      try {
        await goto(page, route);
        await assertAuthText(page, /A softer personalized social home|Login|Sign up|Enter KurdLove/i);
        results.push({ route: `unauth:${route}`, status: "ok", textPreview: await textPreview(page) });
      } catch (error) {
        results.push({ route: `unauth:${route}`, status: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    }
  } finally {
    await context.close();
  }
}

(async () => {
  assertDistReady();
  const server = await createStaticServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && blockedConsolePatterns.some((pattern) => pattern.test(message.text()))) {
      consoleErrors.push(message.text());
    }
  });

  const routes = [
    { route: "/", text: /Feed|KurdLove Feed|Forum|Match|Events|Services/i },
    { route: "/feed", text: /Feed|KurdLove Feed|Forum|Match|Events|Services/i },
    { route: "/search", text: /Search|people|services|events|threads/i },
    { route: "/ask", text: /Forum|Question|thread|Start a thread/i },
    { route: "/people", text: /Match|people|Connect|Pass/i },
    { route: "/swipe", text: /Match|people|Connect|Pass/i },
    { route: "/dating", text: /Match|people|Connect|Pass/i },
    { route: "/events", text: /Events|Start event|upcoming/i },
    { route: "/services", text: /Services|Add service|trusted/i },
    { route: "/discover", text: /Services|Add service|trusted/i },
    { route: "/profile", text: /Profile|Edit profile|Saved|Settings/i },
    { route: "/saved", text: /Saved|shortlist|saved/i },
    { route: "/notifications", text: /Notifications|signals|alerts/i },
    { route: "/alerts", text: /Notifications|signals|alerts/i },
    { route: "/settings", text: /Settings|Account|Privacy|Support/i },
    { route: "/create/post", text: /Create Story|Feed composer|Publish/i },
    { route: "/create/question", text: /Question|Start thread|Ask/i },
    { route: "/create/event", text: /Event|Start event|Publish/i },
    { route: "/create/service", text: /Service|Add service|Publish/i },
    { route: "/post/1", text: /Story|Comment|Roshna|Post/i },
    { route: "/question/q1", text: /Thread|Forum detail|Question|Answers/i },
    { route: "/event/e1", text: /Event|RSVP|Attendees|Kurdish/i },
    { route: "/service/s1", text: /Service|Local business|Open Map/i },
    { route: "/provider/s1", text: /Provider|Service profile|Open Map/i },
    { route: "/person/1", text: /Person|Community member|Profile|Message|Connect/i },
    { route: "/messages/service-contact?serviceId=s1", text: /Message Provider|Service contact|Conversation preview|Send a message/i },
    { route: "/profile/edit", text: /Edit Profile|Your name|Save/i },
    { route: "/moderation/report", text: /Report|Safety|reason/i },
    { route: "/moderation/block", text: /Block|Safety|profile/i },
    { route: "/settings/account", text: /Account|session|Email/i },
    { route: "/settings/privacy", text: /Privacy|visibility|data/i },
    { route: "/settings/blocked", text: /Blocked|profiles|Safety/i },
    { route: "/settings/support", text: /Support|Help|contact/i },
    { route: "/settings/legal", text: /Legal|Privacy|Terms/i },
    { route: "/settings/notifications", text: /Notification Settings|notification channels|Inbox focus/i },
    { route: "/settings/location", text: /Location|Oslo|Norway/i },
    { route: "/settings/language", text: /Language|English|Kurdish/i },
    { route: "/settings/appearance", text: /Appearance|Theme|system/i },
    { route: "/settings/purpose", text: /Primary Purpose|purpose|prioritize/i },
    { route: "/settings/safety-center", text: /Safety Center|report|block/i },
    { route: "/settings/faq", text: /FAQ|question|answer/i },
    { route: "/settings/about", text: /About|KurdLove|version/i },
    { route: "/settings/getting-started", text: /Getting Started|start|profile/i },
    { route: "/settings/guidelines", text: /Guidelines|community|respect/i },
    { route: "/settings/whats-new", text: /What's New|updates|KurdLove/i },
    { route: "/settings/feedback", text: /Send Feedback|Product feedback/i },
    { route: "/settings/feedback-log", text: /Feedback Log|feedback/i },
    { route: "/settings/qa", text: /QA|signoff|checklist/i },
    { route: "/settings/inspector", text: /Inspector|active backend|dataset/i },
    { route: "/settings/snapshot", text: /Snapshot|structured export|summary/i },
  ];

  const results = [];
  try {
    await startDemoSession(page);

    for (const item of routes) {
      try {
        await goto(page, item.route);
        await assertText(page, item.text);
        results.push({ route: item.route, status: "ok", textPreview: await textPreview(page) });
      } catch (error) {
        results.push({ route: item.route, status: "failed", error: error instanceof Error ? error.message : String(error) });
      }
    }

    await assertUnauthenticatedDeepLinksRedirect(browser, results);
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  const failures = results.filter((result) => result.status !== "ok");
  if (consoleErrors.length > 0) {
    failures.push({ route: "console", status: "failed", error: consoleErrors.slice(0, 5).join("\n") });
  }

  console.log(JSON.stringify({ status: failures.length ? "failed" : "ok", baseUrl, results, failures }, null, 2));
  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
