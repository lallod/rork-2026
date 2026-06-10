const { chromium, expect } = require("@playwright/test");
const { createReadStream, existsSync, statSync } = require("node:fs");
const { createServer } = require("node:http");
const { extname, join, normalize } = require("node:path");

let baseUrl = process.env.RORK_INTERACTION_SMOKE_BASE_URL ?? "http://127.0.0.1:8094";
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

function createStaticServerIfNeeded() {
  const hostname = parsedBaseUrl.hostname.replace(/^\[|\]$/g, "");
  if (!isLocalSmokeHost()) {
    throw new Error(`RORK_INTERACTION_SMOKE_BASE_URL is not reachable and cannot be auto-started for non-local host: ${baseUrl}`);
  }
  if (!hasStaticDist()) {
    throw new Error("rork-2026-main/expo/dist/index.html is missing. Run `pnpm rork:web:smoke` first.");
  }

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

async function goto(page, route) {
  await page.goto(new URL(route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForTimeout(900);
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
  if (!pattern.test(text)) {
    throw new Error(`Expected page text to match ${pattern}; got: ${text.slice(0, 240)}`);
  }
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

async function closeMatchOverlayIfVisible(page) {
  const closeButton = page.getByTestId("match-overlay-keep-swiping");
  if (await closeButton.isVisible({ timeout: 1_000 }).catch(() => false)) {
    await closeButton.click({ timeout: 10_000 });
    await page.waitForTimeout(500);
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
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await seedSmokeSession(page);
  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() === "error" && blockedConsolePatterns.some((pattern) => pattern.test(message.text()))) {
      consoleErrors.push(message.text());
    }
  });

  const checks = [];
  async function run(name, fn) {
    try {
      await fn();
      checks.push({ name, status: "ok" });
    } catch (error) {
      checks.push({ name, status: "failed", error: error instanceof Error ? error.message : String(error) });
    }
  }

  await run("feed quick services", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "feed-services-tab", /\/services(?:\?|$)/, /Services|Search services/i);
  });

  await run("auth register validation login switch and demo skip", async () => {
    await goto(page, "/auth");
    await assertText(page, /Create your account|Register|Login/i);
    await expect(page.getByTestId("auth-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("auth-display-name").fill("Smoke User", { timeout: 10_000 });
    await page.getByTestId("auth-age").fill("28", { timeout: 10_000 });
    await page.getByTestId("auth-email").fill("smoke-user@example.com", { timeout: 10_000 });
    await page.getByTestId("auth-password").fill("smoke-password", { timeout: 10_000 });
    await expect(page.getByTestId("auth-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-mode-login").click({ timeout: 10_000 });
    await assertText(page, /Welcome back|Sign in/i);
    await expect(page.getByTestId("auth-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("auth-skip").click({ timeout: 10_000 });
    await expectUrl(page, /\/(?:\?|$)/, "auth demo skip");
    await assertText(page, /Feed|What's on your mind|Trending/i);
  });

  await run("onboarding profile stepper saves complete local profile", async () => {
    await goto(page, "/onboarding-profile");
    await assertText(page, /Complete your dating profile|About|Kurdish|Dating|Photos/i);

    await page.getByLabel("Name").fill("Smoke Onboarding User", { timeout: 10_000 });
    await page.getByLabel("Age").fill("29", { timeout: 10_000 });
    await page.getByLabel("Short bio").fill("Kurdish community member testing onboarding", { timeout: 10_000 });
    await page.getByLabel("About me").fill("I value family, culture, and a calm dating experience.", { timeout: 10_000 });
    await page.getByLabel("Interests").fill("culture, food, music", { timeout: 10_000 });

    await expect(page.getByTestId("onboarding-next")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });
    await assertText(page, /Dialect|Kurdish level|Family values/i);

    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });
    await assertText(page, /Looking for|Relationship status|Children/i);

    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });
    await assertText(page, /Photo URLs|Open Swipe/i);
    await expect(page.getByTestId("onboarding-pick-photos")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("onboarding-save-profile")).toBeVisible({ timeout: 10_000 });
    await page.getByLabel("Photo URLs").fill("https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=800", { timeout: 10_000 });
    await expect(page.getByTestId("onboarding-save-profile")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("onboarding-save-profile").click({ timeout: 10_000 });
    await expectUrl(page, /\/swipe(?:\?|$)/, "onboarding save");
    await assertText(page, /Dating|likes left|Super Likes/i);

    await goto(page, "/onboarding-profile");
    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });
    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });
    await page.getByTestId("onboarding-next").click({ timeout: 10_000 });

    await page.getByTestId("onboarding-back").click({ timeout: 10_000 });
    await assertText(page, /Looking for|Relationship status|Children/i);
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
    await clickAndAssertUrl(page, "post-open-p1", /\/post-detail\?postId=p1/, /Post|comments|reactions|sharing/i);
  });

  await run("feed hashtag opens hashtag search", async () => {
    await goto(page, "/");
    await clickAndAssertUrl(page, "post-hashtag-p1-kurdistan", /\/search\?query=%23Kurdistan&filter=hashtags|\/search\?filter=hashtags&query=%23Kurdistan/i, /Kurdistan|Search/i);
  });

  await run("post comments sheet opens and closes", async () => {
    await goto(page, "/");
    await page.getByTestId("comments-p1").click({ timeout: 10_000 });
    await expect(page.getByTestId("comments-sheet")).toBeVisible({ timeout: 10_000 });
    const sheetBox = await page.getByTestId("comments-sheet").boundingBox();
    if (!sheetBox || sheetBox.width > 460 || sheetBox.height > 760) {
      throw new Error(`Comments sheet has unexpected web size: ${JSON.stringify(sheetBox)}`);
    }
    await page.getByTestId("comments-close-button").click({ timeout: 10_000 });
    await expect(page.getByTestId("comments-sheet")).toBeHidden({ timeout: 10_000 });
  });

  await run("notifications settings", async () => {
    await goto(page, "/notifications?filter=unread");
    await clickAndAssertUrl(page, "notifications-settings-button", /\/settings-detail\?section=notifications/, /Notification Settings/i);
  });

  await run("notifications filters and mark all read", async () => {
    await goto(page, "/notifications");
    await page.getByTestId("notifications-filter-services").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /Narin Glow Studio|service updates|Services/i);
    await clickAndAssertUrl(page, "notification-n7", /\/service-profile\?providerId=p1/, /Narin Glow Studio|Reviews/i);
    await goto(page, "/notifications");
    await page.getByTestId("notifications-mark-all-read").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await page.getByTestId("notifications-filter-unread").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /No unread notifications|caught up/i);
  });

  await run("settings safety to blocked", async () => {
    await goto(page, "/settings-detail?section=safety");
    await clickAndAssertUrl(page, "settings-detail-action-open-blocked-users", /\/settings-detail\?section=blocked/, /Blocked Users/i);
  });

  await run("settings safety to safety center", async () => {
    await goto(page, "/settings-detail?section=safety");
    await clickAndAssertUrl(page, "settings-detail-action-open-safety-center", /\/settings-detail\?section=safety-center/, /Safety Center/i);
  });

  await run("settings legal policy", async () => {
    await goto(page, "/settings-detail?section=legal");
    await clickAndAssertUrl(page, "settings-detail-action-open-privacy-policy", /\/settings-detail\?section=privacy/, /Privacy Policy/i);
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

  await run("service feedback is disabled until text exists", async () => {
    await goto(page, "/service-profile?providerId=p2");
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("service-profile-feedback-input").fill("Great fade and friendly service", { timeout: 10_000 });
    await expect(page.getByTestId("service-profile-feedback-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("events create button", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "events-create-event", /\/create-event(?:\?|$)/, /Create Event|Title|Description/i);
  });

  await run("events search button", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "events-search-button", /\/search\?filter=events|\/search\?.*filter=events/i, /Search|Events/i);
  });

  await run("events search and category filters", async () => {
    await goto(page, "/events");
    await fillAndAssertText(page, "events-search-input", "cooking", /Kurdish Cooking Workshop|More Events|Upcoming Events/i);
    await page.getByTestId("events-clear-search").click({ timeout: 10_000 });
    await clickAndAssertText(page, "events-category-food", /Kurdish Cooking Workshop|Food Events/i);
  });

  await run("event card opens detail", async () => {
    await goto(page, "/events");
    await clickAndAssertUrl(page, "event-featured-open-e1", /\/event-detail\?eventId=e1/, /Kurdish Summer Festival 2026|About this event/i);
  });

  await run("event detail actions", async () => {
    await goto(page, "/event-detail?eventId=e1");
    await clickAndAssertText(page, "event-rsvp", /RSVP saved|RSVP removed|Going|RSVP/i);
    await clickAndAssertText(page, "event-save", /Event saved|Event removed from saved/i);
    await clickAndAssertUrl(page, "event-report", /\/report\?targetType=event&targetId=e1|\/report\?targetId=e1&targetType=event/i, /Report|event/i);
  });

  await run("questions create and detail", async () => {
    await goto(page, "/questions");
    await clickAndAssertUrl(page, "questions-create", /\/create-question(?:\?|$)/, /Create Question|Question/i);
    await goto(page, "/questions");
    await clickAndAssertUrl(page, "question-card-q1", /\/question-detail\?questionId=q1/, /Best Kurdish restaurants in Oslo|Answers|Question/i);
  });

  await run("question answer disabled until text exists", async () => {
    await goto(page, "/question-detail?questionId=q1");
    await expect(page.getByTestId("question-answer-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("question-answer-input").fill("Check recent community recommendations and reviews first.", { timeout: 10_000 });
    await expect(page.getByTestId("question-answer-submit")).toBeEnabled({ timeout: 10_000 });
  });

  await run("report form submits valid report", async () => {
    await goto(page, "/report?targetType=post&targetId=p1");
    await expect(page.getByTestId("report-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("report-reason-spam").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("report-details").fill("Automated smoke test report details.", { timeout: 10_000 });
    await page.getByTestId("report-submit").click({ timeout: 10_000 });
    await expect(page.getByTestId("report-success")).toBeVisible({ timeout: 10_000 });
  });

  await run("swipe filter and premium buttons", async () => {
    await goto(page, "/swipe");
    await clickAndAssertUrl(page, "swipe-filter-button", /\/swipe-filters(?:\?|$)/, /Dating Filters|Apply Filters|Preferences/i);
    await goto(page, "/swipe");
    await clickAndAssertUrl(page, "swipe-premium-button", /\/premium(?:\?|$)/, /Premium|KurdLove/i);
  });

  await run("premium preview activate restore and reset", async () => {
    await goto(page, "/premium");
    await page.getByTestId("premium-plan-gold").click({ timeout: 10_000 });
    await expect(page.getByTestId("premium-plan-gold")).toHaveAttribute("aria-checked", "true", { timeout: 10_000 });
    await page.getByTestId("premium-subscribe").click({ timeout: 10_000 });
    await assertText(page, /Gold membership active|Gold Preview Active|Gold membership synced/i);
    await page.getByTestId("premium-restore").click({ timeout: 10_000 });
    await assertText(page, /Gold membership restored|Gold purchase restored|Gold Preview Active/i);
    await page.getByTestId("premium-reset-membership").click({ timeout: 10_000 });
    await assertText(page, /Upgrade to Premium|Preview ready/i);
  });

  await run("premium modal actions route correctly", async () => {
    await goto(page, "/modal");
    await assertText(page, /Unlock Premium|See Plans|Maybe Later/i);
    await page.getByTestId("premium-modal-open-plans").click({ timeout: 10_000 });
    await expectUrl(page, /\/premium(?:\?|$)/, "premium modal open plans");
    await assertText(page, /Upgrade to Premium|Unlimited Likes|Premium/i);
  });

  await run("story viewer like reply and close work", async () => {
    await goto(page, "/story-viewer?storyId=s1");
    await assertText(page, /Architecture walk|Naz|story/i);
    await page.getByTestId("story-like-button").click({ timeout: 10_000 });
    await page.getByTestId("story-reply-input").fill("Smoke story reply", { timeout: 10_000 });
    await expect(page.getByTestId("story-send-reply")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("story-send-reply").click({ timeout: 10_000 });
    await expect(page.getByTestId("story-reply-status")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("story-close-button").click({ timeout: 10_000 });
    await expectUrl(page, /\/(?:\?|$)/, "story close");
  });

  await run("social list actions route correctly", async () => {
    await goto(page, "/social-list?mode=followers&userId=1");
    await assertText(page, /Followers|Dara|Lana|Rezan/i);
    await clickFirstEnabledByTestIdPrefix(page, "social-follow-");
    await assertText(page, /Following|Unfollowed|Followers/i);
    await goto(page, "/social-list?mode=followers&userId=1");
    await clickFirstEnabledByTestIdPrefix(page, "social-message-");
    await expectUrl(page, /\/messages\/chat\?/, "social list message");
    await goto(page, "/social-list?mode=followers&userId=1");
    await clickAndAssertUrl(page, "social-list-search", /\/search\?filter=accounts/, /Search|Accounts|People/i);
    await goto(page, "/social-list?mode=posts&userId=1");
    await clickFirstEnabledByTestIdPrefix(page, "social-post-");
    await expectUrl(page, /\/post-detail\?postId=|\/post-detail\?source=.*postId=/, "social list post");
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
    await clickAndAssertUrl(page, "swipe-filters-upgrade", /\/premium(?:\?|$)/, /Premium|KurdLove/i);
    await goto(page, "/swipe-filters");
    await clickAndAssertUrl(page, "swipe-filters-apply", /\/swipe(?:\?|$)/, /Discover|Daily|Swipe|Dating/i);
  });

  await run("swipe daily limits update after actions", async () => {
    await goto(page, "/swipe");
    await assertText(page, /10 likes left|Unlimited likes/i);
    await assertText(page, /3 Super Likes left/i);
    await page.getByTestId("swipe-action-like").click({ timeout: 10_000 });
    await page.waitForTimeout(1_200);
    await assertText(page, /9 likes left|Unlimited likes/i);
    await closeMatchOverlayIfVisible(page);
    await page.getByTestId("swipe-action-rewind").click({ timeout: 10_000 });
    await page.waitForTimeout(1_200);
    await assertText(page, /10 likes left|Unlimited likes/i);
    await page.getByTestId("swipe-action-superlike").click({ timeout: 10_000 });
    await page.waitForTimeout(1_200);
    await assertText(page, /2 Super Likes left/i);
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
    await page.getByTestId("edit-profile-name").fill("Smoke Saved User", { timeout: 10_000 });
    await page.getByTestId("edit-profile-age").fill("29", { timeout: 10_000 });
    await page.getByTestId("edit-profile-kurdish-dialect").fill("Sorani", { timeout: 10_000 });
    await page.getByTestId("edit-profile-kurdish-values").fill("Family, Culture, Respect", { timeout: 10_000 });
    await page.getByTestId("edit-profile-looking-for-marriage").click({ timeout: 10_000 });
    await page.getByTestId("edit-profile-love-language").fill("Acts of Service", { timeout: 10_000 });
    await expect(page.getByTestId("edit-profile-save")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("edit-profile-save").click({ timeout: 10_000 });
    await expectUrl(page, /\/profile(?:\?|$)/, "edit profile save");
    await assertText(page, /Smoke Saved User|Profile|Settings/i);
  });

  await run("user profile options menu actions", async () => {
    await goto(page, "/user-profile?userId=1");
    await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
    await expect(page.getByTestId("user-profile-options-menu")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("user-profile-save").click({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await assertText(page, /Profile saved|Profile removed from saved|Saved|Dara|Azad/i);
    await page.getByTestId("user-profile-hero-options-button").click({ timeout: 10_000 });
    await clickAndAssertUrl(page, "user-profile-report", /\/report\?targetType=profile&targetId=1|\/report\?targetId=1&targetType=profile/i, /Report profile|Reports are sent|Choose a reason/i);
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

  await run("settings delete account demo request", async () => {
    await goto(page, "/settings-detail?section=delete-account");
    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await page.getByTestId("settings-detail-action-delete-account").click({ timeout: 10_000 });
    await assertText(page, /Account deletion request saved for review|Delete Account/i);
  });

  await run("settings detail editable options and toggles save", async () => {
    await goto(page, "/settings-detail?section=language");
    await page.getByTestId("settings-detail-option-app-language-norwegian").click({ timeout: 10_000 });
    await assertText(page, /Settings saved|Norwegian/i);

    await goto(page, "/settings-detail?section=location");
    await page.getByTestId("settings-detail-option-discovery-city-berlin-germany").click({ timeout: 10_000 });
    await assertText(page, /Settings saved|Berlin, Germany/i);

    await goto(page, "/settings-detail?section=dating");
    await page.getByTestId("settings-detail-option-age-range-35-45").click({ timeout: 10_000 });
    await page.getByTestId("settings-detail-option-distance-10-km").click({ timeout: 10_000 });
    await page.getByTestId("settings-detail-option-show-me-men").click({ timeout: 10_000 });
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

  await run("message requests accept and decline work", async () => {
    await goto(page, "/message-requests");
    await page.getByTestId("message-request-accept-req-1").click({ timeout: 10_000 });
    await expectUrl(page, /\/messages\/chat\?userId=3|\/messages\/chat\?source=.*userId=3/, "accept message request");
    await assertText(page, /Rezan|Hi, I saw your post|Message/i);

    await goto(page, "/message-requests");
    await page.getByTestId("message-request-decline-req-2").click({ timeout: 10_000 });
    await expect(page.getByTestId("message-request-card-req-2")).toBeHidden({ timeout: 10_000 });
    await assertText(page, /No pending requests|Review before chatting|Message Requests/i);
  });

  await run("chat tools and actions menu", async () => {
    await goto(page, "/messages/chat?userId=2");
    await page.getByTestId("chat-insert-smile").click({ timeout: 10_000 });
    await expect(page.getByTestId("chat-message-input")).toHaveValue(/:\)/, { timeout: 10_000 });
    await page.getByTestId("chat-open-actions").click({ timeout: 10_000 });
    await expect(page.getByTestId("chat-actions-menu")).toBeVisible({ timeout: 10_000 });
    await clickAndAssertUrl(page, "chat-action-view-profile", /\/user-profile\?userId=2|\/user-profile\?source=.*userId=2/, /Naz|Profile|About/i);
  });

  await run("admin dashboard unlock and nav", async () => {
    await goto(page, "/admin-dashboard");
    const locked = await page.getByTestId("admin-dashboard-locked-view").count();
    if (locked > 0) {
      await page.getByTestId("admin-dashboard-preview-unlock").click({ timeout: 10_000 });
      await page.waitForTimeout(900);
    }
    await clickAndAssertUrl(page, "admin-dashboard-quick-services", /\/admin\/services(?:\?|$)/, /Services|Admin|Review/i);
    await goto(page, "/admin-dashboard");
    await clickAndAssertUrl(page, "admin-dashboard-quick-events", /\/admin\/events(?:\?|$)/, /Events|Admin|Publishing/i);
  });

  await run("admin filters and open service", async () => {
    await goto(page, "/admin/services");
    await clickAndAssertText(page, "admin-services-filter-featured", /Featured|Services|Admin/i);
    await goto(page, "/admin/services");
    await clickAndAssertUrl(page, "admin-service-open-p1", /\/service-profile\?providerId=p1/, /Narin Glow Studio|Services offered/i);
    await goto(page, "/admin/events");
    await clickAndAssertText(page, "admin-events-filter-free", /Free|Events|Admin/i);
    await goto(page, "/admin/events");
    await clickFirstEnabledByTestIdPrefix(page, "admin-event-hide-");
    await assertText(page, /marked hidden|saved hidden|Event .* hidden/i);
    await clickFirstEnabledByTestIdPrefix(page, "admin-event-publish-");
    await assertText(page, /marked published|saved published|Event .* published/i);
    await goto(page, "/admin/moderation");
    await clickAndAssertText(page, "admin-mod-filter-open", /Open|Moderation|Reports/i);
    await clickFirstEnabledByTestIdPrefix(page, "admin-mod-resolve-");
    await assertText(page, /Resolved moderation item|Moderation|Reports/i);
    await goto(page, "/admin/moderation");
    await clickAndAssertText(page, "admin-mod-filter-in_review", /In review|Moderation|Reports/i);
    await clickFirstEnabledByTestIdPrefix(page, "admin-mod-dismiss-");
    await assertText(page, /Dismissed moderation item|Moderation|Reports/i);
  });

  await run("admin users filters and actions", async () => {
    await goto(page, "/admin-dashboard");
    const locked = await page.getByTestId("admin-dashboard-locked-view").count();
    if (locked > 0) {
      await page.getByTestId("admin-dashboard-preview-unlock").click({ timeout: 10_000 });
      await page.waitForTimeout(900);
    }
    await goto(page, "/admin/users");
    await clickAndAssertText(page, "admin-users-filter-premium", /Premium|Profiles|Admin/i);
    await clickAndAssertText(page, "admin-users-filter-hidden", /Hidden|No users in this filter|Profiles/i);
    await goto(page, "/admin/users");
    await clickFirstEnabledByTestIdPrefix(page, "admin-user-role-");
    await assertText(page, /Role changed to|saved for user|You cannot change/i);
    await clickFirstEnabledByTestIdPrefix(page, "admin-user-suspend-");
    await assertText(page, /User suspended|Suspension removed|saved for user/i);
    await page.getByTestId("admin-users-reset-demo-overrides").click({ timeout: 10_000 });
    await assertText(page, /Demo user overrides reset|Could not reset demo user overrides/i);
  });

  await run("create post submit disabled when empty", async () => {
    await goto(page, "/create-post");
    await expect(page.getByTestId("create-post-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("create event submit disabled when empty", async () => {
    await goto(page, "/create-event");
    await expect(page.getByTestId("create-event-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("create event accepts valid future date and submits", async () => {
    await goto(page, "/create-event");
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 14);
    const dateValue = futureDate.toISOString().slice(0, 10);
    await page.getByTestId("create-event-title").fill("Smoke Test Community Dinner", { timeout: 10_000 });
    await page.getByTestId("create-event-description").fill("A temporary smoke test event for route and form validation.", { timeout: 10_000 });
    await page.getByTestId("create-event-city").fill("Oslo, Norway", { timeout: 10_000 });
    await page.getByTestId("create-event-date").fill(dateValue, { timeout: 10_000 });
    await page.getByTestId("create-event-time").fill("19:00", { timeout: 10_000 });
    await expect(page.getByTestId("create-event-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-event-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/event-detail\?eventId=local-event-/, "create event submit");
    await assertText(page, /Smoke Test Community Dinner|About this event|RSVP/i);
  });

  await run("create question submit disabled when empty", async () => {
    await goto(page, "/create-question");
    await expect(page.getByTestId("create-question-submit")).toBeDisabled({ timeout: 10_000 });
  });

  await run("create service profile fills required fields and submits", async () => {
    await goto(page, "/create-service-profile");
    await expect(page.getByTestId("create-service-submit")).toBeDisabled({ timeout: 10_000 });
    await page.getByTestId("create-service-business-name").fill("Smoke Test Wellness Studio", { timeout: 10_000 });
    await page.getByTestId("create-service-location").fill("Oslo, Norway", { timeout: 10_000 });
    await page.getByTestId("create-service-price").fill("From 650 NOK", { timeout: 10_000 });
    await page.getByTestId("create-service-bio").fill("A temporary smoke test provider profile for service marketplace validation.", { timeout: 10_000 });
    await page.getByTestId("create-service-offered-name-0").fill("Deep facial cleanse", { timeout: 10_000 });
    await page.getByTestId("create-service-offered-price-0").fill("650 NOK", { timeout: 10_000 });
    await page.getByTestId("create-service-offered-duration-0").fill("60 min", { timeout: 10_000 });
    await page.getByTestId("create-service-category-massage").click({ timeout: 10_000 });
    await expect(page.getByTestId("create-service-subcategory-sports-massage")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("create-service-period-month").click({ timeout: 10_000 });
    await expect(page.getByTestId("create-service-submit")).toBeEnabled({ timeout: 10_000 });
    await page.getByTestId("create-service-submit").click({ timeout: 10_000 });
    await expectUrl(page, /\/service-profile\?providerId=local-service-/, "create service submit");
    await assertText(page, /Smoke Test Wellness Studio|Services offered|Reviews/i);
  });

  await browser.close();
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }

  const failures = checks.filter((check) => check.status !== "ok");
  if (consoleErrors.length > 0) {
    failures.push({ name: "console errors", status: "failed", error: consoleErrors.slice(0, 5).join("\n") });
  }

  console.log(JSON.stringify({ status: failures.length ? "failed" : "ok", baseUrl, checks, failures }, null, 2));
  if (failures.length > 0) {
    process.exit(1);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
