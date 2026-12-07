const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadSource, variableInitializer, evaluate, ts } = require("./lib/isolated-source-test.cjs");

const results = [];
const turn = () => new Promise(resolve => setImmediate(resolve));
const deletionReceipt = () => ({ deleted: true, requestId: "12345678-1234-1234-1234-123456789abc", status: "requested", requestedAt: "2026-09-21T12:00:00Z", scheduledFor: "2026-10-21T12:00:00Z", authSessionRevoked: true });
function deferred() {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
async function probe(name, run) {
  try { await run(); results.push({ name, status: "PASS" }); }
  catch (error) { results.push({ name, status: "FINDING", detail: error.message }); }
}

function authFixture(options = {}) {
  let currentUser = options.userId ?? "fixture-a";
  let revision = 0;
  const calls = [], listeners = new Set(), response = deferred();
  const recoveryCalls = [];
  const storyRecoveryCalls = [];
  const verificationRecoveryCalls = [];
  const chatDraftCalls = [];
  const messageOutboxCalls = [];
  const onboardingDraftCalls = [];
  const supabase = {
    auth: {
      onAuthStateChange(callback) {
        listeners.add(callback);
        return { data: { subscription: { unsubscribe() { listeners.delete(callback); } } } };
      },
      async getSession() {
        const session = currentUser ? { user: { id: currentUser }, access_token: `token-${currentUser}` } : null;
        await options.onSession?.();
        return { data: { session }, error: null };
      },
    },
    functions: { invoke(name, config) { calls.push(["invoke", name, config.headers.Authorization]); return response.promise; } },
  };
  const scope = loadSource("rork-2026-main/expo/lib/supabase/accountScope.ts", {
    imports: { "@/lib/supabase/client": { supabase } },
  });
  const api = loadSource("rork-2026-main/expo/lib/api/auth.ts", { globals: { setTimeout: options.setTimeout ?? setTimeout, clearTimeout }, imports: {
    "@/lib/auth/googleWebOAuth": { completeGoogleWebOAuth: async () => null },
    "@/lib/privacy/localCleanupStatus": options.cleanupStatus ?? loadSource("rork-2026-main/expo/lib/privacy/localCleanupStatus.ts"),
    "@/lib/events/localEventRecovery": options.eventRecovery ?? { captureLocalEventRecoveryDeletion: id => async () => { recoveryCalls.push(id); } },
    "@/lib/events/liveEventRecovery": options.liveEventRecovery ?? { captureLiveEventRecoveryDeletion: () => async () => {} },
    "@/lib/services/liveServiceRecovery": options.liveServiceRecovery ?? { captureLiveServiceRecoveryDeletion: () => async () => {} },
    "@/lib/services/serviceMediaEditRecovery": options.serviceMediaEditRecovery ?? { captureServiceMediaEditRecoveryDeletion: () => async () => {} },
    "@/lib/moderation/reportRecovery": options.reportRecovery ?? { captureReportRecoveryDeletion: () => async () => {} },
    "@/lib/stories/storyPublicationJournal": options.storyRecovery ?? { captureStoryRecoveryDeletion: id => async () => { storyRecoveryCalls.push(id); } },
    "@/lib/media/cameraInterruption": options.cameraInterruption ?? { captureCameraInterruptionDeletion: () => async () => {} },
    "@/lib/supabase/verificationAttempt": options.verificationRecovery ?? { captureVerificationRecoveryDeletion: id => async () => { verificationRecoveryCalls.push(id); } },
    "@/lib/messages/chatDraft": options.chatDrafts ?? { captureChatDraftDeletion: id => async () => { chatDraftCalls.push(id); } },
    "@/lib/messages/messageOutbox": options.messageOutbox ?? { captureMessageOutboxDeletion: id => async () => { messageOutboxCalls.push(id); } },
    "@/lib/onboarding/onboardingDraft": options.onboardingDraft ?? { captureOnboardingDraftDeletion: id => async () => { onboardingDraftCalls.push(id); } },
    "@/lib/api/client": {
      apiClient: {}, setApiAuthToken: async () => {},
      async captureApiAuthScope() {
        const captured = revision;
        return { token: `token-${currentUser}`, isCurrent: () => revision === captured,
          clear: async () => { if (revision === captured) calls.push(["clear", currentUser]); } };
      },
      async requestJson(endpoint, config) {
        calls.push(["request", endpoint, config.headers.Authorization]);
        return endpoint === "/api/auth/me" ? { user: { id: options.apiUser || currentUser } } : response.promise;
      },
    },
    "@/lib/supabase/accountScope": scope,
    "@/lib/payments/nativePurchases": { async disconnectNativePurchases(id) { calls.push(["purchases", id]); await options.onDisconnect?.(); } },
    "@/lib/supabase/auth": { async signOutSupabase(expectedUserId, isCurrent) { assert.equal(expectedUserId, currentUser); assert.equal(isCurrent(), true); calls.push(["logout", currentUser]); return true; } },
    "@/lib/api/authSessionEvents": { notifyAuthSessionExpired() { calls.push(["expired"]); } },
    "@/lib/supabase/client": { isSupabaseAuthEnabled: () => options.live !== false, supabase },
    "@/lib/api/legal": {}, "@/lib/auth/passwordPolicy": {},
  } });
  return { api, scope, supabase, response, calls, listeners, recoveryCalls, storyRecoveryCalls, verificationRecoveryCalls, chatDraftCalls, messageOutboxCalls, onboardingDraftCalls,
    switchUser(id) {
      currentUser = id;
      revision += 1;
      for (const listener of listeners) listener(id ? "SIGNED_IN" : "SIGNED_OUT", id ? { user: { id } } : null);
    },
  };
}

const settingsFile = "rork-2026-main/expo/app/settings-detail.tsx";
function settingsMutation(name, globals) {
  const { node, source } = variableInitializer(settingsFile, name);
  return evaluate(`module.exports = ${node.arguments[0].getText(source)}`, "settings-mutation.ts", { globals });
}
function settingsFunction(name, globals) {
  const source = ts.createSourceFile(settingsFile, fs.readFileSync(settingsFile, "utf8"), ts.ScriptTarget.Latest, true);
  let target;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) target = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(target, `Missing ${name}`);
  return evaluate(`module.exports = ${target.getText(source)}`, "settings-function.ts", { globals });
}
function uiGlobals(writes) {
  const record = (...args) => writes.push(args);
  return {
    liveCurrentUserId: "fixture-b",
    queryClient: { clear: record, setQueryData: record, invalidateQueries: record },
    router: { replace: record }, queryKeys: { profiles: { currentUser: ["current-user"] }, moderation: { queue: ["moderation"] } },
    setVerificationSelfieUri: record, setPhotoVisibilityMode: record, setSaveNotice: record,
    setActionPending: record, setSupportDetails: record,
    submitSupabaseProfileVerification: record, setMyProfilePhotoVisibility: record, deleteLiveAccount: record,
  };
}

async function main() {
  for (const live of [true, false]) {
    for (const replacement of ["fixture-b", null, "round-trip"]) {
      await probe(`${live ? "Supabase" : "API"}: deletion completion ignores ${replacement} transition`, async () => {
        const f = authFixture({ live });
        const pending = f.api.deleteLiveAccount("fixture-a", () => true);
        await turn();
        assert.equal(f.calls.length, live ? 1 : 2);
        assert.equal(f.calls[0][2], "Bearer token-fixture-a");
        f.switchUser(replacement === "round-trip" ? "fixture-b" : replacement);
        if (replacement === "round-trip") f.switchUser("fixture-a");
        f.response.resolve(live ? { data: { data: deletionReceipt() }, error: null } : { data: { deleted: true, userId: "fixture-a" } });
        await pending;
        assert.equal(f.calls.some(call => ["logout", "clear", "purchases"].includes(call[0])), false);
        assert.equal(f.listeners.size, 0);
      });
    }
  }
  await probe("Successful deletion retains cleanup for the initiating account", async () => {
    const f = authFixture();
    const pending = f.api.deleteLiveAccount("fixture-a", () => true);
    await turn();
    f.response.resolve({ data: { data: deletionReceipt() }, error: null });
    await pending;
    assert.deepEqual(f.calls.map(call => call[0]), ["invoke", "purchases", "logout", "clear"]);
    assert.equal(f.listeners.size, 0);
  });
  for (const response of [{ error: new Error("network failure") }, { data: { data: { deleted: false } } }]) {
    await probe("Failed deletion does not sign out and releases its auth listener", async () => {
      const f = authFixture();
      const pending = f.api.deleteLiveAccount("fixture-a", () => true);
      const rejected = assert.rejects(pending, /network failure|Profile was not found/);
      await turn();
      f.response.resolve(response);
      await rejected;
      assert.equal(f.calls.length, 1);
      assert.equal(f.listeners.size, 0);
    });
  }
  await probe("Stale deletion confirmation cannot start a request", async () => {
    const f = authFixture();
    await assert.rejects(f.api.deleteLiveAccount("fixture-a", () => false), /Not signed in/);
    f.switchUser("fixture-b");
    await assert.rejects(f.api.deleteLiveAccount("fixture-a", () => true), /Not signed in/);
    assert.equal(f.calls.length, 0);
    assert.equal(f.listeners.size, 0);
  });
  await probe("Account switch while purchases disconnect prevents auth logout", async () => {
    const gate = deferred();
    const f = authFixture({ onDisconnect: () => gate.promise });
    const pending = f.api.deleteLiveAccount("fixture-a", () => true);
    await turn();
    f.response.resolve({ data: { data: deletionReceipt() } });
    await turn();
    f.switchUser("fixture-b");
    gate.resolve();
    await pending;
    assert.deepEqual(f.calls.map(call => call[0]), ["invoke", "purchases"]);
  });
  await probe("API deletion rejects an authenticated account mismatch", async () => {
    const f = authFixture({ live: false, apiUser: "fixture-b" });
    await assert.rejects(f.api.deleteLiveAccount("fixture-a", () => true), /Not signed in/);
    assert.equal(f.calls.length, 1);
  });
  await probe("Account change during session acquisition fails closed", async () => {
    const gate = deferred();
    const f = authFixture({ onSession: () => gate.promise });
    const pending = f.scope.captureSupabaseAccount("fixture-a");
    const rejected = assert.rejects(pending, /Not signed in/);
    f.switchUser("fixture-b");
    gate.resolve();
    await rejected;
    assert.equal(f.listeners.size, 0);
  });
  await probe("Photo privacy RPC pins the initiating account token", async () => {
    const f = authFixture();
    let header;
    f.supabase.rpc = () => ({ setHeader(name, value) {
      header = [name, value];
      return f.response.promise;
    } });
    const privacy = loadSource("rork-2026-main/expo/lib/supabase/photoPrivacy.ts", { imports: {
      "@/lib/supabase/client": { supabase: f.supabase },
      "@/lib/supabase/accountScope": f.scope,
      "@/lib/supabase/profilePhotoMedia": {},
    } });
    const pending = privacy.setMyProfilePhotoVisibility("blur_until_match", "fixture-a");
    const rejected = assert.rejects(pending, /Not signed in/);
    await turn();
    assert.deepEqual(header, ["Authorization", "Bearer token-fixture-a"]);
    f.switchUser("fixture-b");
    f.response.resolve({ data: { visibility_mode: "blur_until_match" } });
    await rejected;
    assert.equal(f.listeners.size, 0);
  });

  for (const name of ["verificationMutation", "photoPrivacyMutation", "accountDeletionMutation"]) {
    await probe(`${name}: success, error and settled ignore stale accounts`, async () => {
      const writes = [];
      const config = settingsMutation(name, uiGlobals(writes));
      let readerReleased = 0;
      const variables = { account: { userId: "fixture-a", isCurrent: () => false }, mode: "blur_until_match", previousMode: "visible",
        imageReader: { release: () => { readerReleased++; } } };
      config.onSuccess({ visibility_mode: "blur_until_match" }, variables);
      config.onError(new Error("failure"), variables);
      config.onSettled?.(undefined, null, variables);
      assert.equal(writes.length, 0);
      if (name === "verificationMutation") assert.equal(readerReleased, 1);
    });
    await probe(`${name}: success remains active for its own account`, async () => {
      const writes = [];
      const config = settingsMutation(name, uiGlobals(writes));
      config.onSuccess({ visibility_mode: "blur_until_match" }, {
        account: { userId: "fixture-a", isCurrent: () => true }, mode: "blur_until_match",
      });
      assert.ok(writes.length > 0);
      if (name !== "accountDeletionMutation") assert.equal(JSON.stringify(writes).includes("fixture-b"), false);
    });
  }
  await probe("Photo privacy failure restores the correct prior value", async () => {
    const writes = [];
    const config = settingsMutation("photoPrivacyMutation", uiGlobals(writes));
    config.onError(new Error("failure"), { account: { isCurrent: () => true }, previousMode: "blur_until_approved" });
    assert.equal(writes[0][0], "blur_until_approved");
  });
  await probe("Discarded deletion response never clears UI before React adopts the next account", async () => {
    const writes = [];
    const config = settingsMutation("accountDeletionMutation", uiGlobals(writes));
    config.onSuccess(false, { account: { isCurrent: () => true } });
    assert.equal(writes.length, 0);
  });
  await probe("Selfie picker cannot copy A's selected photo into B's draft", async () => {
    let current = true;
    const gate = deferred(), writes = [];
    const pick = settingsFunction("pickVerificationSelfie", {
      ...uiGlobals(writes), settingsAccount: { isCurrent: () => current }, pickImageUris: () => gate.promise,
      ...loadSource("rork-2026-main/expo/lib/media/pickedImageLease.ts", { globals: { URL }, imports: { "./releaseSanitizedImage": { releaseSanitizedImage: () => {} } } }),
      verificationPickerPending: { current: false }, setIsPickingVerificationSelfie: value => writes.push(["picking", value]),
    });
    const pending = pick();
    const before = writes.length;
    current = false;
    gate.resolve(["private-fixture-a-selfie"]);
    await pending;
    assert.equal(writes.length, before);
  });
  for (const fail of [false, true]) {
    await probe(`Support ${fail ? "failure" : "success"} leaves the replacement account's draft untouched`, async () => {
      let current = true;
      const gate = deferred(), writes = [], submitted = [];
      const submit = settingsFunction("submitSupportRequest", {
        ...uiGlobals(writes), settingsAccount: { userId: "fixture-a", isCurrent: () => current },
        liveCurrentUserId: "fixture-a", isLiveMode: true, isCurrentUserLoading: false, isCurrentUserError: false,
        pendingActionLabels: new Set(), supportDetails: "My private support request", supportTopic: "Account",
        supportPending: { current: false }, supportAttempted: { current: false }, supportProfileReady: true,
        setIsSubmitting: (...args) => writes.push(args), setSupportNotice: (...args) => writes.push(args),
        setSubmitted: (...args) => writes.push(args), setSubmissionUncertain: (...args) => writes.push(args),
        draftNavigation: { allowSavedExit: () => writes.push(["allowExit"]) },
        createLiveReport(payload, expectedUser) { submitted.push(expectedUser); return gate.promise; },
      });
      const pending = submit();
      assert.deepEqual(submitted, ["fixture-a"]);
      assert.equal(writes.length, 2);
      current = false;
      if (fail) gate.reject(new Error("failure")); else gate.resolve("support-id");
      await pending;
      assert.equal(writes.length, 2);
    });
  }
  await probe("Native deletion confirmation expires on account switch", async () => {
    let current = true, buttons;
    const writes = [];
    const confirm = settingsFunction("confirmAccountDeletion", {
      ...uiGlobals(writes), settingsAccount: { userId: "fixture-a", isCurrent: () => current },
      isLiveMode: true, pendingActionLabels: new Set(), Platform: { OS: "ios" },
      accountDeletionMutation: { mutate: (...args) => writes.push(args) },
      Alert: { alert(_title, _message, actions) { buttons = actions; } },
    });
    confirm();
    current = false;
    buttons.find(button => button.style === "destructive").onPress();
    buttons.find(button => button.style === "cancel").onPress();
    assert.equal(writes.length, 0);
  });

  const output = path.resolve(__dirname, "../tmp/remaining-work-audit/probes.json");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const report = { scope: "Isolated source callbacks; no network, accounts or database writes", results };
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (results.some(result => result.status === "FINDING")) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { authFixture, deletionReceipt };
