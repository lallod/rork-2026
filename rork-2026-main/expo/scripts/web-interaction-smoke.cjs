const { chromium, expect } = require("@playwright/test");
const { createOnboardingFixturePage } = require("./web-onboarding-fixture.cjs");
const { spawnSync } = require("node:child_process");
const { createReadStream, existsSync, mkdirSync, readFileSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join, normalize } = require("node:path");

let baseUrl = process.env.RORK_INTERACTION_SMOKE_BASE_URL ?? "http://127.0.0.1:8094";
let parsedBaseUrl = new URL(baseUrl);
const interactionSmokeAccessMode = process.env.RORK_INTERACTION_SMOKE_ACCESS ?? "signed-out";
const interactionSmokeLanguage = process.env.RORK_INTERACTION_SMOKE_LANGUAGE ?? "";
const localMessageProject = process.env.RORK_INTERACTION_SMOKE_MESSAGE_PROJECT || "https://jajzwkfwuoxkvisvznet.supabase.co";
const localMessageKeys = {
  project: localMessageProject,
  threads: "kurdlove:local-message-threads:v2:" + JSON.stringify([localMessageProject]),
  requests: "kurdlove:local-message-requests:v2:" + JSON.stringify([localMessageProject]),
};
const shouldStartMockApi = process.env.RORK_INTERACTION_SMOKE_MOCK_API === "true";
const mockApiBaseUrl = process.env.RORK_INTERACTION_SMOKE_MOCK_API_BASE_URL ?? "http://127.0.0.1:8295";
const runLiveWriteErrorChecks = process.env.RORK_INTERACTION_SMOKE_LIVE_WRITE_ERRORS === "true";
const runLiveActionErrorChecks = process.env.RORK_INTERACTION_SMOKE_LIVE_ACTION_ERRORS === "true";
const runLiveManagementErrorChecks = process.env.RORK_INTERACTION_SMOKE_LIVE_MANAGEMENT_ERRORS === "true";
const runLiveSafetyErrorChecks = process.env.RORK_INTERACTION_SMOKE_LIVE_SAFETY_ERRORS === "true";
const interactionSmokeFilter = (process.env.RORK_INTERACTION_SMOKE_FILTER ?? "").trim().toLowerCase();
const interactionSmokeNames = (process.env.RORK_INTERACTION_SMOKE_NAMES ?? "")
  .split("||")
  .map((name) => name.trim().toLowerCase())
  .filter(Boolean);
const interactionSmokeCompact = process.env.RORK_INTERACTION_SMOKE_COMPACT === "true";
const viewportWidth = readPositiveInteger("RORK_INTERACTION_SMOKE_VIEWPORT_WIDTH", 390);
const viewportHeight = readPositiveInteger("RORK_INTERACTION_SMOKE_VIEWPORT_HEIGHT", 844);
const interactionSmokeShardTotal = readPositiveInteger("RORK_INTERACTION_SMOKE_SHARD_TOTAL", 1);
const interactionSmokeShardIndex = Math.min(
  readPositiveInteger("RORK_INTERACTION_SMOKE_SHARD_INDEX", 1) - 1,
  interactionSmokeShardTotal - 1
);
const signedOutInteractionPatterns = [
  /auth register validation and login switch/i,
  /mobile operator routes stay web-only/i,
];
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
    if (/[\u0600-\u06ff\u0750-\u077f]/u.test(localized)) translated.add(normalizeTranslationLookup(english));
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
const interactionUserContentPatterns = [
  /^(?:Keep my ordinary conversation draft\.|Keep my shared post draft too\.|New text after the shared post was sent\.)$/,
  /smoke/i,
  /complete profile used for isolated release qa/i,
  /^I value family, Kurdish culture, kind conversations, and building a meaningful future\.?$/i,
  /^Haircut \/ Beard trim$/i,
  /^Facial cleanse \/ Skin care$/i,
  /^Professional and welcoming\.?$/i,
  /Kurdish Music Jam Session/i,
  /^Music, dance, family activities, and Kurdish food\.?$/i,
  /^Oslo, Norway\s*-/i,
];

function findUntranslatedUiFragments(fragments) {
  const untranslated = new Set();
  for (const rawFragment of fragments) {
    const fragment = rawFragment.replace(/\s+/g, " ").trim();
    if (!/[A-Za-z]{2,}/.test(fragment)) continue;
    if (interactionUserContentPatterns.some((pattern) => pattern.test(fragment))) continue;
    const normalizedFragment = normalizeTranslationLookup(fragment);
    const exactLeak = translatedSources.has(normalizedFragment);
    let embeddedLeak = false;
    if (!exactLeak) {
      const paddedFragment = ` ${normalizedFragment} `;
      for (const translatedSource of translatedSources) {
        if (translatedSource.length >= 10 && paddedFragment.includes(` ${translatedSource} `)) {
          embeddedLeak = true;
          break;
        }
      }
    }
    const dynamicLeak = dynamicTranslationPatterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(fragment);
    });
    if (exactLeak || embeddedLeak || dynamicLeak) untranslated.add(fragment);
  }
  return [...untranslated].sort();
}

async function assertLocalizedPage(page) {
  if (interactionSmokeLanguage !== "ckb") return;
  const health = await page.evaluate(() => {
    const fragments = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      const style = parent ? window.getComputedStyle(parent) : null;
      const rect = parent?.getBoundingClientRect();
      const isVisible = Boolean(
        parent
        && style
        && rect
        && style.display !== "none"
        && style.visibility !== "hidden"
        && Number.parseFloat(style.opacity || "1") > 0
        && rect.width > 0
        && rect.height > 0
        && rect.bottom >= 0
        && rect.right >= 0
        && rect.top <= window.innerHeight
        && rect.left <= window.innerWidth
      );
      if (isVisible && parent && !["SCRIPT", "STYLE", "NOSCRIPT"].includes(parent.tagName) && parent.getAttribute("aria-hidden") !== "true") {
        const value = node.nodeValue?.replace(/\s+/g, " ").trim();
        if (value) fragments.push(value);
      }
      node = walker.nextNode();
    }
    return { direction: document.documentElement.dir, language: document.documentElement.lang, fragments };
  });
  if (health.direction !== "rtl" || health.language !== "ckb") {
    throw new Error(`Expected Sorani RTL document, got dir=${health.direction || "unset"} lang=${health.language || "unset"}`);
  }
  const leaks = findUntranslatedUiFragments(health.fragments);
  if (leaks.length > 0) throw new Error(`Untranslated Sorani interaction UI: ${leaks.slice(0, 8).join(" | ")}`);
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

function isLocalSmokeHost() {
  const hostname = parsedBaseUrl.hostname.replace(/^\[|\]$/g, "");
  return localSmokeHosts.has(hostname);
}

function hasStaticDist() {
  if (!existsSync(join(distDir, "index.html"))) {
    return false;
  }

  return true;
}

function getFutureSmokeDate(daysFromNow, hour = 19) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  date.setHours(hour, 0, 0, 0);
  return date;
}

function formatSmokeEventDate(date) {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function assertDistReady() {
  if (process.env.RORK_INTERACTION_SMOKE_SKIP_BUILD === "true" && hasStaticDist()) {
    return;
  }
  console.warn("Building web dist before interaction smoke to avoid stale route output...");
  const result = spawnSync(process.execPath, [join(__dirname, "web-smoke.cjs")], {
    cwd: join(__dirname, ".."),
    stdio: "inherit",
    env: {
      ...process.env,
      ...(interactionSmokeAccessMode === "local" ? {
        RORK_WEB_SMOKE_ALLOW_DEMO_ACCESS: "true",
        RORK_WEB_SMOKE_ENABLE_E2E_AUTH: "true",
        RORK_WEB_SMOKE_REQUIRE_AUTH: "false",
      } : {}),
    },
  });

  if ((result.status ?? 1) !== 0 || !hasStaticDist()) {
    throw new Error("rork-2026-main/expo/dist/index.html is missing after web dist build.");
  }
}

function createStaticServerIfNeeded() {
  const hostname = parsedBaseUrl.hostname.replace(/^\[|\]$/g, "");
  if (!isLocalSmokeHost()) {
    throw new Error(`RORK_INTERACTION_SMOKE_BASE_URL is not reachable and cannot be auto-started for non-local host: ${baseUrl}`);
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

  throw new Error(`Could not find a free local port for Rork interaction smoke after ${configuredPort}.`);
}

const blockedConsolePatterns = [
  /Cannot read properties/i,
  /ReferenceError/i,
  /TypeError/i,
  /Unhandled/i,
  /Invariant Violation/i,
  /Route .* does not exist/i,
];

async function openChatComposerTools(page) {
  const toggle = page.getByTestId('chat-composer-tools-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
}

async function goto(page, route) {
  // Direct fixture navigation deliberately leaves the preceding scenario's draft.
  const leaveFixture = (dialog) => dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss();
  page.on("dialog", leaveFixture);
  try {
    await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
  } finally {
    page.off("dialog", leaveFixture);
  }
  await page.waitForTimeout(900);
  await assertLocalizedPage(page);
}

async function assertText(page, pattern) {
  await page.waitForFunction(
    () => {
      const text = document.body.textContent?.replace(/\s+/g, " ").trim() ?? "";
      return text.length > 40 && text !== "You need to enable JavaScript to run this app.";
    },
    undefined,
    { timeout: 15_000 }
  ).catch(() => undefined);
  const text = await page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
  if (interactionSmokeLanguage === "ckb") {
    await assertLocalizedPage(page);
    if (!/[\u0600-\u06ff\u0750-\u077f]/u.test(text)) {
      throw new Error(`Expected visible Sorani content; got: ${text.slice(0, 240)}`);
    }
    return;
  }
  if (!pattern.test(text)) {
    throw new Error(`Expected page text to match ${pattern}; got: ${text.slice(0, 240)}`);
  }
}

async function assertOperatorRouteBoundary(page) {
  await page.waitForFunction(
    () => {
      const text = document.body.textContent?.replace(/\s+/g, " ").trim() ?? "";
      return text.length > 40 && text !== "You need to enable JavaScript to run this app.";
    },
    undefined,
    { timeout: 15_000 }
  ).catch(() => undefined);
  const text = await page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
  if (interactionSmokeLanguage === "ckb") {
    await assertLocalizedPage(page);
    if (text.length > 40) return;
  }
  if (/Admin is on web only|PC dashboard|Mobile users cannot unlock admin tools/i.test(text)) return;
  if (/Join Kurdish love|Start profile|Login|Create account|Welcome/i.test(text)) return;
  throw new Error(`Expected mobile operator route to show auth or web-only boundary; got: ${text.slice(0, 240)}`);
}

async function expectUrl(page, pattern, label) {
  await page.waitForTimeout(600);
  const url = page.url();
  if (!pattern.test(url)) {
    throw new Error(`${label} did not navigate correctly. Current URL: ${url}`);
  }
}

async function clickAndAssertUrl(page, testId, expectedPathPattern, expectedTextPattern) {
  await page.getByTestId(testId).click({ timeout: 10_000 });
  await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(900);
  const currentUrl = page.url();
  if (!expectedPathPattern.test(currentUrl)) {
    throw new Error(`Click ${testId} navigated to ${currentUrl}; expected ${expectedPathPattern}`);
  }
  if (expectedTextPattern) {
    await assertText(page, expectedTextPattern);
  }
}

async function fillAndAssertText(page, testId, value, expectedTextPattern) {
  await page.getByTestId(testId).fill(value, { timeout: 10_000 });
  await page.waitForTimeout(900);
  await assertText(page, expectedTextPattern);
}

async function clickAndAssertText(page, testId, expectedTextPattern) {
  await page.getByTestId(testId).click({ timeout: 10_000 });
  await page.waitForTimeout(900);
  await assertText(page, expectedTextPattern);
}

async function clickAndAssertAlert(page, testId, expectedTextPattern) {
  await page.getByTestId(testId).click({ timeout: 10_000 });
  await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
  await assertText(page, expectedTextPattern);
  await closeAppAlertIfVisible(page);
}

async function clickAndAssertNotice(page, testId, expectedTextPattern) {
  await page.getByTestId(testId).click({ timeout: 10_000 });
  await page.waitForTimeout(1_200);
  await assertText(page, expectedTextPattern);
}

async function closeMatchOverlayIfVisible(page) {
  const closeButton = page.getByTestId("match-overlay-keep-swiping");
  if (await closeButton.isVisible({ timeout: 1_000 }).catch(() => false)) {
    await closeButton.click({ timeout: 10_000 });
    await page.waitForTimeout(500);
  }
}

async function closeAppAlertIfVisible(page) {
  const confirmButton = page.getByTestId("app-alert-confirm");
  if (await confirmButton.isVisible({ timeout: 1_000 }).catch(() => false)) {
    await confirmButton.click({ timeout: 10_000, force: true });
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden({ timeout: 10_000 }).catch(async () => {
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(500);
    });
  }
}

async function clickFirstEnabledByTestIdPrefix(page, prefix) {
  const candidates = page.locator(`[data-testid^="${prefix}"]`);
  const count = await candidates.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = candidates.nth(index);
    const isDisabled = await candidate.evaluate((node) => {
      return node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled");
    });
    if (!isDisabled) {
      await candidate.click({ timeout: 10_000 });
      return;
    }
  }

  throw new Error(`No enabled control found for test id prefix ${prefix}`);
}

async function firstEnabledByTestIdPrefix(page, prefix) {
  const candidates = page.locator(`[data-testid^="${prefix}"]`);
  const count = await candidates.count();
  for (let index = 0; index < count; index += 1) {
    const candidate = candidates.nth(index);
    const isVisible = await candidate.isVisible({ timeout: 500 }).catch(() => false);
    if (!isVisible) continue;
    const isDisabled = await candidate.evaluate((node) => {
      return node.getAttribute("aria-disabled") === "true" || node.hasAttribute("disabled");
    }).catch(() => true);
    if (!isDisabled) return candidate;
  }

  return null;
}

async function clickIfEnabledByTestIdPrefix(page, prefix) {
  const candidate = await firstEnabledByTestIdPrefix(page, prefix);
  if (!candidate) return false;
  await candidate.click({ timeout: 10_000 });
  return true;
}

async function longPressLocator(page, locator) {
  await locator.evaluate(node => node.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
  const box = await locator.boundingBox();
  if (!box) throw new Error("Could not locate the comment long-press target");
  const exposed = await locator.evaluate(node => {
    const rect = node.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return hit === node || node.contains(hit);
  });
  if (!exposed) throw new Error("Long-press target is obscured");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
}

async function seedSmokeSession(page) {
  await page.addInitScript(({ accessMode, role, language, localMessageKeys }) => {
    if (window !== window.top) return;
    window.localMessageKeys = localMessageKeys;
    if (language) {
      window.localStorage.setItem("app_language", language);
    }
    if (accessMode === "live") {
      window.localStorage.setItem(
        "kurdlove_access_state",
        JSON.stringify({ role, dataSourceMode: "live" })
      );
      window.localStorage.setItem("kurdlove.authToken", "header.payload.signature");
      return;
    }

    window.localStorage.setItem(
      "kurdlove_access_state",
      JSON.stringify({ role: "member", dataSourceMode: "local" })
    );
    window.localStorage.removeItem("kurdlove.authToken");

    const setFixtureIfMissing = (key, value) => {
      if (window.localStorage.getItem(key) === null) {
        window.localStorage.setItem(key, JSON.stringify(value));
      }
    };
    const photo = "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=600&h=800&fit=crop&crop=face";
    const avatar = "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&h=200&fit=crop&crop=face";
    const culture = {
      dialect: "Sorani",
      traditionalDance: ["Govend"],
      favoriteKurdishFood: ["Dolma"],
      favoriteKurdishMusic: ["Kurdish folk"],
      kurdishValues: ["Family", "Culture", "Respect"],
      motherTongueLevel: "fluent",
      otherLanguages: ["Norwegian", "English"],
    };
    const dating = {
      lookingFor: "serious",
      relationshipStatus: "single",
      smoking: "never",
      drinking: "never",
      religion: "Muslim",
      religiousLevel: "cultural",
      wantsChildren: "maybe",
      familyOriented: true,
      loveLanguage: "Quality Time",
      dealbreakers: ["Dishonesty"],
      greenFlags: ["Kindness"],
      preferredMinAge: 23,
      preferredMaxAge: 39,
      preferredMaxDistanceKm: 10000,
      genderPreferences: [],
      regionPreferences: [],
    };
    const makeProfile = (id, name, gender, age, overrides = {}) => ({
      id,
      name,
      age,
      gender,
      location: "Oslo, Norway",
      latitude: 59.9139,
      longitude: 10.7522,
      region: "Bashur",
      hometown: "Hewler",
      bio: `${name} is a complete profile used for isolated release QA.`,
      aboutMe: "I value family, Kurdish culture, kind conversations, and building a meaningful future.",
      avatar,
      photos: [photo],
      verified: true,
      premium: false,
      online: true,
      lastActive: "Now",
      interests: ["Newroz", "Kurdish language", "Travel"],
      distance: "5 km",
      compatibility: 88,
      occupation: "Designer",
      education: "University",
      profileVisibility: "everyone",
      accountStatus: "active",
      kurdishCulture: culture,
      dating,
      ...overrides,
    });
    const currentUser = makeProfile("me", "Shilan Amedi", "female", 27, {
      birthDate: "1999-03-03",
      premium: true,
      compatibility: 100,
      distance: "0 km",
      occupation: "UX Designer",
    });
    const profiles = [
      makeProfile("1", "Dara Hawrami", "male", 29),
      makeProfile("2", "Lana Barwari", "female", 25, { online: false }),
      makeProfile("3", "Rezan Khalid", "male", 31, { verified: false }),
      makeProfile("4", "Naz Barzani", "female", 26),
    ];
    const providers = [
      {
        id: "p1",
        ownerId: "3",
        businessName: "Narin Glow Studio",
        category: "wellness",
        subcategories: ["Facial cleanse", "Skin care"],
        location: "Oslo",
        bio: "Facial treatments and calm self-care in central Oslo.",
        profileImage: avatar,
        coverImage: photo,
        gallery: [photo],
        servicesOffered: [{ name: "Deep facial cleanse", price: "From 650 NOK", duration: "60 min" }],
        reviewHighlights: [{ id: "r-p1-1", author: "Lana", rating: 5, body: "Professional and welcoming.", date: "2 weeks ago" }],
        priceIndication: "650 - 1200 NOK",
        listingPeriod: "month",
        rating: 4.9,
        reviews: 86,
        verified: true,
        featured: true,
        trending: true,
        tags: ["#facial", "#wellness", "#oslo"],
        audience: "women",
      },
      {
        id: "p2",
        ownerId: "3",
        businessName: "Azad Barber Lounge",
        category: "barber",
        subcategories: ["Haircut", "Beard trim", "Fade"],
        location: "Oslo",
        bio: "Barbering for clean fades, beard work, and date-ready grooming.",
        profileImage: avatar,
        coverImage: photo,
        gallery: [photo],
        servicesOffered: [{ name: "Haircut and fade", price: "From 450 NOK", duration: "45 min" }],
        reviewHighlights: [{ id: "r-p2-1", author: "Dara", rating: 5, body: "Clean fade and easy booking.", date: "1 week ago" }],
        priceIndication: "450 - 800 NOK",
        listingPeriod: "week",
        rating: 4.8,
        reviews: 64,
        verified: true,
        featured: true,
        tags: ["#barber", "#fade", "#grooming"],
        audience: "men",
      },
      {
        id: "p3",
        ownerId: "4",
        businessName: "Lana Hair & Lashes",
        category: "hair",
        subcategories: ["Haircut", "Styling", "Lash extensions"],
        location: "Berlin",
        bio: "Hair styling and lashes for weddings and special nights.",
        profileImage: avatar,
        coverImage: photo,
        gallery: [photo],
        servicesOffered: [{ name: "Haircut", price: "From 700 NOK", duration: "60 min" }],
        priceIndication: "700 - 1800 NOK",
        listingPeriod: "month",
        rating: 4.8,
        reviews: 42,
        verified: true,
        trending: true,
        tags: ["#hair", "#lashes", "#beauty"],
        audience: "women",
      },
    ];
    const futureDate = (days) => {
      const date = new Date();
      date.setDate(date.getDate() + days);
      return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    };
    const events = [
      { id: "e1", title: "Kurdish Summer Festival", description: "Music, dance, family activities, and Kurdish food.", cover: photo, date: futureDate(14), time: "7:00 PM", location: "Oslo community venue", city: "Oslo", attendees: 342, maxAttendees: 382, organizerId: "3", organizer: "Rojin Collective", organizerAvatar: avatar, category: "Cultural", isRsvp: false, price: "Free" },
      { id: "e3", title: "Kurdish Cooking Workshop", description: "Learn to make Kurdish dolma and kubba.", cover: photo, date: futureDate(28), time: "2:00 PM", location: "Community Kitchen", city: "London", attendees: 18, maxAttendees: 25, organizerId: "2", organizer: "Lana Barwari", organizerAvatar: avatar, category: "Food", isRsvp: false, price: "GBP 25" },
      { id: "e4", title: "Kurdish Music Jam Session", description: "Open jam session for Kurdish musicians.", cover: photo, date: futureDate(35), time: "6:30 PM", location: "Kulturhuset", city: "Stockholm", attendees: 23, maxAttendees: 50, organizerId: "me", organizer: "Shilan Amedi", organizerAvatar: avatar, category: "Music", isRsvp: false, price: "Free" },
    ];
    const posts = [
      { id: "p1", userId: "2", userName: "Lana Barwari", userAvatar: avatar, userVerified: true, userPremium: true, content: "The citadel at sunset is something else entirely.", media: photo, hashtags: ["Kurdistan", "Erbil"], likes: 342, comments: 28, shares: 15, reactions: [{ type: "love", count: 198 }], timeAgo: "2h ago", saved: false, liked: true },
      { id: "p2", userId: "1", userName: "Dara Hawrami", userAvatar: avatar, userVerified: true, userPremium: false, content: "A new track blending Kurdish instruments with electronic beats.", hashtags: ["KurdishMusic", "Tanbur"], likes: 156, comments: 42, shares: 8, reactions: [{ type: "fire", count: 89 }], timeAgo: "5h ago", saved: true, liked: false },
    ];
    const stories = [{ id: "s1", userId: "4", userName: "Naz", userAvatar: avatar, seen: false, hasNew: true, isOwn: false, imageUrl: photo, caption: "Architecture walk after class. The old stone details inspire every sketch." }];
    const serviceReviews = [{
      id: "r-p2-1",
      providerId: "p2",
      authorId: "1",
      author: "Dara",
      rating: 5,
      body: "Clean fade and easy booking.",
      date: "1 week ago",
      status: "published",
      createdAt: new Date().toISOString(),
    }];
    const chatThreads = [{
      userId: "u1",
      recipientId: "1",
      updatedAt: new Date().toISOString(),
      messages: [{ id: "fixture-message-1", senderId: "1", text: "Check out this new track I made.", timestamp: "15m", read: false, type: "text" }],
    }];

    setFixtureIfMissing("kurdlove_local_current_user", currentUser);
    setFixtureIfMissing("kurdlove_local_profiles", profiles);
    setFixtureIfMissing("kurdlove_local_service_providers", providers);
    setFixtureIfMissing("kurdlove_local_events", events);
    setFixtureIfMissing("kurdlove_local_feed_posts", posts);
    setFixtureIfMissing("kurdlove_local_stories", stories);
    setFixtureIfMissing("kurdlove_local_service_reviews", serviceReviews);
    setFixtureIfMissing(localMessageKeys.threads, chatThreads);
  }, {
    accessMode: interactionSmokeAccessMode,
    role: runLiveManagementErrorChecks ? "admin" : "member",
    language: interactionSmokeLanguage,
    localMessageKeys,
  });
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
    name: "Live Write User",
    username: "live.write",
    latitude: 59.9139,
    longitude: 10.7522,
    age: 29,
    location: "Oslo, Norway",
    region: "Oslo",
    hometown: "Amed",
    bio: "Live write-error QA profile.",
    aboutMe: "A complete live test profile used for write-error smoke checks.",
    avatar: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=200&q=80",
    photos: ["https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=600&q=80"],
    occupation: "QA Reviewer",
    education: "Product QA",
    interests: ["Community", "Poetry", "Travel"],
    gender: "female",
    verified: !(runLiveManagementErrorChecks || runLiveSafetyErrorChecks),
    role: runLiveManagementErrorChecks ? "admin" : "member",
    kurdishCulture: {
      dialect: "Sorani",
      motherTongueLevel: "fluent",
      tribe: "",
      traditionalDance: ["Govend"],
      favoriteKurdishFood: ["Dolma"],
      favoriteKurdishMusic: ["Classical Kurdish"],
      kurdishValues: ["Family"],
      otherLanguages: ["English"],
      newrozCelebration: "With family",
      connectionToHomeland: "Visits often",
    },
    dating: {
      lookingFor: "serious",
      relationshipStatus: "single",
      height: "168 cm",
      bodyType: "Average",
      religion: "Prefer not to say",
      loveLanguage: "Quality time",
      wantsChildren: "maybe",
      idealDate: "Coffee and a walk",
      greenFlags: ["Kindness"],
      dealbreakers: ["Dishonesty"],
    },
  };
  const targetUser = {
    id: "u2",
    name: "Action Target",
    username: "action.target",
    latitude: 59.9200,
    longitude: 10.7600,
    distance: "1 km",
    age: 31,
    location: "Oslo, Norway",
    region: "Oslo",
    hometown: "Hewler",
    bio: "Live action-error QA profile.",
    aboutMe: "A complete target profile used for action failure smoke checks.",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80",
    photos: ["https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=600&q=80"],
    occupation: "Designer",
    education: "Design",
    interests: ["Music", "Travel", "Coffee"],
    gender: "male",
    verified: !runLiveManagementErrorChecks,
    role: "member",
    kurdishCulture: {
      dialect: "Sorani",
      motherTongueLevel: "fluent",
      tribe: "",
      traditionalDance: ["Govend"],
      favoriteKurdishFood: ["Dolma"],
      favoriteKurdishMusic: ["Classic Kurdish"],
      kurdishValues: ["Family"],
      otherLanguages: ["English"],
      newrozCelebration: "With friends",
      connectionToHomeland: "Visits often",
    },
    dating: {
      lookingFor: "serious",
      relationshipStatus: "single",
      height: "178 cm",
      bodyType: "Average",
      religion: "Prefer not to say",
      loveLanguage: "Acts of service",
      wantsChildren: "maybe",
      idealDate: "Coffee and music",
      greenFlags: ["Honesty"],
      dealbreakers: ["Disrespect"],
    },
  };
  const actionPeer = {
    ...targetUser,
    id: "u3",
    name: "Action Peer",
    username: "action.peer",
    bio: "Live action-error QA dating and chat profile.",
  };
  const livePost = {
    id: "post-action-1",
    authorId: "u3",
    caption: "Live action failure smoke post #Kurdistan",
    mediaUrl: "https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=900&q=80",
    likes: 12,
    comments: 1,
    liked: false,
    saved: false,
    visibility: "public",
    createdAt: now,
    type: "image",
    city: "Oslo",
    country: "Norway",
    language: "English",
    author: actionPeer,
  };
  const liveEvent = {
    id: "event-action-1",
    title: "Live Action Failure Event",
    description: "A live event fixture used to verify failed RSVP and saved actions.",
    cover: "https://images.unsplash.com/photo-1511578314322-379afb476865?auto=format&fit=crop&w=1200&q=80",
    date: formatSmokeEventDate(getFutureSmokeDate(31)),
    time: "7:00 PM",
    location: "Oslo community venue",
    city: "Oslo",
    attendees: 42,
    maxAttendees: 80,
    organizerId: "u3",
    organizer: "Action Peer",
    organizerAvatar: actionPeer.avatar,
    category: "Cultural",
    isRsvp: false,
    price: "Free",
  };
  const liveQuestion = {
    id: "question-action-1",
    authorId: "u3",
    title: "Live action failure question",
    body: "How should the app handle failed live answer and save actions?",
    category: "Culture",
    city: "Oslo",
    country: "Norway",
    language: "English",
    answersCount: 0,
    createdAt: now,
    isAnonymous: false,
    status: "published",
    author: actionPeer,
  };
  const liveProvider = {
    id: "provider-action-1",
    ownerId: "u3",
    businessName: "Action Failure Studio",
    category: "wellness",
    subcategories: ["Facial cleanse", "Self-care"],
    location: "Oslo",
    bio: "A service provider fixture used to verify failed saved and feedback actions.",
    profileImage: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=240&q=80",
    coverImage: "https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?auto=format&fit=crop&w=900&q=80",
    gallery: ["https://images.unsplash.com/photo-1570172619644-dfd03ed5d881?auto=format&fit=crop&w=500&q=80"],
    servicesOffered: [{ name: "Deep facial cleanse", price: "From 650 NOK", duration: "60 min" }],
    reviewHighlights: [],
    priceIndication: "650 - 1200 NOK",
    listingPeriod: "month",
    listingStatus: "active_preview",
    rating: 4.8,
    reviews: 12,
    verified: true,
    featured: false,
    trending: true,
    tags: ["#facial", "#wellness", "#oslo"],
    audience: "all",
  };
  const liveReport = {
    id: "report-action-1",
    reporterId: "u2",
    entityType: "post",
    entityId: "post-action-1",
    reason: "Spam report from live management smoke",
    status: "open",
    createdAt: now,
  };
  const liveMessageRequest = {
    id: "request-action-1",
    userId: "u2",
    recipientId: "u1",
    name: "Action Target",
    avatar: targetUser.avatar,
    message: "Can we chat safely?",
    createdAt: now,
    status: "pending",
  };

  const server = createServer((req, res) => {
    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    const url = new URL(req.url ?? "/", mockApiBaseUrl);
    const path = url.pathname;

    if (path === "/api/auth/me") return sendJson(res, 200, { user: { id: "u1", email: "write@example.com", displayName: "Live Write User", onboardingComplete: true, role: runLiveManagementErrorChecks ? "admin" : "member" } });
    if (req.method !== "GET") return sendJson(res, 500, { message: "Mock API forced write error" });
    if (path === "/api/current-user") return sendJson(res, 200, { user: currentUser });
    if (path === "/api/profiles") return sendJson(res, 200, { profiles: (runLiveActionErrorChecks || runLiveManagementErrorChecks || runLiveSafetyErrorChecks) ? [targetUser, actionPeer] : [] });
    if (path === "/api/profiles/u2") return sendJson(res, 200, { profile: targetUser });
    if (path === "/api/profiles/u3") return sendJson(res, 200, { profile: actionPeer });
    if (path === "/api/feed") return sendJson(res, 200, { data: runLiveActionErrorChecks ? [livePost] : [] });
    if (path === "/api/stories") return sendJson(res, 200, { data: [] });
    if (path === "/api/feed/post-action-1") return sendJson(res, 200, { data: livePost });
    if (path === "/api/feed/post-action-1/comments") return sendJson(res, 200, { data: [] });
    if (path === "/api/events") return sendJson(res, 200, { events: runLiveActionErrorChecks ? [liveEvent] : [] });
    if (path === "/api/events/event-action-1") return sendJson(res, 200, { event: liveEvent });
    if (path === "/api/questions") return sendJson(res, 200, { data: runLiveActionErrorChecks ? [liveQuestion] : [] });
    if (path === "/api/questions/question-action-1") return sendJson(res, 200, { data: liveQuestion });
    if (path === "/api/questions/question-action-1/answers") return sendJson(res, 200, { data: [] });
    if (path === "/api/services/categories") return sendJson(res, 200, { categories: [{ id: "wellness", label: "Wellness", subcategories: ["Facial cleanse", "Self-care"], audience: "all" }] });
    if (path === "/api/services/providers") return sendJson(res, 200, { providers: (runLiveActionErrorChecks || runLiveManagementErrorChecks) ? [liveProvider] : [] });
    if (path === "/api/services/providers/provider-action-1") return sendJson(res, 200, { provider: liveProvider });
    if (path === "/api/services/providers/provider-action-1/reviews") return sendJson(res, 200, { reviews: [] });
    if (path === "/api/messages/u2") return sendJson(res, 200, { data: [] });
    if (path === "/api/messages/u3") return sendJson(res, 200, { data: [] });
    if (path === "/api/messages/conversations") return sendJson(res, 200, { data: [] });
    if (path === "/api/message-requests") return sendJson(res, 200, { data: runLiveManagementErrorChecks ? [liveMessageRequest] : [] });
    if (path === "/api/dating-actions") return sendJson(res, 200, { data: [] });
    if (path === "/api/saved") return sendJson(res, 200, { data: [] });
    if (path === "/api/settings/preferences") return sendJson(res, 200, { data: { userId: "u1", language: "English", city: "Oslo, Norway", profileVisibility: "everyone", ageRange: "25-35", distance: "50 km", genderPreference: "Men", intent: "Serious", region: "Oslo", verifiedOnly: false, onlineOnly: false, withPhotosOnly: false, notifications: { Push: true, Email: false, Sounds: true, "Read receipts": true, "Online status": true }, hiddenProfileIds: runLiveSafetyErrorChecks ? ["u2"] : [], blockedProfileIds: runLiveSafetyErrorChecks ? ["u2"] : [], updatedAt: now } });
    if (path === "/api/membership") return sendJson(res, 200, { membership: { id: "membership-write-u1", userId: "u1", plan: "free", status: "inactive", createdAt: now, updatedAt: now } });
    if (path === "/api/reports") return sendJson(res, 200, { data: runLiveManagementErrorChecks ? [liveReport] : [] });

    return sendJson(res, 404, { message: "Mock API write-error route not found" });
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
  if (isLocalSmokeHost() && hasStaticDist()) {
    try {
      server = await createStaticServerIfNeeded();
    } catch (error) {
      if (error && error.code === "EADDRINUSE" && !process.env.RORK_INTERACTION_SMOKE_BASE_URL) {
        server = await createStaticServerOnAvailableLocalPort();
      } else if (!(error && error.code === "EADDRINUSE" && await isBaseUrlReachable())) {
        throw error;
      }
    }
  } else if (!await isBaseUrlReachable()) {
    server = await createStaticServerIfNeeded();
  }
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: viewportWidth, height: viewportHeight }, reducedMotion: process.env.RORK_INTERACTION_SMOKE_REDUCED_MOTION === "true" ? "reduce" : "no-preference" });
  await seedSmokeSession(page);
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && blockedConsolePatterns.some((pattern) => pattern.test(message.text()))) {
      consoleErrors.push(message.text());
    }
  });

  const checks = [];
  let checkIndex = -1;
  async function run(name, fn) {
    checkIndex += 1;
    if (
      interactionSmokeAccessMode === "signed-out"
      && !signedOutInteractionPatterns.some((pattern) => pattern.test(name))
    ) {
      checks.push({ name, status: "skipped", reason: "Signed-out production smoke only checks auth and web-only operator boundaries." });
      return;
    }

    if (interactionSmokeFilter && !name.toLowerCase().includes(interactionSmokeFilter)) {
      checks.push({ name, status: "skipped" });
      return;
    }

    if (interactionSmokeNames.length > 0 && !interactionSmokeNames.includes(name.toLowerCase())) {
      checks.push({ name, status: "skipped" });
      return;
    }

    if (checkIndex % interactionSmokeShardTotal !== interactionSmokeShardIndex) {
      checks.push({ name, status: "skipped", reason: "Executed by another interaction smoke shard." });
      return;
    }

    console.warn(`Interaction smoke: ${name}`);
    try {
      await fn();
      await assertLocalizedPage(page);
      checks.push({ name, status: "ok" });
    } catch (error) {
      if (shouldStartMockApi) console.warn("Mock API failure page:", page.url(), (await page.locator("body").innerText()).slice(0, 800));
      checks.push({ name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }

  if (runLiveWriteErrorChecks || runLiveActionErrorChecks || runLiveManagementErrorChecks || runLiveSafetyErrorChecks) {
  if (runLiveWriteErrorChecks) {
    await run("live create post write failure keeps draft", async () => {
      await goto(page, "/create-post");
      await page.getByTestId("create-post-content").fill("Live write failure smoke post", { timeout: 10_000 });
      await expect(page.getByTestId("create-post-submit")).toBeEnabled({ timeout: 10_000 });
      await clickAndAssertAlert(page, "create-post-submit", /Could not post|post was not saved|draft is still here/i);
      await assertText(page, /Live write failure smoke post/i);
    });

    await run("live create question write failure keeps form", async () => {
      await goto(page, "/create-question");
      await page.getByTestId("create-question-title").fill("Live write failure question", { timeout: 10_000 });
      await page.getByTestId("create-question-body").fill("This is enough detail to verify that failed live question submission does not navigate away.", { timeout: 10_000 });
      await page.getByTestId("create-question-city").fill("Oslo, Norway", { timeout: 10_000 });
      await expect(page.getByTestId("create-question-submit")).toBeEnabled({ timeout: 10_000 });
      await clickAndAssertAlert(page, "create-question-submit", /Could not publish|question was not saved/i);
      await assertText(page, /Live write failure question/i);
    });

    await run("live create event write failure keeps form", async () => {
      await goto(page, "/create-event");
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + 21);
      await page.getByTestId("create-event-title").fill("Live Write Failure Event", { timeout: 10_000 });
      await page.getByTestId("create-event-description").fill("A future event used to verify failed live event publishing.", { timeout: 10_000 });
      await page.getByTestId("create-event-city").fill("Oslo, Norway", { timeout: 10_000 });
      await page.getByTestId("create-event-date").fill(futureDate.toISOString().slice(0, 10), { timeout: 10_000 });
      await page.getByTestId("create-event-time").fill("19:00", { timeout: 10_000 });
      await expect(page.getByTestId("create-event-submit")).toBeEnabled({ timeout: 10_000 });
      await clickAndAssertAlert(page, "create-event-submit", /Could not publish|event was not saved/i);
      await assertText(page, /Live Write Failure Event/i);
    });

    await run("live create service write failure keeps form", async () => {
      await goto(page, "/create-service-profile");
      await page.getByTestId("create-service-business-name").fill("Live Write Failure Studio", { timeout: 10_000 });
      await page.getByTestId("create-service-location").fill("Oslo, Norway", { timeout: 10_000 });
      await page.getByTestId("create-service-price").fill("From 650 NOK", { timeout: 10_000 });
      await page.getByTestId("create-service-bio").fill("A live write failure service profile used to verify failed provider creation.", { timeout: 10_000 });
      await page.getByTestId("create-service-offered-name-0").fill("Deep facial cleanse", { timeout: 10_000 });
      await page.getByTestId("create-service-offered-price-0").fill("650 NOK", { timeout: 10_000 });
      await page.getByTestId("create-service-offered-duration-0").fill("60 min", { timeout: 10_000 });
      await page.getByTestId("create-service-category-massage").click({ timeout: 10_000 });
      await expect(page.getByTestId("create-service-subcategory-sports-massage")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("create-service-submit")).toBeEnabled({ timeout: 10_000 });
      await clickAndAssertAlert(page, "create-service-submit", /Could not save|service profile was not saved/i);
      await assertText(page, /Live Write Failure Studio/i);
    });

    await run("live edit profile write failure stays on edit form", async () => {
      await goto(page, "/edit-profile");
      await expect(page.getByTestId("edit-profile-save")).toBeEnabled({ timeout: 10_000 });
      await clickAndAssertAlert(page, "edit-profile-save", /Could not save|profile update was not saved/i);
      await assertText(page, /Edit Profile|Live Write User/i);
    });
  }

  if (runLiveActionErrorChecks) {
    const discoveryEvidenceDir = join(__dirname, "..", "..", "..", "tmp", "discovery-browser", `${viewportWidth}x${viewportHeight}-${interactionSmokeLanguage || "en"}`);
    async function discoveryScreenshot(name) {
      mkdirSync(discoveryEvidenceDir, { recursive: true });
      await page.screenshot({ path: join(discoveryEvidenceDir, `${name}.png`), fullPage: true });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    }

    await run("discovery stories read failure retries without hiding feed", async () => {
      const endpoint = `${mockApiBaseUrl}/api/stories`;
      await page.route(endpoint, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary story outage" }) }));
      try {
        await goto(page, "/");
        await expect(page.getByTestId("feed-stories-retry")).toBeVisible({ timeout: 20_000 });
        await discoveryScreenshot("stories-error");
        await expect(page.getByTestId("comments-post-action-1")).toBeVisible({ timeout: 10_000 });
      } finally {
        await page.unroute(endpoint);
      }
      await page.getByTestId("feed-stories-retry").click();
      await expect(page.getByTestId("feed-stories-retry")).toHaveCount(0, { timeout: 15_000 });
    });

    for (const dependency of ["profiles", "settings/preferences", "dating-actions", "membership"]) {
      await run(`discovery swipe ${dependency} read failure retries`, async () => {
        const endpoint = `${mockApiBaseUrl}/api/${dependency}`;
        const matcher = (url) => url.origin + url.pathname === endpoint;
        await page.route(matcher, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "Temporary dating outage" }) }));
        try {
          await goto(page, "/swipe");
          await expect(page.getByTestId("swipe-error-state")).toBeVisible({ timeout: 20_000 });
          await expect(page.getByTestId("swipe-action-like")).not.toBeVisible();
          await discoveryScreenshot(`swipe-${dependency.replaceAll("/", "-")}-error`);
        } finally {
          await page.unroute(matcher);
        }
        await page.getByTestId("swipe-error-retry").click();
        await expect(page.getByTestId("swipe-error-state")).toHaveCount(0, { timeout: 15_000 });
        await discoveryScreenshot("swipe-recovered");
        await expect(page.getByTestId("swipe-action-like")).toBeVisible({ timeout: 15_000 });
      });
    }

    await run("live feed action failures show feedback", async () => {
      await goto(page, "/");
      await assertText(page, /Live action failure smoke post/i);
      await clickAndAssertAlert(page, "like-post-action-1", /Could not update like|like was not saved/i);
      await clickAndAssertAlert(page, "save-post-action-1", /Could not update saved post|post was not saved/i);
      await page.getByTestId("comments-post-action-1").click({ timeout: 10_000 });
      await expect(page.getByTestId("comments-inline")).toBeVisible({ timeout: 10_000 });
      await page.getByTestId("comment-input").fill("This comment should stay as a draft", { timeout: 10_000 });
      await page.getByTestId("comment-send-button").click({ timeout: 10_000 });
      await assertText(page, /Could not post comment|Could not save comment|draft is still here/i);
      await page.getByTestId("comments-close-button").click({ timeout: 10_000 });
    });

    await run("live event action failures show feedback", async () => {
      await goto(page, "/event-detail?eventId=event-action-1");
      await assertText(page, /Live Action Failure Event/i);
      await clickAndAssertNotice(page, "event-save", /Could not update saved event/i);
      await clickAndAssertNotice(page, "event-rsvp", /Could not save RSVP/i);
    });

    await run("live question action failures show feedback", async () => {
      await goto(page, "/question-detail?questionId=question-action-1");
      await assertText(page, /Live action failure question/i);
      await clickAndAssertNotice(page, "question-save", /Could not update saved question/i);
      await page.getByTestId("question-answer-input").fill("This answer should stay as a draft.", { timeout: 10_000 });
      await page.getByTestId("question-answer-submit").click({ timeout: 10_000 });
      await assertText(page, /Could not post answer|draft is still here/i);
    });

    await run("live service action failures show feedback", async () => {
      await goto(page, "/service-profile?providerId=provider-action-1");
      await assertText(page, /Action Failure Studio/i);
      await clickAndAssertNotice(page, "service-profile-save", /Could not update saved service/i);
      await page.getByTestId("service-profile-feedback-rating-5").click({ timeout: 10_000 });
      await page.getByTestId("service-profile-feedback-input").fill("This feedback should remain a draft.", { timeout: 10_000 });
      await page.getByTestId("service-profile-feedback-submit").click({ timeout: 10_000 });
      if (interactionSmokeLanguage !== "ckb") {
        await expect(page.locator("body")).toContainText(/Could not submit feedback for review|Could not save feedback/i);
      }
      await expect(page.getByTestId("service-profile-feedback-input")).toHaveValue("This feedback should remain a draft.");
    });

    await run("live chat history uses authenticated reader", async () => {
      if (!shouldStartMockApi) throw new Error("Requires the isolated mock API");
      const endpoint = `${mockApiBaseUrl}/api/messages/u3`;
      const requests = [];
      const handler = async route => {
        requests.push(route.request());
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [{
          id: "account-history-fixture", senderId: "u3", recipientId: "u1",
          text: "Private history reader fixture", createdAt: "2026-09-22T12:00:00Z", type: "text", read: true,
        }] }) });
      };
      await page.route(endpoint, handler);
      try {
        await goto(page, "/messages/chat?userId=u3&userName=Action%20Peer");
        await expect(page.getByText("Private history reader fixture", { exact: true })).toBeVisible();
        expect(requests.length).toBeGreaterThan(0);
        for (const request of requests) {
          expect(request.method()).toBe("GET");
          expect(request.headers().authorization).toBe("Bearer header.payload.signature");
        }
        await expect(page.getByTestId("chat-message-input")).toBeEnabled();
        const evidence = join(__dirname, "..", ".tmp", "message-history-account", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(evidence, { recursive: true }); await page.screenshot({ path: join(evidence, "history.png") });
      } finally { await page.unroute(endpoint, handler); }
    });

    for (const scenario of ['malformed', 'foreign', 'duplicate']) await run(`live chat rejects ${scenario} history`, async () => {
      if (!shouldStartMockApi) throw new Error('Requires the isolated mock API');
      const endpoint = `${mockApiBaseUrl}/api/messages/u3`;
      const row = { id: 'validated-history-fixture', senderId: 'u3', recipientId: 'u1', text: 'Validated history fixture', createdAt: '2026-09-25T12:00:00Z', type: 'text', read: true };
      let valid = false;
      const handler = route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: valid ? [row]
        : scenario === 'duplicate' ? [row, row] : [{ ...row, ...(scenario === 'foreign' ? { senderId: 'stranger' } : { text: null }) }] }) });
      await page.route(endpoint, handler);
      try {
        await goto(page, '/messages/chat?userId=u3&userName=Action%20Peer');
        const feedback = page.getByTestId('chat-history-read-error'), retry = page.getByTestId('chat-history-retry');
        await expect(feedback).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText(row.text, { exact: true })).toHaveCount(0);
        const input = page.getByTestId('chat-message-input');
        const draft = interactionSmokeLanguage === 'ckb' ? 'نامەی تاقیکردنەوەی من' : 'Keep my history recovery draft';
        await input.fill(draft); await retry.click(); await expect(retry).toBeEnabled();
        await expect(feedback).toBeVisible(); await expect(input).toHaveValue(draft);
        await expect(retry).toBeVisible();
        await expect.poll(() => retry.evaluate(element => { const box = element.getBoundingClientRect(); return Math.min(box.width, box.height); })).toBeGreaterThanOrEqual(44);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        await assertLocalizedPage(page);
        const directory = join(__dirname, '..', '.tmp', 'message-history-validation', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(directory, { recursive: true }); await page.screenshot({ path: join(directory, `${scenario}.png`) });
        valid = true; await retry.click(); await expect(feedback).toHaveCount(0);
        await expect(page.getByText(row.text, { exact: true })).toBeVisible(); await expect(input).toHaveValue(draft);
        await page.screenshot({ path: join(directory, `${scenario}-recovered.png`) });
      } finally { await page.unroute(endpoint, handler); }
    });

    await run("live chat unproven queue is preserved", async () => {
      if (!shouldStartMockApi) throw new Error("Requires the isolated mock API");
      await goto(page, "/messages");
      const oldKey = "kurdlove:message-outbox:v2:u1:u3";
      const original = JSON.stringify({ version: 2, items: [{ text: "Unproven private fixture" }] });
      await page.evaluate(({ oldKey, original }) => localStorage.setItem(oldKey, original), { oldKey, original });
      const sent = [];
      const track = request => { if (request.method() === "POST" && new URL(request.url()).pathname.startsWith("/api/messages")) sent.push(request.url()); };
      page.on("request", track);
      try {
        await goto(page, "/messages/chat?userId=u3&userName=Action%20Peer");
        const message = interactionSmokeLanguage === "ckb"
          ? "نەتوانرا نامە پاشەکەوتکراوە کۆنەکان بە ئەم ڕاژەکارەوە ببەسترێنەوە. پارێزراون و بە خۆکار نانێردرێن."
          : "Older saved messages could not be linked to this server. They were kept and will not be sent automatically.";
        await expect(page.getByTestId("chat-notice")).toHaveText(message);
        const box = await page.getByTestId("chat-notice").boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
        const evidence = join(__dirname, "..", ".tmp", "message-outbox-project", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(evidence, { recursive: true }); await page.screenshot({ path: join(evidence, "legacy-warning.png") });
        await page.getByTestId("chat-message-input").fill("Keep this new draft too");
        await page.getByTestId("chat-send-message").click();
        await expect(page.getByTestId("chat-notice")).toHaveText(message);
        await expect(page.getByTestId("chat-message-input")).toHaveValue("Keep this new draft too");
        expect(await page.evaluate(key => localStorage.getItem(key), oldKey)).toBe(original);
        expect(sent).toEqual([]);
      } finally { page.off("request", track); await page.evaluate(key => localStorage.removeItem(key), oldKey); }
    });

    await run("live chat foreign queue stays isolated", async () => {
      if (!shouldStartMockApi) throw new Error("Requires the isolated mock API");
      await goto(page, "/messages");
      const foreign = "kurdlove:message-outbox:v3:" + JSON.stringify(["api:https://foreign.invalid", "u1", "u3"]);
      const current = "kurdlove:message-outbox:v3:" + JSON.stringify([`api:${new URL(mockApiBaseUrl).origin}`, "u1", "u3"]);
      const original = JSON.stringify({ version: 3, project: "api:https://foreign.invalid", items: [{ text: "Foreign private fixture" }] });
      await page.evaluate(({ foreign, original, current }) => { localStorage.setItem(foreign, original); localStorage.removeItem(current); }, { foreign, original, current });
      try {
        await goto(page, "/messages/chat?userId=u3&userName=Action%20Peer");
        await page.getByTestId("chat-message-input").fill("This server only");
        await page.getByTestId("chat-send-message").click();
        await expect.poll(() => page.evaluate(key => localStorage.getItem(key), current)).not.toBeNull();
        await expect(page.getByTestId("chat-message-input")).toHaveValue("This server only");
        expect(await page.evaluate(key => localStorage.getItem(key), foreign)).toBe(original);
        const queue = JSON.parse(await page.evaluate(key => localStorage.getItem(key), current));
        expect(queue.project).toBe(`api:${new URL(mockApiBaseUrl).origin}`);
        expect(queue.items).toHaveLength(1); expect(queue.items[0].payload.text).toBe("This server only");
        const id = queue.items[0].clientMessageId;
        await expect(page.getByTestId("chat-send-message")).toBeEnabled();
        await page.getByTestId("chat-send-message").click();
        await expect(page.getByTestId("chat-send-message")).toBeEnabled();
        expect(JSON.parse(await page.evaluate(key => localStorage.getItem(key), current)).items[0].clientMessageId).toBe(id);
      } finally { await page.evaluate(({ foreign, current }) => { localStorage.removeItem(foreign); localStorage.removeItem(current); }, { foreign, current }); }
    });

    for (const scenario of ['incomplete', 'mismatched']) await run(`live chat rejects ${scenario} acknowledgement`, async () => {
      if (!shouldStartMockApi) throw new Error('Requires isolated mock API');
      const queueKey = 'kurdlove:message-outbox:v3:' + JSON.stringify([`api:${new URL(mockApiBaseUrl).origin}`, 'u1', 'u3']);
      const pattern = '**/api/messages', calls = [];
      let valid = false;
      const handler = async route => {
        const payload = route.request().postDataJSON(); calls.push(payload);
        const data = { ...payload, id: payload.clientMessageId, senderId: 'u1', recipientId: !valid && scenario === 'mismatched' ? 'u2' : 'u3',
          createdAt: new Date().toISOString(), read: false, type: 'text' };
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messageId: payload.clientMessageId,
          ...(valid || scenario !== 'incomplete' ? { data } : {}) }) });
      };
      await page.route(pattern, handler);
      try {
        await goto(page, '/messages'); await page.evaluate(key => localStorage.removeItem(key), queueKey);
        await goto(page, '/messages/chat?userId=u3&userName=Action%20Peer');
        const input = page.getByTestId('chat-message-input'), button = page.getByTestId('chat-send-message');
        const original = interactionSmokeLanguage === 'ckb' ? 'نامەی تاقیکردنەوەی من' : `Keep this ${scenario} reply`;
        await input.fill(original); await button.click();
        await expect.poll(() => calls.length).toBe(1); await expect(button).toBeEnabled();
        await expect(input).toHaveValue(original);
        const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items, queueKey);
        expect(saved).toHaveLength(1); expect(saved[0].confirmed).not.toBe(true);
        expect(saved[0].clientMessageId).toBe(calls[0].clientMessageId);
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        const directory = join(__dirname, '..', '.tmp', 'message-send-acknowledgement', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(directory, { recursive: true }); await page.screenshot({ path: join(directory, `${scenario}.png`), fullPage: true });
        valid = true; await button.click();
        await expect.poll(() => calls.length).toBe(2);
        await expect(input).toHaveValue('');
        await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.length, queueKey)).toBe(0);
        expect(calls[1].clientMessageId).toBe(calls[0].clientMessageId);
      } finally { await page.unroute(pattern, handler); }
    });

    await run("live chat foreground acknowledgement recovery", async () => {
      if (!shouldStartMockApi) throw new Error('Requires isolated mock API');
      const queueKey = 'kurdlove:message-outbox:v3:' + JSON.stringify([`api:${new URL(mockApiBaseUrl).origin}`, 'u1', 'u3']);
      for (const returnedBeforeResponse of [false, true]) {
        await goto(page, '/messages');
        await page.evaluate(key => localStorage.removeItem(key), queueKey);
        await goto(page, '/messages/chat?userId=u3&userName=Action%20Peer');
        const input = page.getByTestId('chat-message-input');
        const button = page.getByTestId('chat-send-message');
        const original = `Interrupted message ${returnedBeforeResponse}`;
        const newer = `New typing ${returnedBeforeResponse}`;
        await input.fill(original);
        let calls = 0, release;
        const pending = new Promise(resolve => { release = resolve; });
        const pattern = '**/api/messages';
        const handler = async route => {
          calls++;
          const payload = route.request().postDataJSON();
          await pending;
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messageId: payload.clientMessageId,
            data: { ...payload, id: payload.clientMessageId, senderId: 'u1', recipientId: 'u3', createdAt: new Date().toISOString(), read: false, type: 'text' } }) });
        };
        const visibility = async value => page.evaluate(value => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
          document.dispatchEvent(new Event('visibilitychange'));
        }, value);
        await page.route(pattern, handler);
        try {
          await button.click(); await expect.poll(() => calls).toBe(1);
          await input.fill(newer);
          await visibility('hidden');
          if (returnedBeforeResponse) await visibility('visible');
          release();
          if (!returnedBeforeResponse) {
            await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.[0]?.confirmed, queueKey)).toBe(true);
            await expect(input).toHaveValue(newer);
            await visibility('visible');
          }
          await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.length, queueKey)).toBe(0);
          await expect(button).toBeEnabled(); await expect(input).toHaveValue(newer);
          expect(calls).toBe(1);
          const directory = join(__dirname, '..', '.tmp', 'message-send-foreground', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
          mkdirSync(directory, { recursive: true });
          await page.screenshot({ path: join(directory, `return-${returnedBeforeResponse}.png`), fullPage: true });
        } finally {
          release(); await page.unroute(pattern, handler);
          await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
        }
      }
    });

    for (const scenario of ['dialog', 'upload', 'acknowledgement']) await run(`live chat image ${scenario} lifecycle`, async () => {
      if (!shouldStartMockApi) throw new Error('Requires isolated mock API');
      const queueKey = 'kurdlove:message-outbox:v3:' + JSON.stringify([`api:${new URL(mockApiBaseUrl).origin}`, 'u1', 'u3']);
      const visibility = value => page.evaluate(value => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);
      let uploads = 0, sends = 0, release = () => {};
      const gate = scenario === 'dialog' ? Promise.resolve() : new Promise(resolve => { release = resolve; });
      const mediaUrl = `${baseUrl}/__native-media-fixture.png`;
      const imageFixture = route => route.fulfill({ status: 200, contentType: 'image/png',
        body: readFileSync(join(__dirname, '..', 'assets', 'images', 'welcome-community-card.png')) });
      const upload = async route => {
        uploads++;
        if (scenario === 'upload') await gate;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ media: { url: mediaUrl } }) });
      };
      const send = async route => {
        sends++; const payload = route.request().postDataJSON();
        expect(payload.type).toBe('image'); expect(payload.mediaUri).toBe(mediaUrl);
        if (scenario === 'acknowledgement') await gate;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ messageId: payload.clientMessageId,
          data: { ...payload, id: payload.clientMessageId, senderId: 'u1', recipientId: 'u3', createdAt: new Date().toISOString(), read: false } }) });
      };
      await page.route(mediaUrl, imageFixture);
      await page.route('**/api/media', upload); await page.route('**/api/messages', send);
      try {
        await goto(page, '/messages'); await page.evaluate(key => localStorage.removeItem(key), queueKey);
        await goto(page, '/messages/chat?userId=u3&userName=Action%20Peer');
        const input = page.getByTestId('chat-message-input'); await input.fill('Keep my text with this photo');
        await openChatComposerTools(page);
        const chooser = page.waitForEvent('filechooser'); await page.getByTestId('chat-attach-image').click();
        const picker = await chooser;
        if (scenario === 'dialog') await visibility('hidden');
        await picker.setFiles(join(__dirname, '..', 'assets', 'images', 'welcome-community-card.png'));
        if (scenario === 'dialog') await visibility('visible');
        await expect.poll(() => uploads).toBe(1);
        if (scenario === 'acknowledgement') await expect.poll(() => sends).toBe(1);
        if (scenario !== 'dialog') { await visibility('hidden'); await visibility('visible'); release(); }
        await openChatComposerTools(page);
        await expect(page.getByTestId('chat-attach-image')).toBeEnabled();
        if (scenario !== 'upload') await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.length, queueKey)).toBe(0);
        else expect(await page.evaluate(key => localStorage.getItem(key), queueKey)).toBeNull();
        expect(sends).toBe(scenario === 'upload' ? 0 : 1);
        await expect(input).toHaveValue('Keep my text with this photo');
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        const directory = join(__dirname, '..', '.tmp', 'native-media-lifecycle', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(directory, { recursive: true }); await page.screenshot({ path: join(directory, `${scenario}.png`), fullPage: true });
      } finally {
        release(); await page.unroute('**/api/media', upload); await page.unroute('**/api/messages', send);
        await page.unroute(mediaUrl, imageFixture);
        await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
      }
    });

    for (const scenario of ['restart', 'foreground', 'storage']) await run(`live story reply ${scenario} recovery`, async () => {
      if (!shouldStartMockApi) throw new Error('Requires isolated mock API');
      const storyId = `story-reply-${scenario}`;
      const context = JSON.stringify([null, 'u3', null, null, null, null, null, `story-reply:${storyId}`]);
      const draftKey = 'kurdlove:chat-draft:v1:' + JSON.stringify(['live', 'u1', 'u3', context]);
      const queueKey = 'kurdlove:message-outbox:v3:' + JSON.stringify([`api:${new URL(mockApiBaseUrl).origin}`, 'u1', 'u3']);
      const storyEndpoint = `${mockApiBaseUrl}/api/stories/${storyId}`;
      const likeEndpoint = storyEndpoint + '/like';
      const directory = join(__dirname, '..', '.tmp', 'story-reply-recovery', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(directory, { recursive: true });
      const screenshot = async name => {
        await page.screenshot({ path: join(directory, `${name}.png`), fullPage: true });
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      };
      await page.route(storyEndpoint, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: {
        id: storyId, userId: 'u3', userName: 'Action Peer', seen: false, hasNew: true,
        imageUrl: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=600&q=80',
      } }) }));
      await page.route(likeEndpoint, route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { liked: false } }) }));
      const pattern = '**/api/messages', calls = [];
      let release = () => {}, fail = scenario === 'restart', gate = Promise.resolve();
      const handler = async route => {
        const payload = route.request().postDataJSON(); calls.push(payload); await gate;
        await route.fulfill({ status: fail ? 503 : 200, contentType: 'application/json', body: JSON.stringify(fail ? { message: 'Reply temporarily unavailable' } : {
          messageId: payload.clientMessageId, data: { ...payload, id: payload.clientMessageId, senderId: 'u1', recipientId: 'u3', createdAt: new Date().toISOString(), read: false, type: 'text' },
        }) });
      };
      const visibility = value => page.evaluate(value => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value }); document.dispatchEvent(new Event('visibilitychange'));
      }, value);
      await page.route(pattern, handler);
      try {
        await goto(page, '/messages');
        await page.evaluate(({ draftKey, queueKey }) => { localStorage.removeItem(draftKey); localStorage.removeItem(queueKey); }, { draftKey, queueKey });
        await goto(page, `/story-viewer?storyId=${storyId}`);
        const input = page.getByTestId('story-reply-input'), button = page.getByTestId('story-send-reply');
        await expect(input).toBeEditable();
        await input.fill('My saved story reply');
        await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').text, draftKey)).toBe('My saved story reply');
        if (scenario === 'restart') {
          await page.getByTestId('story-close-button').click(); await expect(input).toHaveCount(0);
          await goto(page, `/story-viewer?storyId=${storyId}`); await expect(input).toHaveValue('My saved story reply');
          await button.click(); await expect(button).toBeEnabled(); expect(calls).toHaveLength(1);
          const savedId = calls[0].clientMessageId;
          await goto(page, `/story-viewer?storyId=${storyId}`); await expect(input).toHaveValue('My saved story reply');
          expect(calls).toHaveLength(1); await screenshot('restored-draft'); fail = false;
          await button.click(); await expect(input).toHaveValue('');
          expect(calls).toHaveLength(2); expect(calls[1].clientMessageId).toBe(savedId);
          await screenshot('sent-once');
        } else if (scenario === 'foreground') {
          for (const returnedBeforeResponse of [false, true]) {
            await input.fill(`Interrupted story reply ${returnedBeforeResponse}`);
            gate = new Promise(resolve => { release = resolve; });
            await button.click(); await expect.poll(() => calls.length).toBe(returnedBeforeResponse ? 2 : 1);
            await input.fill('New typing remains'); await visibility('hidden');
            if (returnedBeforeResponse) await visibility('visible'); release();
            if (!returnedBeforeResponse) {
              await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.[0]?.confirmed, queueKey)).toBe(true);
              await visibility('visible');
            }
            await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}').items?.length, queueKey)).toBe(0);
            await expect(button).toBeEnabled(); await expect(input).toHaveValue('New typing remains');
            await screenshot(`foreground-${returnedBeforeResponse}`);
          }
          await goto(page, `/story-viewer?storyId=${storyId}`); await expect(input).toHaveValue('New typing remains'); expect(calls).toHaveLength(2);
        } else {
          const original = await page.evaluate(key => localStorage.getItem(key), draftKey);
          await goto(page, '/messages'); await page.evaluate(key => localStorage.setItem(key, '{broken-private-draft'), draftKey);
          await goto(page, `/story-viewer?storyId=${storyId}`);
          await expect(page.getByTestId('story-reply-storage-error')).toBeVisible(); await expect(button).toBeDisabled();
          await page.getByTestId('story-reply-storage-retry').click(); await expect(button).toBeDisabled();
          expect(await page.evaluate(key => localStorage.getItem(key), draftKey)).toBe('{broken-private-draft'); expect(calls).toHaveLength(0);
          await screenshot('storage-error');
          await page.evaluate(({ draftKey, original }) => localStorage.setItem(draftKey, original), { draftKey, original });
          await page.getByTestId('story-reply-storage-retry').click(); await expect(input).toHaveValue('My saved story reply'); await expect(button).toBeEnabled();
        }
      } finally {
        release(); await page.unroute(pattern, handler); await page.unroute(storyEndpoint); await page.unroute(likeEndpoint);
        await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
      }
    });

    await run("live chat send failure keeps draft", async () => {
      await goto(page, "/messages/chat?userId=u3&userName=Action%20Peer");
      await page.getByTestId("chat-message-input").fill("This live message should remain as a draft.", { timeout: 10_000 });
      await page.getByTestId("chat-send-message").click({ timeout: 10_000 });
      await assertText(page, /Could not save message|Draft is still here|This live message should remain as a draft/i);
    });

    await run("live swipe action failure shows notice", async () => {
      await goto(page, "/swipe");
      await assertText(page, /Action Peer|Dating/i);
      await clickAndAssertNotice(page, "swipe-action-like", /Could not sync like|Could not save dating action|Try again/i);
    });
  }

  if (runLiveManagementErrorChecks) {
    await run("live settings notification write failure shows feedback", async () => {
      await goto(page, "/settings-detail?section=notifications");
      await assertText(page, /Notification Settings|Push Notifications|Email Notifications/i);
      await clickAndAssertNotice(page, "settings-detail-toggle-email-notifications", /Could not save setting/i);
    });

    await run("live premium payment-disabled state is explicit", async () => {
      await goto(page, "/premium");
      await assertText(page, /Upgrade to Premium|Choose Your Plan/i);
      await expect(page.getByTestId("premium-subscribe")).toBeDisabled({ timeout: 10_000 });
      await expect(page.getByTestId("premium-restore")).toBeDisabled({ timeout: 10_000 });
      await assertText(page, /Payments unavailable|Restore unavailable|Payments are not configured/i);
    });

    await run("live message request action failure shows feedback", async () => {
      await goto(page, "/message-requests");
      const card = page.getByTestId("message-request-card-request-action-1");
      await expect(card).toBeVisible();
      const notice = interactionSmokeLanguage === 'ckb'
        ? 'نەمانتوانی ئەم داواکارییە تەواو بکەین. لەوانەیە پاشەکەوت کرابێت. دووبارە هەوڵ بدەرەوە.'
        : 'Could not finish this request. It may already be saved. Try again.';
      for (const action of ['decline', 'accept']) {
        const button = page.getByTestId(`message-request-${action}-request-action-1`);
        await expect(button).toBeEnabled();
        const box = await button.boundingBox();
        if (!box || box.height < 44 || box.x < 0 || box.x + box.width > viewportWidth + 1) throw new Error('Request action is too small or clipped');
        await button.click();
        await expect(page.getByText(notice, { exact: true })).toBeVisible();
        await expect(button).toBeEnabled();
        await expect(card).toBeVisible();
        if (!new URL(page.url()).pathname.endsWith('/message-requests')) throw new Error('Failed request left the review screen');
      }
      await assertLocalizedPage(page);
      const directory = join(__dirname, '..', '.tmp', 'message-request-action', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(directory, { recursive: true });
      await page.screenshot({ path: join(directory, 'request-failure.png'), fullPage: true });
    });

    await run("live message request foreground interruption", async () => {
      await goto(page, "/message-requests");
      const card = page.getByTestId("message-request-card-request-action-1");
      const button = page.getByTestId("message-request-accept-request-action-1");
      const notice = interactionSmokeLanguage === 'ckb'
        ? 'نەمانتوانی ئەم داواکارییە تەواو بکەین. لەوانەیە پاشەکەوت کرابێت. دووبارە هەوڵ بدەرەوە.'
        : 'Could not finish this request. It may already be saved. Try again.';
      await expect(card).toBeVisible();
      let calls = 0;
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      const routePattern = '**/api/message-requests/request-action-1/accept';
      const handler = async route => {
        calls += 1;
        if (calls === 1) await pending;
        await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Forced interrupted request failure' }) });
      };
      await page.route(routePattern, handler);
      try {
        await button.click();
        await expect.poll(() => calls).toBe(1);
        await expect(button).toBeDisabled();
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect(button).toBeEnabled();
        await button.click();
        await page.evaluate(() => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        const response = page.waitForResponse(r => r.url().endsWith('/api/message-requests/request-action-1/accept'));
        release();
        await response;
        await expect(button).toBeEnabled();
        await expect(card).toBeVisible();
        await expect(page.getByText(notice, { exact: true })).toHaveCount(0);
        if (calls !== 1) throw new Error('Background interaction dispatched a second request');
        if (!new URL(page.url()).pathname.endsWith('/message-requests')) throw new Error('Interrupted request navigated away');
        await button.click();
        await expect.poll(() => calls).toBe(2);
        await expect(page.getByText(notice, { exact: true })).toBeVisible();
        await expect(button).toBeEnabled();
        await expect(card).toBeVisible();
        await assertLocalizedPage(page);
        const directory = join(__dirname, '..', '.tmp', 'message-foreground', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(directory, { recursive: true });
        await page.screenshot({ path: join(directory, 'request-resumed.png'), fullPage: true });
      } finally {
        release();
        await page.unroute(routePattern, handler);
        await page.evaluate(() => {
          delete document.visibilityState;
          document.dispatchEvent(new Event('visibilitychange'));
        });
      }
    });

    await run("mobile operator routes stay web-only during live management smoke", async () => {
      for (const route of ["/admin/moderation", "/admin/users", "/admin/services"]) {
        await goto(page, route);
        await assertOperatorRouteBoundary(page);
      }
    });
  }

  if (runLiveSafetyErrorChecks) {
    await run("live report submit failure keeps report form", async () => {
      await goto(page, "/report?targetType=profile&targetId=u2");
      await assertText(page, /Report profile|Reports are sent/i);
      await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
      await page.getByTestId("report-details").fill("Forced live report failure should stay visible.", { timeout: 10_000 });
      await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
      await page.getByTestId("report-submit").click({ timeout: 10_000 });
      await assertText(page, /We could not confirm whether your report was received/i);
      await expect(page.getByTestId("report-submit")).toBeDisabled();
      await expect(page.getByTestId("report-details")).toHaveValue("Forced live report failure should stay visible.");
      await expect(page.getByTestId("report-success")).toHaveCount(0);
    });

    await run("live verification request failure shows feedback", async () => {
      await goto(page, "/settings-detail?section=verification");
      await assertText(page, /Verification|not verified|Request Verification/i);
      await clickAndAssertNotice(page, "settings-detail-action-request-verification", /Could not send verification request/i);
    });

    await run("live delete account failure stays in settings", async () => {
      await goto(page, "/settings-detail?section=delete-account");
      await assertText(page, /Delete Account|Permanent deletion/i);
      page.once("dialog", (dialog) => dialog.accept());
      await clickAndAssertNotice(page, "settings-detail-action-delete-account", /Could not delete account/i);
      await expectUrl(page, /\/settings-detail\?section=delete-account/, "failed live account deletion stays on settings detail");
    });

    await run("live settings unblock and unhide failures show feedback", async () => {
      await goto(page, "/settings-detail?section=blocked");
      await assertText(page, /Blocked Users|Action Target/i);
      await clickAndAssertNotice(page, "settings-detail-unblock-u2", /Could not save setting/i);

      await goto(page, "/settings-detail?section=safety");
      await assertText(page, /Hidden profiles|Action Target/i);
      await clickAndAssertNotice(page, "settings-detail-unhide-u2", /Could not save setting/i);
    });

    await run("live profile block failure restores action state", async () => {
      await goto(page, "/user-profile?userId=u2");
      await assertText(page, /Action Target|Live action-error QA profile/i);
      await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
      await clickAndAssertNotice(page, "user-profile-block", /Could not save profile action/i);
    });

    await run("live chat block failure shows feedback", async () => {
      await goto(page, "/messages/chat?userId=u2&userName=Action%20Target");
      await page.getByTestId("chat-open-actions").click({ timeout: 10_000 });
      await clickAndAssertNotice(page, "chat-action-block", /Could not save block setting/i);
    });
  }
  } else {
  await run("feed quick services", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "feed-services-tab", /\/services(?:\?|$)/, /Services|Search services/i);
  });

  await run("auth register validation and login switch", async () => {
    await goto(page, "/auth");
    await assertText(page, /Create your account|Register|Login/i);
    await expect(page.getByTestId("auth-beta-invite-code")).toHaveCount(0);
    await expect(page.getByText(/beta invite required|beta invite code/i)).toHaveCount(0);
    await expect(page.getByTestId("auth-register-email-start")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("auth-register-email-start")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-accept-core-policies").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-register-email-start")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-accept-sensitive-data").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-register-email-start")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-register-email-start").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-register-next-step")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-display-name").fill("Smoke User", { timeout: 10_000 });
    await expect(page.getByTestId("auth-register-next-step")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-register-next-step").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-day").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-day-option-4").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-month").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-month-option-5").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-year").click({ timeout: 10_000 });
    await page.getByTestId("auth-birthdate-year-option-1998").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-register-next-step")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-register-next-step").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-email").fill("smoke-user@example.com", { timeout: 10_000 });
    await page.getByTestId("auth-password").fill("smoke-password", { timeout: 10_000 });
    await expect(page.getByTestId("auth-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-open-login").click({ timeout: 10_000 });
    await assertText(page, /Welcome back|Sign in/i);
    await expect(page.getByTestId("auth-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-forgot-password").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-recovery-email")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("auth-recovery-email").fill("", { timeout: 10_000 });
    await expect(page.getByTestId("auth-recovery-send")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-recovery-email").fill("smoke-user@example.com", { timeout: 10_000 });
    await expect(page.getByTestId("auth-recovery-send")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-recovery-back").click({ timeout: 10_000 });
    await expect(page.getByTestId("auth-submit")).toBeVisible({ timeout: 10_000 });

    await goto(page, "/auth?mode=recovery");
    await expect(page.getByTestId("auth-recovery-header")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("auth-back-welcome")).toHaveCount(0);
    await expect(page.getByTestId("auth-submit")).toHaveCount(0);
    await expect(page.getByTestId("auth-recovery-password")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("auth-recovery-password").fill("Strong-recovery-password-2026!", { timeout: 10_000 });
    await page.getByTestId("auth-recovery-confirm-password").fill("Strong-recovery-password-2026!", { timeout: 10_000 });
    await expect(page.getByTestId("auth-recovery-update")).toBeDisabled({ timeout: 10_000 });
    await assertText(page, /invalid or has expired/i);

    await goto(page, "/auth?mode=recovery&context=admin");
    await expect(page.getByTestId("auth-admin-recovery-badge")).toBeVisible({ timeout: 10_000 });
    await assertText(page, /Admin password recovery/i);
    await expect(page.getByTestId("auth-back-welcome")).toHaveCount(0);
    await expect(page.getByTestId("auth-recovery-password")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("auth-recovery-update")).toBeDisabled({ timeout: 10_000 });
    await assertText(page, /invalid or has expired/i);
  });

  await run("onboarding profile required controls and photo-only rule", async () => {
    const fixture = await createOnboardingFixturePage(browser, baseUrl, {
      viewport: { width: viewportWidth, height: viewportHeight }, language: interactionSmokeLanguage,
    });
    const page = fixture.page;
    try {
    await goto(page, "/onboarding-profile");
    await fixture.ready();
    await assertText(page, /Complete your dating profile|About|Kurdish|Dating|Photos/i);

    await expect(page.getByText("Use your current city and country.")).toHaveCount(0);
    await page.waitForTimeout(2_000);
    const locationFallback = page.getByTestId("onboarding-location-fallback");
    const hasLocationFallback = (await locationFallback.count()) > 0;
    if (hasLocationFallback) {
      await expect(locationFallback).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId("onboarding-detect-location")).toBeVisible({ timeout: 10_000 });
    } else {
      await expect(page.getByTestId("onboarding-detect-location")).toHaveCount(0);
    }
    await expect(page.getByTestId("onboarding-gender-female")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("onboarding-gender-male")).toBeVisible({ timeout: 10_000 });
    const manualLocation = page.getByTestId("onboarding-field-city-country");
    const resolveLocation = page.getByTestId("onboarding-resolve-location");
    if (hasLocationFallback) {
      await expect(manualLocation).toBeVisible({ timeout: 10_000 });
      await expect(manualLocation).toBeEnabled({ timeout: 10_000 });
      await manualLocation.fill("Oslo, Norway");
      await expect(resolveLocation).toBeVisible({ timeout: 10_000 });
      await expect(resolveLocation).toBeEnabled({ timeout: 10_000 });
    } else {
      await expect(manualLocation).toHaveCount(0);
      await expect(resolveLocation).toHaveCount(0);
    }
    await expect(page.getByTestId("onboarding-region-dropdown")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("onboarding-hometown-dropdown")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("onboarding-field-short-bio")).toHaveCount(0);
    await expect(page.getByTestId("onboarding-field-about-me")).toHaveCount(0);
    await expect(page.getByText("Kurdish artists", { exact: true })).toHaveCount(0);
    const occupationSearch = page.getByTestId("onboarding-occupation-search");
    await expect(occupationSearch).toBeVisible({ timeout: 10_000 });
    await occupationSearch.fill("software");
    await expect(page.getByTestId("onboarding-occupation-software-tech")).toBeVisible({ timeout: 10_000 });
    await occupationSearch.fill("");
    await expect(page.locator('[data-testid^="onboarding-education-"]').first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Photo URLs|image URL|public image URL/i)).toHaveCount(0);
    await expect(page.getByTestId("onboarding-next")).toBeDisabled({ timeout: 10_000 });

    await expect(page.getByTestId("onboarding-step-finish")).toBeVisible({ timeout: 10_000 });
    await fixture.ready();
    await assertLocalizedPage(page);
    } finally {
      await fixture.close();
    }
  });

  await run("feed quick questions", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "feed-questions-quick-button", /\/questions(?:\?|$)/, /Questions|Ask, answer/i);
  });

  await run("feed trending search", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "feed-trending-button", /\/search(?:\?|$)/, /Search|Tags|Kurdistan/i);
  });

  await run("feed search icon opens search", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "feed-search-button", /\/search(?:\?|$)/, /Search|Top|Accounts|Tags/i);
  });

  await run("feed post opens detail", async () => {
    await goto(page, "/");
    const post = page.locator('[data-testid^="post-open-"]').first();
    if (await post.count()) {
      await post.click({ timeout: 10_000 });
      await expectUrl(page, /\/post-detail\?postId=/, "feed post detail");
      await assertText(page, /Post|comments|reactions|sharing/i);
      return;
    }

    await expect(page.getByTestId("feed-create-post-composer")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Could not load feed|Connection unavailable/i)).toHaveCount(0);
  });

  await run("feed hashtag opens hashtag search", async () => {
    await goto(page, "/");
    const hashtag = page.locator('[data-testid^="post-hashtag-"]').first();
    if (await hashtag.count()) {
      await hashtag.click({ timeout: 10_000 });
      await expectUrl(page, /\/search\?/, "feed hashtag search");
      await assertText(page, /Search|Tags|Kurd/i);
      return;
    }

    await expect(page.getByTestId("feed-create-post-composer")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Could not load feed|Connection unavailable/i)).toHaveCount(0);
  });

  await run("post reactions persist without double counting", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Post reaction check requires local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const evidenceDir = join(__dirname, "..", ".tmp", "post-reaction-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    try {
      await goto(page, "/");
      const like = page.getByTestId("like-p2");
      await expect(like).toBeVisible({ timeout: 15_000 });
      const initialCount = Number((await like.innerText()).replace(/\D/g, ""));
      await like.click();
      await expect(like).toBeEnabled();
      await expect(like).toContainText(String(initialCount + 1));
      await like.click();
      await expect(like).toBeEnabled();
      await expect(like).toContainText(String(initialCount));
      for (const reaction of ["fire", "love"]) {
        await longPressLocator(page, like);
        const choice = page.getByTestId(`post-reaction-p2-${reaction}`);
        await expect(choice).toBeVisible();
        await expect.poll(() => page.locator('[data-testid^="post-reaction-p2-"]').evaluateAll(nodes => (
          nodes.length === 7 && nodes.every(node => {
            const rect = node.getBoundingClientRect();
            const middleX = rect.x + rect.width / 2, middleY = rect.y + rect.height / 2;
            const points = [[rect.left + 2, middleY], [rect.right - 2, middleY], [middleX, rect.top + 2], [middleX, rect.bottom - 2]];
            return rect.width >= 43.5 && rect.height >= 43.5 && rect.left >= 0 && rect.right <= innerWidth
              && points.every(([x, y]) => { const hit = document.elementFromPoint(x, y); return hit === node || node.contains(hit); });
          })
        ))).toBe(true);
        const size = await choice.evaluate(node => ({ width: node.offsetWidth, height: node.offsetHeight }));
        if (size.width < 44 || size.height < 44) throw new Error(`Reaction touch target is too small: ${JSON.stringify(size)}`);
        await page.screenshot({ path: join(evidenceDir, "reaction-picker.png") });
        await choice.click();
        await expect(like).toBeEnabled();
        await expect(like).toContainText(String(initialCount + 1));
        const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_post_likes") || "[]").filter(row => row.postId === "p2"));
        expect(stored).toHaveLength(1);
        expect(stored[0].liked).toBe(true);
        expect(stored[0].reactionType).toBe(reaction);
      }
      await page.reload();
      await expect(like).toContainText(String(initialCount + 1), { timeout: 15_000 });
      await expect(like).toContainText("\u2764");
      await like.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "reaction-restored.png") });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      page.off("pageerror", recordError);
    }
  });

  await run("post reaction storage failure preserves confirmed state", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Post reaction check requires local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const evidenceDir = join(__dirname, "..", ".tmp", "post-reaction-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const restoreStorage = () => page.evaluate(() => {
      if (window.__postOriginalSetItem) Storage.prototype.setItem = window.__postOriginalSetItem;
      delete window.__postOriginalSetItem;
    });
    try {
      await goto(page, "/");
      const like = page.getByTestId("like-p2");
      await expect(like).toBeVisible({ timeout: 15_000 });
      const beforeText = await like.innerText();
      const beforeLabel = await like.getAttribute("aria-label");
      const beforeStorage = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_likes"));
      await page.evaluate(() => {
        window.__postOriginalSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === "kurdlove_local_post_likes") throw new Error("Isolated post reaction storage failure");
          return window.__postOriginalSetItem.call(this, key, value);
        };
      });
      for (const action of ["like", "reaction"]) {
        if (action === "like") await like.click();
        else {
          await longPressLocator(page, like);
          await page.getByTestId("post-reaction-p2-fire").click();
        }
        const alert = page.getByTestId("app-alert-dialog");
        await expect(alert).toBeVisible();
        await expect(alert).not.toContainText("Isolated post reaction storage failure");
        await expect(alert).toContainText(interactionSmokeLanguage === "ckb"
          ? "نەمانتوانی کاردانەوەکەت پشتڕاست بکەینەوە"
          : "We could not confirm your reaction.");
        expect(await like.innerText()).toBe(beforeText);
        expect(await like.getAttribute("aria-label")).toBe(beforeLabel);
        expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_likes"))).toBe(beforeStorage);
        await page.screenshot({ path: join(evidenceDir, `failure-${action}.png`) });
        await page.getByTestId("app-alert-confirm").click();
        await expect(alert).toBeHidden();
        await expect(like).toBeEnabled();
      }
      await restoreStorage();
      await longPressLocator(page, like);
      await page.getByTestId("post-reaction-p2-fire").click();
      await expect(like).toBeEnabled();
      await expect(like).toContainText("\uD83D\uDD25");
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_post_likes") || "[]").find(row => row.postId === "p2")?.reactionType)).toBe("fire");
      await like.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "reaction-recovered.png") });
      expect(errors).toEqual([]);
    } finally {
      await restoreStorage();
      page.off("pageerror", recordError);
    }
  });


  await run("corrupt local reactions stay intact and recover in feed and profile", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Local reaction storage check requires local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const evidenceDir = join(__dirname, "..", ".tmp", "local-post-like-storage", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/");
    const original = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_likes"));
    const restore = () => page.evaluate(value => {
      if (value === null) localStorage.removeItem("kurdlove_local_post_likes");
      else localStorage.setItem("kurdlove_local_post_likes", value);
    }, original);
    try {
      for (const broken of ["{broken", '[{"userId":"other-owner","postId":"other-post","liked":"invalid"}]']) {
        await page.evaluate(value => localStorage.setItem("kurdlove_local_post_likes", value), broken);
        await page.reload();
        const error = page.getByTestId("post-reaction-read-error-p2");
        await expect(error).toBeVisible({ timeout: 15_000 });
        await expect(error).toContainText(interactionSmokeLanguage === "ckb" ? "نەتوانرا کاردانەوەکانت" : "Could not load your reactions");
        await expect(page.getByTestId("like-p2")).toBeDisabled();
        const retry = page.getByTestId("post-reaction-retry-p2");
        await retry.click();
        await expect(retry).toBeEnabled();
        await expect(error).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_likes"))).toBe(broken);
        const size = await retry.evaluate(node => ({ width: node.offsetWidth, height: node.offsetHeight }));
        expect(size.width).toBeGreaterThanOrEqual(48); expect(size.height).toBeGreaterThanOrEqual(48);
        await error.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(evidenceDir, "feed-read-error.png") });
        await goto(page, "/profile");
        await page.getByTestId("profile-tab-liked").click({ timeout: 10_000 });
        const profileError = page.getByTestId("profile-local-likes-state");
        const profileRetry = page.getByTestId("profile-local-likes-retry");
        await expect(profileRetry).toBeVisible({ timeout: 10_000 });
        await expect(profileError).toContainText(interactionSmokeLanguage === "ckb" ? "نەتوانرا کاردانەوەکانت" : "Could not load your reactions");
        await profileRetry.click();
        await expect(profileRetry).toBeEnabled();
        expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_likes"))).toBe(broken);
        await profileError.scrollIntoViewIfNeeded();
        const messageBounds = await page.getByTestId("profile-local-likes-message").evaluate(node => {
          const rect = node.getBoundingClientRect(), parent = node.parentElement.getBoundingClientRect();
          return { start: rect.left - parent.left, end: parent.right - rect.right, align: getComputedStyle(node).textAlign };
        });
        expect(messageBounds.start).toBeGreaterThanOrEqual(15);
        expect(messageBounds.end).toBeGreaterThanOrEqual(15);
        expect(messageBounds.align).toBe("center");
        await page.screenshot({ path: join(evidenceDir, "profile-read-error.png") });
        await restore();
        await profileRetry.click();
        await expect(profileError).toBeHidden();
        await goto(page, "/");
        await expect(page.getByTestId("like-p2")).toBeEnabled({ timeout: 15_000 });
        await expect(page.getByTestId("post-reaction-read-error-p2")).toHaveCount(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await restore();
      page.off("pageerror", recordError);
    }
  });

  await run("post comments expand inline and collapse", async () => {
    await goto(page, "/");
    if (interactionSmokeAccessMode === "local") await expect(page.getByTestId("comments-p1")).toBeVisible({ timeout: 15000 });
    const openedComments = await clickIfEnabledByTestIdPrefix(page, "comments-");
    if (!openedComments) {
      await expect(page.getByTestId("feed-create-post-composer")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByText(/Could not load feed|Connection unavailable/i)).toHaveCount(0);
      return;
    }
    await expect(page.getByTestId("comments-inline")).toBeVisible({ timeout: 10_000 });
    const commentsBox = await page.getByTestId("comments-inline").boundingBox();
    if (!commentsBox || commentsBox.width > 460 || commentsBox.height > 760) {
      throw new Error(`Inline comments have unexpected web size: ${JSON.stringify(commentsBox)}`);
    }
    await expect(page.getByLabel("Dismiss comments overlay")).toHaveCount(0);
    await page.getByTestId("comments-close-button").click({ timeout: 10_000 });
    await expect(page.getByTestId("comments-inline")).toBeHidden({ timeout: 10_000 });
  });

  await run("local seeded comment thread opens and retains its controls", async () => {
    if (interactionSmokeAccessMode !== "local") return;
    await goto(page, "/");
    const previous = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"));
    try {
      await page.evaluate(() => {
        localStorage.setItem("kurdlove_local_post_comments", JSON.stringify([
          { id: "comment-visual-fixture", postId: "p1", userId: "1", userName: "Dara Hawrami", userAvatar: "", text: "That evening light is beautiful.", timeAgo: "1h", likes: 2, liked: false, replies: [], createdAt: new Date().toISOString() },
          { id: "local-comment-own-visual-fixture", postId: "p1", userId: "me", userName: "Shilan Amedi", userAvatar: "", text: "A favourite place to visit with family.", timeAgo: "30m", likes: 0, liked: false, replies: [], createdAt: new Date().toISOString() },
        ]));
      });
      await goto(page, "/");
      await expect(page.getByTestId("comments-p1")).toBeVisible({ timeout: 15000 });
      await page.getByTestId("comments-p1").click();
      await expect(page.getByTestId("comments-inline")).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId("comment-input")).toBeVisible();
      await expect(page.getByTestId("comment-hold-report-comment-visual-fixture")).toBeVisible();
      await expect(page.getByTestId("comment-hold-delete-local-comment-own-visual-fixture")).toBeVisible();
      await page.waitForTimeout(1000);
      await expect(page.getByTestId("comments-inline")).toBeVisible();
      await page.getByTestId("comments-close-button").click();
      await expect(page.getByTestId("comments-inline")).toBeHidden();
    } finally {
      await page.evaluate(value => { if (value === null) localStorage.removeItem("kurdlove_local_post_comments"); else localStorage.setItem("kurdlove_local_post_comments", value); }, previous);
    }
  });

  await run("post comment report routes to moderation form", async () => {
    await goto(page, "/");
    const openedComments = await clickIfEnabledByTestIdPrefix(page, "comments-");
    if (!openedComments) {
      await expect(page.getByTestId("feed-create-post-composer")).toBeVisible({ timeout: 10_000 });
      return;
    }
    await expect(page.getByTestId("comments-inline")).toBeVisible({ timeout: 10_000 });
    const reportTarget = await firstEnabledByTestIdPrefix(page, "comment-hold-report-");
    if (!reportTarget) {
      await page.getByTestId("comments-close-button").click({ timeout: 10_000 });
      return;
    }
    await longPressLocator(page, reportTarget);
    await expect(page.getByTestId("comment-action-sheet")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("comment-action-report").click({ timeout: 10_000 });
    await expectUrl(page, /\/report\?/, "comment report");
    await assertText(page, /Report comment|Reports are sent/i);
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("local post comment owner delete lifecycle", async () => {
    await goto(page, "/");
    const openedComments = await clickIfEnabledByTestIdPrefix(page, "comments-");
    if (!openedComments) {
      await expect(page.getByTestId("feed-create-post-composer")).toBeVisible({ timeout: 10_000 });
      return;
    }
    await expect(page.getByTestId("comments-inline")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("comment-input").fill("Smoke delete comment stays removable before database.", { timeout: 10_000 });
    await expect(page.getByTestId("comment-send-button")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("comment-send-button").click({ timeout: 10_000 });
    await assertText(page, /Smoke delete comment stays removable before database/i);
    const deleteTarget = await firstEnabledByTestIdPrefix(page, "comment-hold-delete-local-comment-");
    if (!deleteTarget) throw new Error("The new local comment did not expose its owner action");
    await longPressLocator(page, deleteTarget);
    await expect(page.getByTestId("comment-action-sheet")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("comment-action-delete").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("app-alert-confirm").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden({ timeout: 10_000 });
    await page.waitForTimeout(1_000);
    const deletedComment = page.getByText(/Smoke delete comment stays removable before database/i);
    if (await deletedComment.isVisible({ timeout: 2_000 }).catch(() => false)) {
      const localComments = await page.evaluate(() => window.localStorage.getItem("kurdlove_local_post_comments"));
      const deleteTestIds = await page.locator('[data-testid^="comment-hold-delete-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
      const commentSheetVisible = await page.getByTestId("comments-inline").isVisible().catch(() => false);
      const alertVisible = await page.getByTestId("app-alert-dialog").isVisible().catch(() => false);
      throw new Error(`Deleted comment is still visible. Stored comments: ${localComments}; delete controls: ${JSON.stringify(deleteTestIds)}; sheet visible: ${commentSheetVisible}; alert visible: ${alertVisible}`);
    }
    await page.getByTestId("comments-close-button").click({ timeout: 10_000 });
  });

  await run("comment read failure has an inline retry without losing the draft", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Comment read check requires local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-comment-reads", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    try {
      await goto(page, "/");
      const trigger = await firstEnabledByTestIdPrefix(page, "comments-");
      if (!trigger) throw new Error("Missing comment fixture");
      const postId = (await trigger.getAttribute("data-testid")).slice("comments-".length);
      await page.evaluate(postId => {
        const actor = JSON.parse(localStorage.getItem("kurdlove_local_current_user") || "null");
        if (!actor) throw new Error("Missing comment author fixture");
        const comments = JSON.parse(localStorage.getItem("kurdlove_local_post_comments") || "[]").filter(row => row.id !== "local-comment-read-fixture");
        comments.push({ id: "local-comment-read-fixture", postId, userId: actor.id, userName: actor.name, userAvatar: actor.avatar,
          text: "Smoke persisted comment recovered after retry.", timeAgo: "now", likes: 0, liked: false, replies: [], createdAt: new Date().toISOString() });
        localStorage.setItem("kurdlove_local_post_comments", JSON.stringify(comments));
        window.__commentOriginalGetItem = Storage.prototype.getItem;
        Storage.prototype.getItem = function (name) {
          if (name === "kurdlove_local_post_comments") throw new Error("Isolated comment read failure");
          return window.__commentOriginalGetItem.call(this, name);
        };
      }, postId);
      await trigger.click();
      const input = page.getByTestId("comment-input");
      const draft = "Smoke read retry keeps the draft.";
      await input.fill(draft);
      const notice = page.getByTestId("comments-load-error");
      await expect(notice).toBeVisible({ timeout: 20_000 });
      await expect(notice).not.toContainText("Isolated comment read failure");
      await expect(input).toHaveValue(draft);
      const retry = page.getByTestId("comments-retry");
      const box = await retry.boundingBox();
      if (!box || box.width < 44 || box.height < 44) throw new Error("Comment retry touch target is too small");
      await notice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "read-failure.png") });
      await page.evaluate(() => { Storage.prototype.getItem = window.__commentOriginalGetItem; delete window.__commentOriginalGetItem; });
      await retry.click();
      await expect(notice).toHaveCount(0);
      await page.screenshot({ path: join(evidenceDir, "read-recovered.png") });
      const recovered = page.getByTestId("comment-hold-delete-local-comment-read-fixture");
      await expect(recovered).toBeVisible();
      await expect(recovered).toContainText("Smoke persisted comment recovered after retry.");
      await expect(input).toHaveValue(draft);
      await page.getByTestId("comments-inline").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "read-recovered.png") });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await page.evaluate(() => {
        if (window.__commentOriginalGetItem) Storage.prototype.getItem = window.__commentOriginalGetItem;
        delete window.__commentOriginalGetItem;
      });
      page.off("pageerror", recordError);
    }
  });

  await run("comment storage failures preserve draft likes and deletion state", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Comment persistence check requires local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-comment-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const failStorage = async key => page.evaluate(key => {
      window.__commentOriginalSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key) throw new Error("Isolated comment storage failure");
        return window.__commentOriginalSetItem.call(this, name, value);
      };
    }, key);
    const restoreStorage = async () => page.evaluate(() => {
      if (window.__commentOriginalSetItem) Storage.prototype.setItem = window.__commentOriginalSetItem;
      delete window.__commentOriginalSetItem;
    });
    try {
      await goto(page, "/");
      if (!await clickIfEnabledByTestIdPrefix(page, "comments-")) throw new Error("Missing comment fixture");
      const body = "Smoke comment recovery keeps this draft.";
      const input = page.getByTestId("comment-input");
      await input.fill(body);
      const before = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"));
      await failStorage("kurdlove_local_post_comments");
      await page.getByTestId("comment-send-button").click();
      await expect(page.getByText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا لێدوان پاشەکەوت بکرێت. ڕەشنووسەکەت هێشتا لێرەیە."
        : "Could not save comment. Your draft is still here.", { exact: true })).toBeVisible();
      await expect(input).toHaveValue(body);
      expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"))).toBe(before);
      await input.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "comment-draft-preserved.png") });
      await restoreStorage();
      await page.getByTestId("comment-send-button").click();
      await expect(input).toHaveValue("");
      const rows = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_post_comments") || "[]"));
      const matches = rows.filter(row => row.text === body);
      expect(matches).toHaveLength(1);
      const id = matches[0].id;
      const like = page.getByTestId(`comment-like-${id}`);
      const beforeLabel = await like.getAttribute("aria-label");
      const beforeLikes = await page.evaluate(() => localStorage.getItem("kurdlove_local_comment_likes"));
      await failStorage("kurdlove_local_comment_likes");
      await like.click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      await expect(page.getByTestId("app-alert-dialog")).toContainText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا حەزکردنی لێدوان نوێ بکرێتەوە" : "Could not update comment like");
      expect(await like.getAttribute("aria-label")).toBe(beforeLabel);
      expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_comment_likes"))).toBe(beforeLikes);
      await page.screenshot({ path: join(evidenceDir, "comment-like-preserved.png") });
      await page.getByTestId("app-alert-confirm").click();
      await restoreStorage();
      await like.click();
      await expect(like).not.toHaveAttribute("aria-label", beforeLabel);
      const requestDelete = async () => {
        await longPressLocator(page, page.getByTestId(`comment-hold-delete-${id}`));
        await page.getByTestId("comment-action-delete").click();
        await expect(page.getByTestId("comment-action-sheet")).toHaveCount(0);
        await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
        await page.getByTestId("app-alert-confirm").click();
        await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      };
      await failStorage("kurdlove_local_post_comments");
      await requestDelete();
      const deleteNotice = page.getByText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا بۆچوون بسڕدرێتەوە. دووبارە هەوڵ بدە." : "Could not delete comment. Try again.", { exact: true });
      await expect(deleteNotice).toBeVisible();
      await expect(page.getByTestId(`comment-hold-delete-${id}`)).toBeVisible();
      await deleteNotice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, "comment-delete-preserved.png") });
      await restoreStorage();
      await requestDelete();
      await expect(page.getByTestId(`comment-hold-delete-${id}`)).toHaveCount(0);
      const remaining = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_post_comments") || "[]"));
      expect(remaining.some(row => row.id === id)).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await restoreStorage();
      page.off("pageerror", recordError);
    }
  });

  for (const scenario of ["read corruption", "lost acknowledgements"]) await run(`local RSVP ${scenario} across list and detail`, async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("RSVP checks require isolated fixtures");
    const errors = [], recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const dir = join(__dirname, "..", ".tmp", "local-event-rsvp", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(dir, { recursive: true });
    await goto(page, "/events");
    const original = await page.evaluate(() => localStorage.getItem("kurdlove_local_event_rsvps"));
    const restoreWrite = () => page.evaluate(() => {
      if (window.__rsvpOriginalSet) Storage.prototype.setItem = window.__rsvpOriginalSet;
      delete window.__rsvpOriginalSet;
    });
    const loseAck = () => page.evaluate(() => {
      window.__rsvpOriginalSet = Storage.prototype.setItem;
      let failed = false;
      Storage.prototype.setItem = function (key, value) {
        const result = window.__rsvpOriginalSet.call(this, key, value);
        if (key === "kurdlove_local_event_rsvps" && !failed) { failed = true; throw Error("Isolated lost RSVP acknowledgement"); }
        return result;
      };
    });
    try {
      for (const [surface, route, testId, eventId] of [
        ["detail", "/event-detail?eventId=e1", "event-rsvp", "e1"],
        ["featured", "/events", "event-featured-rsvp-e1", "e1"],
        ["regular", "/events", "event-rsvp-e3", "e3"],
      ]) {
        await page.evaluate(() => localStorage.setItem("kurdlove_local_event_rsvps", "[]"));
        await goto(page, route);
        const button = page.getByTestId(testId);
        await expect(button).toBeEnabled(); await button.scrollIntoViewIfNeeded();
        const before = (await button.textContent()).trim();
        await page.screenshot({ path: join(dir, `${surface}-ready.png`) });
        if (scenario === "read corruption") {
          await page.evaluate(() => localStorage.setItem("kurdlove_local_event_rsvps", "{broken"));
          await goto(page, route); await expect(button).toBeDisabled();
          const error = page.getByTestId("local-rsvp-error").first(); await expect(error).toBeVisible(); await error.scrollIntoViewIfNeeded();
          await expect(error).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: join(dir, `${surface}-read-error.png`) });
          const retry = page.getByTestId("local-rsvp-retry").first(); const box = await retry.boundingBox();
          expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
          await retry.click(); await expect(retry).toBeEnabled(); await expect(button).not.toHaveAttribute("aria-busy", "true");
          expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_event_rsvps"))).toBe("{broken");
          await page.evaluate(() => localStorage.setItem("kurdlove_local_event_rsvps", "[]"));
          await retry.click(); await expect(button).toBeEnabled(); await expect(page.getByTestId("local-rsvp-error")).toHaveCount(0);
        } else {
          for (const going of [true, false]) {
            await loseAck(); await button.click();
            await expect(page.getByTestId("local-rsvp-error").first()).toBeVisible();
            await expect(button).toHaveText(interactionSmokeLanguage === "ckb" ? "دووبارە هەوڵبدەرەوە" : "Retry"); await expect(button).toBeEnabled();
            const stored = await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_event_rsvps")).filter(row => row.eventId === id), eventId);
            expect(stored).toHaveLength(1); expect(stored[0].isGoing).toBe(going);
            await restoreWrite(); await button.click(); await expect(page.getByTestId("local-rsvp-error")).toHaveCount(0);
            if (going) await expect(button).not.toHaveText(before); else await expect(button).toHaveText(before);
            expect(await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_event_rsvps")).filter(row => row.eventId === id).length, eventId)).toBe(1);
          }
          await button.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(dir, `${surface}-recovered.png`) });
        }
        await assertLocalizedPage(page); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      }
      if (scenario === "lost acknowledgements") {
        await page.evaluate(() => localStorage.setItem("kurdlove_local_event_rsvps", "[]")); await goto(page, "/events");
        const listButton = page.getByTestId("event-featured-rsvp-e1"); await expect(listButton).toBeEnabled(); const before = (await listButton.textContent()).trim();
        await listButton.click(); await expect(listButton).not.toHaveText(before);
        await page.getByTestId("event-featured-open-e1").click({ position: { x: 24, y: 24 } }); await expect(page.getByTestId("event-rsvp")).not.toHaveText(before);
        await page.getByTestId("event-rsvp").click(); await expect(page.getByTestId("event-rsvp")).toHaveText(before);
        await page.goBack(); await expect(listButton).toHaveText(before);
      }
      expect(errors).toEqual([]);
    } finally {
      await restoreWrite(); await page.evaluate(raw => { if (raw === null) localStorage.removeItem("kurdlove_local_event_rsvps"); else localStorage.setItem("kurdlove_local_event_rsvps", raw); }, original);
      page.off("pageerror", recordError);
    }
  });

  for (const scenario of ["read corruption", "lost acknowledgements"]) await run(`local saved items ${scenario} across all consumers`, async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Saved-item check requires isolated fixtures");
    const errors = [], recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const dir = join(__dirname, "..", ".tmp", "local-saved-storage", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(dir, { recursive: true });
    await goto(page, "/");
    const original = await page.evaluate(() => ({ saved: localStorage.getItem("kurdlove_local_saved_items"), questions: localStorage.getItem("kurdlove_local_questions") }));
    const restoreWrite = () => page.evaluate(() => {
      if (window.__savedOriginalSet) Storage.prototype.setItem = window.__savedOriginalSet;
      delete window.__savedOriginalSet;
    });
    const loseAck = () => page.evaluate(() => {
      window.__savedOriginalSet = Storage.prototype.setItem;
      let failed = false;
      Storage.prototype.setItem = function (key, value) {
        const result = window.__savedOriginalSet.call(this, key, value);
        if (key === "kurdlove_local_saved_items" && !failed) { failed = true; throw Error("Isolated lost saved acknowledgement"); }
        return result;
      };
    });
    const surfaces = [
      ["post", "/", "save-p1"],
      ["event", "/event-detail?eventId=e1", "event-save"],
      ["service", "/service-profile?providerId=p1", "service-profile-save"],
      ["question", "/question-detail?questionId=local-question-bookmark-proof", "question-save"],
      ["profile", "/user-profile?userId=1", "user-profile-save"],
    ];
    try {
      await page.evaluate(() => {
        localStorage.setItem("kurdlove_local_questions", JSON.stringify([{
          id: "local-question-bookmark-proof", authorId: "1", title: "Weekend recommendations",
          body: "Where do you like to spend a quiet weekend with friends?", category: "Community", city: "Oslo", country: "Norway",
          language: "English", answersCount: 0, createdAt: new Date().toISOString(), isAnonymous: false, status: "published",
        }]));
      });
      for (const [type, route, testId] of surfaces) {
        await page.evaluate(() => localStorage.setItem("kurdlove_local_saved_items", "[]"));
        await goto(page, route);
        if (type === "profile") await page.getByTestId("user-profile-hero-options-button").click();
        const button = page.getByTestId(testId);
        await expect(button).toBeEnabled();
        await button.scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(dir, `${type}-ready.png`) });
        if (scenario === "read corruption") {
          await page.evaluate(() => localStorage.setItem("kurdlove_local_saved_items", "{broken"));
          await goto(page, route);
          if (type === "profile") await page.getByTestId("user-profile-hero-options-button").click();
          await expect(button).toBeDisabled();
          const error = page.getByTestId("local-saved-error").first();
          await expect(error).toBeVisible();
          await error.scrollIntoViewIfNeeded();
          await expect(error).toBeInViewport({ ratio: 1 });
          await page.screenshot({ path: join(dir, `${type}-read-error.png`) });
          const retry = page.getByTestId("local-saved-retry").first();
          const box = await retry.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
          await retry.click(); await expect(retry).toBeEnabled();
          await expect(button).not.toHaveAttribute("aria-busy", "true");
          expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_saved_items"))).toBe("{broken");
          await page.evaluate(() => localStorage.setItem("kurdlove_local_saved_items", "[]"));
          await retry.click(); await expect(button).toBeEnabled();
          await expect(page.getByTestId("local-saved-error")).toHaveCount(0);
        } else {
          await loseAck(); await button.click();
          await expect(page.getByTestId("local-saved-error").first()).toBeVisible();
          expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_saved_items")).length)).toBe(1);
          await restoreWrite();
          await button.click(); await expect(page.getByTestId("local-saved-error")).toHaveCount(0);
          expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_saved_items")).length)).toBe(1);
          await button.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(dir, `${type}-saved.png`) });
          const savedRow = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_saved_items"))[0]);
          await goto(page, "/profile"); await page.getByTestId("profile-tab-saved").click();
          await page.getByTestId(`profile-saved-item-${type}-${savedRow.entityId}`).click();
          await expect(page).toHaveURL(new RegExp(`${type === "profile" ? "userId" : type === "service" ? "providerId" : `${type}Id`}=${encodeURIComponent(savedRow.entityId)}(?:&|$)`));
          if (type === "profile") await page.getByTestId("user-profile-hero-options-button").click();
          await expect(button).toBeEnabled();
          await loseAck(); await button.click();
          await expect(page.getByTestId("local-saved-error").first()).toBeVisible();
          expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_saved_items")).length)).toBe(0);
          await restoreWrite(); await button.click(); await expect(page.getByTestId("local-saved-error")).toHaveCount(0);
          expect(await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_saved_items")).length)).toBe(0);
        }
        await assertLocalizedPage(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      }
      if (scenario === "read corruption") {
        await page.evaluate(() => localStorage.setItem("kurdlove_local_saved_items", "{broken"));
        await goto(page, "/profile"); await page.getByTestId("profile-tab-saved").click();
        await expect(page.getByTestId("local-saved-error")).toBeVisible();
        await expect(page.getByTestId("profile-empty-explore")).toHaveCount(0);
        await page.getByTestId("local-saved-error").scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(dir, "saved-list-read-error.png") });
        await page.evaluate(() => localStorage.setItem("kurdlove_local_saved_items", "[]"));
        await page.getByTestId("local-saved-retry").click(); await expect(page.getByTestId("profile-empty-explore")).toBeVisible();
      }
      expect(errors).toEqual([]);
    } finally {
      await restoreWrite();
      await page.evaluate(value => {
        for (const [key, raw] of [["kurdlove_local_saved_items", value.saved], ["kurdlove_local_questions", value.questions]]) {
          if (raw === null) localStorage.removeItem(key); else localStorage.setItem(key, raw);
        }
      }, original);
      page.off("pageerror", recordError);
    }
  });

  await run("local comment corruption and lost acknowledgements preserve content", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Local comment check requires isolated fixtures");
    const errors = [], recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const dir = join(__dirname, "..", ".tmp", "local-comment-storage", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(dir, { recursive: true });
    let original;
    const restoreWrite = () => page.evaluate(() => {
      if (window.__localCommentOriginalSet) Storage.prototype.setItem = window.__localCommentOriginalSet;
      delete window.__localCommentOriginalSet;
    });
    const loseAcknowledgement = () => page.evaluate(() => {
      window.__localCommentOriginalSet = Storage.prototype.setItem;
      let failed = false;
      Storage.prototype.setItem = function (key, value) {
        const result = window.__localCommentOriginalSet.call(this, key, value);
        if (key === "kurdlove_local_post_comments" && !failed) { failed = true; throw new Error("Isolated lost acknowledgement"); }
        return result;
      };
    });
    try {
      await goto(page, "/");
      const trigger = await firstEnabledByTestIdPrefix(page, "comments-");
      if (!trigger) throw new Error("Missing post fixture");
      const postId = (await trigger.getAttribute("data-testid")).slice("comments-".length);
      original = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"));
      await page.evaluate(() => localStorage.setItem("kurdlove_local_post_comments", "{broken"));
      await trigger.click();
      const notice = page.getByTestId("comments-load-error"), input = page.getByTestId("comment-input");
      await expect(notice).toBeVisible();
      const body = "@Member thank you";
      await input.fill(body);
      await page.getByTestId("comment-send-button").click();
      await expect(page.getByText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا لێدوان پاشەکەوت بکرێت. ڕەشنووسەکەت هێشتا لێرەیە." : "Could not save comment. Your draft is still here.", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"))).toBe("{broken");
      await expect(input).toHaveValue(body);
      await notice.scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(dir, "corruption-preserves-draft.png") });
      await page.evaluate(value => value === null ? localStorage.removeItem("kurdlove_local_post_comments") : localStorage.setItem("kurdlove_local_post_comments", value), original);
      await page.getByTestId("comments-retry").click();
      await expect(notice).toHaveCount(0);
      await loseAcknowledgement();
      await page.getByTestId("comment-send-button").click();
      await expect(input).toHaveValue(body);
      const readMatches = () => page.evaluate(({ postId, body }) => JSON.parse(localStorage.getItem("kurdlove_local_post_comments") || "[]").filter(row => row.postId === postId && row.text === body), { postId, body });
      await expect.poll(async () => (await readMatches()).length).toBe(1);
      const firstId = (await readMatches())[0].id;
      await expect(page.getByTestId("comment-send-button")).toBeEnabled();
      await restoreWrite();
      await page.getByTestId("comment-send-button").click();
      await expect(input).toHaveValue("");
      expect((await readMatches()).map(row => row.id)).toEqual([firstId]);
      await expect(page.getByTestId(`comment-hold-delete-${firstId}`)).toBeVisible();
      await input.fill(body);
      await page.getByTestId("comment-send-button").click();
      await expect(input).toHaveValue("");
      const deliberateRepeat = await readMatches();
      expect(deliberateRepeat).toHaveLength(2);
      expect(new Set(deliberateRepeat.map(row => row.id)).size).toBe(2);
      const requestDelete = async () => {
        await longPressLocator(page, page.getByTestId(`comment-hold-delete-${firstId}`));
        await page.getByTestId("comment-action-delete").click();
        await page.getByTestId("app-alert-confirm").click();
        await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      };
      await loseAcknowledgement();
      await requestDelete();
      await expect(page.getByText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا بۆچوون بسڕدرێتەوە. دووبارە هەوڵ بدە." : "Could not delete comment. Try again.", { exact: true })).toBeVisible();
      await expect(page.getByTestId(`comment-hold-delete-${firstId}`)).toBeVisible();
      expect((await readMatches()).some(row => row.id === firstId)).toBe(false);
      await restoreWrite();
      await requestDelete();
      await expect(page.getByTestId(`comment-hold-delete-${firstId}`)).toHaveCount(0);
      expect(await readMatches()).toHaveLength(1);
      await page.getByTestId("comments-inline").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(dir, "confirmed-retry.png") });
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByTestId(`comments-${postId}`).click();
      await expect(page.getByTestId(`comment-hold-delete-${firstId}`)).toHaveCount(0);
      await expect(page.getByTestId(`comment-hold-delete-${deliberateRepeat[0].id}`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      await restoreWrite();
      if (original !== undefined) await page.evaluate(value => value === null ? localStorage.removeItem("kurdlove_local_post_comments") : localStorage.setItem("kurdlove_local_post_comments", value), original);
      page.off("pageerror", recordError);
    }
  });

  await run("local comment report read errors preserve form and retry", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Comment report read check requires isolated fixtures");
    const errors = [], recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    let original;
    const dir = join(__dirname, "..", ".tmp", "local-comment-storage", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(dir, { recursive: true });
    try {
      await goto(page, "/");
      original = await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"));
      const valid = await page.evaluate(() => {
        const actor = JSON.parse(localStorage.getItem("kurdlove_local_profiles") || "[]").find(row => row.id === "2");
        if (!actor) throw new Error("Missing report author fixture");
        return JSON.stringify([{ id: "local-comment-report-retry", postId: "p1", userId: actor.id, userName: actor.name, userAvatar: actor.avatar,
          text: "A community comment for review.", timeAgo: "Now", likes: 0, liked: false, replies: [], createdAt: new Date().toISOString() }]);
      });
      await page.evaluate(() => localStorage.setItem("kurdlove_local_post_comments", "{broken"));
      await goto(page, "/report?targetType=comment&targetId=local-comment-report-retry&postId=p1");
      await expect(page.getByTestId("report-heading")).toHaveText(interactionSmokeLanguage === "ckb" ? "بۆچوون ڕاپۆرت بکە" : "Report comment");
      const retry = page.getByTestId("report-comments-retry");
      await expect(retry).toBeVisible();
      await page.getByTestId("report-reason-spam").click();
      const details = page.getByTestId("report-details");
      await details.fill("Keep this report draft while loading the comment again.");
      await expect(page.getByTestId("report-submit")).toBeDisabled();
      await retry.click();
      await expect(retry).toBeEnabled();
      expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_post_comments"))).toBe("{broken");
      await retry.scrollIntoViewIfNeeded();
      const box = await retry.boundingBox();
      expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
      await page.screenshot({ path: join(dir, "report-read-error.png") });
      await page.evaluate(value => localStorage.setItem("kurdlove_local_post_comments", value), valid);
      await retry.click();
      await expect(retry).toHaveCount(0);
      await expect(page.getByTestId("report-submit")).toBeEnabled();
      await expect(details).toHaveValue("Keep this report draft while loading the comment again.");
      await page.screenshot({ path: join(dir, "report-read-recovered.png") });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      if (original !== undefined) await page.evaluate(value => value === null ? localStorage.removeItem("kurdlove_local_post_comments") : localStorage.setItem("kurdlove_local_post_comments", value), original);
      page.off("pageerror", recordError);
    }
  });

  await run("notifications read state persists and layout fits", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Notification persistence check requires isolated local fixtures");
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    try {
      await goto(page, "/notifications");
      await page.evaluate(() => {
        const profiles = JSON.parse(localStorage.getItem("kurdlove_local_profiles"));
        const actor = profiles.find(profile => profile.id === "2");
        if (!actor) throw new Error("Notification actor fixture missing");
        const now = new Date();
        const rows = [0, 1, 11].map((days, index) => {
          const createdAt = new Date(now);
          createdAt.setDate(createdAt.getDate() - days);
          return { id: `read-state-${index}`, recipientId: "u1", type: "follow", userId: actor.id,
            userName: actor.name, userAvatar: actor.avatar, message: "followed you", read: false,
            timeAgo: days ? `${days}d ago` : "Just now", createdAt: createdAt.toISOString() };
        });
        localStorage.setItem("kurdlove_local_notifications", JSON.stringify(rows));
      });
      await page.reload({ waitUntil: "domcontentloaded" });
      for (const index of [0, 1, 2]) await expect(page.getByTestId(`notification-read-state-${index}`)).toBeVisible();
      if (interactionSmokeLanguage === "ckb") {
        await expect(page.getByTestId("notification-read-state-0")).not.toContainText("followed you");
        await expect(page.getByTestId("notification-read-state-0")).not.toHaveAttribute("aria-label", /followed you/);
        await expect(page.getByTestId("notification-read-state-0")).toContainText("Lana Barwari");
      }
      const evidenceDir = join(__dirname, "..", "..", "..", "tmp", "notifications-browser", `${viewportWidth}x${viewportHeight}-${interactionSmokeLanguage || "en"}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "notifications.png"), fullPage: true });
      for (const id of ["notifications-settings-button", "notifications-mark-all-read", "notification-read-state-0", "notifications-header-title"]) {
        const box = await page.getByTestId(id).boundingBox();
        expect(box).not.toBeNull();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
      }
      const brandBox = await page.getByTestId("notifications-brand").boundingBox();
      const titleBox = await page.getByTestId("notifications-header-title").boundingBox();
      expect(titleBox.y).toBeGreaterThanOrEqual(brandBox.y + brandBox.height);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      for (const index of [0, 1]) {
        await page.getByTestId(`notification-read-state-${index}`).click();
        await expect.poll(() => page.evaluate((id) => JSON.parse(localStorage.getItem("kurdlove_local_notifications")).find(row => row.id === id)?.read, `read-state-${index}`)).toBe(true);
      }
      await expect(page.getByTestId("notifications-mark-all-read")).toBeEnabled();
      await page.getByTestId("notifications-mark-all-read").click();
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_notifications")).every(row => row.read))).toBe(true);
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByTestId("notifications-filter-unread").click();
      await expect(page.locator("[data-testid^='notification-read-state-']")).toHaveCount(0);
      await expect(page.getByTestId("notifications-mark-all-read")).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      page.off("pageerror", recordError);
      await page.evaluate(() => localStorage.removeItem("kurdlove_local_notifications"));
    }
  });

  await run("notifications settings", async () => {
    await goto(page, "/notifications?filter=unread");
    await clickAndAssertUrl(page, "notifications-settings-button", /\/settings-detail\?section=notifications/, /Notification Settings/i);
  });

  await run("notifications filters and mark all read", async () => {
    await goto(page, "/notifications");
    await page.getByTestId("notifications-filter-services").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /Narin Glow Studio|service updates|Services|No service notifications|No notifications/i);

    const firstServiceNotification = page.locator("[data-testid^='notification-']").first();
    if (await firstServiceNotification.count()) {
      await firstServiceNotification.click({ timeout: 10_000 });
      await page.waitForTimeout(900);
      await expect(page).toHaveURL(/\/(service-profile|services|user-profile|post-detail|event-detail|question-detail|messages)/, { timeout: 10_000 });
    }

    await goto(page, "/notifications");
    const markAllRead = page.getByTestId("notifications-mark-all-read");
    if (await markAllRead.count()) {
      await markAllRead.click({ timeout: 10_000 });
      await page.waitForTimeout(900);
    }
    await page.getByTestId("notifications-filter-unread").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /No unread notifications|caught up|Loading notifications|No notifications/i);
  });

  await run("settings safety to blocked", async () => {
    await goto(page, "/settings-detail?section=safety");
    await clickAndAssertUrl(page, "settings-detail-action-open-blocked-users", /\/settings-detail\?section=blocked/, /Blocked Users/i);
  });

  await run("settings safety to safety center", async () => {
    await goto(page, "/settings-detail?section=safety");
    await clickAndAssertUrl(page, "settings-detail-action-open-safety-center", /\/settings-detail\?section=safety-center/, /Safety Center/i);
  });

  await run("safety center checklist and quick actions", async () => {
    await goto(page, "/safety");
    await assertText(page, /First meet checklist|Public place picked|Privacy controls/i);
    await page.getByTestId("safety-checklist-public-place").click({ timeout: 10_000 });
    await assertText(page, /1\/3 ready|33%/i);
    await clickAndAssertUrl(page, "safety-open-blocked", /\/settings-detail\?section=blocked/, /Blocked Users|No blocked profiles/i);
    await goto(page, "/safety");
    await clickAndAssertUrl(page, "safety-open-report", /\/report(?:\?|$)/, /Report|Choose something to report|Missing report target/i);
  });

  await run("settings legal policy", async () => {
    await goto(page, "/settings-detail?section=legal");
    await clickAndAssertUrl(page, "settings-detail-action-open-privacy-policy", /\/settings-detail\?section=privacy/, /Privacy Policy/i);
  });

  await run("help center support request", async () => {
    await goto(page, "/settings-detail?section=help");
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_support_requests") || "[]").length);
    await expect(page.getByTestId("settings-detail-support-form")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("settings-detail-support-topic-safety").click({ timeout: 10_000 });
    await page.getByTestId("settings-detail-support-details").fill("I need help reviewing a safety concern before continuing.", { timeout: 10_000 });
    await expect(page.getByTestId("settings-detail-submit-support")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("settings-detail-submit-support").click({ timeout: 10_000 });
    await expect(page.getByTestId("settings-detail-support-success")).toBeVisible();
    await expect(page.getByTestId("settings-detail-submit-support")).toBeDisabled();
    await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("I need help reviewing a safety concern before continuing.");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_support_requests") || "[]"));
    if (stored.length !== before + 1 || stored[0].topic !== "Safety") throw new Error("Support request was not persisted exactly once");
    await page.getByTestId("bottom-nav-feed").click();
    await expectUrl(page, /\/(?:\?.*)?$/, "leave confirmed support request");
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
  });

  for (const field of ["topic", "details"]) {
    await run(`support draft ${field} cancel and discard`, async () => {
      await goto(page, "/settings-detail?section=help");
      await page.getByTestId("bottom-nav-feed").click();
      await expectUrl(page, /\/(?:\?.*)?$/, "leave clean support form");
      await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      await goto(page, "/settings-detail?section=help");
      if (field === "topic") await page.getByTestId("settings-detail-support-topic-safety").click();
      if (field === "details") await page.getByTestId("settings-detail-support-details").fill("Unsent private support draft");
      const evidenceDir = join(__dirname, "..", ".tmp", "support-draft-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.getByTestId("bottom-nav-feed").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      await page.screenshot({ path: join(evidenceDir, `${field}-discard.png`), fullPage: false });
      await page.getByTestId("app-alert-cancel").click();
      await expectUrl(page, /\/settings-detail\?section=help/, "keep support draft");
      if (field === "topic") await expect(page.getByTestId("settings-detail-support-topic-safety")).toHaveAttribute("aria-checked", "true");
      if (field === "details") await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("Unsent private support draft");
      await page.getByTestId("settings-detail-submit-support").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(evidenceDir, `${field}-preserved.png`), fullPage: false });
      await assertLocalizedPage(page);
      for (const id of ["settings-detail-support-topic-safety", "settings-detail-submit-support"]) {
        const bounds = await page.getByTestId(id).boundingBox();
        if (!bounds || bounds.height < 44 || bounds.width < 44) throw new Error(`${id} is smaller than 44px`);
      }
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error("Support form overflows horizontally");
      await page.getByTestId("bottom-nav-feed").click();
      await page.getByTestId("app-alert-confirm").click();
      await expectUrl(page, /\/(?:\?.*)?$/, "discard support draft");
      await goto(page, "/settings-detail?section=help");
      await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("");
      await expect(page.getByTestId("settings-detail-support-topic-account")).toHaveAttribute("aria-checked", "true");
    });
  }

  await run("support corrupt local queue preserves draft and can retry", async () => {
    await goto(page, "/settings-detail?section=help");
    const previous = await page.evaluate(() => localStorage.getItem("kurdlove_support_requests"));
    try {
      await page.evaluate(() => localStorage.setItem("kurdlove_support_requests", "{broken-fixture"));
      await page.getByTestId("settings-detail-support-details").fill("A support draft retained after a storage error");
      await page.getByTestId("settings-detail-submit-support").click();
      await expect(page.getByTestId("settings-detail-support-error")).toBeVisible();
      await expect(page.getByTestId("settings-detail-submit-support")).toBeEnabled();
      await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("A support draft retained after a storage error");
      if (await page.evaluate(() => localStorage.getItem("kurdlove_support_requests")) !== "{broken-fixture") throw new Error("Corrupt support queue was overwritten");
      await assertLocalizedPage(page);
      await page.evaluate(value => { if (value === null) localStorage.removeItem("kurdlove_support_requests"); else localStorage.setItem("kurdlove_support_requests", value); }, previous);
      await page.getByTestId("settings-detail-submit-support").click();
      await expect(page.getByTestId("settings-detail-support-success")).toBeVisible();
    } finally {
      await page.evaluate(value => { if (value === null) localStorage.removeItem("kurdlove_support_requests"); else localStorage.setItem("kurdlove_support_requests", value); }, previous);
    }
  });

  await run("support unknown write is not resent", async () => {
    await goto(page, "/settings-detail?section=help");
    await page.evaluate(() => {
      window.__supportStorageWrite = Storage.prototype.setItem;
      window.__supportWriteCount = 0;
      Storage.prototype.setItem = function(key, value) {
        window.__supportStorageWrite.call(this, key, value);
        if (key === "kurdlove_support_requests") { window.__supportWriteCount += 1; throw new Error("simulated acknowledgement loss"); }
      };
    });
    try {
      await page.getByTestId("settings-detail-support-details").fill("Private support request with an uncertain response");
      await page.getByTestId("settings-detail-submit-support").click();
      await expect(page.getByTestId("settings-detail-support-error")).toBeVisible();
      await expect(page.getByTestId("settings-detail-support-success")).toHaveCount(0);
      await expect(page.getByTestId("settings-detail-submit-support")).toBeDisabled();
      await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("Private support request with an uncertain response");
      await expect(page.getByTestId("settings-detail-support-details")).not.toBeEditable();
      if (await page.evaluate(() => window.__supportWriteCount) !== 1) throw new Error("Unknown support request was resent");
      await page.getByTestId("settings-detail-support-error").scrollIntoViewIfNeeded();
      const evidenceDir = join(__dirname, "..", ".tmp", "support-draft-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "unknown-response.png"), fullPage: false });
      await assertLocalizedPage(page);
      await page.getByTestId("bottom-nav-feed").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      await page.getByTestId("app-alert-cancel").click();
      await expect(page.getByTestId("settings-detail-support-details")).toHaveValue("Private support request with an uncertain response");
    } finally {
      await page.evaluate(() => { Storage.prototype.setItem = window.__supportStorageWrite; delete window.__supportStorageWrite; });
    }
  });

  await run("service profile map", async () => {
    await goto(page, "/service-profile?providerId=p1");
    await clickAndAssertUrl(page, "service-profile-map", /\/service-map\?providerId=p1/, /Service map|Service locations|Provider location|View Profile/i);
  });

  await run("services create profile", async () => {
    await goto(page, "/services");
    await clickAndAssertUrl(page, "service-create-profile-button", /\/create-service-profile(?:\?|$)/, /Create a Service Profile|Provider|Business/i);
  });

  await run("services map button", async () => {
    await goto(page, "/services");
    await clickAndAssertUrl(page, "service-map-button", /\/service-map(?:\?|$)/, /Service map|Service locations|View Profile/i);
  });

  await run("services my services button", async () => {
    await goto(page, "/services");
    await clickAndAssertUrl(page, "service-my-services-button", /\/my-services(?:\?|$)/, /My services|No service profiles|Manage your provider/i);
  });

  await run("services category and subcategory filters", async () => {
    await goto(page, "/services");
    await clickAndAssertText(page, "service-category-hair", /Hair providers|Lana Hair|providers/i);
    await clickAndAssertText(page, "service-subcategory-hair-haircut", /Haircut|Lana Hair/i);
  });

  await run("services hashtag search filters exact tags", async () => {
    await goto(page, "/services");
    await fillAndAssertText(page, "service-search-input", "#barber", /Azad Barber Lounge|Matching providers/i);
  });

  await run("service card opens profile", async () => {
    await goto(page, "/services");
    await clickAndAssertUrl(page, "service-provider-open-p1", /\/service-profile\?providerId=p1/, /Narin Glow Studio|Services offered|Reviews/i);
  });

  await run("service profile tag opens hashtag search", async () => {
    await goto(page, "/service-profile?providerId=p1");
    await clickAndAssertUrl(page, "service-profile-tag-facial", /\/search\?query=%23facial&filter=hashtags|\/search\?filter=hashtags&query=%23facial/i, /facial|Search/i);
  });

  await run("service quote request opens provider chat", async () => {
    await goto(page, "/service-profile?providerId=p1");
    await page.getByTestId("service-profile-request-time").fill("Saturday afternoon", { timeout: 10_000 });
    await page.getByTestId("service-profile-request-details").fill("I want to check availability and price before booking.", { timeout: 10_000 });
    await expect(page.getByTestId("service-profile-send-request")).toBeEnabled({ timeout: 10_000 });
    await clickAndAssertUrl(page, "service-profile-send-request", /\/chat|\/messages\/chat/, /Message|Type a message|Chat/i);
  });

  await run("service feedback is disabled until text exists", async () => {
    await goto(page, "/service-profile?providerId=p2");
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("service-profile-feedback-input").fill("Great fade and friendly service", { timeout: 10_000 });
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("service feedback posts and persists locally", async () => {
    await goto(page, "/service-profile?providerId=p2");
    await page.getByTestId("service-profile-feedback-rating-4").click({ timeout: 10_000 });
    await page.getByTestId("service-profile-feedback-input").fill("Smoke test feedback stays visible before database wiring.", { timeout: 10_000 });
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("service-profile-feedback-submit").click({ timeout: 10_000 });
    await assertText(page, /Feedback posted|Smoke test feedback stays visible before database wiring/i);
    await goto(page, "/service-profile?providerId=p2");
    await assertText(page, /Smoke test feedback stays visible before database wiring|Reviews and feedback/i);
  });

  await run("local service review owner delete lifecycle", async () => {
    await goto(page, "/service-profile?providerId=p2");
    let deleteButton = await firstEnabledByTestIdPrefix(page, "service-profile-review-delete-local-review-p2-");
    if (!deleteButton) {
      await page.getByTestId("service-profile-feedback-input").fill("Local review lifecycle verification", { timeout: 10_000 });
      await page.getByTestId("service-profile-feedback-submit").click({ timeout: 10_000 });
      await assertText(page, /Feedback posted|Local review lifecycle verification/i);
      deleteButton = await firstEnabledByTestIdPrefix(page, "service-profile-review-delete-local-review-p2-");
    }
    if (!deleteButton) throw new Error("Local feedback did not expose its owner delete control.");
    await clickFirstEnabledByTestIdPrefix(page, "service-profile-review-delete-local-review-p2-");
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("app-alert-confirm").click({ timeout: 10_000, force: true });
    await assertText(page, /Feedback deleted|Reviews and feedback/i);
    await expect(page.getByText(/Smoke test feedback stays visible before database wiring|Local review lifecycle verification/i)).toBeHidden({ timeout: 10_000 });
  });

  await run("service review report routes to moderation form", async () => {
    await goto(page, "/service-profile?providerId=p2");
    await page.getByTestId("service-profile-review-report-r-p2-1").click({ timeout: 10_000 });
    await expectUrl(page, /\/report\?/, "service review report");
    await assertText(page, /Report service_review|Reports are sent/i);
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("events create button", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "events-create-event", /\/create-event(?:\?|$)/, /Create Event|Title|Description/i);
  });

  await run("events search button", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "events-search-button", /\/search\?filter=events|\/search\?.*filter=events/i, /Search|Events/i);
  });

  await run("events my events button", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "events-my-events", /\/my-events(?:\?|$)/, /My events|No events|Manage events/i);
  });

  await run("events search and category filters", async () => {
    await goto(page, "/events");
    await fillAndAssertText(page, "events-search-input", "cooking", /Kurdish Cooking Workshop|More Events|Upcoming Events/i);
    await page.getByTestId("events-clear-search").click({ timeout: 10_000 });
    await clickAndAssertText(page, "events-category-food", /Kurdish Cooking Workshop|Food Events/i);
  });

  await run("event card opens detail", async () => {
    await goto(page, "/events");
    // The image and overlaid text are separate links to the same event.
    await page.getByTestId("event-featured-open-e1").click({ position: { x: 24, y: 24 } });
    await expectUrl(page, /\/event-detail\?eventId=e1/, "featured event image");
    await assertText(page, /Kurdish Summer Festival|About this event/i);
  });

  await run("event detail actions", async () => {
    await goto(page, "/event-detail?eventId=e1");
    await clickAndAssertText(page, "event-rsvp", /RSVP saved|RSVP removed|Going|RSVP/i);
    await clickAndAssertText(page, "event-save", /Event saved|Event removed from saved/i);
    await clickAndAssertUrl(page, "event-report", /\/report\?targetType=event&targetId=e1|\/report\?targetId=e1&targetType=event/i, /Report|event/i);
  });

  await run("event host tools", async () => {
    await goto(page, "/event-detail?eventId=e4");
    await assertText(page, /Host tools|Checked in|Open spots/i);
    await expect(page.getByTestId("event-host-tools")).toBeVisible();
    await expect(page.getByTestId("event-host-check-in-count")).toHaveCount(0);
    await expect(page.getByTestId("event-host-check-in")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("event-host-waitlist")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("event-host-send-update")).toHaveAttribute("aria-disabled", "true");
    await expectUrl(page, /\/event-detail\?eventId=e4/, "local host tools remain local");
  });

  await run("questions create and detail", async () => {
    await goto(page, "/questions");
    await clickAndAssertUrl(page, "questions-create", /\/create-question(?:\?|$)/, /Create Question|Question/i);
    await goto(page, "/questions");
    const firstQuestionCard = page.locator("[data-testid^='question-card-']").first();
    if (await firstQuestionCard.count()) {
      await firstQuestionCard.click({ timeout: 10_000 });
      await expectUrl(page, /\/question-detail\?questionId=/, "question card detail");
      await assertText(page, /Answers|Question|Add an answer/i);
      return;
    }
    await assertText(page, /No questions found|No matching questions|Ask the first question/i);
  });

  await run("question answer disabled until text exists", async () => {
    await goto(page, "/create-question");
    await page.getByTestId("create-question-title").fill("Smoke Test Answer Form Question", { timeout: 10_000 });
    await page.getByTestId("create-question-body").fill("This temporary question verifies the answer form disabled state.", { timeout: 10_000 });
    await page.getByTestId("create-question-city").fill("Oslo, Norway", { timeout: 10_000 });
    await expect(page.getByTestId("create-question-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-question-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/question-detail\?questionId=local-question-/, "create question for answer form");
    await expect(page.getByTestId("question-answer-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("question-answer-input").fill("Check recent community recommendations and reviews first.", { timeout: 10_000 });
    await expect(page.getByTestId("question-answer-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("question answer report routes to moderation form", async () => {
    await goto(page, "/");
    await page.evaluate(() => {
      const question = {
        id: "local-question-smoke-reportable",
        authorId: "1",
        title: "Reportable smoke question",
        body: "A local question with a reportable answer for moderation route validation.",
        category: "Community",
        city: "Oslo",
        country: "Norway",
        language: "English",
        answersCount: 1,
        createdAt: new Date().toISOString(),
        isAnonymous: false,
        status: "published",
      };
      const answer = {
        id: "local-answer-smoke-reportable",
        questionId: question.id,
        authorId: "1",
        body: "This reportable smoke answer should route to the moderation form.",
        likes: 0,
        createdAt: new Date().toISOString(),
        status: "published",
        isBestAnswer: false,
      };
      const questions = JSON.parse(window.localStorage.getItem("kurdlove_local_questions") || "[]")
        .filter((item) => item.id !== question.id);
      const answers = JSON.parse(window.localStorage.getItem("kurdlove_local_question_answers") || "[]")
        .filter((item) => item.id !== answer.id);
      window.localStorage.setItem("kurdlove_local_questions", JSON.stringify([question, ...questions]));
      window.localStorage.setItem("kurdlove_local_question_answers", JSON.stringify([answer, ...answers]));
    });
    await goto(page, "/question-detail?questionId=local-question-smoke-reportable");
    if (await page.getByText(/Question not found|may have been removed/i).count()) {
      await expect(page.getByTestId("question-delete")).toHaveCount(0);
      await goto(page, "/report?targetType=answer");
      await assertText(page, /Missing report target|Choose something to report|Report/i);
      return;
    }
    await assertText(page, /Reportable smoke question|reportable smoke answer/i);
    await page.getByTestId("question-answer-report-local-answer-smoke-reportable").click({ timeout: 10_000 });
    await expectUrl(page, /\/report\?/, "answer report");
    await assertText(page, /Report answer|Reports are sent/i);
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("local question and answer owner delete lifecycle", async () => {
    await goto(page, "/create-question");
    await page.getByTestId("create-question-title").fill("Smoke Test Owner Question", { timeout: 10_000 });
    await page.getByTestId("create-question-body").fill("This temporary question verifies owner delete controls before database wiring.", { timeout: 10_000 });
    await page.getByTestId("create-question-city").fill("Oslo, Norway", { timeout: 10_000 });
    await expect(page.getByTestId("create-question-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-question-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/question-detail\?questionId=local-question-/, "create question submit");
    await assertText(page, /Smoke Test Owner Question|Add an answer/i);

    await page.getByTestId("question-answer-input").fill("This temporary owner answer should be removable in preview mode.", { timeout: 10_000 });
    await expect(page.getByTestId("question-answer-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("question-answer-submit").click({ timeout: 10_000 });
    await assertText(page, /Answer posted|This temporary owner answer/i);
    await clickFirstEnabledByTestIdPrefix(page, "question-answer-delete-local-answer-");
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("app-alert-confirm").click({ timeout: 10_000, force: true });
    await assertText(page, /Answer deleted|Smoke Test Owner Question/i);
    await closeAppAlertIfVisible(page);

    await page.getByTestId("question-delete").click({ timeout: 10_000 });
    await closeAppAlertIfVisible(page);
    await expectUrl(page, /\/questions(?:\?|$)/, "delete question return questions");
    await assertText(page, /Questions|Community threads|Ask/i);
  });

  await run("report form submits valid report", async () => {
    await goto(page, "/report?targetType=post&targetId=p1");
    await expect(page.getByTestId("report-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("report-details").fill("Repeated promotional links in comments need moderator review.", { timeout: 10_000 });
    await page.getByTestId("report-submit").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-success")).toBeVisible({ timeout: 10_000 });
    const evidenceDir = join(__dirname, "..", ".tmp", "report-draft-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "submitted.png"), fullPage: false });
    await assertLocalizedPage(page);
    const doneBounds = await page.getByTestId("report-done").boundingBox();
    if (!doneBounds || doneBounds.width < 120 || doneBounds.height < 44) throw new Error("Report done button is too small");
    if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error("Report success overflows horizontally");
    await page.getByTestId("report-done").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
    await expect(page.getByTestId("report-success")).toHaveCount(0);
  });

  await run("report success offers hide and block safety actions", async () => {
    // This safety scenario must not block the peer used by later chat fixtures.
    const page = await browser.newPage({ viewport: { width: viewportWidth, height: viewportHeight }, reducedMotion: process.env.RORK_INTERACTION_SMOKE_REDUCED_MOTION === "true" ? "reduce" : "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "error" && blockedConsolePatterns.some(pattern => pattern.test(message.text()))) errors.push(message.text());
    });
    try {
    await seedSmokeSession(page);
    await goto(page, "/report?targetType=profile&targetId=2");
    await page.getByTestId("report-reason-harassment").click({ timeout: 10_000 });
    await page.getByTestId("report-details").fill("Safety action smoke report for profile controls.", { timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("report-submit").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-success")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("report-hide-profile").click({ timeout: 10_000 });
    await assertText(page, /Profile hidden from your view/i);
    await page.getByTestId("report-block-profile").click({ timeout: 10_000 });
    await assertText(page, /Profile blocked/i);
    await assertLocalizedPage(page);
    expect(errors).toEqual([]);
    } finally {
      await page.close();
    }
  });

  for (const field of ["reason", "details", "evidence"]) {
    await run(`report draft ${field} cancel and discard`, async () => {
      await goto(page, "/report?targetType=post&targetId=p1");
      await page.getByTestId("report-close").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      await expect(page.getByTestId("report-details")).toHaveCount(0);
      await goto(page, "/report?targetType=post&targetId=p1");
      if (field === "reason") await page.getByTestId("report-reason-spam").click();
      if (field === "details") await page.getByTestId("report-details").fill("Unsent smoke report details");
      if (field === "evidence") {
        const chooser = page.waitForEvent("filechooser");
        await page.getByTestId("report-add-evidence").click();
        await (await chooser).setFiles(join(__dirname, "..", "assets", "images", "welcome-community-card.png"));
        await expect(page.getByTestId("report-remove-evidence-0")).toBeVisible();
        const image = page.getByTestId("report-remove-evidence-0").locator('..').locator('img');
        await expect.poll(() => image.evaluate(element => element.naturalWidth)).toBeGreaterThan(0);
        const bounds = await page.getByTestId("report-remove-evidence-0").boundingBox();
        if (!bounds || bounds.width < 44 || bounds.height < 44) throw new Error("Evidence removal target is smaller than 44px");
      }
      const evidenceDir = join(__dirname, "..", ".tmp", "report-draft-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.getByTestId("report-close").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      await page.screenshot({ path: join(evidenceDir, `${field}-discard.png`), fullPage: false });
      await assertLocalizedPage(page);
      await page.getByTestId("app-alert-cancel").click();
      if (field === "reason") await expect(page.getByTestId("report-reason-spam")).toHaveAttribute("aria-checked", "true");
      if (field === "details") await expect(page.getByTestId("report-details")).toHaveValue("Unsent smoke report details");
      if (field === "evidence") await expect(page.getByTestId("report-remove-evidence-0")).toBeVisible();
      await page.screenshot({ path: join(evidenceDir, `${field}-preserved.png`), fullPage: false });
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error("Report draft overflows horizontally");
      if (field === "evidence") {
        await page.getByTestId("report-remove-evidence-0").click();
        await expect(page.getByTestId("report-remove-evidence-0")).toHaveCount(0);
        const replacement = page.waitForEvent("filechooser");
        await page.getByTestId("report-add-evidence").click();
        await (await replacement).setFiles(join(__dirname, "..", "assets", "images", "welcome-community-card.png"));
        await expect(page.getByTestId("report-remove-evidence-0")).toBeVisible();
        await page.getByTestId("report-submit").scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(evidenceDir, "evidence-scrolled.png"), fullPage: false });
      }
      await page.getByTestId("bottom-nav-feed").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      await page.getByTestId("app-alert-confirm").click();
      await expectUrl(page, /\/(?:\?.*)?$/, "discard report draft");
      await goto(page, "/report?targetType=post&targetId=p1");
      await expect(page.getByTestId("report-details")).toHaveValue("");
      await expect(page.getByTestId("report-reason-spam")).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("report-remove-evidence-0")).toHaveCount(0);
    });
  }

  await run("submitted report keeps operator tools web-only", async () => {
    await goto(page, "/admin/moderation");
    await assertOperatorRouteBoundary(page);
  });

  await run("swipe filter and premium buttons", async () => {
    await goto(page, "/swipe");
    await clickAndAssertUrl(page, "swipe-filter-button", /\/swipe-filters(?:\?|$)/, /Dating Filters|Apply Filters|Preferences/i);
    await goto(page, "/swipe");
    await clickAndAssertUrl(page, "swipe-premium-button", /\/premium(?:\?|$)/, /Premium|KurdLove/i);
  });

  await run("premium periods never enable web checkout or Gold sales", async () => {
    await goto(page, "/premium");
    await expect(page.getByTestId("premium-plan-gold")).toHaveCount(0);
    await expect(page.getByTestId("premium-subscribe")).toBeDisabled();
    await expect(page.getByTestId("premium-restore")).toBeDisabled();
    const noPaidPlans = page.getByTestId("premium-no-paid-plans");
    if (!await noPaidPlans.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await expect(page.getByTestId("premium-period-monthly")).toBeDisabled();
      await expect(page.getByTestId("premium-period-annual")).toBeDisabled();
    }
  });

  await run("premium payment controls fit the viewport and stay gated on web", async () => {
    const errors = [];
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    try {
      await goto(page, "/premium");
      const subscribe = page.getByTestId("premium-subscribe");
      const restore = page.getByTestId("premium-restore");
      await expect(subscribe).toBeDisabled();
      await expect(restore).toBeDisabled();
      const evidenceDir = join(__dirname, "..", "..", "..", "tmp", "premium-browser", `${viewportWidth}x${viewportHeight}-${interactionSmokeLanguage || "en"}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "premium.png"), fullPage: true });
      const subscribeBox = await subscribe.boundingBox();
      const restoreBox = await restore.boundingBox();
      for (const box of [subscribeBox, restoreBox]) {
        expect(box).not.toBeNull();
        expect(box.width).toBeGreaterThan(40);
        expect(box.height).toBeGreaterThanOrEqual(32);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
      }
      expect(restoreBox.y).toBeGreaterThanOrEqual(subscribeBox.y + subscribeBox.height);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      expect((await page.locator("body").innerText()).length).toBeGreaterThan(100);
      expect(errors).toEqual([]);
    } finally {
      page.off("pageerror", recordError);
    }
  });

  await run("premium modal actions route correctly", async () => {
    await goto(page, "/modal");
    await assertText(page, /Unlock Premium|See Plans|Maybe Later/i);
    await page.getByTestId("premium-modal-open-plans").click({ timeout: 10_000 });
    await expectUrl(page, /\/premium(?:\?|$)/, "premium modal open plans");
    await assertText(page, /Upgrade to Premium|Unlimited Likes|Premium/i);
  });

  await run("story and comment corrupt likes preserve data and recover", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const errors = [], recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    const dir = join(__dirname, "..", ".tmp", "local-story-comment-like-storage", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(dir, { recursive: true });
    await goto(page, "/");
    const original = await page.evaluate(() => Object.fromEntries(["kurdlove_local_story_likes", "kurdlove_local_comment_likes", "kurdlove_local_post_comments"].map(key => [key, localStorage.getItem(key)])));
    const restore = async key => page.evaluate(({ key, value }) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value), { key, value: original[key] });
    try {
      if (!await clickIfEnabledByTestIdPrefix(page, "comments-")) throw new Error("Missing comment fixture");
      await page.getByTestId("comment-input").fill("Isolated reaction storage recovery.");
      await page.getByTestId("comment-send-button").click();
      await expect(page.getByTestId("comment-input")).toHaveValue("");
      const comment = await page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_post_comments")).find(row => row.text === "Isolated reaction storage recovery."));
      expect(comment).toBeTruthy();
      for (const raw of ['{broken', JSON.stringify([{ userId: "other-owner", postId: "other-post", commentId: "other-comment", liked: "invalid", updatedAt: new Date().toISOString() }])]) {
        await page.evaluate(raw => localStorage.setItem("kurdlove_local_comment_likes", raw), raw);
        await goto(page, "/");
        await page.getByTestId(`comments-${comment.postId}`).click();
        const error = page.getByTestId("comment-likes-load-error"), like = page.getByTestId(`comment-like-${comment.id}`), retry = page.getByTestId("comment-likes-retry");
        await expect(error).toBeVisible(); await expect(like).toBeDisabled();
        await expect(like).toHaveText("...");
        const input = page.getByTestId("comment-input"); await input.fill("Keep this reply draft.");
        await retry.click(); await expect(error).toBeVisible(); await expect(input).toHaveValue("Keep this reply draft.");
        expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_comment_likes"))).toBe(raw);
        await error.scrollIntoViewIfNeeded();
        const box = await retry.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
        await page.screenshot({ path: join(dir, "comment-like-read-error.png") });
        await restore("kurdlove_local_comment_likes"); await retry.click();
        await expect(error).toHaveCount(0); await expect(like).toBeEnabled(); await expect(input).toHaveValue("Keep this reply draft.");
      }
      const commentLike = page.getByTestId(`comment-like-${comment.id}`);
      const beforeCommentLike = await commentLike.getAttribute("aria-label");
      await commentLike.click(); await expect(commentLike).not.toHaveAttribute("aria-label", beforeCommentLike);
      await expect(commentLike).toHaveText("1");
      expect(await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_comment_likes")).some(row => row.commentId === id && row.liked), comment.id)).toBe(true);
      for (const raw of ['{broken', JSON.stringify([{ userId: "other-owner", storyId: "other-story", liked: "invalid", updatedAt: new Date().toISOString() }])]) {
        await page.evaluate(raw => localStorage.setItem("kurdlove_local_story_likes", raw), raw);
        await goto(page, "/story-viewer?storyId=s1");
        const error = page.getByTestId("story-like-load-error"), like = page.getByTestId("story-like-button"), retry = page.getByTestId("story-like-retry");
        await expect(error).toBeVisible(); await expect(like).toBeDisabled();
        if (raw === '{broken') {
          await page.waitForTimeout(9_000);
          await expect(error).toBeVisible();
          await expect(page).toHaveURL(/story-viewer/);
        }
        const input = page.getByTestId("story-reply-input"); await input.fill("Keep this story reply.");
        await retry.click(); await expect(error).toBeVisible(); await expect(input).toHaveValue("Keep this story reply.");
        expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_story_likes"))).toBe(raw);
        const box = await retry.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
        expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
        const errorBox = await error.boundingBox(), textBox = await error.getByRole("alert").boundingBox();
        expect(textBox.x).toBeGreaterThanOrEqual(errorBox.x + 11);
        expect(textBox.x + textBox.width).toBeLessThanOrEqual(errorBox.x + errorBox.width - 11);
        await page.screenshot({ path: join(dir, "story-like-read-error.png") });
        await restore("kurdlove_local_story_likes"); await retry.click(); await expect(error).toHaveCount(0);
        await expect(like).toBeEnabled(); await expect(input).toHaveValue("Keep this story reply.");
      }
      expect(errors).toEqual([]);
    } finally {
      for (const key of Object.keys(original)) await restore(key);
      page.off("pageerror", recordError);
    }
  });

  await run("story like persists after reopening", async () => {
    await goto(page, "/story-viewer?storyId=s1");
    await expect(page.getByTestId("story-like-button")).toBeVisible();
    await page.getByTestId("story-reply-input").focus();
    const likeLabel = interactionSmokeLanguage === "ckb" ? "چیرۆک بەدڵ بکە" : "Like story";
    const unlikeLabel = interactionSmokeLanguage === "ckb" ? "لایکی چیرۆک لاببە" : "Unlike story";
    const before = await page.getByTestId("story-like-button").getAttribute("aria-label");
    expect([likeLabel, unlikeLabel]).toContain(before);
    await page.getByTestId("story-like-button").click();
    await expect(page.getByTestId("story-like-button")).toHaveAttribute("aria-label", before === unlikeLabel ? likeLabel : unlikeLabel);
    const stored = await page.evaluate(() => localStorage.getItem("kurdlove_local_story_likes"));
    expect(JSON.parse(stored).some(row => row.storyId === "s1" && row.liked === (before !== unlikeLabel))).toBe(true);
    await goto(page, "/story-viewer?storyId=s1");
    await page.getByTestId("story-reply-input").focus();
    await expect(page.getByTestId("story-like-button")).toHaveAttribute("aria-label", before === unlikeLabel ? likeLabel : unlikeLabel);
    const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-activity-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "story-like-confirmed.png") });
  });

  await run("story failed like preserves confirmed state and retries", async () => {
    await goto(page, "/story-viewer?storyId=s1");
    await expect(page.getByTestId("story-like-button")).toBeVisible();
    await page.getByTestId("story-reply-input").focus();
    const likeLabel = interactionSmokeLanguage === "ckb" ? "چیرۆک بەدڵ بکە" : "Like story";
    const unlikeLabel = interactionSmokeLanguage === "ckb" ? "لایکی چیرۆک لاببە" : "Unlike story";
    const before = await page.getByTestId("story-like-button").getAttribute("aria-label");
    expect([likeLabel, unlikeLabel]).toContain(before);
    const stored = await page.evaluate(() => localStorage.getItem("kurdlove_local_story_likes"));
    await page.evaluate(() => {
      window.__storyLikeStorageWrite = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "kurdlove_local_story_likes") throw new Error("Isolated storage failure");
        return window.__storyLikeStorageWrite.call(this, key, value);
      };
    });
    try {
      await page.getByTestId("story-like-button").click();
      await expect(page.getByTestId("story-reply-status")).toHaveText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا حەزکردنی چیرۆک پاشەکەوت بکرێت" : "Could not save story like");
      await expect(page.getByTestId("story-like-button")).toHaveAttribute("aria-label", before);
      expect(await page.evaluate(() => localStorage.getItem("kurdlove_local_story_likes"))).toBe(stored);
      const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-activity-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "story-like-failed.png") });
    } finally {
      await page.evaluate(() => { Storage.prototype.setItem = window.__storyLikeStorageWrite; delete window.__storyLikeStorageWrite; });
    }
    await page.getByTestId("story-like-button").click();
    await expect(page.getByTestId("story-like-button")).toHaveAttribute("aria-label", before === unlikeLabel ? likeLabel : unlikeLabel);
  });

  await run("story viewer like reply and close work", async () => {
    await goto(page, "/story-viewer?storyId=s1");
    if (await page.getByTestId("story-missing-back").isVisible({ timeout: 2_000 }).catch(() => false)) {
      await assertText(page, /Story not found|missing|back/i);
      return;
    }
    await assertText(page, /Architecture walk|Naz|story/i);
    await page.getByTestId("story-like-button").click({ timeout: 10_000 });
    await page.getByTestId("story-reply-input").fill("Smoke story reply", { timeout: 10_000 });
    await expect(page.getByTestId("story-send-reply")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("story-send-reply").click({ timeout: 10_000 });
    await expect(page.getByTestId("story-reply-status")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("story-close-button").click({ timeout: 10_000 });
    await expectUrl(page, /\/(?:\?|$)/, "story close");
  });

  await run("story report routes to moderation form", async () => {
    await goto(page, "/story-viewer?storyId=s1");
    if (await page.getByTestId("story-missing-back").isVisible({ timeout: 2_000 }).catch(() => false)) {
      await assertText(page, /Story not found|missing|back/i);
      return;
    }
    await page.getByTestId("story-report-button").click({ timeout: 10_000 });
    await expectUrl(page, /\/report\?/, "story report");
    await assertText(page, /Report story|Reports are sent/i);
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  for (const entry of [
    { name: "feed", route: "/", button: "story-create-story" },
    { name: "profile", route: "/profile", button: "profile-highlight-new" },
    { name: "composer", route: "/create-post?mode=story", button: "create-post-pick-media", submit: true },
  ]) {
    await run(`${entry.submit ? "composer" : "direct"} story ${entry.name} publishes photo and owner deletes it`, async () => {
      await goto(page, entry.route);
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId(entry.button).click();
      await (await chooser).setFiles(join(__dirname, "..", "assets", "images", "welcome-community-card.png"));
      if (entry.submit) {
        await expect(page.getByTestId("create-post-submit")).toBeEnabled();
        await assertLocalizedPage(page);
        const evidenceDir = join(__dirname, "..", ".tmp", "composer-upload-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(evidenceDir, { recursive: true });
        await page.screenshot({ path: join(evidenceDir, "story-before-submit.png"), fullPage: false });
        await page.getByTestId("create-post-submit").click();
      }
      await expect(page).toHaveURL(/\/story-viewer\?storyId=local-story-/, { timeout: 15_000 });
      const storyUrl = new URL(page.url());
      expect([...storyUrl.searchParams.keys()]).toEqual(["storyId"]);
      const storyId = storyUrl.searchParams.get("storyId");
      // Own stories have no reply input; waiting for one advances to another story.
      await expect(page.getByTestId("story-delete-button")).toBeVisible();
      await expect(page.getByTestId("story-reply-input")).toHaveCount(0);
      await expect(page.getByTestId("story-reply-unavailable")).toBeVisible();
      const created = await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_stories") ?? "[]").filter(row => row.id === id), storyId);
      expect(created).toHaveLength(1);
      expect(created[0].isOwn).toBe(true);
      await expect.poll(() => page.locator("img").evaluateAll((images, src) => images.some(img => img.src === src && img.naturalWidth > 0), created[0].imageUrl)).toBe(true);
      await expect(page.getByTestId("story-delete-button")).toBeVisible();
      await assertLocalizedPage(page);
      const evidenceDir = join(__dirname, "..", ".tmp", "direct-story-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, `${entry.name}-published.png`), fullPage: false });
      await page.getByTestId("story-delete-button").click();
      await page.getByTestId("app-alert-confirm").click();
      await expect.poll(() => page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_stories") ?? "[]").some(row => row.id === id), storyId)).toBe(false);
    });
  }

  await run("social list actions route correctly", async () => {
    await goto(page, "/social-list?mode=followers&userId=1");
    await assertText(page, /Followers|Dara|Lana|Rezan/i);
    const didToggleFollow = await clickIfEnabledByTestIdPrefix(page, "social-follow-");
    if (didToggleFollow) {
      await assertText(page, /Following|Unfollowed|Followers/i);
    }
    await goto(page, "/social-list?mode=followers&userId=1");
    const didOpenMessage = await clickIfEnabledByTestIdPrefix(page, "social-message-");
    if (didOpenMessage) {
      await expectUrl(page, /\/messages\/chat\?/, "social list message");
    }
    await goto(page, "/social-list?mode=followers&userId=1");
    await clickAndAssertUrl(page, "social-list-search", /\/search\?filter=accounts/, /Search|Accounts|People/i);
    await goto(page, "/social-list?mode=posts&userId=1");
    const didOpenPost = await clickIfEnabledByTestIdPrefix(page, "social-post-");
    if (didOpenPost) {
      await expectUrl(page, /\/post-detail\?postId=|\/post-detail\?source=.*postId=/, "social list post");
    } else {
      await assertText(page, /Posts|No posts|Social/i);
    }
  });

  await run("legacy chat detail redirects to chat", async () => {
    await goto(page, "/chat-detail?userId=2&userName=Naz");
    await expectUrl(page, /\/messages\/chat\?/, "legacy chat detail");
    await assertText(page, /Naz|Message|Type a message/i);
  });

  await run("swipe filters apply/reset/upgrade", async () => {
    await goto(page, "/swipe-filters");
    await clickAndAssertUrl(page, "swipe-filters-reset", /\/swipe(?:\?|$)/, /Filters saved|Discover|Daily|Swipe|Dating/i);
    await goto(page, "/swipe-filters");
    await expect(page.getByTestId("swipe-filters-upgrade")).toHaveCount(0);
    await expect(page.getByTestId("swipe-filters-advanced")).toBeVisible();
    await goto(page, "/swipe-filters");
    await clickAndAssertUrl(page, "swipe-filters-apply", /\/swipe(?:\?|$)/, /Discover|Daily|Swipe|Dating/i);
  });

  await run("swipe actions or empty state are usable", async () => {
    await goto(page, "/swipe");
    await assertText(page, /10 likes left|Unlimited likes/i);
    await assertText(page, /3 Super Likes left|5 Super Likes left/i);

    const likeButton = page.getByTestId("swipe-action-like");
    if (await likeButton.count()) {
      await likeButton.click({ timeout: 10_000 });
      await page.waitForTimeout(1_200);
      await assertText(page, /9 likes left|Unlimited likes/i);
      await closeMatchOverlayIfVisible(page);
      await page.getByTestId("swipe-action-rewind").click({ timeout: 10_000 });
      await page.waitForTimeout(1_200);
      await assertText(page, /10 likes left|Unlimited likes/i);
      await page.getByTestId("swipe-action-superlike").click({ timeout: 10_000 });
      await page.waitForTimeout(1_200);
      await assertText(page, /2 Super Likes left|4 Super Likes left/i);
      return;
    }

    const incompleteState = page.getByTestId("swipe-profile-incomplete-state");
    if (await incompleteState.count()) {
      await assertText(page, /Complete your profile|Finish the required dating fields/i);
      await expect(page.getByTestId("swipe-complete-profile")).toBeVisible({ timeout: 10_000 });
      return;
    }

    await assertText(page, /No profiles match|Try expanding your age, gender, intent, region, distance, or online filters/i);
    await expect(page.getByTestId("swipe-empty-reset-filters")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("swipe-empty-adjust-filters")).toBeVisible({ timeout: 10_000 });
  });

  await run("profile primary buttons", async () => {
    await goto(page, "/profile");
    await clickAndAssertUrl(page, "profile-settings-button", /\/profile\/settings(?:\?|$)/, /Settings|Account|Preferences/i);
    await goto(page, "/profile");
    await clickAndAssertUrl(page, "profile-edit-button", /\/edit-profile(?:\?|$)/, /Edit Profile|Profile/i);
    await goto(page, "/profile");
    await clickAndAssertUrl(page, "profile-premium-button", /\/premium(?:\?|$)/, /Premium|KurdLove/i);
    await goto(page, "/profile");
    await clickAndAssertUrl(page, "profile-discover-button", /\/swipe(?:\?|$)/, /Discover|Daily|Swipe|Dating/i);
  });

  await run("edit profile saves changed profile fields", async () => {
    await goto(page, "/edit-profile");
    await assertText(page, /Edit Profile|Photos/i);
    try {
      await expect(page.getByTestId("edit-profile-section-photos")).toBeVisible({ timeout: 30_000 });
    } catch (error) {
      const bodyText = await page.locator("body").evaluate((body) => body.textContent?.replace(/\s+/g, " ").trim() ?? "");
      throw new Error(`${error instanceof Error ? error.message : String(error)}; URL: ${page.url()}; body: ${bodyText.slice(0, 500)}`);
    }
    await expect(page.getByTestId("edit-profile-pick-photo")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-name")).toHaveCount(0);
    await expect(page.getByTestId("edit-profile-birthdate")).toHaveCount(0);
    await expect(page.locator('[data-testid^="edit-profile-birthdate-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="edit-profile-gender-"]')).toHaveCount(0);
    await expect(page.getByTestId("edit-profile-photo-url")).toHaveCount(0);
    await expect(page.getByTestId("edit-profile-location")).toHaveCount(0);
    await page.getByTestId("edit-profile-section-account").click({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-start-over")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("edit-profile-start-over").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("app-alert-cancel").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden({ timeout: 10_000 });
    await page.getByTestId("edit-profile-toggle-activation").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("app-alert-confirm").click({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toBeEnabled({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toContainText(/Reactivate profile|پرۆفایل دووبارە چالاک بکە/, { timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_current_user") ?? "{}").profileVisibility)).toBe("none");
    await assertLocalizedPage(page);
    await page.getByTestId("edit-profile-toggle-activation").click({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toBeEnabled({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-toggle-activation")).toContainText(/Deactivate profile|پرۆفایل ناچالاک بکە/, { timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("kurdlove_local_current_user") ?? "{}").profileVisibility)).toBe("everyone");
    await assertLocalizedPage(page);
    await clickAndAssertUrl(page, "edit-profile-delete-account", /\/settings-detail\?section=delete-account/, /Delete Account|Immediate deactivation/i);
    await goto(page, "/edit-profile");
    await expect(page.getByTestId("edit-profile-pick-photo")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("edit-profile-section-about").click({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-pick-photo")).toHaveCount(0);
    await page.getByTestId("edit-profile-bio").fill("Smoke saved profile introduction.", { timeout: 10_000 });
    await page.getByTestId("edit-profile-section-kurdish").click({ timeout: 10_000 });
    const dialectChoice = page.locator('[data-testid^="edit-profile-kurdish-dialect-"]').first();
    await expect(dialectChoice).toBeVisible({ timeout: 10_000 });
    await dialectChoice.click({ timeout: 10_000 });
    await expect(page.locator('[data-testid^="edit-profile-kurdish-values-"]')).toHaveCount(0);
    await expect(page.getByText(/Green flags|Dealbreakers/i)).toHaveCount(0);
    await page.getByTestId("edit-profile-section-dating").click({ timeout: 10_000 });
    await page.getByTestId("edit-profile-looking-for-marriage").click({ timeout: 10_000 });
    await page.getByTestId("edit-profile-love-language-acts-of-service").click({ timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-save")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("edit-profile-save").click({ timeout: 10_000 });
    await expectUrl(page, /\/profile(?:\?|$)/, "edit profile save");
    await assertText(page, /Smoke saved profile introduction|Shilan Amedi|Profile|Settings/i);
  });

  for (const draft of [
    { name: "post", route: "/create-post", field: "create-post-content", value: "Unsent post draft" },
    { name: "story", route: "/create-post?mode=story" },
    { name: "event", route: "/create-event", field: "create-event-title", value: "Unsent event draft" },
    { name: "question", route: "/create-question", field: "create-question-title", value: "Unsent question draft" },
    { name: "service", route: "/create-service-profile", field: "create-service-business-name", value: "Unsent service draft" },
  ]) {
    await run(`creation draft ${draft.name} cancel and discard`, async () => {
      await goto(page, draft.route);
      await page.getByTestId("bottom-nav-feed").click();
      await expectUrl(page, /\/(?:\?.*)?$/, "clean form exits without a warning");
      await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      await goto(page, draft.route);
      if (draft.field) {
        await page.getByTestId(draft.field).fill(draft.value);
      } else {
        const chooser = page.waitForEvent("filechooser");
        await page.getByTestId("create-post-pick-media").click();
        await (await chooser).setFiles(join(__dirname, "..", "assets", "images", "welcome-community-card.png"));
        await expect(page.getByTestId("create-post-remove-media-0")).toBeVisible();
        await expect(page.getByTestId("create-post-submit")).toBeEnabled();
        await expect(page.getByTestId("create-post-pick-media")).toBeDisabled();
        await expect(page.getByTestId("create-post-take-photo")).toBeDisabled();
        if (interactionSmokeLanguage === "ckb") await expect(page.getByTestId("create-post-submit")).toContainText("چیرۆک");
        await expect(page.getByTestId("create-post-remove-media-1")).toHaveCount(0);
        await page.getByTestId("create-post-remove-media-0").click();
        await expect(page.getByTestId("create-post-submit")).toBeDisabled();
        await expect(page.getByTestId("create-post-pick-media")).toBeEnabled();
        await expect(page.getByTestId("create-post-take-photo")).toBeEnabled();
        const replacement = page.waitForEvent("filechooser");
        await page.getByTestId("create-post-pick-media").click();
        await (await replacement).setFiles(join(__dirname, "..", "assets", "images", "welcome-community-card.png"));
        await expect(page.getByTestId("create-post-submit")).toBeEnabled();
        await expect(page.getByTestId("create-post-pick-media")).toBeDisabled();
      }
      await page.getByTestId("bottom-nav-feed").click();
      await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
      const evidenceDir = join(__dirname, "..", ".tmp", "creation-draft-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, `${draft.name}-discard.png`), fullPage: false });
      await assertLocalizedPage(page);
      await page.getByTestId("app-alert-cancel").click();
      if (draft.field) await expect(page.getByTestId(draft.field)).toHaveValue(draft.value);
      else await expect(page.getByTestId("create-post-remove-media-0")).toBeVisible();
      await page.getByTestId("bottom-nav-feed").click();
      await page.getByTestId("app-alert-confirm").click();
      await expectUrl(page, /\/(?:\?.*)?$/, "discard creation draft");
      await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
      await goto(page, draft.route);
      if (draft.field) await expect(page.getByTestId(draft.field)).toHaveValue("");
      else await expect(page.getByTestId("create-post-remove-media-0")).toHaveCount(0);
    });
  }

  await run("mobile header back preserves edit draft", async () => {
    await goto(page, "/edit-profile");
    await page.getByTestId("edit-profile-section-about").click();
    const bio = page.getByTestId("edit-profile-bio");
    await bio.fill("Header back must preserve this unsaved text.");
    await page.getByTestId("header-back-button").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
    await page.getByTestId("app-alert-cancel").click();
    await expect(bio).toHaveValue("Header back must preserve this unsaved text.");
    await page.getByTestId("header-back-button").click();
    await page.getByTestId("app-alert-confirm").click();
    await expectUrl(page, /\/profile(?:\?|$)/, "edit profile header fallback");
    await goto(page, "/settings-detail?section=notifications");
    await page.getByTestId("header-back-button").click();
    await expectUrl(page, /\/profile\/settings(?:\?|$)/, "settings header fallback");
  });

  await run("mobile post options remain inside viewport", async () => {
    await goto(page, "/");
    await page.getByTestId("post-options-p1").click();
    const option = page.getByTestId("post-option-report-p1");
    await expect(option).toBeVisible();
    const bounds = await option.boundingBox();
    const viewport = page.viewportSize();
    const evidenceDir = join(__dirname, "..", ".tmp", "mobile-security-audit", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "post-options.png"), fullPage: false });
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
    await option.click();
    await expectUrl(page, /\/report\?/, "post option report");
  });

  await run("edit profile draft navigation protection", async () => {
    await goto(page, "/edit-profile");
    await page.getByTestId("edit-profile-section-about").click();
    const bio = page.getByTestId("edit-profile-bio");
    const originalBio = await bio.inputValue();
    await bio.fill("Smoke unsaved profile changes.");
    await page.getByTestId("bottom-nav-feed").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
    const evidenceDir = join(__dirname, "..", ".tmp", "edit-profile-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "discard-confirmation.png"), fullPage: false });
    await assertLocalizedPage(page);
    await page.getByTestId("app-alert-cancel").click();
    await expect(bio).toHaveValue("Smoke unsaved profile changes.");
    await expectUrl(page, /\/edit-profile(?:\?|$)/, "cancel discard");
    await page.getByTestId("bottom-nav-feed").click();
    await page.getByTestId("app-alert-confirm").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
    await expectUrl(page, /\/(?:\?.*)?$/, "confirm discard");
    await goto(page, "/edit-profile");
    await page.getByTestId("edit-profile-section-about").click();
    await expect(page.getByTestId("edit-profile-bio")).toHaveValue(originalBio);
    await page.screenshot({ path: join(evidenceDir, "preserved-profile.png"), fullPage: false });
    await page.getByTestId("edit-profile-section-account").click();
    await page.getByTestId("edit-profile-start-over").click();
    await page.getByTestId("app-alert-confirm").click();
    await expect(page.getByTestId("edit-profile-save")).toBeDisabled();
    await page.getByTestId("edit-profile-section-about").click();
    await expect(page.getByTestId("edit-profile-bio")).toHaveValue("");
    await page.getByTestId("bottom-nav-profile").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
    await page.getByTestId("app-alert-confirm").click();
    await expectUrl(page, /\/profile(?:\?|$)/, "discard restarted draft");
  });

  await run("safety profile hide persists and can be reversed", async () => {
    await goto(page, "/user-profile?userId=1");
    await page.getByTestId("user-profile-hero-options-button").click();
    await page.getByTestId("user-profile-hide").click();
    await assertText(page, /Profile hidden/i);
    await goto(page, "/user-profile?userId=1");
    await page.getByTestId("user-profile-hero-options-button").click();
    await assertText(page, /Show profile again/i);
    const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-profile-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "profile-hidden.png"), fullPage: false });
    await page.getByTestId("user-profile-hide").click();
    await assertText(page, /Profile visible again/i);
  });

  await run("safety chat block persists and unblock restores composer", async () => {
    await goto(page, "/messages/chat?userId=1");
    await page.getByTestId("chat-open-actions").click();
    await page.getByTestId("chat-action-block").click();
    await expect(page.getByTestId("chat-blocked-banner")).toBeVisible();
    await expect(page.getByTestId("chat-message-input")).toHaveCount(0);
    await goto(page, "/messages/chat?userId=1");
    await expect(page.getByTestId("chat-blocked-banner")).toBeVisible();
    await expect(page.getByTestId("chat-attach-image")).toHaveCount(0);
    const evidenceDir = join(__dirname, "..", ".tmp", "synthetic-profile-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await page.screenshot({ path: join(evidenceDir, "chat-blocked.png"), fullPage: false });
    await page.getByTestId("chat-action-block").click();
    await expect(page.getByTestId("chat-blocked-banner")).toHaveCount(0);
    await expect(page.getByTestId("chat-message-input")).toBeEditable();
    await openChatComposerTools(page);
    await expect(page.getByTestId("chat-attach-image")).toBeEnabled();
  });

  await run("safety corrupt preferences are preserved after profile action", async () => {
    await goto(page, "/user-profile?userId=2");
    await page.getByTestId("user-profile-hero-options-button").click();
    const backup = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.includes("kurdlove_local_user_preferences")) || "kurdlove_local_user_preferences";
      const value = localStorage.getItem(key);
      localStorage.setItem(key, "{isolated-corrupt-preferences");
      return { key, value };
    });
    try {
      await page.getByTestId("user-profile-block").click();
      await assertText(page, /Could not save profile action/i);
      await page.getByTestId("user-profile-hero-options-button").click();
      await assertText(page, /Block user/i);
      await expect(page.getByTestId("user-profile-block")).toBeEnabled();
      expect(await page.evaluate((key) => localStorage.getItem(key), backup.key)).toBe("{isolated-corrupt-preferences");
      await page.getByTestId("user-profile-hero-options-button").click();
      const notice = page.getByText(interactionSmokeLanguage === "ckb"
        ? "نەتوانرا کرداری پرۆفایل پاشەکەوت بکرێت" : "Could not save profile action", { exact: true });
      await expect(notice).toBeVisible();
      await notice.scrollIntoViewIfNeeded();
      const evidenceDir = join(__dirname, "..", ".tmp", "local-preferences-safety", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "corrupt-storage-action.png"), fullPage: false });
    } finally {
      await page.evaluate(({ key, value }) => {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }, backup);
    }
  });

  await run("safety profile edits preserve other local accounts", async () => {
    await goto(page, "/user-profile?userId=2");
    await page.getByTestId("user-profile-hero-options-button").click();
    const backup = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.includes("kurdlove_local_user_preferences")) || "kurdlove_local_user_preferences";
      const value = localStorage.getItem(key);
      const parsed = value === null ? [] : JSON.parse(value);
      const rows = Array.isArray(parsed) ? parsed : [parsed];
      const other = { userId: "isolated-other-account", language: "future-language", blockedProfileIds: ["protected-profile"], futureField: { keep: true } };
      localStorage.setItem(key, JSON.stringify([...rows, other]));
      return { key, value, other };
    });
    try {
      await page.getByTestId("user-profile-hide").click();
      await assertText(page, /Profile hidden/i);
      const rows = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), backup.key);
      expect(rows.find((row) => row.userId === backup.other.userId)).toEqual(backup.other);
      await page.getByTestId("user-profile-hero-options-button").click();
      await page.getByTestId("user-profile-hide").click();
      await assertText(page, /Profile visible again/i);
    } finally {
      await page.evaluate(({ key, value }) => {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }, backup);
    }
  });

  await run("safety failed profile storage never shows a confirmed block", async () => {
    await goto(page, "/user-profile?userId=2");
    await page.evaluate(() => {
      window.__safetySetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.includes("kurdlove_local_user_preferences")) throw new Error("Isolated storage failure");
        return window.__safetySetItem.call(this, key, value);
      };
    });
    try {
      await page.getByTestId("user-profile-hero-options-button").click();
      await page.getByTestId("user-profile-block").click();
      await assertText(page, /Could not save profile action/i);
      await page.getByTestId("user-profile-hero-options-button").click();
      await assertText(page, /Block user/i);
      await expect(page.getByTestId("user-profile-block")).toBeEnabled();
    } finally {
      await page.evaluate(() => { Storage.prototype.setItem = window.__safetySetItem; delete window.__safetySetItem; });
    }
  });

  await run("user profile options menu actions", async () => {
    await goto(page, "/user-profile?userId=1");
    await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
    await expect(page.getByTestId("user-profile-options-menu")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("user-profile-save").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /Profile saved|Profile removed from saved|Saved|Dara|Azad/i);
    if (!await page.getByTestId("user-profile-options-menu").isVisible()) await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
    await expect(page.getByTestId("user-profile-options-menu")).toBeVisible();
    await clickAndAssertUrl(page, "user-profile-report", /\/report\?targetType=profile&targetId=1|\/report\?targetId=1&targetType=profile/i, /Report profile|Reports are sent|Choose a reason/i);
  });

  await run("user profile first meet plan opens chat", async () => {
    await goto(page, "/user-profile?userId=2&source=swipe");
    await page.getByTestId("user-profile-tab-dating").click({ timeout: 10_000 });
    await assertText(page, /First Meet Plan|Public place|Plan in chat/i);
    await clickAndAssertUrl(page, "user-profile-plan-meet", /\/(?:chat-detail|messages\/chat)\?/, /first coffee|public place|confirm before meeting/i);
  });

  await run("profile block propagates to messages search accounts and settings", async () => {
    await goto(page, "/user-profile?userId=1");
    await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
    await page.getByTestId("user-profile-block").click({ timeout: 10_000 });
    await assertText(page, /User blocked|Profile action saved/i);

    await goto(page, "/messages");
    await page.getByTestId("messages-search-input").fill("Dara", { timeout: 10_000 });
    await page.waitForTimeout(900);
    await expect(page.getByTestId("conversation-c2")).toHaveCount(0, { timeout: 10_000 });
    await assertText(page, /No matching conversations|No chats match "Dara"|Messages/i);

    await goto(page, "/search?filter=accounts");
    await page.getByTestId("search-input").fill("Dara", { timeout: 10_000 });
    await page.waitForTimeout(900);
    await expect(page.getByTestId("search-result-1")).toHaveCount(0, { timeout: 10_000 });

    await goto(page, "/settings-detail?section=blocked");
    await assertText(page, /Blocked Users|Dara Hawrami|Blocked profile/i);
    await page.getByTestId("settings-detail-unblock-u2").click({ timeout: 10_000 });
    await assertText(page, /No blocked profiles|Blocked Users/i);
  });

  await run("profile quick links and tabs", async () => {
    await goto(page, "/profile");
    await clickAndAssertUrl(page, "profile-quick-events", /\/events(?:\?|$)/, /Events|Meet people/i);
    await goto(page, "/profile");
    await page.getByTestId("profile-tab-saved").click({ timeout: 10_000 });
    await expect(page.getByTestId("profile-tab-saved")).toHaveAttribute("aria-selected", "true", { timeout: 10_000 });
    await page.getByTestId("profile-tab-liked").click({ timeout: 10_000 });
    await expect(page.getByTestId("profile-tab-liked")).toHaveAttribute("aria-selected", "true", { timeout: 10_000 });
  });

  await run("settings rows open details and confirmations", async () => {
    const linkedRows = [
      ["settings-row-subscription", /\/settings-detail\?section=subscription/, /Subscription|Premium/i],
      ["settings-row-verification", /\/settings-detail\?section=verification/, /Verification|Trust/i],
      ["settings-row-privacy-safety", /\/settings-detail\?section=safety/, /Privacy|Safety|Blocked/i],
      ["settings-row-language", /\/settings-detail\?section=language/, /Language|App language/i],
      ["settings-row-location", /\/settings-detail\?section=location/, /Location|Discovery city/i],
      ["settings-row-dating-preferences", /\/settings-detail\?section=dating/, /Dating Preferences|Match filters/i],
      ["settings-row-help-center", /\/settings-detail\?section=help/, /Help Center|Account help/i],
      ["settings-row-community-guidelines", /\/settings-detail\?section=guidelines/, /Community Guidelines|Respect/i],
      ["settings-row-privacy-policy", /\/settings-detail\?section=privacy/, /Privacy Policy|Data use/i],
      ["settings-row-terms-of-service", /\/settings-detail\?section=terms/, /Terms of Service|Account rules/i],
      ["settings-row-delete-account", /\/settings-detail\?section=delete-account/, /Delete Account|Permanent deletion/i],
    ];

    for (const [testId, expectedUrl, expectedText] of linkedRows) {
      await goto(page, "/profile/settings");
      await clickAndAssertUrl(page, testId, expectedUrl, expectedText);
    }

    await goto(page, "/profile/settings");
    await page.getByTestId("settings-row-log-out").click({ timeout: 10_000 });
    await expect(page.getByTestId("settings-confirm-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("settings-confirm-cancel").click({ timeout: 10_000 });
    await expect(page.getByTestId("settings-confirm-dialog")).toBeHidden({ timeout: 10_000 });
  });

  await run("settings delete account request", async () => {
    await goto(page, "/settings-detail?section=delete-account");
    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await page.getByTestId("settings-detail-action-delete-account").click({ timeout: 10_000 });
    await assertText(page, /Account deletion request saved for review|Delete Account/i);
  });

  await run("settings push unavailable remains off and retryable", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Push settings check requires isolated local fixtures");
    const page = await browser.newPage({ viewport: { width: viewportWidth, height: viewportHeight }, reducedMotion: process.env.RORK_INTERACTION_SMOKE_REDUCED_MOTION === "true" ? "reduce" : "no-preference" });
    const errors = [];
    let registrationKey;
    const recordError = error => errors.push(error.message);
    page.on("pageerror", recordError);
    page.on("console", message => {
      if (message.type() === "error" && blockedConsolePatterns.some(pattern => pattern.test(message.text()))) errors.push(message.text());
    });
    try {
      await seedSmokeSession(page);
      for (const [route, testId] of [
        ["/profile/settings", "settings-row-push-notifications"],
        ["/settings-detail?section=notifications", "settings-detail-toggle-push-notifications"],
      ]) {
        await goto(page, route);
        const toggle = page.getByTestId(testId);
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        for (let attempt = 0; attempt < 2; attempt += 1) {
          if (registrationKey) await page.evaluate(key => localStorage.removeItem(key), registrationKey);
          await toggle.click();
          await expect.poll(() => page.evaluate(() => {
            const keys = Object.keys(localStorage).filter(key => /^kurdlove\.push\.v3\.[a-f0-9]{64}\.registration$/.test(key));
            return keys.length === 1 ? JSON.parse(localStorage.getItem(keys[0]))?.status : null;
          })).toBe("unavailable");
          registrationKey = await page.evaluate(() => Object.keys(localStorage).find(key => /^kurdlove\.push\.v3\.[a-f0-9]{64}\.registration$/.test(key)));
          expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).token, registrationKey)).toBeUndefined();
          await expect(toggle).toHaveAttribute("aria-checked", "false");
          await expect(toggle).not.toHaveAttribute("aria-disabled", "true");
        }
        await page.reload({ waitUntil: "domcontentloaded" });
        await expect(toggle).toHaveAttribute("aria-checked", "false");
        const tracks = page.getByTestId("settings-toggle-track");
        expect(await tracks.count()).toBeGreaterThanOrEqual(3);
        for (const track of await tracks.all()) {
          const trackBox = await track.boundingBox();
          const thumbBox = await track.getByTestId("settings-toggle-thumb").boundingBox();
          expect(trackBox).not.toBeNull();
          expect(thumbBox).not.toBeNull();
          expect(trackBox.width).toBe(44);
          expect(thumbBox.x).toBeGreaterThanOrEqual(trackBox.x);
          expect(thumbBox.x + thumbBox.width).toBeLessThanOrEqual(trackBox.x + trackBox.width);
        }
      }
      const preview = page.getByTestId("settings-detail-push-test");
      await preview.click();
      await expect(preview).not.toHaveAttribute("aria-disabled", "true");
      const evidenceDir = join(__dirname, "..", "..", "..", "tmp", "push-settings-browser", `${viewportWidth}x${viewportHeight}-${interactionSmokeLanguage || "en"}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "settings.png"), fullPage: true });
      await assertLocalizedPage(page);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    } finally {
      page.off("pageerror", recordError);
      await page.close();
    }
  });

  await run("settings detail editable options and toggles save", async () => {
    await goto(page, "/settings-detail?section=language");
    const activeAppLanguage = page.getByTestId(interactionSmokeLanguage === "ckb" ? "settings-detail-app-language-ckb" : "settings-detail-app-language-en");
    await expect(activeAppLanguage).toBeVisible({ timeout: 10_000 });
    await expect(activeAppLanguage).toHaveAttribute("aria-checked", "true", { timeout: 10_000 });
    await expect(page.getByTestId("settings-detail-language-pack")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("settings-community-language-unavailable")).toBeVisible();
    await expect(page.getByTestId("settings-detail-option-content-language-norwegian")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("settings-detail-option-kurdish-variant-kurmanji")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("settings-detail-toggle-auto-translate")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("settings-detail-toggle-auto-translate")).toHaveAttribute("aria-checked", "false");

    await goto(page, "/settings-detail?section=location");
    const discoveryCityInput = page.getByTestId("settings-detail-discovery-city-input");
    await discoveryCityInput.fill("Berlin, Germany", { timeout: 10_000 });
    await discoveryCityInput.press("Enter", { timeout: 10_000 });
    await assertText(page, /Settings saved|Berlin, Germany/i);

    await goto(page, "/settings-detail?section=dating");
    await page.getByTestId("settings-detail-option-age-range-35-45").click({ timeout: 10_000 });
    await page.getByTestId("settings-detail-option-distance-10-km").click({ timeout: 10_000 });
    if (!(await clickIfEnabledByTestIdPrefix(page, "settings-detail-option-show-me-"))) {
      await assertText(page, /Show me|Dating|Men|Women/i);
    }
    await page.getByTestId("settings-detail-option-intent-marriage").click({ timeout: 10_000 });
    await assertText(page, /Settings saved|Marriage|35-45|10 km/i);

    await goto(page, "/settings-detail?section=notifications");
    await page.getByTestId("settings-detail-toggle-email-notifications").click({ timeout: 10_000 });
    await assertText(page, /Settings saved|Notification Settings/i);

    await goto(page, "/settings-detail?section=display");
    await page.getByTestId("settings-detail-toggle-show-read-receipts").click({ timeout: 10_000 });
    await assertText(page, /Settings saved|Display/i);
  });

  await run("messages search requests and new chat", async () => {
    await goto(page, "/messages");
    await fillAndAssertText(page, "messages-search-input", "lana", /Lana|Messages|Search conversations/i);
    await page.getByTestId("messages-clear-search").click({ timeout: 10_000 });
    await clickAndAssertUrl(page, "messages-requests-link", /\/message-requests(?:\?|$)/, /Message Requests|requests/i);
    await goto(page, "/messages");
    await clickAndAssertUrl(page, "messages-new-chat", /\/search\?filter=accounts/, /Search|Accounts|People/i);
  });

  for (const surface of ['inbox', 'chat']) await run(`local message history ${surface} preserves unreadable storage`, async () => {
    if (interactionSmokeAccessMode !== 'local') throw new Error('Requires isolated local fixtures');
    await goto(page, '/messages');
    const key = localMessageKeys.threads;
    const original = await page.evaluate(key => localStorage.getItem(key), key);
    const message = { id: 'history-existing', senderId: 'u2', text: 'A remembered conversation.', timestamp: '09:17', read: false, type: 'text' };
    const thread = { userId: 'u1', recipientId: 'u2', messages: [message], updatedAt: '2026-09-25T09:17:00Z', futureMetadata: { keep: true } };
    const directory = join(__dirname, '..', '.tmp', 'message-list-validation', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(directory, { recursive: true });
    const errors = [], recordError = error => errors.push(error.message);
    page.on('pageerror', recordError);
    try {
      for (const [kind, raw] of [
        ['malformed', '{broken-history'],
        ['duplicate', JSON.stringify([{ ...thread, messages: [message, { ...message, text: 'Conflicting saved content.' }] }])],
      ]) {
        await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key, raw });
        await goto(page, surface === 'inbox' ? '/messages' : '/messages/chat?userId=u2');
        const feedback = page.getByTestId(surface === 'inbox' ? 'messages-read-error' : 'chat-history-read-error');
        const retry = page.getByTestId(surface === 'inbox' ? 'messages-retry' : 'chat-history-retry');
        await expect(feedback).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText(message.text, { exact: true })).toHaveCount(0);
        await retry.click(); await expect(retry).toBeEnabled();
        await expect(feedback).toBeVisible();
        expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(raw);
        if (surface === 'chat') {
          const input = page.getByTestId('chat-message-input');
          await expect(input).toBeEditable();
          await input.fill('My retained local draft.');
          await expect(input).toHaveValue('My retained local draft.');
        }
        await assertLocalizedPage(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        // Refetch remounts the empty state; locate and measure in one browser turn.
        await expect.poll(() => page.evaluate(testId => {
          const buttonBox = document.querySelector(`[data-testid="${testId}"]`)?.getBoundingClientRect();
          return Boolean(buttonBox && buttonBox.width >= 44 && buttonBox.height >= 44);
        }, surface === 'inbox' ? 'messages-retry' : 'chat-history-retry')).toBe(true);
        await page.screenshot({ path: join(directory, `${surface}-${kind}.png`) });
        // The test restores a readable fixture; Retry itself must never repair/delete stored data.
        await page.evaluate(({ key, thread }) => localStorage.setItem(key, JSON.stringify([thread])), { key, thread });
        await retry.click();
        await expect(feedback).toHaveCount(0);
        await expect(page.getByText(message.text, { exact: true })).toBeVisible();
        if (surface === 'chat') await expect(page.getByTestId('chat-message-input')).toHaveValue('My retained local draft.');
        else await expect(page.getByText('09:17', { exact: true })).toBeVisible();
        await page.screenshot({ path: join(directory, `${surface}-${kind}-reloaded.png`) });
        expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key))[0].futureMetadata.keep, key)).toBe(true);
      }
      expect(errors).toEqual([]);
    } finally {
      page.off('pageerror', recordError);
      await page.evaluate(({ key, original }) => { if (original === null) localStorage.removeItem(key); else localStorage.setItem(key, original); }, { key, original });
    }
  });

  await run("local message requests preserve unreadable storage", async () => {
    await goto(page, '/messages');
    const key = localMessageKeys.requests;
    const original = await page.evaluate(key => localStorage.getItem(key), key);
    try {
      for (const raw of ['{broken-requests', JSON.stringify({ requests: [{ id: 'incomplete' }], seededRecipientIds: [] })]) {
        await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key, raw });
        await goto(page, '/message-requests');
        await expect(page.getByTestId('message-requests-read-error')).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId('message-requests-empty')).toHaveCount(0);
        await page.getByTestId('message-requests-retry').click();
        await expect(page.getByTestId('message-requests-retry')).toBeEnabled();
        await expect(page.getByTestId('message-requests-read-error')).toBeVisible();
        expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(raw);
        await assertLocalizedPage(page);
      }
      const directory = join(__dirname, '..', '.tmp', 'local-message-requests', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(directory, { recursive: true });
      await page.screenshot({ path: join(directory, 'unreadable.png') });
      await page.evaluate(key => localStorage.setItem(key, JSON.stringify({ requests: [], seededRecipientIds: [] })), key);
      await page.getByTestId('message-requests-retry').click();
      await expect(page.getByTestId('message-requests-empty')).toBeVisible();
      await expect(page.getByTestId('message-requests-read-error')).toHaveCount(0);
    } finally {
      await page.evaluate(({ key, original }) => { if (original === null) localStorage.removeItem(key); else localStorage.setItem(key, original); }, { key, original });
    }
  });

  for (const action of ['accept', 'decline']) await run(`local message requests resume ${action} after interruption`, async () => {
    await goto(page, '/messages');
    const requestKey = localMessageKeys.requests, threadKey = localMessageKeys.threads;
    const originals = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [requestKey, threadKey]);
    const row = { id: 'request-storage-first', recipientId: 'u1', requesterId: 'u2', name: 'Dara Hawrami', avatar: '', message: 'سڵاو، چۆنی؟', time: '1h' };
    const other = { ...row, id: 'request-storage-other', recipientId: 'someone-else' };
    const restoreWrite = () => page.evaluate(() => {
      if (window.__requestOriginalSetItem) Storage.prototype.setItem = window.__requestOriginalSetItem;
      delete window.__requestOriginalSetItem;
    });
    try {
      for (const phase of action === 'accept' ? ['before-message', 'after-message', 'before-finalize'] : ['before-finalize']) {
        await page.evaluate(({ requestKey, threadKey, row, other }) => {
          localStorage.setItem(requestKey, JSON.stringify({ requests: [row, other], seededRecipientIds: ['u1'] }));
          localStorage.setItem(threadKey, '[]');
        }, { requestKey, threadKey, row, other });
        await goto(page, '/message-requests');
        const target = page.getByTestId(`message-request-${action}-${row.id}`);
        await expect(target).toBeVisible();
        await page.evaluate(({ requestKey, threadKey, phase }) => {
          window.__requestOriginalSetItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (key, value) {
            const finalizing = key === requestKey && JSON.parse(value).requests.some(row => row.resolution?.stage === 'completed');
            if ((phase === 'before-message' && key === threadKey) || (phase === 'before-finalize' && finalizing)) throw Error('Simulated interrupted persistence');
            const result = window.__requestOriginalSetItem.call(this, key, value);
            if (phase === 'after-message' && key === threadKey) throw Error('Simulated lost acknowledgement');
            return result;
          };
        }, { requestKey, threadKey, phase });
        await target.click();
        await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)).requests[0].resolution?.stage, requestKey)).toBe('prepared');
        await expect(page.getByTestId(`message-request-${action === 'accept' ? 'decline' : 'accept'}-${row.id}`)).toHaveAttribute('aria-disabled', 'true');
        expect(new URL(page.url()).pathname).toBe('/message-requests');
        await assertLocalizedPage(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
        expect(overflow).toBe(false);
        const directory = join(__dirname, '..', '.tmp', 'local-message-requests', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
        mkdirSync(directory, { recursive: true });
        await page.screenshot({ path: join(directory, `${action}-${phase}.png`) });
        const pendingMessage = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).requests[0].resolution.message, requestKey);
        await restoreWrite();
        await page.reload();
        await expect(target).toBeVisible();
        await target.click();
        if (action === 'accept') await expectUrl(page, /\/messages\/chat\?/, 'resume accepted request');
        else await expect(page.getByTestId('message-requests-empty')).toBeVisible();
        const result = await page.evaluate(({ requestKey, threadKey }) => ({ requests: JSON.parse(localStorage.getItem(requestKey)), threads: JSON.parse(localStorage.getItem(threadKey)) }), { requestKey, threadKey });
        expect(result.requests.requests[0].resolution.stage).toBe('completed');
        expect(result.requests.requests[1]).toEqual(other);
        const messages = result.threads.flatMap(thread => thread.messages);
        expect(messages).toHaveLength(action === 'accept' ? 1 : 0);
        if (action === 'accept') expect(messages[0].timestamp).toBe(pendingMessage.timestamp);
        await goto(page, '/message-requests');
        await expect(page.getByTestId('message-requests-empty')).toBeVisible();
      }
    } finally {
      await restoreWrite();
      await page.evaluate(({ keys, originals }) => keys.forEach((key, index) => { if (originals[index] === null) localStorage.removeItem(key); else localStorage.setItem(key, originals[index]); }), { keys: [requestKey, threadKey], originals });
    }
  });

  await run("message requests accept and decline work", async () => {
    await goto(page, "/message-requests");
    const didAccept = await clickIfEnabledByTestIdPrefix(page, "message-request-accept-");
    if (didAccept) {
      await expectUrl(page, /\/messages\/chat\?/, "accept message request");
      await assertText(page, /Message|Type a message|requests/i);
    } else {
      await assertText(page, /No pending requests|Review before chatting|Message Requests/i);
    }

    await goto(page, "/message-requests");
    const didDecline = await clickIfEnabledByTestIdPrefix(page, "message-request-decline-");
    if (didDecline) {
      await assertText(page, /No pending requests|Review before chatting|Message Requests/i);
    } else {
      await assertText(page, /No pending requests|Review before chatting|Message Requests/i);
    }
  });

  await run("chat draft persistence and storage feedback", async () => {
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-persistence", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const url = "/messages/chat?userId=2";
    const draftText = "A private draft that survives reopening.";
    await goto(page, url);
    const input = page.getByTestId("chat-message-input");
    await expect(input).toBeEditable();
    await input.fill(draftText);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), draftText);
    const saved = await page.evaluate(text => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text);
      return { key, raw: localStorage.getItem(key) };
    }, draftText);
    await goto(page, "/messages/chat?userId=1");
    await expect(input).toBeEditable();
    await expect(input).not.toHaveValue(draftText);
    await goto(page, url);
    await expect(input).toHaveValue(draftText);
    await page.reload();
    await expect(input).toHaveValue(draftText);
    await page.screenshot({ path: join(evidenceDir, "chat-draft-restored.png"), fullPage: false });
    await page.evaluate(key => localStorage.setItem(key, "{broken"), saved.key);
    await page.reload();
    await expect(input).not.toBeEditable();
    await assertText(page, /Saved draft could not be read/i);
    await page.screenshot({ path: join(evidenceDir, "chat-draft-read-error.png"), fullPage: false });
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), saved);
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(input).toBeEditable();
    await expect(input).toHaveValue(draftText);
    await input.fill("");
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).text === "", saved.key);
    await page.reload();
    await expect(input).toBeEditable();
    await expect(input).toHaveValue("");
  });

  await run('local chat read state survives back and reload', async () => {
    if (interactionSmokeAccessMode !== 'local') throw new Error('Requires isolated local fixtures');
    await goto(page, '/messages');
    const key = localMessageKeys.threads;
    const original = await page.evaluate(key => localStorage.getItem(key), key);
    const message = { id: 'local-read-fixture', senderId: 'u2', text: 'Unread conversation fixture', timestamp: '09:17', read: false, type: 'text' };
    const threads = ['u1', 'other-account'].map(userId => ({ userId, recipientId: 'u2', messages: [message], updatedAt: '2026-09-25T09:17:00Z' }));
    try {
      await page.evaluate(({ key, threads }) => localStorage.setItem(key, JSON.stringify(threads)), { key, threads });
      await goto(page, '/messages');
      await expect(page.getByTestId('conversation-unread-local-u2')).toContainText('1');
      await page.getByTestId('conversation-local-u2').click();
      await expect(page.getByText(message.text, { exact: true }).last()).toBeVisible();
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).find(thread => thread.userId === 'u1').messages[0].read, key);
      const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
      expect(saved[0].updatedAt).toBe(threads[0].updatedAt);
      expect(saved[1]).toEqual(threads[1]);
      const back = page.getByTestId('chat-back');
      await expect(back).toBeVisible();
      const box = await back.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(48); expect(box.height).toBeGreaterThanOrEqual(48);
      await back.click(); await expect(page).toHaveURL(/\/messages$/);
      await expect(page.locator('[data-testid="conversation-local-u2"]:visible')).toBeVisible();
      await expect(page.locator('[data-testid="conversation-unread-local-u2"]:visible')).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId('conversation-local-u2')).toBeVisible();
      await expect(page.getByTestId('conversation-unread-local-u2')).toHaveCount(0);
      await goto(page, '/messages/chat?userId=u2');
      await page.getByTestId('chat-back').click(); await expect(page).toHaveURL(/\/messages$/);
      await assertLocalizedPage(page);
    } finally {
      await page.evaluate(({ key, original }) => { if (original === null) localStorage.removeItem(key); else localStorage.setItem(key, original); }, { key, original });
    }
  });

  await run('local chat updates mounted inbox after send', async () => {
    if (interactionSmokeAccessMode !== 'local') throw new Error('Requires isolated local fixtures');
    await goto(page, '/messages');
    const key = localMessageKeys.threads;
    const original = await page.evaluate(key => localStorage.getItem(key), key);
    const text = interactionSmokeLanguage === 'ckb' ? 'نامەی تاقیکردنەوەی من' : 'New inbox handoff fixture';
    const thread = { userId: 'u1', recipientId: 'u2', messages: [{ id: 'inbox-handoff-existing', senderId: 'u2', text: 'Existing inbox fixture', timestamp: '09:17', read: false, type: 'text' }], updatedAt: '2026-09-25T09:17:00Z' };
    try {
      await page.evaluate(({ key, thread }) => localStorage.setItem(key, JSON.stringify([thread])), { key, thread });
      await goto(page, '/messages');
      const conversation = page.getByTestId('conversation-local-u2');
      await expect(conversation).toBeVisible();
      await page.evaluate(() => { window.__inboxHandoffLifetime = 'same-document'; });
      await conversation.click(); await expect(page).toHaveURL(/\/messages\/chat/);
      const input = page.getByTestId('chat-message-input'); await expect(input).toBeEditable();
      await input.fill(text); await page.getByTestId('chat-send-message').click(); await expect(input).toHaveValue('');
      await page.goBack(); await expect(page).toHaveURL(/\/messages$/);
      expect(await page.evaluate(() => window.__inboxHandoffLifetime)).toBe('same-document');
      await expect(conversation).toContainText(text);
      expect(await page.evaluate(({ key, text }) => JSON.parse(localStorage.getItem(key)).flatMap(item => item.messages).filter(message => message.text === text).length, { key, text })).toBe(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await assertLocalizedPage(page);
      const directory = join(__dirname, '..', '.tmp', 'message-inbox-handoff', `${interactionSmokeLanguage || 'en'}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(directory, { recursive: true }); await page.screenshot({ path: join(directory, 'inbox-after-send.png') });
    } finally {
      await page.evaluate(({ key, original }) => { if (original === null) localStorage.removeItem(key); else localStorage.setItem(key, original); }, { key, original });
    }
  });

  await run("chat local send survives reload", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "local-send-restart", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/messages/chat?userId=2");
    const input = page.getByTestId("chat-message-input");
    const text = "Looking forward to our next conversation.";
    await expect(input).toBeEditable();
    await input.fill(text);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        original.call(this, key, value);
        if (key === localMessageKeys.threads) throw new Error("Isolated lost write acknowledgement");
      };
    });
    await page.getByTestId("chat-send-message").click();
    await assertText(page, /Could not save message/i);
    await expect(input).toHaveValue(text);
    const attempt = await page.evaluate(text => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:local-send-attempts:v2:") && JSON.parse(localStorage.getItem(key)).messages.some(item => item.text === text));
      const saved = JSON.parse(localStorage.getItem(key));
      return { key, id: saved.messages.find(item => item.text === text).id };
    }, text);
    await page.screenshot({ path: join(evidenceDir, "unconfirmed-send.png"), fullPage: false });
    // Reload removes the injected storage failure and recreates all JS state.
    await page.reload();
    await expect(input).toHaveValue(text);
    await page.getByTestId("chat-send-message").click();
    await expect(input).toHaveValue("");
    const result = await page.evaluate(({ text, attempt }) => ({
      messages: JSON.parse(localStorage.getItem(localMessageKeys.threads)).flatMap(thread => thread.messages).filter(item => item.text === text),
      pending: JSON.parse(localStorage.getItem(attempt.key)).messages,
    }), { text, attempt });
    if (result.messages.length !== 1 || result.messages[0].id !== attempt.id || result.pending.length !== 0) throw new Error("Reload retry duplicated or lost the original local attempt");
    await page.screenshot({ path: join(evidenceDir, "confirmed-once.png"), fullPage: false });
  });

  await run("chat sent draft clear failure retains attempt", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-send-finalization", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/messages/chat?userId=2");
    const input = page.getByTestId("chat-message-input");
    const text = "We should meet for coffee this weekend.";
    await expect(input).toBeEditable(); await input.fill(text);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      window.restoreDraftFinalizationStorage = () => { Storage.prototype.setItem = original; };
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(value).text === "") throw new Error("Isolated draft clear failure");
        original.call(this, key, value);
      };
    });
    try {
      await page.getByTestId("chat-send-message").click();
      await expect(input).toHaveValue(text);
      await expect(page.getByText("Draft changes could not be saved on this device.", { exact: true }).first()).toBeVisible();
      const before = await page.evaluate(text => {
        const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:local-send-attempts:v2:") && JSON.parse(localStorage.getItem(key)).messages.some(item => item.text === text));
        return { key, id: JSON.parse(localStorage.getItem(key)).messages.find(item => item.text === text).id };
      }, text);
      await page.screenshot({ path: join(evidenceDir, "clear-failed-message-kept.png"), fullPage: false });
      await page.evaluate(() => window.restoreDraftFinalizationStorage());
      await page.reload(); await expect(input).toBeEditable(); await expect(input).toHaveValue("");
      await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).messages.length === 0, before.key);
      const after = await page.evaluate(({ text, before }) => ({
        messages: JSON.parse(localStorage.getItem(localMessageKeys.threads)).flatMap(thread => thread.messages).filter(item => item.text === text),
        pending: JSON.parse(localStorage.getItem(before.key)).messages,
      }), { text, before });
      if (after.messages.length !== 1 || after.messages[0].id !== before.id || after.pending.length) throw new Error("Draft clear failure lost the original operation identity");
      await page.screenshot({ path: join(evidenceDir, "clear-recovered.png"), fullPage: false });
    } finally { await page.evaluate(() => window.restoreDraftFinalizationStorage?.()); }
  });

  await run("chat drafts resume across routes", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-route-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const input = page.getByTestId("chat-message-input");
    await goto(page, "/messages/chat?userId=2"); await expect(input).toBeEditable();
    await input.fill("Keep my ordinary conversation draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep my ordinary conversation draft."));
    const params = new URLSearchParams({ userId: "2", sharedPostId: "draft-recovery-post", draftMessage: "Original share prompt", shareIntentId: "route-recovery-original" });
    await goto(page, `/messages/chat?${params}`); await expect(input).toBeEditable();
    await input.fill("Keep my shared post draft too.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep my shared post draft too."));
    await goto(page, "/messages/chat?userId=2"); await expect(input).toHaveValue("Keep my ordinary conversation draft.");
    await page.screenshot({ path: join(evidenceDir, "before-open.png"), fullPage: false });
    await page.getByTestId("chat-other-drafts-toggle").click();
    await page.screenshot({ path: join(evidenceDir, "draft-list.png"), fullPage: false });
    await page.getByTestId("chat-other-draft-open").filter({ hasText: "Keep my shared post draft too." }).click();
    await expect(input).toHaveValue("Keep my shared post draft too.");
    if (new URL(page.url()).searchParams.get("shareIntentId") !== "route-recovery-original") throw new Error("Resume invented another share intent");
    await expect(page.getByTestId("chat-shared-post-open")).toBeVisible();
    await page.getByTestId("chat-send-message").click(); await expect(input).toHaveValue("");
    await expect(page.getByTestId("chat-shared-post-open")).toHaveCount(0);
    await input.fill("New text after the shared post was sent.");
    await page.getByTestId("chat-other-drafts-toggle").click();
    await page.getByTestId("chat-other-draft-open").filter({ hasText: "Keep my ordinary conversation draft." }).click();
    await expect(input).toHaveValue("Keep my ordinary conversation draft.");
    await page.getByTestId("chat-other-drafts-toggle").click();
    await page.getByTestId("chat-other-draft-open").filter({ hasText: "New text after the shared post was sent." }).click();
    await expect(input).toHaveValue("New text after the shared post was sent.");
    await expect(page.getByTestId("chat-shared-post-open")).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, "after-resume.png"), fullPage: false });
    const result = await page.evaluate(() => ({
      drafts: Object.keys(localStorage).filter(key => key.startsWith("kurdlove:chat-draft:v1:")).map(key => JSON.parse(localStorage.getItem(key))),
      messages: JSON.parse(localStorage.getItem(localMessageKeys.threads) || "[]").flatMap(thread => thread.messages).filter(message => message.sharedPostId === "draft-recovery-post"),
    }));
    if (result.messages.length !== 1 || !result.drafts.some(draft => draft.text === "Keep my ordinary conversation draft.") || !result.drafts.some(draft => draft.text === "New text after the shared post was sent." && draft.contextConsumed)) throw new Error("Draft switching lost content or duplicated shared content");
  });

  await run("chat draft route failure preserves current text", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2"); const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    await input.fill("Current text saved before storage failure.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Current text saved before storage failure."));
    await page.evaluate(() => {
      const current = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Current text saved before storage failure.");
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (key === current) throw Error("Isolated draft write failure"); return original.call(this, key, value); };
      window.restoreDraftRouteStorage = () => { Storage.prototype.setItem = original; };
    });
    try {
      await input.fill("Do not lose this unsaved edit.");
      await page.getByTestId("chat-other-drafts-toggle").click();
      const originalUrl = page.url();
      await page.getByTestId("chat-other-draft-open").filter({ hasText: "New text after the shared post was sent." }).click();
      await expect(input).toHaveValue("Do not lose this unsaved edit.");
      await expect(page.getByTestId("chat-other-drafts-reload")).toBeEnabled();
      if (page.url() !== originalUrl) throw new Error("Failed draft persistence allowed navigation");
    } finally { await page.evaluate(() => window.restoreDraftRouteStorage?.()); }
  });

  async function seedDraftLibrary() {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2&shareIntentId=smoke-library");
    const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable(); await input.fill("Current smoke library draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Current smoke library draft."));
    const fixture = await page.evaluate(() => {
      const root = "kurdlove:chat-draft:v1:";
      const currentKey = Object.keys(localStorage).find(key => key.startsWith(root) && JSON.parse(localStorage.getItem(key)).text === "Current smoke library draft.");
      const original = JSON.parse(localStorage.getItem(currentKey)), address = JSON.parse(original.scope);
      if (address.length !== 5 || typeof address[4] !== "string" || !address[4]) throw new Error("Expected a project-bound current draft fixture");
      const otherScope = JSON.stringify([address[0], address[1], "u2", JSON.stringify([null, "1", null, null, null, null, null, "smoke-library-other"]), address[4]]);
      const otherKey = root + otherScope;
      const otherRaw = JSON.stringify({ version: 1, scope: otherScope, text: "Other conversation smoke draft.", generation: "smoke-library-generation" });
      const unknownKey = root + JSON.stringify([address[0], address[1], "u3", "unknown-smoke-context", address[4]]);
      const foreignScope = JSON.stringify([address[0], "foreign-smoke-owner", "u3", address[3], address[4]]), foreignKey = root + foreignScope;
      localStorage.setItem(otherKey, otherRaw); localStorage.setItem(unknownKey, "{private smoke broken data");
      localStorage.setItem(foreignKey, JSON.stringify({ version: 1, scope: foreignScope, text: "Foreign smoke secret.", generation: "smoke-foreign" }));
      return { currentKey, currentRaw: localStorage.getItem(currentKey), otherKey, otherRaw, unknownKey, foreignKey, threads: localStorage.getItem(localMessageKeys.threads) };
    });
    await goto(page, "/messages"); await page.getByTestId("messages-saved-drafts").click();
    await expect(page.getByTestId("chat-draft-library")).toBeVisible();
    return fixture;
  }
  async function cleanDraftLibrary(fixture) {
    await page.evaluate(f => { for (const key of [f.otherKey, f.unknownKey, f.foreignKey]) localStorage.removeItem(key); }, fixture);
  }
  await run("chat account draft library navigation", async () => {
    const fixture = await seedDraftLibrary();
    try {
      const dialog = page.getByTestId("chat-draft-library"), row = page.getByTestId("draft-library-entry").filter({ hasText: "Other conversation smoke draft." });
      await expect(row).toBeVisible();
      await expect(dialog.getByText("Current smoke library draft.", { exact: true })).toBeVisible();
      if ((await dialog.innerText()).includes("Foreign smoke secret") || (await dialog.innerText()).includes("private smoke broken")) throw new Error("Library exposed foreign or unreadable text");
      const unavailable = page.getByTestId("draft-library-entry").filter({ hasText: interactionSmokeLanguage === "ckb" ? "ڕەشنووسی بەردەستنەبوو" : "Unavailable draft" });
      await expect(unavailable.first()).toBeDisabled();
      const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-library", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true }); await page.screenshot({ path: join(evidenceDir, "inventory.png"), fullPage: false, animations: "disabled" });
      const bounds = await dialog.boundingBox(); if (!bounds || bounds.x < 0 || bounds.y < 0 || bounds.x + bounds.width > viewportWidth + 1 || bounds.y + bounds.height > viewportHeight + 1) throw new Error("Library exceeds viewport");
      await row.click(); await expect(page.getByTestId("chat-message-input")).toHaveValue("Other conversation smoke draft.");
      if (new URL(page.url()).searchParams.get("userId") !== "1") throw new Error("Wrong library recipient");
      const untouched = await page.evaluate(f => localStorage.getItem(f.currentKey) === f.currentRaw && localStorage.getItem(f.otherKey) === f.otherRaw && localStorage.getItem(localMessageKeys.threads) === f.threads, fixture);
      if (!untouched) throw new Error("Library navigation changed drafts or messages");
    } finally { await cleanDraftLibrary(fixture); }
  });
  await run("chat account draft library changed source", async () => {
    const fixture = await seedDraftLibrary();
    try {
      const url = page.url();
      await page.evaluate(f => { const value = JSON.parse(f.otherRaw); value.text = "Changed smoke library draft."; localStorage.setItem(f.otherKey, JSON.stringify(value)); }, fixture);
      await page.getByTestId("draft-library-entry").filter({ hasText: "Other conversation smoke draft." }).click();
      await expect(page.getByTestId("chat-draft-library").getByRole("alert")).toBeVisible();
      if (page.url() !== url) throw new Error("Stale library entry allowed navigation");
      await page.getByTestId("draft-library-reload").click();
      await expect(page.getByTestId("draft-library-entry").filter({ hasText: "Changed smoke library draft." })).toBeVisible();
      await page.getByTestId("draft-library-close").click();
    } finally { await cleanDraftLibrary(fixture); }
  });
  await run("chat account draft library read retry", async () => {
    const fixture = await seedDraftLibrary();
    try {
      await page.evaluate(() => {
        const original = Storage.prototype.getItem;
        window.restoreLibraryRead = () => { Storage.prototype.getItem = original; };
        Storage.prototype.getItem = function(key) { if (key.startsWith("kurdlove:chat-draft:v1:")) throw Error("Isolated library read failure"); return original.call(this, key); };
      });
      await page.getByTestId("draft-library-reload").click();
      await expect(page.getByTestId("chat-draft-library").getByRole("alert")).toBeVisible();
      await expect(page.getByTestId("draft-library-entry").filter({ hasText: "Other conversation smoke draft." })).toHaveCount(0);
      await page.evaluate(() => window.restoreLibraryRead());
      await page.getByTestId("draft-library-reload").click();
      await expect(page.getByTestId("draft-library-entry").filter({ hasText: "Other conversation smoke draft." })).toBeVisible();
      await page.getByTestId("draft-library-close").click();
    } finally { await page.evaluate(() => window.restoreLibraryRead?.()); await cleanDraftLibrary(fixture); }
  });

  async function openUnknownRecoveryFile() {
    const unavailable = page.getByTestId("draft-library-entry").filter({ hasText: interactionSmokeLanguage === "ckb" ? "ڕەشنووسی بەردەستنەبوو" : "Unavailable draft" });
    await unavailable.first().locator("..").getByTestId("draft-data-review-open").click();
    await expect(page.getByTestId("draft-data-review")).toBeVisible();
  }
  await run("chat private recovery file export", async () => {
    const fixture = await seedDraftLibrary();
    let copyKey;
    try {
      copyKey = await page.evaluate(f => {
        const scope = f.unknownKey.slice("kurdlove:chat-draft:v1:".length);
        const key = "kurdlove:chat-draft-backup:v1:" + JSON.stringify([scope, "raw-smoke-copy"]);
        localStorage.setItem(key, "{raw copy ئ"); return key;
      }, fixture);
      await openUnknownRecoveryFile();
      await expect(page.getByTestId("draft-data-review")).not.toContainText("private smoke broken");
      await page.getByTestId("draft-data-export-cancel").click();
      await expect(page.getByTestId("draft-data-review")).toHaveCount(0);
      await openUnknownRecoveryFile();
      const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-data-export", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true });
      await page.screenshot({ path: join(evidenceDir, "review.png"), fullPage: false, animations: "disabled" });
      const download = page.waitForEvent("download");
      await page.getByTestId("draft-data-export-confirm").click();
      const file = await download, path = await file.path();
      if (!/^kurdlove-draft-recovery-\d{4}-\d{2}-\d{2}\.json$/.test(file.suggestedFilename())) throw new Error("Wrong recovery filename");
      const payload = JSON.parse(readFileSync(path, "utf8"));
      if (payload.kind !== "chat-draft-recovery" || payload.records.length !== 2) throw new Error("Incomplete recovery file");
      const originals = await page.evaluate(({ fixture, copyKey }) => ({ raw: localStorage.getItem(fixture.unknownKey), copy: localStorage.getItem(copyKey), threads: localStorage.getItem(localMessageKeys.threads) }), { fixture, copyKey });
      if (!payload.records.some(r => r.key === fixture.unknownKey && r.raw === originals.raw) || !payload.records.some(r => r.key === copyKey && r.raw === originals.copy) || originals.threads !== fixture.threads) throw new Error("Recovery data changed or mismatched");
      if (JSON.stringify(payload).includes("Foreign smoke secret")) throw new Error("Foreign export");
      await expect(page.getByTestId("draft-data-review")).toHaveCount(0);
    } finally { if (copyKey) await page.evaluate(key => localStorage.removeItem(key), copyKey); await cleanDraftLibrary(fixture); }
  });
  await run("chat private recovery file changed source", async () => {
    const fixture = await seedDraftLibrary(); let downloads = 0;
    const onDownload = () => downloads++; page.on("download", onDownload);
    try {
      await openUnknownRecoveryFile();
      await page.evaluate(f => localStorage.setItem(f.unknownKey, "{new raw data"), fixture);
      await page.getByTestId("draft-data-export-confirm").click();
      await expect(page.getByTestId("draft-data-review")).toHaveCount(0);
      await expect(page.getByTestId("chat-draft-library").getByRole("alert")).toBeVisible();
      if (downloads) throw new Error("Changed recovery data downloaded");
      await openUnknownRecoveryFile();
      await page.getByTestId("draft-data-export-cancel").click();
      if (await page.evaluate(f => localStorage.getItem(f.unknownKey), fixture) !== "{new raw data") throw new Error("Recovery mutated source");
    } finally { page.off("download", onDownload); await cleanDraftLibrary(fixture); }
  });

  async function seedUnreadableCopyDisposal() {
    const fixture = await seedDraftLibrary();
    const copies = await page.evaluate(f => {
      const scope = f.unknownKey.slice("kurdlove:chat-draft:v1:".length), root = "kurdlove:chat-draft-backup:v1:";
      const first = root + JSON.stringify([scope, "dispose-a"]), second = root + JSON.stringify([scope, "dispose-b"]), readable = root + JSON.stringify([scope, "keep-readable"]);
      localStorage.setItem(first, "{private copy A"); localStorage.setItem(second, "{private copy B");
      localStorage.setItem(readable, JSON.stringify({ version: 1, scope, id: "keep-readable", currentText: "Keep this readable copy", original: null }));
      return { first, second, readable, activeRaw: localStorage.getItem(f.unknownKey) };
    }, fixture);
    await openUnknownRecoveryFile();
    await expect(page.getByTestId("draft-copy-delete-open")).toHaveCount(2);
    return { ...fixture, ...copies };
  }
  async function cleanCopyDisposal(fixture) {
    await page.evaluate(f => { for (const key of [f.first, f.second, f.readable]) localStorage.removeItem(key); }, fixture);
    await cleanDraftLibrary(fixture);
  }
  await run("chat unreadable copy disposal", async () => {
    const fixture = await seedUnreadableCopyDisposal();
    try {
      await page.getByTestId("draft-copy-delete-open").first().click();
      const dialog = page.getByTestId("draft-copy-delete-review"); await expect(dialog).toBeVisible();
      await expect(dialog).not.toContainText("private copy");
      await page.getByTestId("draft-copy-delete-cancel").click();
      if (await page.evaluate(f => localStorage.getItem(f.first), fixture) !== "{private copy A") throw new Error("Cancel deleted data");
      await page.getByTestId("draft-copy-delete-open").first().click();
      const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-copy-disposal", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
      mkdirSync(evidenceDir, { recursive: true }); await page.screenshot({ path: join(evidenceDir, "confirm.png"), fullPage: false, animations: "disabled" });
      const bounds = await page.getByTestId("draft-copy-delete-confirm").boundingBox();
      if (!bounds || bounds.height < 44 || bounds.x < 0 || bounds.x + bounds.width > viewportWidth + 1 || bounds.y + bounds.height > viewportHeight) throw new Error("Delete control clipped or too small");
      await page.getByTestId("draft-copy-delete-confirm").click();
      await expect(page.getByTestId("draft-copy-delete-result")).toHaveText(interactionSmokeLanguage === "ckb" ? "کۆپیی گەڕاندنەوە سڕایەوە." : "Recovery copy deleted.");
      const safe = await page.evaluate(f => localStorage.getItem(f.first) === null && localStorage.getItem(f.second) === "{private copy B" && localStorage.getItem(f.readable)?.includes("Keep this readable copy") && localStorage.getItem(f.unknownKey) === f.activeRaw && localStorage.getItem(f.currentKey) === f.currentRaw && localStorage.getItem(localMessageKeys.threads) === f.threads, fixture);
      if (!safe) throw new Error("Disposal touched other records");
      await openUnknownRecoveryFile(); await expect(page.getByTestId("draft-copy-delete-open")).toHaveCount(1);
    } finally { await cleanCopyDisposal(fixture); }
  });
  await run("chat unreadable copy changed disposal target", async () => {
    const fixture = await seedUnreadableCopyDisposal();
    try {
      await page.getByTestId("draft-copy-delete-open").first().click();
      await page.evaluate(f => localStorage.setItem(f.first, "{changed private copy"), fixture);
      await page.getByTestId("draft-copy-delete-confirm").click();
      await expect(page.getByTestId("draft-copy-delete-result")).toHaveText(interactionSmokeLanguage === "ckb" ? "نەتوانرا سڕینەوە پشتڕاست بکرێتەوە. پێش هەوڵدانەوە، ڕەشنووسە پاشەکەوتکراوەکان دووبارە بار بکەرەوە." : "Could not confirm deletion. Reload saved drafts before trying again.");
      if (await page.evaluate(f => localStorage.getItem(f.first), fixture) !== "{changed private copy") throw new Error("Changed copy deleted");
      await expect(page.getByTestId("draft-copy-delete-confirm")).toHaveCount(0);
    } finally { await cleanCopyDisposal(fixture); }
  });
  await run("chat unreadable copy deletion retry", async () => {
    const fixture = await seedUnreadableCopyDisposal();
    try {
      await page.getByTestId("draft-copy-delete-open").first().click();
      await page.evaluate(f => {
        const original = Storage.prototype.removeItem;
        window.restoreCopyDisposal = () => { Storage.prototype.removeItem = original; };
        Storage.prototype.removeItem = function(key) { if (key === f.first) throw Error("Isolated copy deletion failure"); return original.call(this, key); };
      }, fixture);
      await page.getByTestId("draft-copy-delete-confirm").click();
      await expect(page.getByTestId("draft-copy-delete-result")).toBeVisible();
      if (await page.evaluate(f => localStorage.getItem(f.first), fixture) !== "{private copy A") throw new Error("Failed deletion changed data");
      await page.evaluate(() => window.restoreCopyDisposal());
      await page.getByTestId("draft-library-reload").click();
      await openUnknownRecoveryFile(); await page.getByTestId("draft-copy-delete-open").first().click();
      await page.getByTestId("draft-copy-delete-confirm").click();
      await expect(page.getByTestId("draft-copy-delete-result")).toHaveText(interactionSmokeLanguage === "ckb" ? "کۆپیی گەڕاندنەوە سڕایەوە." : "Recovery copy deleted.");
      if (await page.evaluate(f => localStorage.getItem(f.first), fixture) !== null) throw new Error("Retry did not remove selected copy");
    } finally { await page.evaluate(() => window.restoreCopyDisposal?.()); await cleanCopyDisposal(fixture); }
  });

  async function seedOtherRecovery(kind) {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const params = new URLSearchParams({ userId: "2", shareIntentId: `smoke-origin-${kind}` });
    await goto(page, `/messages/chat?${params}`);
    const input = page.getByTestId("chat-message-input"), text = `Current smoke ${kind} draft.`;
    await expect(input).toBeEditable(); await input.fill(text);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
    const fixture = await page.evaluate(({ text, kind }) => {
      const root = "kurdlove:chat-draft:v1:", backupRoot = "kurdlove:chat-draft-backup:v1:";
      const currentKey = Object.keys(localStorage).find(key => key.startsWith(root) && JSON.parse(localStorage.getItem(key)).text === text);
      const scope = JSON.parse(currentKey.slice(root.length));
      scope[3] = JSON.stringify([null, "2", null, null, null, null, null, `smoke-recovery-${kind}`]);
      const target = JSON.stringify(scope), targetKey = root + target, copyKey = backupRoot + JSON.stringify([target, "smoke-copy"]);
      const raw = kind === "unreadable" ? "{broken smoke draft" : JSON.stringify({ version: 1, scope: target, id: "smoke-copy", currentText: "Recovered smoke text.", original: null });
      const sourceKey = kind === "unreadable" ? targetKey : copyKey;
      localStorage.setItem(sourceKey, raw);
      return { currentKey, currentRaw: localStorage.getItem(currentKey), sourceKey, targetKey, target, raw, threads: localStorage.getItem(localMessageKeys.threads) };
    }, { text, kind });
    await page.reload(); await expect(input).toHaveValue(text);
    await page.getByTestId("chat-other-drafts-toggle").click();
    return { ...fixture, text };
  }
  async function cleanOtherRecovery(fixture) {
    await page.evaluate(({ target, targetKey }) => {
      localStorage.removeItem(targetKey);
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith("kurdlove:chat-draft-backup:v1:")) continue;
        try { if (JSON.parse(key.slice("kurdlove:chat-draft-backup:v1:".length))[0] === target) localStorage.removeItem(key); } catch {}
      }
    }, fixture);
  }
  await run("chat unreadable draft route access", async () => {
    const fixture = await seedOtherRecovery("unreadable");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-recovery-route-access", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    try {
      const target = page.getByTestId("chat-other-unreadable-open");
      await expect(target).toBeVisible();
      if ((await target.innerText()).includes("broken smoke")) throw new Error("Raw corrupt data leaked into preview");
      await page.screenshot({ path: join(evidenceDir, "unreadable-list.png"), fullPage: false });
      await target.click();
      await expect(page.getByTestId("chat-draft-review")).toBeVisible();
      if (new URL(page.url()).searchParams.get("shareIntentId") !== "smoke-recovery-unreadable") throw new Error("Wrong recovery route");
      await page.getByTestId("chat-draft-review").click();
      await expect(page.getByTestId("chat-draft-repair-dialog")).toBeVisible();
      await page.screenshot({ path: join(evidenceDir, "unreadable-review.png"), fullPage: false });
      const unchanged = await page.evaluate(f => localStorage.getItem(f.sourceKey) === f.raw && localStorage.getItem(f.currentKey) === f.currentRaw && localStorage.getItem(localMessageKeys.threads) === f.threads, fixture);
      if (!unchanged) throw new Error("Opening unreadable recovery mutated stored data");
      await page.getByTestId("chat-draft-repair-close").click();
    } finally { await cleanOtherRecovery(fixture); }
  });
  await run("chat orphan recovery copy route access", async () => {
    const fixture = await seedOtherRecovery("copies");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-recovery-route-access", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    try {
      await page.getByTestId("chat-other-copies-open").click();
      const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
      if (new URL(page.url()).searchParams.get("shareIntentId") !== "smoke-recovery-copies") throw new Error("Wrong copy route");
      await page.getByTestId("chat-open-actions").click();
      await page.getByTestId("chat-recovery-copies").click();
      await page.getByTestId("chat-recovery-copy-open").filter({ hasText: "Recovered smoke text." }).click();
      await page.getByTestId("chat-draft-choice-saved").click();
      await page.screenshot({ path: join(evidenceDir, "copy-review.png"), fullPage: false });
      await page.getByTestId("chat-draft-repair-confirm").click(); await expect(input).toHaveValue("Recovered smoke text.");
      const unchanged = await page.evaluate(f => localStorage.getItem(f.sourceKey) === f.raw && localStorage.getItem(f.currentKey) === f.currentRaw && localStorage.getItem(localMessageKeys.threads) === f.threads, fixture);
      if (!unchanged) throw new Error("Recovery changed source, current draft or messages");
    } finally { await cleanOtherRecovery(fixture); }
  });
  await run("chat changed recovery route stays put", async () => {
    const fixture = await seedOtherRecovery("unreadable");
    try {
      const url = page.url(); await page.evaluate(f => localStorage.setItem(f.sourceKey, f.raw + " changed"), fixture);
      await page.getByTestId("chat-other-unreadable-open").click();
      await expect(page.getByTestId("chat-message-input")).toHaveValue(fixture.text);
      await expect(page.getByTestId("chat-other-drafts-reload")).toBeEnabled();
      if (page.url() !== url) throw new Error("Changed recovery source allowed navigation");
    } finally { await cleanOtherRecovery(fixture); }
  });

  await run("chat corrupt draft repair", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-repair", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const params = new URLSearchParams({ userId: "2", sharedPostId: "repair-smoke-post", draftMessage: "Original smoke share", shareIntentId: "repair-smoke-original" });
    await goto(page, `/messages/chat?${params}`);
    const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable(); await input.fill("Readable repair smoke draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Readable repair smoke draft."));
    const saved = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Readable repair smoke draft.");
      const record = JSON.parse(localStorage.getItem(key)); record.generation = 42; const raw = JSON.stringify(record); localStorage.setItem(key, raw);
      return { key, raw, threads: localStorage.getItem(localMessageKeys.threads) };
    });
    await page.reload(); await expect(input).not.toBeEditable();
    await page.getByTestId("chat-draft-review").click(); await expect(page.getByTestId("chat-draft-repair-dialog")).toBeVisible();
    await expect(page.getByTestId("chat-draft-repair-confirm")).toBeDisabled();
    await expect(page.getByTestId("chat-draft-choice-saved")).toContainText("Readable repair smoke draft.");
    await page.getByTestId("chat-draft-repair-dialog").evaluate(async element => {
      const animations = [];
      for (let node = element; node; node = node.parentElement) animations.push(...node.getAnimations());
      await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: join(evidenceDir, "before-repair.png"), fullPage: false });
    const stateBefore = await page.evaluate(saved => ({ original: localStorage.getItem(saved.key), backups: Object.keys(localStorage).filter(key => key.startsWith("kurdlove:chat-draft-backup:v1:")).length }), saved);
    if (stateBefore.original !== saved.raw) throw new Error("Review changed the original draft");
    await page.getByTestId("chat-draft-choice-saved").click(); await page.getByTestId("chat-draft-repair-confirm").click();
    await expect(page.getByTestId("chat-draft-repair-dialog")).toHaveCount(0); await expect(input).toBeEditable(); await expect(input).toHaveValue("Readable repair smoke draft.");
    await expect(page.getByTestId("chat-shared-post-open")).toHaveCount(0);
    const result = await page.evaluate(saved => ({
      record: JSON.parse(localStorage.getItem(saved.key)), threads: localStorage.getItem(localMessageKeys.threads),
      backups: Object.keys(localStorage).filter(key => key.startsWith("kurdlove:chat-draft-backup:v1:")).map(key => JSON.parse(localStorage.getItem(key))).filter(copy => copy.original === saved.raw),
    }), saved);
    if (!result.record.contextConsumed || result.backups.length !== 1 || result.threads !== saved.threads) throw new Error("Repair lost its original copy, reactivated sharing or sent a message");
    await page.reload(); await expect(input).toHaveValue("Readable repair smoke draft."); await expect(page.getByTestId("chat-shared-post-open")).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, "after-repair.png"), fullPage: false });
  });

  await run("chat repair backup failure", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2"); const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    await input.fill("Backup failure smoke text.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Backup failure smoke text."));
    const key = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Backup failure smoke text.");
      localStorage.setItem(key, "{broken smoke draft"); return key;
    });
    await page.reload(); await page.getByTestId("chat-draft-review").click();
    await expect(page.getByTestId("chat-draft-choice-saved")).toHaveCount(0); await expect(page.getByTestId("chat-draft-choice-current")).toHaveCount(0);
    await page.getByTestId("chat-draft-choice-empty").click();
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (key.startsWith("kurdlove:chat-draft-backup:v1:")) throw Error("Isolated backup failure"); return original.call(this, key, value); };
      window.restoreDraftRepairStorage = () => { Storage.prototype.setItem = original; };
    });
    try {
      await page.getByTestId("chat-draft-repair-confirm").click(); await expect(page.getByTestId("chat-draft-repair-confirm")).toBeEnabled();
      await expect(page.getByTestId("chat-draft-repair-dialog")).toBeVisible(); await expect(input).not.toBeEditable();
      if (await page.evaluate(key => localStorage.getItem(key), key) !== "{broken smoke draft") throw new Error("Backup failure replaced the original");
    } finally { await page.evaluate(() => window.restoreDraftRepairStorage?.()); }
    await page.getByTestId("chat-draft-repair-confirm").click(); await expect(page.getByTestId("chat-draft-repair-dialog")).toHaveCount(0);
    await expect(input).toBeEditable(); await expect(input).toHaveValue("");
  });

  await run("chat conflicting draft repair", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2"); const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    await input.fill("Initial conflict smoke text.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Initial conflict smoke text."));
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Initial conflict smoke text.");
      const record = JSON.parse(localStorage.getItem(key)); record.text = "Other window smoke text."; localStorage.setItem(key, JSON.stringify(record));
    });
    await input.fill("My current conflict smoke text."); await page.getByTestId("chat-draft-review").click();
    await expect(page.getByTestId("chat-draft-choice-current")).toContainText("My current conflict smoke text.");
    await expect(page.getByTestId("chat-draft-choice-saved")).toContainText("Other window smoke text.");
    await page.getByTestId("chat-draft-choice-current").click(); await page.getByTestId("chat-draft-repair-confirm").click();
    await expect(page.getByTestId("chat-draft-repair-dialog")).toHaveCount(0); await expect(input).toHaveValue("My current conflict smoke text.");
    const copies = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("kurdlove:chat-draft-backup:v1:")).map(key => JSON.parse(localStorage.getItem(key))).filter(copy => copy.currentText === "My current conflict smoke text."));
    if (copies.length !== 1 || JSON.parse(copies[0].original).text !== "Other window smoke text.") throw new Error("Repair did not keep both competing versions");
  });

  async function seedCopyManagement(context) {
    await goto(page, `/messages/chat?userId=2&sharedPostId=management-smoke-post&shareIntentId=${context}`);
    const input = page.getByTestId("chat-message-input"), text = `Current smoke ${context} draft.`;
    await expect(input).toBeEditable(); await input.fill(text);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
    const saved = await page.evaluate(text => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text);
      const activeRaw = localStorage.getItem(key), scope = JSON.parse(activeRaw).scope;
      const copyKey = "kurdlove:chat-draft-backup:v1:" + JSON.stringify([scope, "management-smoke-copy"]);
      const raw = JSON.stringify({ version: 1, scope, id: "management-smoke-copy", currentText: "Current backup smoke text.", original: JSON.stringify({ version: 1, scope, text: "Stored smoke export text.", generation: 42 }) });
      localStorage.setItem(copyKey, raw);
      return { key, activeRaw, copyKey, raw, threads: localStorage.getItem(localMessageKeys.threads) };
    }, text);
    await page.getByTestId("chat-open-actions").click(); await page.getByTestId("chat-recovery-copies").click();
    await expect(page.getByTestId("chat-recovery-copy-item")).toHaveCount(2);
    return { ...saved, text, input };
  }

  await run("chat recovery copy export and delete", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const saved = await seedCopyManagement("management-smoke-success");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-copy-management", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const selected = page.getByTestId("chat-recovery-copy-item").filter({ hasText: "Stored smoke export text." });
    await selected.getByTestId("chat-copy-export").click(); await expect(page.getByTestId("chat-copy-management-review")).toContainText("Stored smoke export text.");
    await page.getByTestId("chat-copy-management-cancel").click(); await expect(page.getByTestId("chat-recovery-copy-item")).toHaveCount(2);
    await selected.getByTestId("chat-copy-export").click();
    await page.screenshot({ path: join(evidenceDir, "export-review.png"), fullPage: false });
    const downloadPromise = page.waitForEvent("download"); await page.getByTestId("chat-copy-management-confirm").click(); const download = await downloadPromise;
    if (!/^kurdlove-draft-text-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename())) throw new Error("Unexpected draft export filename");
    const payload = JSON.parse(readFileSync(await download.path(), "utf8"));
    if (JSON.stringify(payload) !== JSON.stringify({ version: 1, kind: "chat-draft-text", text: "Stored smoke export text." })) throw new Error("Export included incorrect text or internal storage data");
    await expect(page.getByTestId("chat-copy-management-review")).toHaveCount(0);
    if (await page.evaluate(key => localStorage.getItem(key), saved.copyKey) !== saved.raw) throw new Error("Export changed the source copy");
    await selected.getByTestId("chat-copy-delete").click(); await page.getByTestId("chat-copy-management-cancel").click();
    if (await page.evaluate(key => localStorage.getItem(key), saved.copyKey) !== saved.raw) throw new Error("Cancelled deletion removed a copy");
    await selected.getByTestId("chat-copy-delete").click(); await page.screenshot({ path: join(evidenceDir, "delete-review.png"), fullPage: false });
    await page.getByTestId("chat-copy-management-confirm").click(); await expect(page.getByTestId("chat-recovery-copy-item")).toHaveCount(0);
    const after = await page.evaluate(saved => ({ active: localStorage.getItem(saved.key), copy: localStorage.getItem(saved.copyKey), threads: localStorage.getItem(localMessageKeys.threads) }), { key: saved.key, copyKey: saved.copyKey });
    if (after.copy !== null || after.active !== saved.activeRaw || after.threads !== saved.threads) throw new Error("Copy deletion changed the draft/messages or left the copy behind");
    await page.getByTestId("chat-draft-repair-close").click(); await expect(saved.input).toHaveValue(saved.text);
    await page.reload(); await expect(saved.input).toHaveValue(saved.text);
  });

  await run("chat recovery copy deletion failure", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const saved = await seedCopyManagement("management-smoke-failure");
    await page.getByTestId("chat-recovery-copy-item").first().getByTestId("chat-copy-delete").click();
    await page.evaluate(key => {
      const original = Storage.prototype.removeItem; window.copyRemovalMode = "before";
      Storage.prototype.removeItem = function (name) {
        if (name !== key) return original.call(this, name);
        if (window.copyRemovalMode === "before") throw Error("Isolated copy removal failure");
        original.call(this, name); throw Error("Isolated lost acknowledgement");
      };
      window.restoreCopyRemoval = () => { Storage.prototype.removeItem = original; };
    }, saved.copyKey);
    try {
      await page.getByTestId("chat-copy-management-confirm").click(); await expect(page.getByTestId("chat-recovery-copies-dialog").getByRole("alert")).toBeVisible();
      if (await page.evaluate(key => localStorage.getItem(key), saved.copyKey) !== saved.raw) throw new Error("Failed removal did not preserve the copy");
      await page.evaluate(() => { window.copyRemovalMode = "after"; });
      await page.getByTestId("chat-copy-management-confirm").click(); await expect(page.getByTestId("chat-copy-management-review")).toHaveCount(0);
      await expect(page.getByTestId("chat-recovery-copy-item")).toHaveCount(0);
    } finally { await page.evaluate(() => window.restoreCopyRemoval?.()); }
    if (await page.evaluate(key => localStorage.getItem(key), saved.key) !== saved.activeRaw) throw new Error("Copy deletion failure changed the active draft");
  });

  await run("chat recovery copy changed management target", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const saved = await seedCopyManagement("management-smoke-changed"); let downloads = 0;
    const onDownload = () => { downloads++; }; page.on("download", onDownload);
    try {
      for (const action of ["export", "delete"]) {
        await page.getByTestId("chat-recovery-copy-item").first().getByTestId(`chat-copy-${action}`).click();
        await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw + " "), { key: saved.copyKey, raw: saved.raw });
        await page.getByTestId("chat-copy-management-confirm").click(); await expect(page.getByTestId("chat-recovery-copies-dialog").getByRole("alert")).toBeVisible();
        if (downloads || await page.evaluate(key => localStorage.getItem(key), saved.copyKey) !== saved.raw + " ") throw new Error("Changed selection was exported or deleted");
        await page.getByTestId("chat-copy-management-cancel").click(); await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: saved.copyKey, raw: saved.raw });
      }
    } finally { page.off("download", onDownload); }
  });

  await run("chat recovery copies restore", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-copies", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/messages/chat?userId=2&sharedPostId=copies-smoke-post&shareIntentId=copies-smoke-restore");
    const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable(); await input.fill("Newer smoke draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Newer smoke draft."));
    const saved = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Newer smoke draft.");
      const scope = JSON.parse(localStorage.getItem(key)).scope;
      const copyKey = "kurdlove:chat-draft-backup:v1:" + JSON.stringify([scope, "smoke-copy"]);
      const raw = JSON.stringify({ version: 1, scope, id: "smoke-copy", currentText: "Previous smoke text.", original: JSON.stringify({ version: 1, scope, text: "Older smoke text.", generation: 42 }) });
      localStorage.setItem(copyKey, raw);
      return { key, copyKey, raw, threads: localStorage.getItem(localMessageKeys.threads) };
    });
    await expect(page.getByTestId("chat-recovery-copies")).toHaveCount(0);
    await page.getByTestId("chat-open-actions").click(); await page.getByTestId("chat-recovery-copies").click();
    await expect(page.getByTestId("chat-recovery-copy-open")).toHaveCount(2);
    await page.getByTestId("chat-recovery-copies-dialog").evaluate(async element => {
      const animations = []; for (let node = element; node; node = node.parentElement) animations.push(...node.getAnimations());
      await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: join(evidenceDir, "copies.png"), fullPage: false });
    await page.getByTestId("chat-recovery-copy-open").filter({ hasText: "Older smoke text." }).click();
    await expect(page.getByTestId("chat-draft-repair-confirm")).toBeDisabled();
    await expect(page.getByTestId("chat-draft-repair-dialog")).toContainText("Newer smoke draft.");
    await page.screenshot({ path: join(evidenceDir, "review.png"), fullPage: false });
    await page.getByTestId("chat-draft-choice-saved").click(); await page.getByTestId("chat-draft-repair-confirm").click();
    await expect(page.getByTestId("chat-draft-repair-dialog")).toHaveCount(0); await expect(input).toHaveValue("Older smoke text.");
    const after = await page.evaluate(saved => ({ original: localStorage.getItem(saved.copyKey), threads: localStorage.getItem(localMessageKeys.threads),
      currentCopies: Object.keys(localStorage).filter(key => key.startsWith("kurdlove:chat-draft-backup:v1:")).map(key => JSON.parse(localStorage.getItem(key))).filter(copy => copy.currentText === "Newer smoke draft.").length }), saved);
    if (after.original !== saved.raw || after.threads !== saved.threads || after.currentCopies !== 1) throw new Error("Restoring lost a source/current draft or sent a message");
    await page.reload(); await expect(input).toHaveValue("Older smoke text.");
    await page.getByTestId("chat-open-actions").click(); await page.getByTestId("chat-recovery-copies").click();
    await page.getByTestId("chat-recovery-copy-open").filter({ hasText: "Newer smoke draft." }).click();
    await page.getByTestId("chat-draft-choice-saved").click(); await page.getByTestId("chat-draft-repair-confirm").click();
    await expect(input).toHaveValue("Newer smoke draft.");
  });

  await run("chat recovery copies long text", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2&sharedPostId=copies-smoke-post&shareIntentId=copies-smoke-long");
    const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    const newerText = "Current smoke draft. ".repeat(180), olderText = "Older smoke recovery. ".repeat(180);
    await input.fill(newerText);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), newerText);
    await page.evaluate(({ newerText, olderText }) => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === newerText);
      const scope = JSON.parse(localStorage.getItem(key)).scope;
      localStorage.setItem("kurdlove:chat-draft-backup:v1:" + JSON.stringify([scope, "smoke-long"]), JSON.stringify({ version: 1, scope, id: "smoke-long", currentText: olderText, original: null }));
    }, { newerText, olderText });
    await page.getByTestId("chat-open-actions").click(); await page.getByTestId("chat-recovery-copies").click();
    await page.getByTestId("chat-recovery-copy-open").click();
    const dialog = await page.getByTestId("chat-draft-repair-dialog").boundingBox();
    const confirm = await page.getByTestId("chat-draft-repair-confirm").boundingBox();
    if (!dialog || !confirm || dialog.y < 0 || dialog.y + dialog.height > viewportHeight || confirm.y + confirm.height > viewportHeight || confirm.height < 44) throw new Error("Long recovery preview lost mobile-safe confirmation bounds");
    await page.getByTestId("chat-draft-choice-saved").click(); await page.getByTestId("chat-draft-repair-confirm").click();
    await expect(input).toHaveValue(olderText);
  });

  await run("chat recovery copies changed source", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2&sharedPostId=copies-smoke-post&shareIntentId=copies-smoke-changed"); const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    await input.fill("Keep this smoke draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep this smoke draft."));
    await page.getByTestId("chat-open-actions").click(); await page.getByTestId("chat-recovery-copies").click();
    await expect(page.getByTestId("chat-recovery-copy-open")).toHaveCount(0); await page.getByTestId("chat-draft-repair-close").click();
    const saved = await page.evaluate(() => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep this smoke draft.");
      const raw = localStorage.getItem(key), scope = JSON.parse(raw).scope;
      const copyKey = "kurdlove:chat-draft-backup:v1:" + JSON.stringify([scope, "smoke-copy"]);
      localStorage.setItem(copyKey, JSON.stringify({ version: 1, scope, id: "smoke-copy", currentText: "Previous smoke text.", original: null }));
      return { key, raw, copyKey };
    });
    await page.getByTestId("chat-recovery-copies").click(); await page.getByTestId("chat-recovery-copy-open").click(); await page.getByTestId("chat-draft-choice-saved").click();
    await page.evaluate(key => localStorage.setItem(key, "{changed smoke copy"), saved.copyKey);
    await page.getByTestId("chat-draft-repair-confirm").click(); await expect(page.getByTestId("chat-draft-repair-confirm")).toBeEnabled();
    await expect(page.getByTestId("chat-draft-repair-dialog")).toBeVisible();
    if (await page.evaluate(key => localStorage.getItem(key), saved.key) !== saved.raw) throw new Error("Changed recovery copy overwrote newer text");
    await page.getByTestId("chat-draft-repair-close").click(); await expect(input).toHaveValue("Keep this smoke draft.");
    await page.getByTestId("chat-recovery-copies").click(); await expect(page.getByTestId("chat-recovery-copy-open")).toHaveCount(0);
    await expect(page.getByTestId("chat-recovery-copies-dialog").getByRole("alert")).toBeVisible();
  });

  await run("chat legacy saved message recovery", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "local-send-legacy-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    for (const stored of [false, true]) {
      await goto(page, "/messages/chat?userId=2");
      const input = page.getByTestId("chat-message-input");
      const text = stored ? "This earlier message is already in our conversation." : "I saved this message before the app restarted.";
      await expect(input).toBeEditable(); await input.fill(text);
      await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
      const saved = await page.evaluate(({ text, stored }) => {
        const draftKey = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text);
        const draftRaw = localStorage.getItem(draftKey);
        const [, owner, recipient] = JSON.parse(JSON.parse(draftRaw).scope);
        const key = "kurdlove:local-send-attempts:v2:" + JSON.stringify([localMessageKeys.project, owner, recipient]);
        const message = { id: crypto.randomUUID(), senderId: "me", text, type: "text", read: false, timestamp: "12:00" };
        localStorage.setItem(key, JSON.stringify({ version: 1, owner, recipient, messages: [message] }));
        if (stored) {
          const threads = JSON.parse(localStorage.getItem(localMessageKeys.threads) || "[]");
          let thread = threads.find(item => item.userId === owner && item.recipientId === recipient);
          if (!thread) { thread = { userId: owner, recipientId: recipient, messages: [], updatedAt: new Date().toISOString() }; threads.push(thread); }
          thread.messages.push({ ...message, read: true });
          localStorage.setItem(localMessageKeys.threads, JSON.stringify(threads));
        }
        return { key, id: message.id, draftKey, draftRaw };
      }, { text, stored });
      await page.reload(); await expect(input).toHaveValue(text);
      const panel = page.getByTestId("chat-local-recovery");
      await expect(panel).toBeVisible(); await expect(panel).toContainText(text);
      const retry = page.getByTestId("chat-local-recovery-send"); await expect(retry).toBeEnabled();
      await page.screenshot({ path: join(evidenceDir, `before-${stored ? "stored" : "pending"}.png`), fullPage: false });
      await retry.click(); await expect(panel).toHaveCount(0); await expect(input).toHaveValue(text);
      const result = await page.evaluate(saved => ({
        rows: JSON.parse(localStorage.getItem(localMessageKeys.threads)).flatMap(thread => thread.messages).filter(item => item.id === saved.id),
        pending: JSON.parse(localStorage.getItem(saved.key)).messages,
        draft: localStorage.getItem(saved.draftKey),
      }), saved);
      if (result.rows.length !== 1 || result.pending.length || result.draft !== saved.draftRaw || (stored && !result.rows[0].read)) throw new Error("Legacy recovery duplicated a message, changed its read state or modified the draft");
      await page.screenshot({ path: join(evidenceDir, `after-${stored ? "stored" : "pending"}.png`), fullPage: false });
      await input.fill("");
    }
  });

  await run("chat legacy unreadable recovery", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    await goto(page, "/messages/chat?userId=2");
    const input = page.getByTestId("chat-message-input"); await expect(input).toBeEditable();
    await input.fill("Keep my current draft.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep my current draft."));
    const saved = await page.evaluate(() => {
      const draftKey = Object.keys(localStorage).find(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Keep my current draft.");
      const [, owner, recipient] = JSON.parse(JSON.parse(localStorage.getItem(draftKey)).scope);
      const key = "kurdlove:local-send-attempts:v2:" + JSON.stringify([localMessageKeys.project, owner, recipient]);
      const before = localStorage.getItem(key); localStorage.setItem(key, "{unreadable saved message"); return { key, before };
    });
    try {
      await page.reload(); await expect(page.getByTestId("chat-local-recovery")).toBeVisible();
      await expect(page.getByTestId("chat-local-recovery-send")).toHaveCount(0);
      await page.getByTestId("chat-local-recovery-reload").click(); await expect(input).toHaveValue("Keep my current draft.");
      if (await page.evaluate(key => localStorage.getItem(key), saved.key) !== "{unreadable saved message") throw new Error("Unreadable journal was modified");
    } finally {
      await page.evaluate(({ key, before }) => before === null ? localStorage.removeItem(key) : localStorage.setItem(key, before), saved);
      await page.reload(); await expect(page.getByTestId("chat-local-recovery")).toHaveCount(0);
      await input.fill("");
    }
  });

  await run("chat identical new text survives failed cleanup", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "local-send-draft-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/messages/chat?userId=2");
    const input = page.getByTestId("chat-message-input");
    const text = "A fresh message with the same words.";
    await expect(input).toBeEditable(); await input.fill(text);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text), text);
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("kurdlove:local-send-attempts:v2:") && JSON.parse(value).messages.length === 0) throw new Error("Isolated receipt cleanup failure");
        original.call(this, key, value);
      };
    });
    await page.getByTestId("chat-send-message").click(); await expect(input).toHaveValue("");
    const saved = await page.evaluate(text => {
      const key = Object.keys(localStorage).find(key => key.startsWith("kurdlove:local-send-attempts:v2:") && JSON.parse(localStorage.getItem(key)).messages.some(item => item.text === text));
      const record = JSON.parse(localStorage.getItem(key));
      return { key, id: record.messages.find(item => item.text === text).id, receipt: record.receipts[0] };
    }, text);
    if (!saved.receipt.confirmed || !saved.receipt.draft) throw new Error("Missing durable local draft receipt");
    await input.fill(text);
    await page.waitForFunction(({ text, generation }) => Object.keys(localStorage).some(key => {
      if (!key.startsWith("kurdlove:chat-draft:v1:")) return false;
      const record = JSON.parse(localStorage.getItem(key)); return record.text === text && record.generation !== generation;
    }), { text, generation: saved.receipt.draft.generation });
    await page.screenshot({ path: join(evidenceDir, "new-text-before-recovery.png"), fullPage: false });
    await page.reload(); await expect(input).toBeEditable(); await expect(input).toHaveValue(text);
    await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).messages.length === 0, saved.key);
    await page.screenshot({ path: join(evidenceDir, "new-text-after-recovery.png"), fullPage: false });
    await page.getByTestId("chat-send-message").click(); await expect(input).toHaveValue("");
    const messages = await page.evaluate(text => JSON.parse(localStorage.getItem(localMessageKeys.threads)).flatMap(thread => thread.messages).filter(item => item.text === text), text);
    if (messages.length !== 2 || new Set(messages.map(item => item.id)).size !== 2 || !messages.some(item => item.id === saved.id)) throw new Error("New identical text reused the old send identity");
    await page.screenshot({ path: join(evidenceDir, "two-intentional-messages.png"), fullPage: false });
  });

  await run("chat shared context stays consumed after reload", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-share-context", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const params = new URLSearchParams({ userId: "2", sharedPostId: "context-example-post", sharedPostName: "A community moment", draftMessage: "I wanted to share this moment.", shareIntentId: "browser-first" });
    await goto(page, `/messages/chat?${params}`);
    const input = page.getByTestId("chat-message-input");
    const shared = page.getByTestId("chat-shared-post-open");
    await expect(input).toBeEditable(); await expect(shared).toBeVisible();
    await input.fill("Sharing a community moment.");
    await page.screenshot({ path: join(evidenceDir, "before-send.png"), fullPage: false });
    await page.getByTestId("chat-send-message").click();
    await expect(input).toHaveValue(""); await expect(shared).toHaveCount(0);
    if (!page.url().includes("shareIntentId=browser-first")) throw new Error("Sending changed the persisted draft address");
    const followup = "Here is my next message without another attachment.";
    await input.fill(followup);
    await page.waitForFunction(text => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === text && JSON.parse(localStorage.getItem(key)).contextConsumed === true), followup);
    await page.reload(); await expect(input).toHaveValue(followup); await expect(shared).toHaveCount(0);
    await page.screenshot({ path: join(evidenceDir, "after-reload.png"), fullPage: false });
    await page.getByTestId("chat-send-message").click(); await expect(input).toHaveValue("");
    const messages = await page.evaluate(() => JSON.parse(localStorage.getItem(localMessageKeys.threads)).flatMap(thread => thread.messages));
    const first = messages.find(item => item.text === "Sharing a community moment.");
    const second = messages.find(item => item.text === "Here is my next message without another attachment.");
    if (first?.sharedPostId !== "context-example-post" || !second || second.sharedPostId) throw new Error("A consumed share was lost or attached again");
    params.set("shareIntentId", "browser-second");
    await goto(page, `/messages/chat?${params}`);
    await expect(input).toHaveValue("I wanted to share this moment."); await expect(shared).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, "new-intent.png"), fullPage: false });
  });

  await run("chat draft deletion recovery", async () => {
    if (interactionSmokeAccessMode !== "local") throw new Error("Requires isolated local fixtures");
    const evidenceDir = join(__dirname, "..", ".tmp", "chat-draft-deletion", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    await goto(page, "/messages/chat?userId=2");
    const input = page.getByTestId("chat-message-input");
    await expect(input).toBeEditable();
    await input.fill("Local draft stays private and available.");
    await page.waitForFunction(() => Object.keys(localStorage).some(key => key.startsWith("kurdlove:chat-draft:v1:") && JSON.parse(localStorage.getItem(key)).text === "Local draft stays private and available."));
    const fixture = await page.evaluate(() => {
      const root = "kurdlove:chat-draft:v1:";
      const currentKey = Object.keys(localStorage).find(key => key.startsWith(root) && JSON.parse(localStorage.getItem(key)).text === "Local draft stays private and available.");
      const address = JSON.parse(JSON.parse(localStorage.getItem(currentKey)).scope);
      if (address.length !== 5 || typeof address[4] !== "string" || !address[4]) throw new Error("Expected a project-bound current draft fixture");
      const project = address[4];
      const scope = JSON.stringify(["live", "deleted-browser-fixture", "peer", "plain", project]);
      const otherScope = JSON.stringify(["live", "other-browser-fixture", "peer", "plain", project]);
      const marker = "kurdlove:chat-draft-deletion:v1:" + JSON.stringify(["live", "deleted-browser-fixture", project]);
      const key = root + scope, other = root + otherScope;
      localStorage.setItem(key, "{broken owned draft");
      localStorage.setItem(other, JSON.stringify({ version: 1, scope: otherScope, text: "Other owner draft" }));
      localStorage.setItem(marker, JSON.stringify({ version: 1, accountDeleted: true }));
      return { key, other, marker };
    });
    try {
      await page.reload();
      await page.waitForFunction(key => localStorage.getItem(key) === null, fixture.key);
      await expect(input).toBeEditable();
      await expect(input).toHaveValue("Local draft stays private and available.");
      const remaining = await page.evaluate(({ other, marker }) => ({ other: JSON.parse(localStorage.getItem(other)).text, deleted: JSON.parse(localStorage.getItem(marker)).accountDeleted }), fixture);
      if (remaining.other !== "Other owner draft" || remaining.deleted !== true) throw new Error("Cleanup exceeded its owned draft scope");
      await page.screenshot({ path: join(evidenceDir, "unrelated-draft-preserved.png"), fullPage: false });
      await input.fill("");
    } finally {
      await page.evaluate(({ key, other, marker }) => { localStorage.removeItem(key); localStorage.removeItem(other); localStorage.removeItem(marker); }, fixture);
    }
  });

  await run("chat tools and actions menu", async () => {
    await goto(page, "/messages/chat?userId=2");
    await openChatComposerTools(page);
    if (!(await page.getByTestId("chat-insert-smile").isVisible({ timeout: 2_000 }).catch(() => false))) {
      await assertText(page, /Message|Chat|request|unavailable|blocked/i);
      return;
    }
    await page.getByTestId("chat-insert-smile").click({ timeout: 10_000 });
    await expect(page.getByTestId("chat-message-input")).toHaveValue(/:\)/, { timeout: 10_000 });
    await page.getByTestId("chat-open-actions").click({ timeout: 10_000 });
    await expect(page.getByTestId("chat-actions-menu")).toBeVisible({ timeout: 10_000 });
    await clickAndAssertUrl(page, "chat-action-view-profile", /\/user-profile\?userId=2|\/user-profile\?source=.*userId=2/, /Naz|Profile|About/i);
  });

  await run("chat report conversation routes to moderation form", async () => {
    await goto(page, "/messages/chat?userId=2");
    if (!(await page.getByTestId("chat-open-actions").isVisible({ timeout: 2_000 }).catch(() => false))) {
      await assertText(page, /Message|Chat|request|unavailable|blocked/i);
      return;
    }
    await page.getByTestId("chat-open-actions").click({ timeout: 10_000 });
    await expect(page.getByTestId("chat-actions-menu")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("chat-action-report").click({ timeout: 10_000 });
    await expectUrl(page, /\/report\?/, "chat report");
    await expect(page.getByTestId("report-reason-harassment")).toBeVisible({ timeout: 10_000 });
    const reportParams = new URL(page.url()).searchParams;
    const reportTarget = { type: reportParams.get("targetType"), id: reportParams.get("targetId") };
    if (interactionSmokeAccessMode === "local") {
      // Supabase-configured local fixtures have no server conversation to report.
      expect([{ type: "profile", id: "2" }, { type: "conversation", id: "u2" }]).toContainEqual(reportTarget);
    } else {
      expect(reportTarget.type).toBe("conversation");
      expect(reportTarget.id).toBeTruthy();
    }
    await assertText(page, reportTarget.type === "profile" ? /Report profile/i : /Report conversation/i);
    await page.getByTestId("report-reason-harassment").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("chat message report routes to moderation form", async () => {
    await goto(page, "/messages/chat?userId=2");
    const didReportMessage = await clickIfEnabledByTestIdPrefix(page, "chat-message-report-");
    if (!didReportMessage) {
      await assertText(page, /Message|Chat|request|unavailable|blocked/i);
      return;
    }
    await expectUrl(page, /\/report\?/, "chat message report");
    await assertText(page, /Report message|Reports are sent/i);
    await page.getByTestId("report-reason-harassment").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("missing report target stays disabled with guidance", async () => {
    await goto(page, "/report");
    await assertText(page, /Open this screen from the content|Open content before submitting/i);
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("mobile operator routes stay web-only", async () => {
    for (const route of ["/admin-dashboard", "/admin/services", "/admin/events", "/admin/users", "/admin/moderation"]) {
      await goto(page, route);
      await assertOperatorRouteBoundary(page);
    }
  });

  await run("create post submit disabled when empty", async () => {
    await goto(page, "/create-post");
    await expect(page.getByTestId("create-post-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("create event submit disabled when empty", async () => {
    await goto(page, "/create-event");
    await expect(page.getByTestId("create-event-capacity")).toHaveValue("50", { timeout: 10_000 });
    await expect(page.getByTestId("create-event-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("non owner local event and question cannot be deleted", async () => {
    await goto(page, "/");
    const otherOwnerEventDate = getFutureSmokeDate(45).toISOString().slice(0, 10);
    await page.evaluate((date) => {
      const otherEvent = {
        id: "local-event-smoke-other-owner",
        title: "Other Organizer Smoke Event",
        description: "A local event owned by another user for owner permission validation.",
        cover: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?auto=format&fit=crop&w=900&q=80",
        date,
        time: "19:00",
        location: "Oslo community venue",
        city: "Oslo",
        attendees: 12,
        maxAttendees: 80,
        organizerId: "u999",
        organizer: "Other Organizer",
        organizerAvatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=200&q=80",
        category: "Community",
        isRsvp: false,
        price: "Free",
        status: "published",
      };
      const otherQuestion = {
        id: "local-question-smoke-other-owner",
        authorId: "1",
        title: "Other User Smoke Question",
        body: "A local question owned by another user for owner permission validation.",
        category: "Community",
        city: "Oslo",
        country: "Norway",
        language: "English",
        answersCount: 0,
        createdAt: new Date().toISOString(),
        isAnonymous: false,
        status: "published",
      };
      const events = JSON.parse(window.localStorage.getItem("kurdlove_local_events") || "[]")
        .filter((event) => event.id !== otherEvent.id);
      const questions = JSON.parse(window.localStorage.getItem("kurdlove_local_questions") || "[]")
        .filter((question) => question.id !== otherQuestion.id);
      window.localStorage.setItem("kurdlove_local_events", JSON.stringify([otherEvent, ...events]));
      window.localStorage.setItem("kurdlove_local_questions", JSON.stringify([otherQuestion, ...questions]));
    }, otherOwnerEventDate);

    await goto(page, "/event-detail?eventId=local-event-smoke-other-owner");
    await assertText(page, /Other Organizer Smoke Event/i);
    await expect(page.getByTestId("event-delete")).toHaveCount(0);

    await goto(page, "/question-detail?questionId=local-question-smoke-other-owner");
    if (await page.getByText(/Question not found|may have been removed/i).count()) {
      await expect(page.getByTestId("question-delete")).toHaveCount(0);
      return;
    }
    await assertText(page, /Other User Smoke Question/i);
    await expect(page.getByTestId("question-delete")).toHaveCount(0);
    await expect(page.getByTestId("question-report")).toBeVisible({ timeout: 10_000 });
  });

  await run("create event accepts valid future date and submits", async () => {
    await goto(page, "/create-event");
    const evidenceDir = join(__dirname, "..", ".tmp", "event-service-upload-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 14);
    const dateValue = futureDate.toISOString().slice(0, 10);
    await page.getByTestId("create-event-title").fill("Smoke Test Community Dinner", { timeout: 10_000 });
    await page.getByTestId("create-event-description").fill("A temporary smoke test event for route and form validation.", { timeout: 10_000 });
    await page.getByTestId("create-event-city").fill("Oslo, Norway", { timeout: 10_000 });
    await page.getByTestId("create-event-date").fill(dateValue, { timeout: 10_000 });
    await page.getByTestId("create-event-time").fill("19:00", { timeout: 10_000 });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("create-event-pick-cover").click();
    await (await chooser).setFiles(join(__dirname, "..", "assets", "images", "welcome-event-card.png"));
    await expect.poll(() => page.locator("img").evaluateAll(images => images.some(img => /^(?:data:image\/|blob:)/.test(img.src) && img.naturalWidth > 0))).toBe(true);
    await assertLocalizedPage(page);
    await page.screenshot({ path: join(evidenceDir, "event-cover-draft.png"), fullPage: false });
    await expect(page.getByTestId("create-event-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-event-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/event-detail\?eventId=local-event-/, "create event submit");
    const eventId = new URL(page.url()).searchParams.get("eventId");
    const savedEvent = await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_events") ?? "[]").find(row => row.id === id), eventId);
    expect(savedEvent.cover).toMatch(/^(?:data:image\/|blob:)/);
    await expect.poll(() => page.locator("img").evaluateAll((images, src) => images.some(img => img.src === src && img.naturalWidth > 0), savedEvent.cover)).toBe(true);
    await assertLocalizedPage(page);
    if (interactionSmokeLanguage === "ckb") await expect(page.getByText("49 شوێن ماوە", { exact: true })).toBeVisible();
    await page.screenshot({ path: join(evidenceDir, "event-published.png"), fullPage: false });
    await assertText(page, /Smoke Test Community Dinner|About this event|RSVP/i);
    await expect(page.getByTestId("event-delete")).toBeEnabled({ timeout: 10_000 });
    await goto(page, "/my-events");
    await assertText(page, /Smoke Test Community Dinner|My events/i);
    await clickFirstEnabledByTestIdPrefix(page, "my-event-open-local-event-");
    await expectUrl(page, /\/event-detail\?eventId=local-event-/, "open local event from my events");
    await page.getByTestId("event-delete").click({ timeout: 10_000 });
    await expect(page.getByTestId("app-alert-dialog")).toBeVisible();
    await page.getByTestId("app-alert-confirm").click();
    await expect(page.getByTestId("app-alert-dialog")).toBeHidden();
    await expectUrl(page, /\/my-events(?:\?|$)/, "delete local event returns my events");
    await expect.poll(() => page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_events") ?? "[]").some(row => row.id === id && !row.deletedAt), eventId)).toBe(false);
    await assertText(page, /My events|No events yet|Manage events/i);
  });

  await run("create question submit disabled when empty", async () => {
    await goto(page, "/create-question");
    await expect(page.getByTestId("create-question-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("create service profile fills required fields and submits", async () => {
    const evidenceDir = join(__dirname, "..", ".tmp", "event-service-upload-recovery", `${interactionSmokeLanguage || "en"}-${viewportWidth}x${viewportHeight}`);
    mkdirSync(evidenceDir, { recursive: true });
    async function continueCreateServiceStep() {
      const continueButton = page.getByTestId("create-service-next-step");
      await expect(continueButton).toBeEnabled({ timeout: 10_000 });
      await continueButton.click({ timeout: 10_000 });
      await page.waitForTimeout(900);
    }

    await goto(page, "/create-service-profile");
    await page.getByTestId("create-service-business-name").fill("Smoke Test Wellness Studio", { timeout: 10_000 });
    await page.getByTestId("create-service-location").fill("Oslo, Norway", { timeout: 10_000 });
    await page.getByTestId("create-service-price").fill("From 650 NOK", { timeout: 10_000 });
    await page.getByTestId("create-service-bio").fill("A temporary smoke test provider profile for service marketplace validation.", { timeout: 10_000 });
    await continueCreateServiceStep();

    await page.getByTestId("create-service-offered-name-0").fill("Deep facial cleanse", { timeout: 10_000 });
    await page.getByTestId("create-service-offered-price-0").fill("650 NOK", { timeout: 10_000 });
    await page.getByTestId("create-service-offered-duration-0").fill("60 min", { timeout: 10_000 });
    await continueCreateServiceStep();

    await page.getByTestId("create-service-category-massage").click({ timeout: 10_000 });
    await expect(page.getByTestId("create-service-subcategory-sports-massage")).toBeVisible({ timeout: 10_000 });
    await continueCreateServiceStep();

    await page.getByTestId("create-service-period-month").click({ timeout: 10_000 });
    await continueCreateServiceStep();
    await assertText(page, /Device upload only|Choose logo|Choose cover|Choose gallery/i);
    for (const [button, files] of [
      ["create-service-pick-profile-image", ["welcome-match-card.png"]],
      ["create-service-pick-cover-image", ["welcome-event-card.png"]],
      ["create-service-pick-gallery-images", ["welcome-community-card.png", "welcome-services-function.png"]],
    ]) {
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId(button).click();
      await (await chooser).setFiles(files.map(name => join(__dirname, "..", "assets", "images", name)));
      await expect(page.getByTestId(button)).toBeEnabled();
    }
    await expect.poll(() => page.locator("img").evaluateAll(images => images.filter(img => /^(?:data:image\/|blob:)/.test(img.src) && img.naturalWidth > 0).length)).toBe(4);
    await assertLocalizedPage(page);
    await page.screenshot({ path: join(evidenceDir, "service-image-slots.png"), fullPage: false });
    await continueCreateServiceStep();
    await assertLocalizedPage(page);
    await page.screenshot({ path: join(evidenceDir, "service-preview.png"), fullPage: false });

    await expect(page.getByTestId("create-service-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-service-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/service-profile\?providerId=local-service-/, "create service submit");
    const providerId = new URL(page.url()).searchParams.get("providerId");
    const savedProvider = await page.evaluate(id => JSON.parse(localStorage.getItem("kurdlove_local_service_providers") ?? "[]").find(row => row.id === id), providerId);
    expect(savedProvider.gallery).toHaveLength(2);
    for (const src of [savedProvider.profileImage, savedProvider.coverImage, ...savedProvider.gallery]) {
      expect(src).toMatch(/^(?:data:image\/|blob:)/);
      await expect.poll(() => page.locator("img").evaluateAll((images, source) => images.some(img => img.src === source && img.naturalWidth > 0), src)).toBe(true);
    }
    await assertLocalizedPage(page);
    await page.screenshot({ path: join(evidenceDir, "service-published.png"), fullPage: false });
    await page.locator("img").evaluateAll((images, src) => images.find(img => img.src === src)?.scrollIntoView({ block: "center" }), savedProvider.gallery[0]);
    await page.screenshot({ path: join(evidenceDir, "service-gallery.png"), fullPage: false });
    await assertText(page, /Smoke Test Wellness Studio|Services offered|Reviews/i);
    await expect(page.getByTestId("service-profile-message")).toBeDisabled({ timeout: 10_000 });
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeDisabled({ timeout: 10_000 });
    await goto(page, "/my-services");
    await assertText(page, /Smoke Test Wellness Studio|My services/i);
    await clickFirstEnabledByTestIdPrefix(page, "my-service-open-local-service-");
    await expectUrl(page, /\/service-profile\?providerId=local-service-/, "open local service from my services");
    await assertText(page, /Your Listing|Smoke Test Wellness Studio/i);
    await goto(page, "/my-services");
    await clickFirstEnabledByTestIdPrefix(page, "my-service-remove-local-service-");
    await closeAppAlertIfVisible(page);
    await assertText(page, /Service removed|No service profiles yet|My services/i);
  });
  }

  await browser.close();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (apiServer) {
    await new Promise((resolve) => apiServer.close(resolve));
  }

  const failures = checks.filter((check) => check.status === "failed");
  if (interactionSmokeNames.length > 0 && interactionSmokeShardTotal === 1) {
    const executed = new Set(checks.filter(check => check.status !== "skipped").map(check => check.name.toLowerCase()));
    const missing = interactionSmokeNames.filter(name => !executed.has(name));
    if (missing.length) failures.push({ name: "test selection", status: "failed", error: `Selected tests did not run: ${missing.join("; ")}. Use exact names separated with || and the required access mode.` });
  }
  if (consoleErrors.length > 0) {
    failures.push({ name: "console errors", status: "failed", error: consoleErrors.slice(0, 5).join("\n") });
  }

  const result = interactionSmokeCompact
    ? {
        status: failures.length ? "failed" : "ok",
        baseUrl,
        totals: {
          passed: checks.filter((check) => check.status === "ok").length,
          failed: failures.length,
          skipped: checks.filter((check) => check.status === "skipped").length,
        },
        failures,
      }
    : { status: failures.length ? "failed" : "ok", baseUrl, checks, failures };
  console.log(JSON.stringify(result, null, 2));
  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
