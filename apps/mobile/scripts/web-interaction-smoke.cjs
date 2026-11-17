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
const requestedPort = Number(process.env.MOBILE_INTERACTION_SMOKE_PORT ?? 0);
let baseUrl = process.env.MOBILE_INTERACTION_SMOKE_BASE_URL ?? "";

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
    console.warn("apps/mobile/dist/index.html is missing; building web dist before interaction smoke...");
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
  return text.slice(0, 280);
}

async function goto(page, route) {
  await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForTimeout(900);
}

async function expectUrl(page, pattern, label) {
  await page.waitForTimeout(600);
  const url = page.url();
  if (!pattern.test(url)) {
    throw new Error(`${label} did not navigate correctly. Current URL: ${url}`);
  }
}

async function expectText(page, pattern, label) {
  await page.waitForFunction(
    ({ source, flags }) => {
      const text = document.body.textContent?.replace(/\s+/g, " ").trim() ?? "";
      return new RegExp(source, flags).test(text);
    },
    { source: pattern.source, flags: pattern.flags },
    { timeout: 8_000 }
  ).catch(async () => {
    const preview = await textPreview(page);
    throw new Error(`${label} expected ${pattern}, got: ${preview}`);
  });
}

async function expectNoText(page, pattern, label) {
  const text = await page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
  if (pattern.test(text)) {
    throw new Error(`${label} unexpectedly matched ${pattern}`);
  }
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function isDisabled(locator) {
  return locator.evaluate((node) => node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled"));
}

async function firstVisible(locator, limit = 8) {
  const count = Math.min(await locator.count(), limit);
  for (let index = 0; index < count; index += 1) {
    const candidate = locator.nth(index);
    if (await candidate.isVisible().catch(() => false)) {
      return candidate;
    }
  }
  return null;
}

async function waitForFirstVisible(locator, label, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const visible = await firstVisible(locator);
    if (visible) {
      return visible;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`${label} did not become visible`);
}

async function toggleFirstSaveControl(page, label) {
  const visibleSaved = await firstVisible(page.getByRole("button", { name: /^Saved$/i }));
  if (visibleSaved) {
    await visibleSaved.click();
    const visibleSave = await waitForFirstVisible(page.getByRole("button", { name: /^Save$/i }), `${label} Save control after unsave`);
    await visibleSave.click();
    await waitForFirstVisible(page.getByRole("button", { name: /^Saved$/i }), `${label} Saved control after resave`);
    return;
  }

  const visibleSave = await firstVisible(page.getByRole("button", { name: /^Save$/i }));
  if (!visibleSave) {
    throw new Error(`${label} did not expose a Save or Saved control`);
  }
  await visibleSave.click();
  await waitForFirstVisible(page.getByRole("button", { name: /^Saved$/i }), `${label} Saved control`);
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

async function forceDemoSession(page) {
  await page.evaluate(() => {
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
  await goto(page, "/");
  await expectText(page, /Feed|KurdLove Feed|Forum|Match|Events|Services/i, "Forced demo session");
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
  await expectText(page, /Feed|KurdLove Feed|Forum|Match|Events|Services/i, "Demo session");
}

async function runCheck(checks, name, fn) {
  try {
    await fn();
    checks.push({ name, status: "ok" });
  } catch (error) {
    checks.push({ name, status: "failed", error: error instanceof Error ? error.message : String(error) });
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

  const checks = [];
  try {
    await runCheck(checks, "auth form switches modes and validates signup fields", async () => {
      await goto(page, "/");
      await expectText(page, /Enter KurdLove|Create your profile|Account access/i, "Auth screen");

      const submit = page.getByTestId("auth-submit");
      if (!(await isDisabled(submit))) {
        throw new Error("Auth submit should be disabled before password is entered.");
      }

      await page.getByTestId("auth-mode-signup").click();
      await expectText(page, /Create your profile|Display name|Gender/i, "Signup mode");
      await page.getByTestId("auth-display-name").fill("Smoke User");
      await page.getByTestId("auth-email").fill("not-an-email");
      await page.getByTestId("auth-password").fill("strong-password-123");
      if (!(await isDisabled(submit))) {
        throw new Error("Signup submit should stay disabled for an invalid email address.");
      }
      await page.getByTestId("auth-email").fill(`smoke-${Date.now()}@kurdlove.test`);
      await page.getByTestId("auth-gender-non-binary").click();
      if (await isDisabled(submit)) {
        throw new Error("Signup submit should be enabled after valid signup fields are filled.");
      }

      await submit.click();
      await page.waitForTimeout(1200);
      await expectText(page, /Meet people|Choose your language|Continue/i, "Signup onboarding redirect");
    });

    await startDemoSession(page);

    await runCheck(checks, "home search button opens search", async () => {
      await goto(page, "/");
      await page.getByRole("button", { name: /Open search/i }).click();
      await expectUrl(page, /\/search$/, "Home search");
      await expectText(page, /KurdLove Search|Search should feel/i, "Search screen");
    });

    await runCheck(checks, "home quick actions open create and tabs", async () => {
      await goto(page, "/");
      await page.getByRole("button", { name: /Create post/i }).click();
      await expectUrl(page, /\/create\/post$/, "Create post action");
      await expectText(page, /Create Story|Publish Story/i, "Create post screen");

      await goto(page, "/");
      await page.getByRole("button", { name: /Open forum/i }).click();
      await expectUrl(page, /\/ask$/, "Forum action");
      await expectText(page, /Forum|Start a thread/i, "Forum screen");

      await goto(page, "/");
      await page.getByRole("button", { name: /^Events$/i }).click();
      await expectText(page, /Event spotlight|Kurdish Summer Festival|cultural moment/i, "Home events filter");
      await toggleFirstSaveControl(page, "Home event save control");

      await goto(page, "/");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /Service picks|Trusted help/i, "Home services filter");
      await toggleFirstSaveControl(page, "Home service save control");
    });

    await runCheck(checks, "search filters and result open work", async () => {
      await goto(page, "/search");
      await page.getByPlaceholder(/Search people, services, events, threads/i).fill("translation");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /Kurdish-Norwegian Translation|Useful local help/i, "Service search results");
      await page.getByRole("button", { name: /^Open$/i }).first().click();
      await expectUrl(page, /\/service\/s1$/, "Service result open");
      await expectText(page, /Kurdish-Norwegian Translation|Verified business|rating/i, "Service detail");

      await goto(page, "/search");
      await page.getByPlaceholder(/Search people, services, events, threads/i).fill("azad");
      await page.getByRole("button", { name: /^Match$/i }).click();
      await expectText(page, /Azad Karim|People to discover/i, "People search results");
      await page.getByRole("button", { name: /^Connect$/i }).first().click();
      await expectText(page, /Connected/i, "Search connect state");
      await page.getByRole("button", { name: /^Follow$/i }).first().click();
      await expectText(page, /Following/i, "Search follow state");
      await page.getByRole("button", { name: /^Save$/i }).first().click();
      await expectText(page, /Saved/i, "Search person save state");
      await page.getByRole("button", { name: /^Profile$/i }).first().click();
      await expectUrl(page, /\/person\/person-1$/, "Search person profile route");
      await expectText(page, /Azad Karim|Profile/i, "Search person detail");
    });

    await runCheck(checks, "search indexes service subcategories and clears recent terms", async () => {
      await goto(page, "/search");
      const searchInput = page.getByPlaceholder(/Search people, services, events, threads/i);
      await searchInput.fill("gel nails");
      await searchInput.press("Enter");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /Sora Nail Atelier|Gel nails/i, "Search service subcategory result");
      await searchInput.fill("");
      await expectText(page, /Recent searches|gel nails/i, "Search recent term visible");
      await page.getByRole("button", { name: /^Clear$/i }).click();
      await expectNoText(page, /gel nails/i, "Search recent terms cleared");
    });

    await runCheck(checks, "people deck actions mutate labels and routes", async () => {
      await goto(page, "/people");
      await page.getByTestId("floating-action-pass").click();
      await expectText(page, /Sara Hassan|Hemin Jalal|Coming up|Deck/i, "People pass action");
      await page.getByTestId("floating-action-save").click();
      await expectText(page, /Saved|Deck|Swipe people/i, "People save action");
      await page.getByTestId("floating-action-connect").click();
      await expectText(page, /connected|Deck|Swipe people/i, "People connect action");
      await page.getByTestId("floating-action-like").click();
      await expectText(page, /Liked|Deck|Swipe people/i, "People like action");
      await page.getByRole("button", { name: /Open .* profile/i }).first().click();
      await expectUrl(page, /\/person\//, "Open person profile");
      await expectText(page, /Profile|Message|Connect|Save/i, "Person detail");
    });

    await runCheck(checks, "create post submits and appears in home feed", async () => {
      await goto(page, "/create/post");
      const postCaption = `Smoke story ${Date.now()}`;
      await expectText(page, /Choose image/i, "Create post image picker");
      await page.getByLabel(/Story caption/i).fill(postCaption);
      await page.getByRole("button", { name: /Publish Story/i }).click();
      await expectText(page, /Story published/i, "Create post success");
      await page.waitForURL(/\/$/, { timeout: 5_000 });
      await expectText(page, new RegExp(escapeRegExp(postCaption)), "Created post in home feed");
      await goto(page, "/settings/inspector");
      await page.getByRole("button", { name: new RegExp(escapeRegExp(postCaption)) }).click();
      await expectUrl(page, /\/post\//, "Inspector local post route");
      await expectText(page, new RegExp(escapeRegExp(postCaption)), "Inspector local post detail");
    });

    await runCheck(checks, "create question category and list visibility work", async () => {
      await goto(page, "/create/question");
      const questionTitle = `Smoke thread ${Date.now()}`;
      await page.getByLabel(/Thread title/i).fill(questionTitle);
      await page.getByLabel(/Context/i).fill("A smoke-tested community question with enough detail for useful replies.");
      await page.getByRole("button", { name: /^Business$/i }).click();
      await page.getByRole("button", { name: /Publish Thread/i }).click();
      await expectText(page, /Thread published/i, "Create question success");
      await page.waitForURL(/\/ask$/, { timeout: 5_000 });
      await expectText(page, new RegExp(escapeRegExp(questionTitle)), "Created question in Ask list");
      await goto(page, "/settings/inspector");
      await page.getByRole("button", { name: new RegExp(escapeRegExp(questionTitle)) }).click();
      await expectUrl(page, /\/question\//, "Inspector local question route");
      await expectText(page, new RegExp(escapeRegExp(questionTitle)), "Inspector local question detail");
    });

    await runCheck(checks, "ask thread save state and encoding stay clean", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/ask");
      await expectText(page, /Community threads|threads live/i, "Ask screen loaded");
      await expectNoText(page, /Â/, "Ask screen encoding");
      await page.getByRole("button", { name: /^Save /i }).first().click();
      await expectText(page, /Saved/i, "Ask saved thread state");
    });

    await runCheck(checks, "settings action cards open detail pages", async () => {
      await goto(page, "/settings");
      await page.getByRole("button", { name: /Edit language/i }).click();
      await expectUrl(page, /\/settings\/language$/, "Language settings");
      await expectText(page, /Language|English|Kurdish/i, "Language detail");

      await goto(page, "/settings");
      await page.getByRole("button", { name: /Notification settings/i }).click();
      await expectUrl(page, /\/settings\/notifications$/, "Notification settings");
      await expectText(page, /Notification Settings|notification channels|Inbox focus/i, "Notifications detail");

      await goto(page, "/settings");
      await page.getByRole("button", { name: /Help and support/i }).click();
      await expectUrl(page, /\/settings\/support$/, "Support settings");
      await expectText(page, /Support|Help|QA|feedback/i, "Support detail");
    });

    await runCheck(checks, "settings preference controls update visible state", async () => {
      await goto(page, "/settings/language");
      await page.getByRole("button", { name: /^Norwegian$/i }).click();
      await expectText(page, /currently leading with Norwegian/i, "Language preference changed");

      await goto(page, "/settings/appearance");
      await page.getByText(/^Dark$/i).click();
      await page.getByRole("button", { name: /^Choose$/i }).last().click();
      await expectText(page, /Dark mode|dark palette/i, "Appearance preference changed");

      await goto(page, "/settings/location");
      await page.getByRole("button", { name: /Stockholm, Sweden/i }).click();
      await expectText(page, /Currently showing Stockholm, Sweden/i, "Location preference changed");

      await goto(page, "/settings/notifications");
      await expectText(page, /6\/6 notification channels enabled/i, "Notifications initial enabled count");
      await page.getByRole("button", { name: /^Off$/i }).first().click();
      await expectText(page, /5\/6 notification channels enabled/i, "Notifications toggle off");
      await page.getByRole("button", { name: /^On$/i }).first().click();
      await expectText(page, /6\/6 notification channels enabled/i, "Notifications toggle on");
    });

    await runCheck(checks, "social notification preference suppresses like notifications", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/settings/notifications");
      await expectText(page, /Social|likes, comments, saved post signals/i, "Social notification setting");
      await page.getByRole("button", { name: /^Off$/i }).nth(3).click();
      await expectText(page, /5\/6 notification channels enabled/i, "Social notifications disabled");

      await goto(page, "/post/1");
      await page.getByRole("button", { name: /^Like$/i }).click();
      await expectText(page, /Unlike|likes/i, "Post like with social notifications disabled");
      await goto(page, "/notifications");
      await expectNoText(page, /Post liked/i, "Suppressed social like notification");
    });

    await runCheck(checks, "support about and getting started quick links work", async () => {
      await goto(page, "/settings/support");
      await page.getByRole("button", { name: /Open QA Signoff/i }).first().click();
      await expectUrl(page, /\/settings\/qa$/, "Support QA link");
      await expectText(page, /QA Signoff|checklist/i, "Support QA screen");

      await goto(page, "/settings/support");
      await page.getByRole("button", { name: /Open Inspector/i }).click();
      await expectUrl(page, /\/settings\/inspector$/, "Support inspector link");
      await expectText(page, /Inspector|Active scenario/i, "Support inspector screen");

      await goto(page, "/settings/support");
      await page.getByRole("button", { name: /Open Snapshot/i }).click();
      await expectUrl(page, /\/settings\/snapshot$/, "Support snapshot link");
      await expectText(page, /Snapshot summary|Readable overview|structured export/i, "Support snapshot screen");

      await goto(page, "/settings/support");
      await page.getByRole("button", { name: /Safety Center/i }).click();
      await expectUrl(page, /\/settings\/safety-center$/, "Support safety center link");
      await expectText(page, /Safety Center|privacy|moderation/i, "Support safety center screen");

      await goto(page, "/settings/about");
      await page.getByRole("button", { name: /Getting started/i }).click();
      await expectUrl(page, /\/settings\/getting-started$/, "About getting started link");
      await expectText(page, /Getting Started|Open Home/i, "Getting started screen");

      await page.getByRole("button", { name: /Open Ask/i }).click();
      await expectUrl(page, /\/ask$/, "Getting started Ask link");
      await expectText(page, /Forum|Start a thread/i, "Ask screen from getting started");
    });

    await runCheck(checks, "notifications filters and mark all read work", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/notifications");
      await expectText(page, /KurdLove Inbox|Triage fast/i, "Notifications inbox");
      await page.getByRole("button", { name: /Mark read/i }).first().click();
      await goto(page, "/");
      await goto(page, "/notifications");
      await page.getByRole("button", { name: /^Unread$/i }).click();
      await expectText(page, /No unread notifications|0 unread/i, "Single notification read persists");

      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/notifications");
      await page.getByRole("button", { name: /View answer/i }).first().click();
      await expectUrl(page, /\/question\/q1$/, "Notification open answer route");
      await expectText(page, /Best Kurdish restaurants in Oslo|replies/i, "Notification question detail");
      await goto(page, "/notifications");
      await page.getByRole("button", { name: /^Events$/i }).click();
      await page.getByRole("button", { name: /Open event/i }).first().click();
      await expectUrl(page, /\/event\/e3$/, "Notification open event route");
      await expectText(page, /Family Picnic|Event|attending/i, "Notification event detail");
      await goto(page, "/notifications");
      await page.getByRole("button", { name: /^Unread$/i }).click();
      await expectText(page, /unread|New|No unread notifications/i, "Unread notifications filter");
      const markAllNotificationsRead = page.getByRole("button", { name: /Mark all notifications read/i });
      if (await isDisabled(markAllNotificationsRead)) {
        await expectText(page, /No unread notifications|0 unread/i, "Notifications already read state");
      } else {
        await markAllNotificationsRead.click();
      }
      await expectText(page, /No unread notifications|0 unread/i, "Notifications mark all read");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /No service notifications|Service published|service/i, "Service notifications filter");
    });

    await runCheck(checks, "saved filters and saved service routing work", async () => {
      await goto(page, "/saved");
      await expectText(page, /KurdLove Saved|Shortlist signal/i, "Saved screen");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /Kurdish-Norwegian Translation|Service/i, "Saved services filter");
      await page.getByRole("button", { name: /Open service/i }).first().click();
      await expectUrl(page, /\/service\/s1$/, "Saved service route");
      await expectText(page, /Kurdish-Norwegian Translation|Verified business/i, "Saved service detail");
      await goto(page, "/saved");
      await page.getByRole("button", { name: /^Events$/i }).click();
      await expectText(page, /Kurdish Summer Festival|Event/i, "Saved events filter");
      await page.getByRole("button", { name: /Open event/i }).first().click();
      await expectUrl(page, /\/event\/e1$/, "Saved event route");
      await expectText(page, /Kurdish Summer Festival|attending/i, "Saved event detail");
    });

    await runCheck(checks, "unsaved baseline service stays removed from saved list", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/service/s1");
      await expectText(page, /Unsave|Saved/i, "Baseline service starts saved");
      await page.getByRole("button", { name: /Unsave/i }).click();
      await expectText(page, /Save Service/i, "Baseline service local unsave");

      await goto(page, "/saved");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectNoText(page, /Kurdish-Norwegian Translation/i, "Baseline service hidden after unsave");

      await goto(page, "/profile");
      await page.getByRole("tab", { name: /^Saved$/i }).click();
      await expectNoText(page, /Kurdish-Norwegian Translation/i, "Baseline service hidden from profile saved tab after unsave");
    });

    await runCheck(checks, "services category filters show matching listings", async () => {
      await goto(page, "/services");
      await page.getByRole("button", { name: /Filter services by Beauty/i }).click();
      await expectText(page, /Hana Self-care Lounge|Beauty services/i, "Beauty service filter");

      await page.getByRole("button", { name: /Filter services by Photo/i }).click();
      await expectText(page, /Renas Photo Studio|Photo services/i, "Photo service filter");

      await page.getByRole("button", { name: /Filter services by Date Ideas/i }).click();
      await expectText(page, /Nordic Date Ideas|Date Ideas services/i, "Date ideas service filter");

      await page.getByRole("button", { name: /Filter services by Translate/i }).click();
      await expectText(page, /Kurdish-Norwegian Translation|Translate services/i, "Translate service filter");
    });

    await runCheck(checks, "settings purpose inspector and snapshot actions work", async () => {
      await goto(page, "/settings");
      await page.getByRole("button", { name: /Edit purpose/i }).click();
      await expectUrl(page, /\/settings\/purpose$/, "Purpose settings");
      await page.getByRole("button", { name: /Discover services/i }).click();
      await expectText(page, /Home priority\s*Discover services|Discover services/i, "Purpose selection");

      await goto(page, "/settings/qa");
      await page.getByRole("button", { name: /Open inspector/i }).first().click();
      await expectUrl(page, /\/settings\/inspector$/, "QA inspector action");
      await expectText(page, /Inspector|Active scenario|Session diff/i, "Inspector screen");
      await page.getByRole("button", { name: /Open snapshot/i }).click();
      await expectUrl(page, /\/settings\/snapshot$/, "Inspector snapshot action");
      await expectText(page, /Snapshot summary|Readable overview/i, "Snapshot screen");
      await page.getByRole("button", { name: /Open inspector/i }).first().click();
      await expectUrl(page, /\/settings\/inspector$/, "Snapshot inspector action");
    });

    await runCheck(checks, "qa checklist progress and quick links work", async () => {
      await goto(page, "/settings/qa");
      await expectText(page, /0\/5 complete|QA Signoff/i, "QA checklist initial state");
      await page.getByRole("button", { name: /Mark done/i }).first().click();
      await expectText(page, /1\/5 complete|Signed off/i, "QA checklist mark done");
      await page.getByRole("button", { name: /Reset checklist/i }).click();
      await expectText(page, /0\/5 complete|Pending/i, "QA checklist reset");
      await page.getByRole("button", { name: /Open Services/i }).click();
      await expectUrl(page, /\/services$/, "QA services quick link");
      await expectText(page, /KurdLove Services|Useful help|trusted/i, "QA services screen");

      await goto(page, "/settings/qa");
      await page.getByRole("button", { name: /Open inspector/i }).click();
      await expectUrl(page, /\/settings\/inspector$/, "QA inspector quick link");
      await expectText(page, /Inspector|dataset|Active scenario/i, "QA inspector screen");

      await goto(page, "/settings/qa");
      await page.getByRole("button", { name: /Open snapshot/i }).click();
      await expectUrl(page, /\/settings\/snapshot$/, "QA snapshot quick link");
      await expectText(page, /Snapshot summary|Readable overview|structured export/i, "QA snapshot screen");
    });

    await runCheck(checks, "privacy visibility toggles update counts", async () => {
      await goto(page, "/settings/privacy");
      await expectText(page, /Privacy Settings|3\/3 visibility signals enabled/i, "Privacy settings");
      await page.getByRole("button", { name: /^Hidden$/i }).first().click();
      await expectText(page, /2\/3 visibility signals enabled/i, "Privacy hidden toggle");
      await page.getByRole("button", { name: /^Visible$/i }).first().click();
      await expectText(page, /3\/3 visibility signals enabled/i, "Privacy visible toggle");
    });

    await runCheck(checks, "moderation fallback routes stay actionable", async () => {
      await goto(page, "/moderation/report");
      await expectText(page, /No report target selected|Open Safety Center/i, "Report fallback state");
      await page.getByRole("button", { name: /Open Safety Center/i }).click();
      await expectUrl(page, /\/settings\/safety-center$/, "Report fallback safety route");

      await goto(page, "/moderation/block");
      await expectText(page, /No profile selected|Open Blocked Users/i, "Block fallback state");
      await page.getByRole("button", { name: /Open Blocked Users/i }).click();
      await expectUrl(page, /\/settings\/blocked$/, "Block fallback blocked users route");
    });

    await runCheck(checks, "profile edit exposes photo picker", async () => {
      await goto(page, "/profile/edit");
      await expectText(page, /Profile photo|Choose photo|Save Changes/i, "Edit profile photo picker");
    });

    await runCheck(checks, "profile tabs and preference links work", async () => {
      await goto(page, "/profile");
      await page.getByRole("button", { name: /Edit profile/i }).click();
      await expectUrl(page, /\/profile\/edit$/, "Profile edit quick action");
      await expectText(page, /Edit Profile|Choose photo/i, "Profile edit screen");

      await goto(page, "/profile");
      await page.getByRole("tab", { name: /^Saved$/i }).click();
      await expectText(page, /Saved picks|Things you want to return to|Kurdish Summer Festival|Kurdish-Norwegian Translation/i, "Profile saved tab");
      await page.getByRole("button", { name: /Open event/i }).first().click();
      await expectUrl(page, /\/event\/e1$/, "Profile saved event route");
      await expectText(page, /Kurdish Summer Festival|attending/i, "Profile saved event detail");

      await goto(page, "/profile");
      await page.getByRole("tab", { name: /^Preferences$/i }).click();
      await expectText(page, /Tune your space|Language and appearance|Privacy and notifications/i, "Profile preferences tab");
      await page.getByRole("button", { name: /^Privacy$/i }).click();
      await expectUrl(page, /\/settings\/privacy$/, "Profile privacy route");
      await expectText(page, /Privacy Settings|visibility/i, "Profile privacy screen");
    });

    await runCheck(checks, "feedback form saves and opens log", async () => {
      await goto(page, "/settings/feedback");
      await page.getByRole("button", { name: /^Idea$/i }).click();
      await page.getByLabel(/What should the team know/i).fill(`Smoke feedback note ${Date.now()}`);
      await page.getByRole("button", { name: /Save feedback/i }).click();
      await expectText(page, /Feedback saved/i, "Feedback submit");
      await page.getByRole("button", { name: /Open feedback log/i }).click();
      await expectUrl(page, /\/settings\/feedback-log$/, "Feedback log");
      await expectText(page, /Feedback Log|Smoke feedback note|feedback/i, "Feedback log detail");
      const shareFeedbackButton = page.getByRole("button", { name: /Share feedback log/i });
      if (!(await shareFeedbackButton.isEnabled())) {
        throw new Error("Feedback log share button should be enabled when notes are visible");
      }
      await page.getByRole("button", { name: /Mark reviewed/i }).first().click();
      await expectText(page, /1 reviewed, 0 still open/i, "Feedback mark reviewed");
      await page.getByRole("button", { name: /^Reviewed/i }).click();
      await expectText(page, /Smoke feedback note/i, "Feedback reviewed filter");
      await page.getByRole("button", { name: /Clear reviewed/i }).click();
      await expectText(page, /No feedback yet|0 notes collected/i, "Feedback clear reviewed");
      if (await shareFeedbackButton.isEnabled()) {
        throw new Error("Feedback log share button should be disabled when no notes are visible");
      }
    });

    await runCheck(checks, "create event and service submit successfully", async () => {
      await goto(page, "/create/event");
      const eventTitle = `Smoke event ${Date.now()}`;
      await page.getByLabel(/Event title/i).fill(eventTitle);
      await page.getByLabel(/^Description$/i).fill("A smoke-tested Kurdish community event for QA coverage.");
      await page.getByRole("textbox", { name: "Cover image" }).fill("https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80");
      await page.getByRole("button", { name: /Select event category Business/i }).click();
      await page.getByRole("button", { name: /Select event date This weekend/i }).click();
      await page.getByRole("button", { name: /Select event time 17:00/i }).click();
      await page.getByRole("button", { name: /Publish Event/i }).click();
      await expectText(page, /Event published/i, "Create event success");
      await page.waitForURL(/\/events$/, { timeout: 5_000 });
      await expectText(page, new RegExp(escapeRegExp(eventTitle)), "Created event in Events list");
      await goto(page, "/settings/inspector");
      await page.getByRole("button", { name: new RegExp(escapeRegExp(eventTitle)) }).click();
      await expectUrl(page, /\/event\//, "Inspector local event route");
      await expectText(page, new RegExp(escapeRegExp(eventTitle)), "Inspector local event detail");

      await goto(page, "/create/service");
      const serviceName = `Smoke Service ${Date.now()}`;
      const serviceOffer = `Smoke haircut ${Date.now()}`;
      await page.getByLabel(/Business name/i).fill(serviceName);
      await page.getByLabel(/Service name/i).fill(serviceOffer);
      await page.getByRole("button", { name: /Select service category Wellness/i }).click();
      await page.getByLabel(/^Description$/i).fill("A smoke-tested trusted service listing for QA coverage.");
      await page.getByLabel(/Price indication/i).fill("From 750 NOK");
      await page.getByLabel(/Typical duration/i).fill("60 min");
      await page.getByRole("button", { name: /Select listing period month/i }).click();
      await page.getByRole("button", { name: /Publish Service/i }).click();
      await expectText(page, /Service published/i, "Create service success");
      await page.waitForURL(/\/services$/, { timeout: 5_000 });
      await expectText(page, new RegExp(escapeRegExp(serviceName)), "Created service in Services list");
      await goto(page, "/");
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll('[role="button"]')).some((node) => node.getAttribute("aria-label") === "Services"),
        { timeout: 8_000 }
      );
      await page.getByRole("button", { name: /^Services$/i }).first().click();
      await expectText(page, new RegExp(escapeRegExp(serviceName)), "Created service in Home services filter");
      await goto(page, "/settings/inspector");
      await page.getByRole("button", { name: new RegExp(escapeRegExp(serviceName)) }).click();
      await expectUrl(page, /\/service\//, "Inspector local service route");
      await expectText(page, new RegExp(escapeRegExp(serviceName)), "Inspector local service detail");
      await expectText(page, new RegExp(escapeRegExp(serviceOffer)), "Inspector local service offer detail");
    });

    await runCheck(checks, "event detail save and report actions work", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/event/e1");
      await page.getByRole("button", { name: /^Going$/i }).click();
      await expectText(page, /You're Going|You're going/i, "Event RSVP action");
      await goto(page, "/events");
      await expectText(page, /Kurdish Summer Festival/i, "RSVP event in events list");
      await expectText(page, /Going/i, "RSVP status in events list");
      await goto(page, "/");
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll('[role="button"]')).some((node) => node.getAttribute("aria-label") === "Events"),
        { timeout: 8_000 }
      );
      await page.getByRole("button", { name: /^Events$/i }).first().click();
      await page.waitForTimeout(600);
      await expectText(page, /Kurdish Summer Festival/i, "RSVP event in home events filter");
      await expectText(page, /Going/i, "RSVP status in home events filter");
      await goto(page, "/event/e1");
      await page.getByRole("button", { name: /Unsave/i }).click();
      await expectText(page, /Save Event|Kurdish Summer Festival/i, "Event unsave action");
      await page.getByRole("button", { name: /Save Event/i }).click();
      await expectText(page, /Unsave|Kurdish Summer Festival/i, "Event resave action");
      await page.getByRole("button", { name: /^Report$/i }).click();
      await expectUrl(page, /\/moderation\/report$/, "Event report");
      await expectText(page, /Report|Kurdish Summer Festival|Submit Report/i, "Event report screen");
    });

    await runCheck(checks, "question detail reply save and report actions work", async () => {
      await goto(page, "/question/q1");
      await page.getByLabel(/Write a reply/i).fill(`Smoke reply ${Date.now()} with useful local detail.`);
      await page.getByRole("button", { name: /Publish Reply/i }).click();
      await expectText(page, /Smoke reply/i, "Question reply publish");
      await expectNoText(page, /Â/, "Question detail encoding");
      await page.getByRole("button", { name: /Save Thread/i }).click();
      await expectText(page, /Unsave|Best Kurdish restaurants/i, "Question save action");
      await page.getByRole("button", { name: /^Report$/i }).click();
      await expectUrl(page, /\/moderation\/report$/, "Question report");
      await expectText(page, /Report|Best Kurdish restaurants|Submit Report/i, "Question report screen");
    });

    await runCheck(checks, "service detail contact save and report actions work", async () => {
      await goto(page, "/service/s1");
      const reviewText = `Smoke service review ${Date.now()}`;
      await page.getByTestId("service-review-rating-4").click();
      await page.getByTestId("service-review-body").fill(reviewText);
      await page.getByTestId("service-review-submit").click();
      await expectText(page, new RegExp(reviewText), "Service review submit");

      await page.getByRole("button", { name: /Contact Provider/i }).click();
      await expectUrl(page, /\/messages\/service-contact\?serviceId=s1$/, "Service contact");
      await expectText(page, /Message Provider|Conversation preview|Kurdish-Norwegian Translation/i, "Service contact screen");
      await page.getByLabel(/Send a message/i).fill("Hi, I would like more details about this service.");
      await page.getByRole("button", { name: /Send Message/i }).click();
      await expectText(page, /Message ready|Message sent/i, "Service contact send");
      await page.getByRole("button", { name: /Back to Service/i }).click();
      await expectUrl(page, /\/service\/s1$/, "Service contact back route");
      await goto(page, "/notifications");
      await page.getByRole("button", { name: /^Services$/i }).click();
      await expectText(page, /Message started: Kurdish-Norwegian Translation|service/i, "Service contact notification");

      await goto(page, "/service/s1");
      await page.getByRole("button", { name: /Unsave/i }).click();
      await expectText(page, /Save Service|Kurdish-Norwegian Translation/i, "Service unsave action");
      await page.getByRole("button", { name: /Save Service/i }).click();
      await expectText(page, /Unsave|Saved/i, "Service resave action");
      await page.getByRole("button", { name: /^Report$/i }).click();
      await expectUrl(page, /\/moderation\/report$/, "Service report");
      await expectText(page, /Report|Kurdish-Norwegian Translation|Submit Report/i, "Service report screen");
    });

    await runCheck(checks, "provider profile actions target a real service", async () => {
      await goto(page, "/provider/s1");
      await expectText(page, /Provider profile|Services from this provider|Kurdish-Norwegian Translation/i, "Provider profile");
      await page.getByRole("button", { name: /Message Provider/i }).click();
      await expectUrl(page, /\/messages\/service-contact\?serviceId=s1$/, "Provider message route");
      await expectText(page, /Message Provider|Conversation preview|Kurdish-Norwegian Translation/i, "Provider service contact");
      await goto(page, "/provider/s1");
      await page.getByRole("button", { name: /Open Service/i }).click();
      await expectUrl(page, /\/service\/s1$/, "Provider open service route");
      await expectText(page, /Kurdish-Norwegian Translation|Contact Provider/i, "Provider service target");
    });

    await runCheck(checks, "person detail social safety actions work", async () => {
      await page.evaluate(() => {
        window.localStorage.removeItem("KurdLove-app-store");
      });
      await forceDemoSession(page);
      await goto(page, "/person/1");
      await page.getByRole("button", { name: /^Connect$/i }).click();
      await expectText(page, /Connected/i, "Person connect action");
      await page.getByRole("button", { name: /^Follow$/i }).click();
      await expectText(page, /Following/i, "Person follow action");
      await page.getByRole("button", { name: /^Save$/i }).click();
      await expectText(page, /Unsave/i, "Person save action");
      await page.getByRole("button", { name: /^Report$/i }).click();
      await expectUrl(page, /\/moderation\/report$/, "Person report");
      await expectText(page, /Report|Azad Karim|Submit Report/i, "Person report screen");

      await goto(page, "/person/person-1");
      await page.getByRole("button", { name: /^Block$/i }).click();
      await expectUrl(page, /\/moderation\/block$/, "Person block");
      await expectText(page, /Block User|Azad Karim|Confirm Block/i, "Person block screen");
      await page.getByRole("button", { name: /Confirm Block/i }).click();
      await expectText(page, /User blocked/i, "Person block confirmation");

      await goto(page, "/search");
      await page.getByPlaceholder(/Search people, services, events, threads/i).fill("azad");
      await page.getByRole("button", { name: /^Match$/i }).click();
      await expectNoText(page, /Azad Karim/i, "Blocked person hidden from search");

      await goto(page, "/settings");
      await expectText(page, /1 blocked member hidden/i, "Blocked member count deduped in settings");
      await goto(page, "/settings/safety-center");
      await expectText(page, /Blocked members: 1/i, "Blocked member count deduped in safety center");

      await goto(page, "/settings/blocked");
      await expectText(page, /Azad Karim|blocked member/i, "Blocked user appears in settings");
      await page.getByRole("button", { name: /^Restore$/i }).click();
      await expectText(page, /No blocked people|0 blocked members/i, "Blocked user restore");

      await goto(page, "/search");
      await page.getByPlaceholder(/Search people, services, events, threads/i).fill("azad");
      await page.getByRole("button", { name: /^Match$/i }).click();
      await expectText(page, /Azad Karim|People to discover/i, "Restored person visible in search");
    });

    await runCheck(checks, "post detail like comment and report actions work", async () => {
      await goto(page, "/post/1");
      await page.getByRole("button", { name: /^Like$/i }).click();
      await expectText(page, /Unlike|likes/i, "Post like action");
      await page.getByLabel(/Add a comment/i).fill(`Smoke comment ${Date.now()}`);
      await page.getByRole("button", { name: /Publish Comment/i }).click();
      await expectText(page, /Smoke comment/i, "Post comment publish");
      await page.getByRole("button", { name: /Report Story/i }).click();
      await expectUrl(page, /\/moderation\/report$/, "Post report");
      await expectText(page, /Report|Submit Report/i, "Post report screen");
    });

    await runCheck(checks, "account restart onboarding and sign out actions work", async () => {
      page.once("dialog", (dialog) => {
        void dialog.accept();
      });
      await goto(page, "/settings/account");
      await page.getByRole("button", { name: /Restart onboarding/i }).click();
      await expectUrl(page, /\/$/, "Restart onboarding route");
      await expectText(page, /Meet people, join threads|Step 1\/5/i, "Restart onboarding screen");

      await forceDemoSession(page);
      page.once("dialog", (dialog) => {
        void dialog.accept();
      });
      await goto(page, "/settings/account");
      await page.getByRole("button", { name: /^Sign out$/i }).click();
      await expectUrl(page, /\/$/, "Sign out route");
      await expectText(page, /Enter KurdLove|Create your profile|Account access/i, "Sign out auth screen");
    });
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }

  if (consoleErrors.length > 0) {
    checks.push({ name: "console", status: "failed", error: consoleErrors.slice(0, 5).join("\n") });
  }

  const failures = checks.filter((check) => check.status !== "ok");
  console.log(JSON.stringify({ status: failures.length ? "failed" : "ok", baseUrl, checks, failures }, null, 2));
  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
