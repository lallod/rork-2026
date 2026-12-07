const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

async function main() {
  const modulePath = path.resolve("apps/web/lib/admin-password-recovery.mjs");
  const adminSource = fs.readFileSync("apps/web/app/admin/page.tsx", "utf8");
  const envExample = fs.readFileSync(".env.example", "utf8");
  const {
    cleanAdminPasswordRecoveryRoute,
    adminPasswordRecoveryEntry,
    isAdminPasswordRecoveryUrl,
    resolveAdminPasswordRecoveryUrl,
    watchAdminPasswordRecovery,
  } = await import(pathToFileURL(modulePath).href);

  assert.equal(
    resolveAdminPasswordRecoveryUrl("", "http://127.0.0.1:3000"),
    "http://127.0.0.1:3000/admin?mode=recovery&context=admin",
  );
  assert.equal(
    resolveAdminPasswordRecoveryUrl("https://admin.kurdlove.example/admin", "http://127.0.0.1:3000"),
    "https://admin.kurdlove.example/admin?mode=recovery&context=admin",
  );
  assert.throws(
    () => resolveAdminPasswordRecoveryUrl("https://kurdlove-beta.pages.dev/auth?mode=recovery", "http://127.0.0.1:3000"),
    /must point to the \/admin page/u,
  );
  assert.throws(
    () => resolveAdminPasswordRecoveryUrl("http://admin.kurdlove.example/admin", "http://127.0.0.1:3000"),
    /must use HTTPS/u,
  );
  assert.equal(isAdminPasswordRecoveryUrl("https://admin.example/admin?mode=recovery&context=admin&code=secret"), true);
  assert.equal(isAdminPasswordRecoveryUrl("https://admin.example/admin#type=recovery&access_token=secret"), true);
  assert.equal(isAdminPasswordRecoveryUrl("https://admin.example/admin"), false);
  assert.equal(isAdminPasswordRecoveryUrl("https://admin.example/auth?mode=recovery"), false);
  assert.equal(
    cleanAdminPasswordRecoveryRoute("https://admin.example/admin?mode=recovery&code=secret#access_token=secret", true),
    "/admin?mode=recovery&context=admin",
  );
  assert.equal(
    cleanAdminPasswordRecoveryRoute("https://admin.example/admin?mode=recovery&code=secret#access_token=secret"),
    "/admin",
  );

  assert.match(adminSource, /redirectTo:\s*currentAdminPasswordRecoveryUrl\(\)/u);
  assert.match(adminSource, /isAdminPasswordRecoveryUrl\(window\.location\.href\)/u);
  assert.match(adminSource, /onClick=\{\(\) => void signOut\(\)\}/u);
  assert.doesNotMatch(adminSource, /const ADMIN_PASSWORD_RECOVERY_URL/u);
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_ADMIN_PASSWORD_RECOVERY_URL="[^"]*\/auth/u);

  const base = "https://kurdlove-admin-staging.pages.dev/admin?mode=recovery&context=admin";
  const pendingUrl = `${base}#type=recovery&access_token=fixture-access&refresh_token=fixture-refresh`;
  assert.equal(resolveAdminPasswordRecoveryUrl("", new URL(base).origin), base);
  for (const [url, expected] of [
    ["https://admin.example/admin", "idle"],
    ["https://admin.example/auth?mode=recovery", "idle"],
    [base, "invalid"],
    [`${base}&code=`, "invalid"],
    [`${base}#type=recovery&access_token=fixture-access`, "invalid"],
    [`${base}#error_code=otp_expired&error_description=Untrusted+message`, "invalid"],
    [`${pendingUrl}&error=access_denied`, "invalid"],
    [`${base}&code=fixture-code&error_code=otp_expired`, "invalid"],
    [`${base}&code=fixture-code`, "checking"],
    [pendingUrl, "checking"],
  ]) assert.equal(adminPasswordRecoveryEntry(url), expected);

  function recoveryFixture(url = pendingUrl, initialization = Promise.resolve({ error: null }), storedSession = null) {
    const states = [];
    let listener, timer, unsubscribed = false, subscriptions = 0;
    const stop = watchAdminPasswordRecovery({
      initialize: () => initialization,
      getSession: async () => ({ data: { session: storedSession }, error: null }),
      onAuthStateChange: callback => {
        listener = callback;
        subscriptions++;
        return { data: { subscription: { unsubscribe: () => { unsubscribed = true; } } } };
      },
    }, url, value => states.push(value), {
      setTimeout: (callback, milliseconds) => { assert.equal(milliseconds, 15000); timer = callback; return 1; },
      clearTimeout: () => { timer = null; },
    });
    return { states, stop, emit: (...args) => listener?.(...args), expire: () => timer?.(),
      get subscribed() { return subscriptions; }, get unsubscribed() { return unsubscribed; } };
  }
  const session = { user: { id: "fixture-user" }, access_token: "fixture-access" };
  let f = recoveryFixture(base);
  assert.deepEqual(f.states, ["invalid"]);
  assert.equal(f.subscribed, 0);
  f = recoveryFixture("https://admin.example/admin");
  assert.deepEqual(f.states, []);
  assert.equal(f.subscribed, 0);
  f = recoveryFixture();
  f.emit("INITIAL_SESSION", session);
  f.emit("SIGNED_IN", session);
  f.emit("PASSWORD_RECOVERY", null);
  assert.deepEqual(f.states, ["checking"]);
  f.emit("PASSWORD_RECOVERY", session);
  f.expire();
  assert.deepEqual(f.states, ["checking", "ready"]);
  f.emit("SIGNED_OUT", null);
  assert.deepEqual(f.states, ["checking", "ready", "invalid"]);
  f.stop();
  assert.equal(f.unsubscribed, true);
  f = recoveryFixture();
  f.expire();
  f.emit("PASSWORD_RECOVERY", session);
  assert.deepEqual(f.states, ["checking", "invalid"]);
  f.stop();
  f = recoveryFixture();
  f.stop();
  f.emit("PASSWORD_RECOVERY", session);
  f.expire();
  assert.deepEqual(f.states, ["checking"]);
  f = recoveryFixture(pendingUrl, Promise.resolve({ error: new Error("fixture error") }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.states, ["checking", "invalid"]);
  f.stop();
  f = recoveryFixture(pendingUrl, Promise.reject(new Error("fixture rejection")));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.states, ["checking", "invalid"]);
  f.stop();
  f = recoveryFixture(pendingUrl, Promise.resolve({ error: null }), session);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.states, ["checking", "ready"]);
  f.stop();
  f = recoveryFixture(pendingUrl, Promise.resolve({ error: null }), { ...session, access_token: "older-session-token" });
  await new Promise(resolve => setImmediate(resolve));
  f.expire();
  assert.deepEqual(f.states, ["checking", "invalid"]);
  f.stop();
  assert.match(adminSource, /if \(!recoveryVerifiedRef\.current\)/u);
  assert.match(adminSource, /recoveryState === "ready" \? <>/u);
  assert.match(adminSource, /stopRecoveryWatchRef\.current\?\.\(\)/u);
  const nativeSetTimeout = globalThis.setTimeout, nativeClearTimeout = globalThis.clearTimeout;
  try {
    // Browser timer methods reject an arbitrary object as their receiver.
    globalThis.setTimeout = function (callback, delay) {
      assert.ok(this === globalThis || this === undefined);
      return nativeSetTimeout(callback, delay);
    };
    globalThis.clearTimeout = function (id) {
      assert.ok(this === globalThis || this === undefined);
      return nativeClearTimeout(id);
    };
    const stop = watchAdminPasswordRecovery({
      initialize: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    }, pendingUrl, () => {});
    stop();
  } finally {
    globalThis.setTimeout = nativeSetTimeout;
    globalThis.clearTimeout = nativeClearTimeout;
  }
  console.log("Admin password recovery integrity check passed: 15 existing checks, public origin, 10 entry cases, lifecycle/error/timeout/cancel tests and UI guards.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
