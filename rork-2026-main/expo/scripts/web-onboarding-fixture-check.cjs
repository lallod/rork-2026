const assert = require("node:assert/strict");
const { createOnboardingFixturePage } = require("./web-onboarding-fixture.cjs");

process.env.EXPO_PUBLIC_SUPABASE_URL = "https://c04-fixture.supabase.co";
const origin = "https://c04-fixture.supabase.co";
const app = "http://127.0.0.1:8095";
const uid = "10000000-0000-4000-8000-000000000004";

async function harness(options) {
  const state = { closed: false, controls: [], errors: {} };
  const page = {
    on(name, fn) { state.errors[name] = fn; },
    async routeWebSocket(pattern, fn) { state.socket = fn; },
    async route(pattern, fn) { state.route = fn; },
    async addInitScript(fn, args) { state.seed = args; },
    getByTestId(id) { return { async waitFor() { state.controls.push(id); if (state.missingControls) throw Error("No form"); } }; },
    async close() { state.closed = true; },
  };
  const fixture = await createOnboardingFixturePage({ async newPage(config) { state.config = config; return page; } }, app, options);
  async function request(path, { method = "GET", token = state.seed.session.access_token, body, host = origin } = {}) {
    let result;
    await state.route({
      request: () => ({ url: () => host + path, method: () => method,
        headers: () => ({ authorization: "Bearer " + token }), postDataJSON: () => body }),
      async continue() { result = { continued: true }; },
      async abort() { result = { blocked: true }; },
      async fulfill(value) { result = { status: value.status, body: JSON.parse(value.body) }; },
    });
    return result;
  }
  return { fixture, state, request };
}

(async () => {
  let passed = 0;
  async function test(name, run) { await run(); passed++; console.log("PASS " + name); }
  await test("Only localhost test servers are accepted", async () => {
    await assert.rejects(createOnboardingFixturePage({}, "https://example.com"), /local test server/);
  });
  await test("Fixture session is isolated, synthetic and non-admin", async () => {
    const h = await harness();
    assert.equal(h.state.config.serviceWorkers, "block");
    assert.equal(h.state.seed.session.user.id, uid);
    assert.equal(h.state.seed.session.user.role, "authenticated");
    assert.equal(h.state.seed.session.user.email, "onboarding-fixture@example.invalid");
    assert.equal(h.state.seed.storageKey, "sb-c04-fixture-auth-token");
    await h.fixture.close(); assert.equal(h.state.closed, true);
  });
  await test("Only local GET/HEAD assets may continue to the network", async () => {
    const h = await harness();
    assert.deepEqual(await h.request("/asset.js", { host: app }), { continued: true });
    assert.deepEqual(await h.request("/api/write", { host: app, method: "POST" }), { blocked: true });
    assert.deepEqual(await h.request("/outside", { host: "https://example.com" }), { blocked: true });
  });
  await test("Wrong bearer and foreign profile cannot read fixture data", async () => {
    const h = await harness();
    assert.deepEqual(await h.request("/rest/v1/rpc/get_my_private_profile", { method: "POST", token: "wrong" }), { blocked: true });
    assert.deepEqual(await h.request("/rest/v1/user_locations?user_id=eq.foreign"), { blocked: true });
    assert.deepEqual(await h.request("/rest/v1/rpc/profile_active_interests", { method: "POST", body: { target_user_ids: ["foreign"] } }), { blocked: true });
  });
  await test("Unknown RPC and data writes are blocked", async () => {
    const h = await harness();
    for (const method of ["POST", "PATCH", "DELETE"]) assert.deepEqual(await h.request("/rest/v1/profiles", { method }), { blocked: true });
    assert.deepEqual(await h.request("/rest/v1/rpc/update_my_profile", { method: "POST" }), { blocked: true });
  });
  await test("Read fixtures retain the same account and empty registration data", async () => {
    const h = await harness();
    const profile = await h.request("/rest/v1/rpc/get_my_private_profile", { method: "POST" });
    assert.equal(profile.body.user_id, uid); assert.equal(profile.body.display_name, "");
    assert.equal(profile.body.role, "member");
    assert.equal((await h.request("/rest/v1/rpc/profile_active_interests", { method: "POST", body: { target_user_ids: [uid] } })).body.user_id, uid);
    assert.deepEqual((await h.request("/rest/v1/profile_photos?user_id=eq." + uid)).body, []);
    await h.fixture.ready();
    assert.deepEqual(h.state.controls, ["onboarding-gender-female", "onboarding-gender-male", "onboarding-next"]);
  });
  await test("Missing form and unread profile cannot be accepted", async () => {
    const h = await harness();
    await assert.rejects(h.fixture.ready(), /owned profile/);
    h.state.missingControls = true;
    await assert.rejects(h.fixture.ready(), /No form/);
  });
  await test("Network violations, page errors and sockets fail acceptance", async () => {
    for (const kind of ["network", "error", "socket"]) {
      const h = await harness();
      await h.request("/rest/v1/rpc/get_my_private_profile", { method: "POST" });
      if (kind === "network") await h.request("/unknown");
      if (kind === "error") h.state.errors.pageerror(Error("render failed"));
      if (kind === "socket") { let closed = false; h.state.socket({ close() { closed = true; } }); assert(closed); }
      await assert.rejects(h.fixture.ready());
    }
  });
  await test("Explicit unavailable profile stays an error response", async () => {
    const h = await harness({ profileError: true });
    assert.equal((await h.request("/rest/v1/rpc/get_my_private_profile", { method: "POST" })).status, 503);
    await assert.rejects(h.fixture.ready(), /owned profile/);
  });
  console.log(JSON.stringify({ status: "PASS", passed, scope: "Isolated fixture policy, not a real session or user-flow acceptance." }));
})().catch(error => { console.error(error); process.exitCode = 1; });
