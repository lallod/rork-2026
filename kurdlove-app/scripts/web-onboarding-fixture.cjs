const assert = require("node:assert/strict");

const userId = "10000000-0000-4000-8000-000000000004";

async function createOnboardingFixturePage(browser, baseUrl, options = {}) {
  const appOrigin = new URL(baseUrl).origin;
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(appOrigin).hostname),
    "Onboarding fixtures are restricted to a local test server.");
  const project = new URL(process.env.EXPO_PUBLIC_SUPABASE_URL);
  assert.equal(project.protocol, "https:");
  assert.match(project.hostname, /^[a-z0-9-]+\.supabase\.co$/);
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const accessToken = encode({ alg: "HS256", typ: "JWT" }) + "." +
    encode({ sub: userId, role: "authenticated", aud: "authenticated", exp: expiresAt,
      iss: project.origin + "/auth/v1" }) + ".c04-fixture-only-not-a-signature";
  const user = { id: userId, aud: "authenticated", role: "authenticated",
    email: "onboarding-fixture@example.invalid", app_metadata: { provider: "email" },
    user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const session = { access_token: accessToken, refresh_token: "c04-fixture-only-refresh",
    token_type: "bearer", expires_in: 3600, expires_at: expiresAt, user };
  const page = await browser.newPage({
    viewport: options.viewport || { width: 390, height: 844 },
    serviceWorkers: "block",
    reducedMotion: options.reducedMotion || "no-preference",
  });
  const requests = [], unexpected = [], errors = [];
  let profileReadSucceeded = false;
  page.on("pageerror", error => errors.push(error.message));
  await page.routeWebSocket("**/*", socket => { unexpected.push("websocket"); socket.close(); });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), method = request.method();
    if (url.origin === appOrigin && ["GET", "HEAD"].includes(method)) return route.continue();
    const reject = async () => {
      unexpected.push(method + " " + url.origin + url.pathname);
      await route.abort("blockedbyclient");
    };
    if (url.origin !== project.origin) return reject();
    requests.push(method + " " + url.pathname);
    const reply = (body, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
      headers: { "Access-Control-Allow-Origin": appOrigin,
        "Access-Control-Allow-Headers": "authorization,apikey,x-client-info,content-type",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS" },
    });
    if (method === "OPTIONS") return reply(null);
    if (request.headers().authorization !== "Bearer " + accessToken) return reject();
    if (method === "GET" && url.pathname === "/auth/v1/user") return reply(user);
    if (method === "POST" && url.pathname === "/rest/v1/rpc/get_my_private_profile") {
      if (options.profileError) return reply({ message: "Synthetic profile unavailable" }, 503);
      await reply({ user_id: userId, display_name: "", role: "member", account_status: "active" });
      profileReadSucceeded = true;
      return;
    }
    if (method === "POST" && url.pathname === "/rest/v1/rpc/profile_active_interests") {
      if (JSON.stringify(request.postDataJSON()?.target_user_ids) !== JSON.stringify([userId])) return reject();
      return reply({ user_id: userId, interests: [] });
    }
    if (method === "GET" && ["/rest/v1/profile_option_groups", "/rest/v1/profile_options"].includes(url.pathname)) return reply([]);
    if (method === "GET" && ["/rest/v1/user_locations", "/rest/v1/kurdish_culture_info",
      "/rest/v1/dating_preferences", "/rest/v1/profile_photos"].includes(url.pathname)) {
      if (url.searchParams.get("user_id") !== "eq." + userId) return reject();
      return reply([]);
    }
    return reject();
  });
  await page.addInitScript(({ storageKey, session, language }) => {
    localStorage.setItem(storageKey, JSON.stringify(session));
    localStorage.setItem("kurdlove_access_state", JSON.stringify({ role: "member", dataSourceMode: "local" }));
    if (language) localStorage.setItem("app_language", language);
  }, { storageKey: "sb-" + project.hostname.split(".")[0] + "-auth-token", session, language: options.language });
  return {
    page, requests, unexpected,
    async ready(timeout = 10000) {
      await page.getByTestId("onboarding-gender-female").waitFor({ state: "visible", timeout });
      await page.getByTestId("onboarding-gender-male").waitFor({ state: "visible", timeout });
      await page.getByTestId("onboarding-next").waitFor({ state: "visible", timeout });
      assert.ok(profileReadSucceeded, "The form must read its owned profile successfully.");
      assert.deepEqual(unexpected, [], "No unhandled request may leave the isolated fixture.");
      assert.deepEqual(errors, [], "The registration form must render without page errors.");
    },
    async close() { await page.close(); },
  };
}

module.exports = { createOnboardingFixturePage };
