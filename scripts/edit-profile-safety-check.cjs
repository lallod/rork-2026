const assert = require("node:assert/strict");
const fs = require("node:fs");
const { loadSource, variableInitializer, evaluate, ts } = require("./lib/isolated-source-test.cjs");
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: "PASS" }); }
  catch (error) { results.push({ name, status: "FAIL", detail: error.stack }); }
}
const screenFile = "rork-2026-main/expo/app/edit-profile.tsx";
function screenCallback(name, globals) {
  const { node, source } = variableInitializer(screenFile, name);
  return evaluate(`module.exports = ${node.arguments[0].getText(source)}`, "callback.ts", { globals });
}
function sourceFunction(file, name, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  let target;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === name) target = node; ts.forEachChild(node, visit); };
  visit(source);
  assert.ok(target, name);
  return evaluate(`module.exports = ${target.getText(source).replace(/^export /, "")}`, "function.ts", { globals });
}
function backend(options = {}) {
  let id = "a", visibility = "everyone", stage = 0;
  const calls = [], listeners = new Set();
  const change = next => { id = next; for (const fn of listeners) fn(next ? "SIGNED_IN" : "SIGNED_OUT", next ? { user: { id: next } } : null); };
  const supabase = { auth: {
    onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
    async getSession() { return { data: { session: id ? { user: { id }, access_token: `token-${id}` } : null } }; },
    async getUser() { return { data: { user: id ? { id } : null } }; },
  } };
  const client = { from(table) {
    const query = { operation: "read", filters: {}, values: null,
      select() { return this; }, eq(key, value) { this.filters[key] = value; return this; }, is() { return this; },
      upsert(values) { this.operation = "write"; this.values = values; return this; },
      maybeSingle() { return this; }, single() { return this; },
      then(done, fail) { return (async () => {
        stage += 1;
        calls.push({ table, operation: this.operation, filters: this.filters, values: this.values });
        if (this.operation === "write" && !options.writeError && !options.noTrigger) visibility = this.values.profile_visibility;
        await options.afterStage?.(stage, change);
        if (options.writeError && this.operation === "write") return { error: new Error("denied") };
        if (options.missingProfile && table === "profiles") return { data: null };
        const result = { user_id: "a", profile_visibility: this.operation === "write" ? this.values.profile_visibility : visibility };
        return { data: options.malformed && this.operation === "write" ? { ...result, user_id: "b" } : result };
      })().then(done, fail); },
    }; return query;
  } };
  const scope = loadSource("rork-2026-main/expo/lib/supabase/accountScope.ts", { imports: { "@/lib/supabase/client": { supabase } } });
  const imports = {
    "@/lib/api/client": {}, "@/lib/supabase/accountScope": scope,
    "@/lib/supabase/client": { supabase, isSupabaseAuthEnabled: () => true, createAccountSupabaseClient(token) { assert.equal(token, "token-a"); return client; } },
  };
  return { calls, listeners, change, scope, imports, supabase, client,
    api: loadSource("rork-2026-main/expo/lib/api/profileVisibility.ts", { imports }),
  };
}
const profile = {
  id: "a", bio: "An existing short bio", aboutMe: "An existing introduction about me.", occupation: "Designer", education: "University",
  region: "Bashur", hometown: "Erbil", interests: ["music", "art", "travel"], avatar: "https://example.test/a.jpg", photos: ["https://example.test/a.jpg"],
  kurdishCulture: { dialect: "Sorani", motherTongueLevel: "native", traditionalDance: ["dance"], favoriteKurdishMusic: ["folk"], kurdishValues: ["family"] },
  dating: { lookingFor: "serious", relationshipStatus: "single", religion: "", wantsChildren: "maybe", loveLanguage: "Time", greenFlags: ["kind"], dealbreakers: ["lies"] },
};
const draftApi = loadSource("rork-2026-main/expo/lib/profile/editProfileDraft.ts", { imports: {
  "@/lib/validation/urls": { isImageReference: value => typeof value === "string" && value.startsWith("https://") },
} });
function editor() {
  const writes = [], confirmations = [];
  const images = require('./lib/picked-image-owner-fixture.cjs').imageOwner();
  let current = true;
  const record = name => value => writes.push([name, value]);
  const globals = {
    ...images,
    ...draftApi.getEditProfileDraft(profile), currentUser: profile, activeInterests: profile.interests,
    account: { userId: "a", isCurrent: () => current }, pendingAction: { current: false },
    isSaving: false, isPickingPhoto: false, isProfileVisibilitySaving: false, canSave: true, dataSourceMode: "live",
    MAX_PROFILE_PHOTOS: 6, isSupabaseAuthEnabled: () => true,
    textToList: value => value.split(",").map(v => v.trim()).filter(Boolean),
    confirmAppAction: (...args) => confirmations.push(args[3]), showAppAlert: (...args) => writes.push(["alert", args]),
    queryClient: { setQueryData: (...args) => writes.push(["cache", args]), invalidateQueries: (...args) => writes.push(["invalidate", args]) },
    queryKeys: { profiles: { currentUser: ["current"], localCurrentUser: ["local"], live: ["profiles"] }, settings: { preferences: (...args) => args } },
    router: { replace: record("navigate") }, allowSavedExit: record("allowExit"),
    updateLiveProfileVisibility: async () => "none", updateLocalUserPreferences: async () => ({ profileVisibility: "none" }),
    photoRetryState: { ownerId: "a", uploads: new Map() },
    replaceSupabaseProfilePhotos: async () => profile.photos, updateLiveCurrentUserProfile: async () => profile,
    uploadImageReferences: async () => profile.photos, saveLocalCurrentUser: async () => {},
  };
  for (const key of [...Object.keys(draftApi.getEditProfileDraft(profile)), "isPickingPhoto", "isSaving", "isProfileVisibilitySaving", "accountNotice", "expandedSection", "savedDraftKey"]) {
    globals[`set${key[0].toUpperCase()}${key.slice(1)}`] = record(key);
  }
  return { globals, writes, confirmations, stale: () => { current = false; images.profileImages.release(); } };
}
function navigationFixture() {
  const refs = [], prompts = [], dispatched = [], alerts = [], effects = [], events = new Map();
  let cursor = 0, listener, current = true;
  const guard = loadSource("rork-2026-main/expo/lib/ui/useUnsavedChanges.ts", { imports: {
    react: { useRef(value) { const index = cursor++; refs[index] ??= { current: value }; return refs[index]; }, useEffect(fn) { effects.push(fn); } },
    "react-native": { Platform: { OS: "web" } },
    "expo-router/react-navigation": { useNavigation: () => ({ dispatch: action => dispatched.push(action) }), usePreventRemove: (enabled, fn) => { listener = enabled ? fn : null; } },
    "@/contexts/LanguageContext": { useLanguage: () => ({ t: value => value }) },
    "@/lib/ui/alerts": { confirmAppAction: (...args) => prompts.push(args[3]), showAppAlert: (...args) => alerts.push(args) },
  }, globals: { window: { addEventListener: (name, fn) => events.set(name, fn), removeEventListener: name => events.delete(name) } } });
  return { prompts, dispatched, alerts, events, effects, stale: () => { current = false; },
    mountEffects() { const cleanups = effects.splice(0).map(effect => effect()); return () => cleanups.forEach(cleanup => cleanup?.()); },
    render(dirty, busy = false) { cursor = 0; return guard.useUnsavedChanges(dirty, busy, () => current); },
    back() { listener?.({ data: { action: { type: "GO_BACK" } } }); },
  };
}
async function main() {
  for (const visibility of ["none", "everyone"]) await test(`Visibility ${visibility}: one settings write, verified profile, pinned credential`, async () => {
    const f = backend();
    assert.equal(await f.api.updateLiveProfileVisibility("a", visibility, () => true), visibility);
    assert.equal(f.calls.filter(c => c.operation === "write").length, 1);
    assert.equal(f.calls[1].table, "user_settings");
    assert.deepEqual({ ...f.calls[1].values }, { user_id: "a", profile_visibility: visibility });
    assert.equal(f.listeners.size, 0);
  });
  for (const stage of [1, 2, 3]) for (const replacement of ["b", null, "round-trip"]) await test(`Visibility stops on ${replacement} at response ${stage}`, async () => {
    const f = backend({ afterStage(n, change) { if (n === stage) { change(replacement === "round-trip" ? "b" : replacement); if (replacement === "round-trip") change("a"); } } });
    await assert.rejects(f.api.updateLiveProfileVisibility("a", "none", () => true), /Not signed in/);
    assert.equal(f.calls.length, stage);
    assert.equal(f.listeners.size, 0);
  });
  for (const option of ["writeError", "missingProfile", "noTrigger", "malformed"]) await test(`Visibility fails closed for ${option}`, async () => {
    const f = backend({ [option]: true });
    await assert.rejects(f.api.updateLiveProfileVisibility("a", "none", () => true));
    assert.equal(f.listeners.size, 0);
  });
  await test("Stale visibility confirmation does not start any query", async () => {
    const f = backend();
    await assert.rejects(f.api.updateLiveProfileVisibility("a", "none", () => false));
    assert.equal(f.calls.length, 0);
  });
  await test("Restart resets every editable field but does not write to backend", () => {
    const f = editor(); screenCallback("startProfileOver", f.globals)();
    assert.equal(f.writes.length, 0); f.confirmations[0]();
    for (const key of Object.keys(draftApi.getEditProfileDraft(profile))) assert.ok(f.writes.some(([name]) => name === key), key);
    assert.equal(f.writes.some(([name]) => name === "cache"), false);
  });
  await test("Restart confirmation is inert after account switch", () => {
    const f = editor(); screenCallback("startProfileOver", f.globals)(); f.stale(); f.confirmations[0]();
    assert.equal(f.writes.length, 0);
  });
  await test("Restart confirmation cannot clear an in-flight save", () => {
    const f = editor(); screenCallback("startProfileOver", f.globals)(); f.globals.pendingAction.current = true; f.confirmations[0]();
    assert.equal(f.writes.length, 0);
  });
  await test("Visibility double tap creates one request and ignores late account result", async () => {
    const f = editor(), gate = deferred(); let requests = 0;
    f.globals.updateLiveProfileVisibility = () => { requests++; return gate.promise; };
    const activate = screenCallback("changeProfileActivation", f.globals);
    const first = activate("none"); await activate("none"); assert.equal(requests, 1);
    f.writes.length = 0; f.stale(); gate.resolve("none"); await first; assert.equal(f.writes.length, 0);
  });
  await test("Save invokes one profile write, with original account, then leaves without discard", async () => {
    const f = editor(); let saves = 0;
    f.globals.updateLiveCurrentUserProfile = async (updates, id, isCurrent) => { saves++; assert.equal(id, "a"); assert.equal(isCurrent(), true); return profile; };
    await screenCallback("handleSave", f.globals)();
    assert.equal(saves, 1); assert.equal(f.writes.filter(([key]) => key === "navigate").length, 1);
    assert.ok(f.writes.findIndex(([key]) => key === "allowExit") < f.writes.findIndex(([key]) => key === "navigate"));
  });
  for (const phase of ["photo", "profile"]) await test(`Save keeps draft on ${phase} failure`, async () => {
    const f = editor(); f.globals[phase === "photo" ? "replaceSupabaseProfilePhotos" : "updateLiveCurrentUserProfile"] = async () => { throw new Error("offline"); };
    await screenCallback("handleSave", f.globals)();
    assert.equal(f.globals.pendingAction.current, false);
    assert.equal(f.writes.some(([key]) => ["navigate", "allowExit", "savedDraftKey", "bio"].includes(key)), false);
    assert.ok(f.writes.some(([key]) => key === "alert"));
  });
  for (const phase of ["photo", "profile"]) await test(`Save ignores stale ${phase} result`, async () => {
    const f = editor(), gate = deferred();
    f.globals[phase === "photo" ? "replaceSupabaseProfilePhotos" : "updateLiveCurrentUserProfile"] = () => gate.promise;
    const saving = screenCallback("handleSave", f.globals)(); await tick(); f.writes.length = 0; f.stale();
    gate.resolve(phase === "photo" ? profile.photos : profile); await saving;
    assert.equal(f.writes.length, 0);
  });
  await test("Draft key detects each field, and ignores property order", () => {
    const draft = draftApi.getEditProfileDraft(profile), key = draftApi.editProfileDraftKey(draft);
    assert.equal(key, draftApi.editProfileDraftKey(Object.fromEntries(Object.entries(draft).reverse())));
    for (const field of Object.keys(draft)) assert.notEqual(key, draftApi.editProfileDraftKey({ ...draft, [field]: null }), field);
  });
  for (const dirty of [false, true]) await test(`Background refresh ${dirty ? "preserves dirty draft" : "refreshes pristine form"}`, () => {
    const source = ts.createSourceFile(screenFile, fs.readFileSync(screenFile, "utf8"), ts.ScriptTarget.Latest, true);
    let effect;
    const visit = node => { if (ts.isCallExpression(node) && node.expression.getText(source) === "useEffect" && node.arguments[0].getText(source).includes("getEditableProfileSyncKey")) effect = node.arguments[0]; ts.forEachChild(node, visit); };
    visit(source); assert.ok(effect);
    const f = editor(); Object.assign(f.globals, { isDirty: dirty, syncedUserKeyRef: { current: "older-key" }, getEditableProfileSyncKey: () => "new-key", listToText: items => (items ?? []).join(", "), getEditablePhotos: draftApi.getEditablePhotos });
    evaluate(`module.exports = ${effect.getText(source)}`, "effect.ts", { globals: f.globals })();
    assert.equal(f.writes.some(([key]) => key === "bio"), !dirty);
  });
  await test("Clean navigation has no discard confirmation", () => { const f = navigationFixture(); f.render(false); f.back(); assert.equal(f.prompts.length, 0); });
  await test("Back waits for discard confirmation and dispatches original action", () => {
    const f = navigationFixture(); f.render(true); f.back(); assert.equal(f.dispatched.length, 0);
    f.prompts[0](); assert.deepEqual(f.dispatched, [{ type: "GO_BACK" }]);
  });
  await test("Cancelled discard stays on page; stale confirmation cannot navigate", () => {
    const f = navigationFixture(); f.render(true); f.back(); assert.equal(f.dispatched.length, 0);
    f.stale(); f.prompts[0](); assert.equal(f.dispatched.length, 0);
  });
  await test("Busy save cannot be discarded or interrupted by navigation", () => {
    const f = navigationFixture(); f.render(true, true); f.back(); assert.equal(f.prompts.length, 0); assert.equal(f.alerts.length, 1); assert.equal(f.dispatched.length, 0);
  });
  await test("Only newest navigation confirmation can execute", () => {
    const f = navigationFixture(); f.render(true); f.back(); f.back(); f.prompts[0](); assert.equal(f.dispatched.length, 0); f.prompts[1](); assert.equal(f.dispatched.length, 1);
  });
  await test("Explicit deletion navigation asks once, not twice", () => {
    const f = navigationFixture(); const guard = f.render(true);
    guard.requestLeave(() => f.back()); f.prompts[0](); assert.equal(f.prompts.length, 1); assert.equal(f.dispatched.length, 1);
  });
  await test("Saved exit bypasses discard and browser reload protection", () => {
    const f = navigationFixture(), guard = f.render(true); f.mountEffects(); guard.allowSavedExit(); f.back();
    assert.equal(f.prompts.length, 0); assert.equal(f.dispatched.length, 1);
    let prevented = false; f.events.get("beforeunload")({ preventDefault() { prevented = true; } }); assert.equal(prevented, false);
  });
  await test("Web reload protection updates with dirty state and cleans listener on unmount", () => {
    const f = navigationFixture(); f.render(true); const cleanup = f.mountEffects();
    let prevented = false; f.events.get("beforeunload")({ preventDefault() { prevented = true; } }); assert.equal(prevented, true);
    f.render(false); prevented = false; f.events.get("beforeunload")({ preventDefault() { prevented = true; } }); assert.equal(prevented, false);
    cleanup(); assert.equal(f.events.size, 0);
  });
  await test("Photo owner mismatch fails instead of retargeting another account", async () => {
    const fn = sourceFunction("rork-2026-main/expo/lib/supabase/profilePhotos.ts", "authenticatedProfilePhotoOwnerId", { supabase: { auth: { getUser: async () => ({ data: { user: { id: "b" } } }) } } });
    await assert.rejects(fn("a"), /Sign in again/);
  });
  for (const transition of [null, "fetch", "status", "profiles", "user_locations", "kurdish_culture_info", "dating_preferences", "saved"]) {
    await test(`Profile write pipeline: ${transition || "successful pinned save"}`, async () => {
      const f = backend(), writes = []; let reads = 0;
      const checkpoint = stage => { if (transition === stage) { f.change("b"); f.change("a"); } };
      const client = { from(table) {
        const q = { values: null, select() { return this; }, eq(key, value) { assert.equal(value, "a"); return this; },
          maybeSingle() { return this; }, update(values) { this.values = values; return this; }, upsert(values) { this.values = values; return this; },
          then(done, fail) { return Promise.resolve().then(() => {
            if (this.values) { if (table !== "profiles") assert.equal(this.values.user_id, "a"); writes.push(table); }
            checkpoint(this.values ? table : "status");
            return { data: this.values ? { user_id: "a" } : { status: "active", deleted_at: null, is_synthetic_user: false } };
          }).then(done, fail); },
        }; return q;
      } };
      const save = sourceFunction("rork-2026-main/expo/lib/api/profiles.ts", "updateLiveCurrentUserProfile", {
        isSupabaseAuthEnabled: () => true, captureSupabaseAccount: f.scope.captureSupabaseAccount,
        createAccountSupabaseClient(token) { assert.equal(token, "token-a"); return client; },
        getSupabaseSessionUser: async () => ({ id: "a", email: "fixture@example.test" }),
        fetchSupabaseCurrentUserProfile: async () => { reads++; checkpoint(reads === 1 ? "fetch" : "saved"); return profile; },
        normalizeLiveProfile: value => value, emptyCurrentProfile: () => profile, stringValue: value => value || "",
        cityCountryFromLocation: () => ({ city: "Erbil", country: "Iraq", publicLocation: "Erbil, Iraq" }),
        EMPTY_KURDISH_CULTURE: profile.kurdishCulture, EMPTY_DATING: profile.dating,
        getProfileCompletionReport: () => ({ isProfileComplete: true, completionScore: 100 }),
        assertWritableOnboardingProfile: () => {}, splitListValue: () => [], normalizeKurdishRegion: () => "bashur", isKurdishRegion: () => true,
      });
      if (transition) {
        await assert.rejects(save({ bio: "Changed biography" }, "a"), /Not signed in/);
        const stages = ["profiles", "user_locations", "kurdish_culture_info", "dating_preferences"];
        assert.equal(writes.length, transition === "saved" ? 4 : Math.max(0, stages.indexOf(transition) + 1));
      } else {
        assert.equal((await save({ bio: "Changed biography" }, "a")).id, "a");
        assert.deepEqual(writes, ["profiles", "user_locations", "kurdish_culture_info", "dating_preferences"]);
      }
      assert.equal(f.listeners.size, 0);
    });
  }
  for (const failure of ["rpc-response", "signing", "stale"]) await test(`Photo replacement does not delete committed photos after ${failure}`, async () => {
    let current = true, signingCalls = 0; const deleted = [], commits = [];
    const client = { from() {
      return { select() { return this; }, eq() { return this; }, is() { return this; }, in() { return this; }, order() { return this; }, update(values) { deleted.push(values); return this; },
        then(done, fail) { return Promise.resolve({ data: [] }).then(done, fail); } };
    }, async rpc(name, params) {
      commits.push(params); if (failure === "rpc-response") throw new Error("response lost");
      if (failure === "stale") current = false;
      return { data: [{ storage_path: 'a/new-photo.jpg', sort_order: 0, is_primary: true }] };
    } };
    const replace = sourceFunction("rork-2026-main/expo/lib/supabase/profilePhotos.ts", "replaceSupabaseProfilePhotos", {
      withProfilePhotoAccount: async (id, run) => run({ client, assertCurrent() { if (!current) throw new Error("Not signed in"); } }),
      extractSupabaseStoragePathFromSignedUrl: (bucket, uri) => uri.startsWith("storage:") ? uri.slice(8) : null,
      uploadSupabaseProfilePhotoForOwner: async () => "storage:a/new-photo.jpg", PROFILE_PHOTOS_BUCKET: "profile-photos",
      createSignedSupabaseMediaUrl: async () => { signingCalls++; throw new Error("signing failed"); },
    });
    await assert.rejects(replace("a", ["file:photo"])); assert.equal(commits.length, 1); assert.equal(deleted.length, 0); assert.equal(signingCalls, failure === 'signing' ? 1 : 0);
  });
  for (const canRollback of [true, false]) await test(`Pinned media batch ${canRollback ? "compensates pre-commit" : "retains uncertain commit"}`, async () => {
    const calls = [];
    const client = { storage: { from(bucket) { return { upload: async path => { calls.push(["upload", bucket, path]); return {}; }, remove: async paths => { calls.push(["remove", paths]); return {}; } }; } } };
    const storage = loadSource("rork-2026-main/expo/lib/media/storage.ts", { imports: {
      './storageUploadBody': loadSource('rork-2026-main/expo/lib/media/storageUploadBody.ts'),
      "@/lib/supabase/client": { supabase: { storage: { from() { throw new Error("Shared auth client must not be used"); } } } },
      "@/lib/media/mediaUploadRecovery": { trackPendingMediaUpload: async () => {}, clearPendingMediaUpload: async () => {} },
      "@/lib/media/mediaUploadTransaction": {}, "@/lib/media/resumableMediaAsset": {},
      "@/lib/media/mediaUploadRecoveryQueue": { markMediaUploadActive() {}, clearMediaUploadActive() {} },
    } });
    await assert.rejects(storage.uploadMediaObjectSet({ ownerId: "a", bucket: "profile-photos", objects: [{ path: "a/full.jpg", blob: new Blob(["photo"]) }], client,
      canRollback: () => canRollback, persist: async () => { throw new Error("response lost"); } }), /response lost/);
    assert.equal(calls[0][0], "upload"); assert.equal(calls.some(([name]) => name === "remove"), canRollback);
  });
  await test("Profile provider and editor use the same local current-user cache key", () => {
    const { queryKeys } = loadSource("rork-2026-main/expo/lib/api/queryKeys.ts");
    const { node, source } = variableInitializer("rork-2026-main/expo/contexts/AppDataContext.tsx", "localCurrentUserQueryKey");
    const providerKey = evaluate(`module.exports = ${node.getText(source)}`, "key.ts", { globals: { queryKeys } });
    assert.equal(providerKey, queryKeys.profiles.localCurrentUser);
  });
  await test("Translation CSV normalizes Windows line endings without losing quotes or delimiters", () => {
    const cell = sourceFunction("scripts/i18n-source-inventory.cjs", "csvCell", {});
    assert.equal(cell('First, "line"\r\nSecond\rThird'), '"First, ""line""\nSecond\nThird"');
  });
  console.log(JSON.stringify({ passed: results.filter(r => r.status === "PASS").length, total: results.length, results }, null, 2));
  if (results.some(r => r.status !== "PASS")) process.exitCode = 1;
}
module.exports = { editor, screenCallback };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
