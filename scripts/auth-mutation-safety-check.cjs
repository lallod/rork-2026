const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function callback(file, name, globals) {
  const { node, source } = variableInitializer(root + file, name);
  const fn = ts.isCallExpression(node) ? node.arguments[0] : node;
  return evaluate(`module.exports = ${fn.getText(source)}`, 'callback.ts', { globals });
}
function sourceFunction(file, name, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(root + file, 'utf8'), ts.ScriptTarget.Latest, true);
  let target;
  const visit = node => { if (ts.isFunctionDeclaration(node) && node.name?.text === name) target = node; ts.forEachChild(node, visit); };
  visit(source); assert.ok(target, name);
  return evaluate(`module.exports = ${target.getText(source)}`, 'function.ts', { globals });
}
function fixture(options = {}) {
  const listeners = new Set(), calls = [];
  let generation = 0, session, apiToken, revision = 0, insertedProfile;
  const queue = loadSource(root + 'lib/auth/authMutations.ts');
  function change(id, event = id ? 'SIGNED_IN' : 'SIGNED_OUT') {
    generation += 1;
    session = id ? { user: { id, email: `${id}@example.test`, user_metadata: options.userMetadata ?? {} }, access_token: `token-${id}-${generation}` } : null;
    apiToken = session?.access_token ?? null; revision += 1;
    for (const listener of listeners) listener(event, session);
  }
  change('a');
  const supabase = { auth: {
    onAuthStateChange(fn) { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
    async getSession() { const value = session; await options.getSession?.(change); return { data: { session: value }, error: null }; },
    async getUser() { return { data: { user: session?.user }, error: null }; },
    async signOut({ scope }) { calls.push(['signOut', session?.user.id, scope]); await options.signOut?.(change); if (options.logoutError) return { error: new Error('offline') }; change(null); return { error: null }; },
    async signInWithPassword({ email }) { calls.push(['login', email]); await options.login?.(change); if (options.loginError) return { error: new Error('login failed') }; change(email); return { data: { user: session.user, session } }; },
    async signInWithIdToken({ token }) { change(token); return { data: { user: session.user, session } }; },
    async signUp({ email, options }) { change(email.split('@')[0]); session.user.user_metadata = options.data; return { data: { user: session.user, session } }; },
    async updateUser(attributes) { const id = session?.user.id; calls.push(['updateUser', id, attributes]); await options.update?.(change); return { data: { user: session?.user }, error: null }; },
    async exchangeCodeForSession(code) { change(code); const data = { user: session.user, session }; await options.exchange?.(change); return { data }; },
    async setSession() { change('recovery'); return { data: { user: session.user, session } }; },
  } };
  const clientFor = token => ({
    from(table) {
      const query = { operation: 'read', id: null,
        select() { return this; }, eq(key, value) { if (key === 'user_id') this.id = value; return this; },
        update(values) { this.operation = 'write'; this.updateValues = values; return this; },
        insert(values) { this.operation = 'write'; this.insertValues = values; this.id = values.user_id; return this; }, maybeSingle() { return this; },
        then(done, fail) { return (async () => {
          calls.push([table, this.operation, this.id, token]);
          if (this.updateValues) {
            calls.push(['profilePatch', this.id, this.updateValues]);
            if (options.enforceIdentityLock && Object.hasOwn(this.updateValues, 'display_name') && this.updateValues.display_name !== (options.profileName ?? this.id)) {
              return { data: null, error: Object.assign(new Error('Display name cannot be changed after registration.'), { code: '42501' }) };
            }
          }
          await options.profile?.(change, this.operation);
          if (this.insertValues) { insertedProfile = this.insertValues; calls.push(['profileInsert', this.insertValues]); }
          if (options.missingProfile && !insertedProfile) return { data: null, error: null };
          return { data: { user_id: this.id, display_name: options.profileName ?? insertedProfile?.display_name ?? this.id, role: options.profileRole ?? 'member', status: options.unavailable ? 'suspended' : 'active', completion_score: 80, profile_completed_at: '2026-09-13' }, error: options.profileError ? new Error('profile offline') : null };
        })().then(done, fail); },
      }; return query;
    },
    async rpc(name) { calls.push(['rpc', name, token]); await options.consent?.(change); return { data: options.emptyConsent ? null : { requires_consent: false } }; },
  });
  supabase.from = table => clientFor(apiToken).from(table);
  supabase.rpc = name => clientFor(apiToken).rpc(name);
  const clientModule = { supabase, createAccountSupabaseClient: clientFor, isSupabaseAuthEnabled: () => true };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': clientModule } });
  const legal = loadSource(root + 'lib/api/legal.ts', { imports: {
    'expo-constants': { default: {} }, 'react-native': { Platform: { OS: 'web' } }, '@/lib/legal/policies': loadSource(root + 'lib/legal/policies.ts'),
    '@/lib/supabase/client': clientModule, '@/lib/i18n': { getActiveLanguage: () => 'en' },
  } });
  const auth = loadSource(root + 'lib/supabase/auth.ts', { imports: {
    '@/lib/i18n': { getActiveLanguage: () => 'en' },
    '@/lib/supabase/client': clientModule, '@/lib/supabase/accountScope': scope, '@/lib/auth/authMutations': queue,
    'expo-auth-session/build/QueryParams': { getQueryParams: url => ({ params: Object.fromEntries(new URL(url).searchParams) }) },
    'react-native': { Platform: { OS: 'web' } }, '@/lib/api/legal': legal,
  }, globals: { process: { env: {} }, URL, setTimeout, clearTimeout } });
  const apiClient = {
    async setApiAuthToken(value) { apiToken = value; revision += 1; await options.persist?.(change); },
    async captureApiAuthScope() {
      const token = apiToken, captured = revision;
      return { token, isCurrent: () => revision === captured, async clear() { if (revision === captured) { apiToken = null; revision += 1; calls.push(['clear']); } } };
    },
  };
  const api = loadSource(root + 'lib/api/auth.ts', { globals: { setTimeout, clearTimeout }, imports: {
    '@/lib/auth/googleWebOAuth': { completeGoogleWebOAuth: async () => {
      if (!options.googleWebReturn) return null;
      change('a'); return { session, acceptLegalPolicies: false };
    } },
    '@/lib/privacy/localCleanupStatus': loadSource(root + 'lib/privacy/localCleanupStatus.ts'),
    '@/lib/events/localEventRecovery': { captureLocalEventRecoveryDeletion: () => async () => {} },
    '@/lib/stories/storyPublicationJournal': { captureStoryRecoveryDeletion: () => async () => {} },
    '@/lib/media/cameraInterruption': { captureCameraInterruptionDeletion: () => async () => {} },
    '@/lib/events/liveEventRecovery': { captureLiveEventRecoveryDeletion: () => async () => {} },
    '@/lib/services/liveServiceRecovery': { captureLiveServiceRecoveryDeletion: () => async () => {} },
    '@/lib/services/serviceMediaEditRecovery': { captureServiceMediaEditRecoveryDeletion: () => async () => {} },
    '@/lib/moderation/reportRecovery': { captureReportRecoveryDeletion: () => async () => {} },
    '@/lib/supabase/verificationAttempt': { captureVerificationRecoveryDeletion: () => async () => {} },
    '@/lib/messages/chatDraft': { captureChatDraftDeletion: () => async () => {} },
    '@/lib/messages/messageOutbox': { captureMessageOutboxDeletion: () => async () => {} },
    '@/lib/onboarding/onboardingDraft': { captureOnboardingDraftDeletion: () => async () => {} },
    '@/lib/api/client': apiClient, '@/lib/supabase/accountScope': scope, '@/lib/supabase/auth': auth, '@/lib/supabase/client': clientModule,
    '@/lib/payments/nativePurchases': { async disconnectNativePurchases(id, current) { calls.push(['purchases', id]); assert.equal(current(), true); await options.purchases?.(change); } },
    '@/lib/api/legal': legal, '@/lib/auth/passwordPolicy': { isAcceptableNewPassword: () => true },
  } });
  return { auth, api, queue, legal, scope, supabase, apiClient, calls, listeners, change, get session() { return session; }, get token() { return apiToken; } };
}
function restoreFixture(f) {
  const writes = [], attempt = { current: 1 }, mounted = { current: true };
  const globals = { mountedRef: mounted, restoreAttemptRef: attempt, ...f.apiClient, ...f.queue, ...f.scope, supabase: f.supabase,
    fetchSupabaseAuthUser: f.auth.fetchSupabaseAuthUser, signOutSupabase: f.auth.signOutSupabase,
    isSupabaseAuthEnabled: () => true, isSupabasePasswordRecoveryPage: false, ...loadSource(root + 'lib/auth/sessionRecovery.ts'),
    appRoleFromApiRole: value => value, resetAccess: () => writes.push(['reset']), adoptAuthenticatedUser: value => writes.push(['adopt', value]),
  };
  for (const name of ['HasLoadedStoredAccess', 'HasSessionRestoreError', 'RoleState', 'DataSourceModeState', 'HasLiveAuthSession', 'RequiresLegalConsent', 'VerifiedAuthUserId']) globals[`set${name}`] = value => writes.push([name, value]);
  return { writes, globals, attempt, mounted, restore: callback('contexts/AppAccessContext.tsx', 'restoreStoredAccess', globals) };
}
async function main() {
  await test('SDK sign-out HTTP cannot remove a later app password login', async () => {
    const gate = deferred(), f = fixture({ signOut: () => gate.promise });
    const logout = f.auth.signOutSupabase('a'); await tick();
    const login = f.auth.signInWithSupabaseEmail('b', 'fixture'); await tick();
    assert.equal(f.calls.some(c => c[0] === 'login'), false);
    gate.resolve(); await logout; await login;
    assert.equal(f.session.user.id, 'b'); assert.equal(f.listeners.size, 0);
  });
  await test('A failed queued mutation does not block the next login', async () => {
    const f = fixture();
    await assert.rejects(f.queue.runAuthMutation(async () => { throw new Error('failed'); }));
    await f.auth.signInWithSupabaseEmail('b', 'fixture'); assert.equal(f.session.user.id, 'b');
  });
  await test('waitForAuthMutations also waits for work appended while waiting', async () => {
    const f = fixture(), one = deferred(), two = deferred(); let completed = false;
    const first = f.queue.runAuthMutation(() => one.promise);
    const wait = f.queue.waitForAuthMutations().then(() => { completed = true; });
    const second = f.queue.runAuthMutation(() => two.promise); one.resolve(); await tick();
    assert.equal(completed, false); two.resolve(); await Promise.all([first, second, wait]); assert.equal(completed, true);
  });
  for (const replacement of ['b', 'round-trip', null]) await test(`Queued logout is inert after ${replacement}`, async () => {
    const f = fixture(), gate = deferred(); const busy = f.queue.runAuthMutation(() => gate.promise);
    const logout = f.auth.signOutSupabase('a'); await tick();
    f.change(replacement === 'round-trip' ? 'b' : replacement); if (replacement === 'round-trip') f.change('a');
    gate.resolve(); await busy; assert.equal(await logout, false);
    assert.equal(f.calls.some(c => c[0] === 'signOut'), false); assert.equal(f.listeners.size, 0);
  });
  for (const replacement of ['b', 'round-trip', null]) await test(`Purchase cleanup cannot sign out ${replacement}`, async () => {
    const gate = deferred(), f = fixture({ purchases: () => gate.promise });
    const pending = f.api.logoutLiveUser('a'); await tick();
    f.change(replacement === 'round-trip' ? 'b' : replacement); if (replacement === 'round-trip') f.change('a');
    const token = f.token; gate.resolve(); assert.equal(await pending, false);
    assert.equal(f.token, token); assert.equal(f.calls.some(c => c[0] === 'signOut'), false); assert.equal(f.listeners.size, 0);
  });
  await test('Successful logout keeps existing global scope and releases subscriptions', async () => {
    const f = fixture(); assert.equal(await f.api.logoutLiveUser('a'), true);
    assert.deepEqual(f.calls.find(c => c[0] === 'signOut'), ['signOut', 'a', 'global']); assert.equal(f.session, null); assert.equal(f.listeners.size, 0);
  });
  await test('Logout failure rejects instead of claiming success or clearing token', async () => {
    const f = fixture({ logoutError: true }), token = f.token;
    await assert.rejects(f.api.logoutLiveUser('a'), /offline/); assert.equal(f.token, token); assert.equal(f.listeners.size, 0);
  });
  await test('Stale confirmation never starts purchase cleanup', async () => {
    const f = fixture(); assert.equal(await f.api.logoutLiveUser('a', () => false), false); assert.equal(f.calls.length, 0);
  });
  await test('Queued metadata update cannot modify a replacement account', async () => {
    const f = fixture(), gate = deferred(); const busy = f.queue.runAuthMutation(() => gate.promise);
    const pending = f.auth.updateSupabaseAuthUser({ data: { display_name: 'A' } }, 'a').catch(error => error);
    await tick(); f.change('b'); gate.resolve(); await busy;
    assert.match((await pending).message, /Not signed in/); assert.equal(f.calls.some(c => c[0] === 'updateUser'), false);
  });
  for (const provider of ['email', 'google', 'apple']) {
    for (const replacement of ['b', 'round-trip']) await test(`${provider}: delayed rejected A profile cannot clear ${replacement}`, async () => {
      let switched = false;
      const f = fixture({ unavailable: true, profile(change) { if (!switched) { switched = true; change('b'); if (replacement === 'round-trip') change('a'); } } });
      const login = provider === 'email' ? f.api.loginLiveUser('a', 'fixture') : provider === 'google' ? f.api.loginWithGoogle('a') : f.api.loginWithApple('a', 'nonce');
      await assert.rejects(login, /Not signed in/);
      assert.equal(f.session.user.id, replacement === 'round-trip' ? 'a' : 'b');
      assert.equal(f.calls.some(c => c[0] === 'signOut' || c[0] === 'clear'), false); assert.equal(f.listeners.size, 0);
    });
    await test(`${provider}: valid own login still finalizes using pinned profile and consent`, async () => {
      const f = fixture();
      const result = await (provider === 'email' ? f.api.loginLiveUser('a', 'fixture') : provider === 'google' ? f.api.loginWithGoogle('a') : f.api.loginWithApple('a', 'nonce'));
      assert.equal(result.user.id, 'a'); assert.equal(result.user.onboardingComplete, true); assert.equal(f.listeners.size, 0);
      assert.ok(f.calls.filter(c => c[0] === 'profiles').every(c => c[3].startsWith('token-a')));
    });
  }
  for (const provider of ['google', 'apple']) {
    for (const profileName of ['Chosen KurdLove name', '', '  Original spacing  ']) {
      await test(`${provider}: existing locked profile name is never rewritten (${JSON.stringify(profileName)})`, async () => {
        const f = fixture({ profileName, userMetadata: { display_name: 'Different provider name' }, enforceIdentityLock: true });
        const result = await (provider === 'google' ? f.api.loginWithGoogle('a') : f.api.loginWithApple('a', 'nonce', 'Different Apple name'));
        assert.equal(result.user.id, 'a');
        const patches = f.calls.filter(call => call[0] === 'profilePatch');
        assert.equal(patches.length, 1);
        assert.equal(Object.hasOwn(patches[0][2], 'display_name'), false);
        assert.equal(patches[0][2].email, 'a@example.test');
        assert.equal(f.calls.some(call => call[0] === 'signOut'), false);
        assert.equal(f.listeners.size, 0);
      });
    }
    await test(`${provider}: privileged existing profiles also receive no name change`, async () => {
      const f = fixture({ profileName: 'Existing administrator', profileRole: 'super_admin', userMetadata: { name: 'Google name', full_name: 'Apple name' } });
      const result = await (provider === 'google' ? f.api.loginWithGoogle('a') : f.api.loginWithApple('a', 'nonce', 'Apple name'));
      assert.equal(result.user.role, 'super_admin');
      assert.ok(f.calls.filter(call => call[0] === 'profilePatch').every(call => !Object.hasOwn(call[2], 'display_name')));
    });
    await test(`${provider}: first registration still inserts its initial name with consent`, async () => {
      const f = fixture({ missingProfile: true, userMetadata: { name: 'New Google name' } });
      const result = await (provider === 'google' ? f.api.loginWithGoogle('a', true) : f.api.loginWithApple('a', 'nonce', 'New Apple name', true));
      const inserts = f.calls.filter(call => call[0] === 'profileInsert');
      assert.equal(inserts.length, 1);
      assert.equal(inserts[0][1].display_name, provider === 'google' ? 'New Google name' : 'New Apple name');
      assert.equal(inserts[0][1].status, 'incomplete');
      assert.equal(result.user.id, 'a');
      assert.equal(f.calls.some(call => call[0] === 'profilePatch'), false);
    });
    await test(`${provider}: missing profile still requires registration consent`, async () => {
      const f = fixture({ missingProfile: true });
      await assert.rejects(provider === 'google' ? f.api.loginWithGoogle('a') : f.api.loginWithApple('a', 'nonce'), /Choose Create account/);
      assert.equal(f.calls.some(call => call[0] === 'profileInsert' || call[0] === 'profilePatch'), false);
      assert.deepEqual(f.calls.find(call => call[0] === 'signOut'), ['signOut', 'a', 'local']);
    });
  }
  await test('Google web return shares the locked-identity-safe finalizer', async () => {
    const f = fixture({ googleWebReturn: true, profileName: 'Chosen KurdLove name', userMetadata: { name: 'Google name' }, enforceIdentityLock: true });
    const result = await f.api.finishGoogleWebOAuth('https://example.test/auth?provider=google', () => true);
    assert.equal(result.user.id, 'a');
    assert.equal(result.user.displayName, 'Chosen KurdLove name');
    assert.ok(f.calls.filter(call => call[0] === 'profilePatch').every(call => !Object.hasOwn(call[2], 'display_name')));
  });
  await test('Rejected current account uses local cleanup, not global revocation', async () => {
    const f = fixture({ unavailable: true }); await assert.rejects(f.api.loginLiveUser('a', 'fixture'), /unavailable/);
    assert.deepEqual(f.calls.find(c => c[0] === 'signOut'), ['signOut', 'a', 'local']); assert.equal(f.listeners.size, 0);
  });
  for (const phase of ['success', 'consent', 'metadata']) await test(`Email registration ${phase}: own profile, consent and metadata stay bound`, async () => {
    const f = fixture({ consent: phase === 'consent' ? change => change('b') : undefined, update: phase === 'metadata' ? change => change('b') : undefined });
    const pending = f.api.registerLiveUser('a@example.test', 'fixture-password', 'A', 'female', { acceptLegalPolicies: true, acceptSensitiveData: true });
    if (phase === 'success') assert.equal((await pending).session.user.id, 'a');
    else { await assert.rejects(pending, /Not signed in/); assert.equal(f.session.user.id, 'b'); assert.equal(f.calls.some(c => c[0] === 'signOut'), false); }
    assert.equal(f.listeners.size, 0);
  });
  for (const stale of [false, true]) await test(`Legal consent ${stale ? 'ignores account switch' : 'completes only for its account'}`, async () => {
    const f = fixture({ consent: stale ? change => change('b') : undefined }), calls = [];
    const globals = { canAccept: true, pending: { current: false }, account: { isCurrent: () => f.session?.user.id === 'a' }, userId: 'a', ...f.scope,
      createAccountSupabaseClient: token => ({ rpc: name => f.supabase.rpc(name) }), ...f.legal, fetchSupabaseAuthUser: f.auth.fetchSupabaseAuthUser,
      setIsBusy: value => calls.push(['busy', value]), setStatus: value => calls.push(['status', value]), markLegalConsentComplete: () => calls.push(['accepted']), router: { replace: () => calls.push(['navigate']) },
    };
    const accept = callback('app/legal-consent.tsx', 'handleAccept', globals); const first = accept(); await accept(); await first;
    assert.equal(calls.some(c => c[0] === 'accepted'), !stale); assert.equal(calls.some(c => c[0] === 'navigate'), !stale); assert.equal(f.listeners.size, 0);
  });
  await test('Ordinary auth-user reads have no logout side effect', async () => {
    const f = fixture({ unavailable: true }); await assert.rejects(f.api.fetchLiveAuthUser(), /unavailable/);
    assert.equal(f.calls.some(c => c[0] === 'signOut'), false);
  });
  await test('Missing legal consent response fails closed', async () => {
    const f = fixture({ emptyConsent: true }); await assert.rejects(f.auth.fetchSupabaseAuthUser(), /verify legal consent/); assert.equal(f.listeners.size, 0);
  });
  await test('Account switch during consent read cannot return mixed identity', async () => {
    const f = fixture({ consent: change => change('b') }); await assert.rejects(f.auth.fetchSupabaseAuthUser('a'), /Not signed in/); assert.equal(f.listeners.size, 0);
  });
  await test('Recovery returns the link account ID and refuses a later account password update', async () => {
    const f = fixture(); const id = await f.auth.completeSupabasePasswordRecovery('https://example.test/auth?mode=recovery&code=a');
    assert.equal(id, 'a'); f.change('b'); await assert.rejects(f.auth.updateSupabasePassword('fixture', id), /Not signed in/);
    assert.equal(f.calls.some(c => c[0] === 'updateUser'), false);
  });
  await test('Apple code exchange returns its own session, not a replacement session', async () => {
    const f = fixture({ exchange: change => change('b') });
    const session = await f.auth.completeSupabaseAppleOAuth('https://example.test/auth?provider=apple&code=a');
    assert.equal(session.user.id, 'a'); assert.equal(f.session.user.id, 'b');
  });
  await test('Apple web finalization rejects a replacement account after code exchange', async () => {
    const f = fixture({ exchange: change => change('b') });
    await assert.rejects(f.api.finishAppleWebOAuth('https://example.test/auth?provider=apple&code=a'), /Not signed in/);
    assert.equal(f.session.user.id, 'b'); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Apple web code exchange still finalizes its matching account', async () => {
    const f = fixture();
    const result = await f.api.finishAppleWebOAuth('https://example.test/auth?provider=apple&code=a');
    assert.equal(result.user.id, 'a'); assert.equal(f.listeners.size, 0);
  });
  await test('Null restoration never calls signOut', async () => {
    const f = fixture(); f.change(null); const r = restoreFixture(f); await r.restore();
    assert.ok(r.writes.some(c => c[0] === 'reset')); assert.equal(f.calls.some(c => c[0] === 'signOut'), false);
  });
  for (const phase of ['profile', 'consent', 'persist']) await test(`Restoration cannot adopt stale A after ${phase}`, async () => {
    const gate = deferred(), f = fixture({ [phase]: () => gate.promise }), r = restoreFixture(f);
    const pending = r.restore(); await tick(); f.change('b'); r.attempt.current += 1; gate.resolve(); await pending;
    assert.equal(r.writes.some(c => c[0] === 'adopt' || c[0] === 'reset'), false); assert.equal(f.session.user.id, 'b'); assert.equal(f.listeners.size, 0);
  });
  await test('Unmounted restoration cannot publish identity or cleanup', async () => {
    const gate = deferred(), f = fixture({ profile: () => gate.promise }), r = restoreFixture(f);
    const pending = r.restore(); await tick(); r.mounted.current = false; gate.resolve(); await pending;
    assert.equal(r.writes.some(c => c[0] === 'adopt' || c[0] === 'reset'), false); assert.equal(f.listeners.size, 0);
  });
  await test('Current unavailable account is locally signed out by restoration', async () => {
    const f = fixture({ unavailable: true }), r = restoreFixture(f); await r.restore();
    assert.deepEqual(f.calls.find(c => c[0] === 'signOut'), ['signOut', 'a', 'local']); assert.equal(f.listeners.size, 0);
  });
  await test('Temporary restoration failure preserves session and reports retryable error', async () => {
    const f = fixture({ profileError: true }), r = restoreFixture(f); await r.restore();
    assert.ok(r.writes.some(c => c[0] === 'HasSessionRestoreError' && c[1] === true)); assert.equal(f.session.user.id, 'a');
  });
  await test('Valid restoration adopts matching user only after token persistence', async () => {
    const gate = deferred(), f = fixture({ persist: () => gate.promise }), r = restoreFixture(f);
    const pending = r.restore(); await tick(); assert.equal(r.writes.some(c => c[0] === 'adopt'), false);
    gate.resolve(); await pending; assert.ok(r.writes.some(c => c[0] === 'adopt' && c[1] === 'a')); assert.equal(f.listeners.size, 0);
  });
  for (const outcome of ['success', 'failure', 'stale', 'cancelled', 'local']) await test(`Logout screen: ${outcome}, double press, success-only navigation`, async () => {
    const gate = deferred(), calls = []; let current = true, confirm;
    const globals = { isConfirmingAction: false, logoutPending: { current: false }, isLiveMode: outcome !== 'local', liveCurrentUserId: 'a',
      Haptics: { impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 'light' } },
      settingsAccount: { isCurrent: () => current }, setPendingConfirmAction: value => { confirm = value.onConfirm; },
      setIsConfirmingAction: value => calls.push(['busy', value]), setSettingsNotice: value => calls.push(['notice', value]),
      queryClient: { clear: () => calls.push(['clear']) }, router: { replace: value => calls.push(['navigate', value]) },
      unregisterForPushNotifications: async () => {}, clearStoredPushRegistration: async () => {},
      async logoutLiveUser(id, isCurrent) { calls.push(['logout', id]); assert.equal(isCurrent(), true); await gate.promise; if (outcome === 'failure') throw new Error('offline'); return outcome !== 'cancelled'; },
    };
    sourceFunction('app/(tabs)/profile/settings.tsx', 'handleSettingsItemPress', globals)('Log Out', 'action');
    confirm(); confirm(); await tick(); if (outcome === 'stale') current = false; gate.resolve(); await tick();
    assert.equal(calls.filter(c => c[0] === 'logout').length, outcome === 'local' ? 0 : 1);
    assert.equal(calls.some(c => c[0] === 'navigate'), ['success', 'local'].includes(outcome));
    assert.equal(calls.some(c => c[0] === 'notice'), outcome === 'failure');
    assert.equal(calls.some(c => c[0] === 'clear'), outcome === 'local');
  });
  for (const outcome of ['success', 'failure', 'stale', 'wrong-result']) await test(`Legacy profile caller ${outcome} is account-bound with pure state updates`, async () => {
    let current = true; const gate = deferred(), calls = [], base = { id: 'a', bio: 'before' };
    const globals = { usingLiveData: true, account: { isCurrent: () => current }, authUserId: 'a', dataSourceMode: 'live', mutationRevision: { current: 0 },
      currentUserOverrideForMode: null, liveCurrentUser: base, localCurrentUser: null, queryKeys: { profiles: { currentUser: ['current'], live: ['profiles'] } },
      isSameLiveUserId: (a, b) => a === b, queryClient: { getQueryData: () => base, setQueryData: (...args) => calls.push(['cache', ...args]), invalidateQueries: async () => calls.push(['invalidate']) },
      setCurrentUserOverride: value => { assert.equal(typeof value, 'object'); calls.push(['state', value]); },
      async updateLiveCurrentUserProfile(updates, id, isCurrent) { calls.push(['save', id]); assert.equal(isCurrent(), true); await gate.promise; if (outcome === 'failure') throw new Error('offline'); return { ...base, ...updates, id: outcome === 'wrong-result' ? 'b' : 'a' }; },
    };
    callback('contexts/AppDataContext.tsx', 'updateCurrentUser', globals)({ bio: 'after' });
    assert.equal(calls.filter(c => c[0] === 'save').length, 1);
    const before = calls.length; if (outcome === 'stale') current = false; gate.resolve(); await tick();
    if (outcome === 'stale' || outcome === 'wrong-result') assert.equal(calls.length, before);
    else assert.ok(calls.some(c => c[0] === 'cache' && c[2].bio === (outcome === 'success' ? 'after' : 'before')));
  });
  for (const phase of ['photos', 'profile', 'draft', 'success']) await test(`Onboarding save ignores stale ${phase} and double submit`, async () => {
    let current = true; const calls = [], gate = deferred();
    const photoRetryState = { ownerId: 'a', uploads: new Map() };
    const globals = { ...require('./lib/picked-image-owner-fixture.cjs').imageOwner(), canSave: true, isSaving: false, savePending: { current: false }, pickerPending: { current: false }, profileSaved: { current: false }, draftStorageAvailable: { current: true }, account: { isCurrent: () => current }, authUserId: 'a', profile: { id: 'a', avatar: '' }, photoList: ['photo'],
      photoRetryState, joinList: items => items.join(','), setPhotos: value => calls.push(['retry-photos', value]),
      setIsSaving: value => calls.push(['busy', value]), setStatus: value => calls.push(['status', value]), setActiveStep: () => calls.push(['step']),
      makePayload: () => ({ bio: 'new' }), isSupabaseAuthEnabled: () => true,
      async replaceSupabaseProfilePhotos(id, photos, progress, retry, state) {
        assert.equal(id, 'a'); assert.deepEqual(photos, ['photo']); assert.strictEqual(state, photoRetryState);
        calls.push(['photos']); await gate.promise; if (phase === 'photos') current = false;
        progress(1, 1); retry(['uploaded']); return ['uploaded'];
      },
      async updateLiveCurrentUserProfile(payload, id, isCurrent) { assert.equal(id, 'a'); assert.equal(isCurrent(), true); calls.push(['profile']); if (phase === 'profile') current = false; return { ...payload, id: 'a' }; },
      queryClient: { setQueryData: () => calls.push(['cache']), invalidateQueries: async () => {} }, queryKeys: { profiles: { currentUser: ['current'], live: ['profiles'] } },
      draftSession: { async retire() { calls.push(['draft']); if (phase === 'draft') current = false; } }, router: { replace: () => calls.push(['navigate']) },
    };
    const save = callback('app/onboarding-profile.tsx', 'saveProfile', globals); const first = save(); await save(); gate.resolve(); await first;
    assert.equal(calls.filter(c => c[0] === 'photos').length, 1);
    assert.deepEqual(calls.filter(c => c[0] === 'status' && c[1] !== null).map(c => c[1]), phase === 'photos' ? [] : ['Uploaded 1/1 profile photos.']);
    assert.equal(calls.some(c => c[0] === 'retry-photos'), phase !== 'photos');
    assert.equal(calls.some(c => c[0] === 'profile'), phase !== 'photos');
    assert.equal(calls.some(c => c[0] === 'cache'), phase === 'success');
    assert.equal(calls.some(c => c[0] === 'navigate'), phase === 'success');
  });
  await test('Onboarding save cannot start while picker is pending before rerender', async () => {
    const save = callback('app/onboarding-profile.tsx', 'saveProfile', {
      canSave: true, isSaving: false, savePending: { current: false }, pickerPending: { current: true },
    });
    await save();
  });
  for (const outcome of ['success', 'stale', 'cancel', 'error', 'stale-error']) await test(`Onboarding picker: ${outcome} and same-render double tap`, async () => {
    let current = true; const calls = [], gate = deferred();
    const pending = { current: false };
    const globals = { ...require('./lib/picked-image-owner-fixture.cjs').imageOwner(), pickerPending: pending, savePending: { current: false }, isPickingPhotos: false, isSaving: false,
      account: { isCurrent: () => current }, MAX_ONBOARDING_PHOTOS: 6, photoList: ['existing'],
      setIsPickingPhotos: value => calls.push(['busy', value]), setPhotos: value => calls.push(['photos', value]), joinList: items => items.join(','),
      showAppAlert: () => { throw Error('Unexpected alert'); },
      pickImageUris: async options => { calls.push(['pick']); assert.equal(options.isCurrent(), true); await gate.promise;
        assert.equal(options.isCurrent(), current);
        if (outcome.endsWith('error')) throw Error('Injected picker failure');
        return outcome === 'cancel' ? [] : ['new']; },
    };
    const pick = callback('app/onboarding-profile.tsx', 'pickProfilePhotos', globals);
    const first = pick(); await pick();
    assert.equal(calls.filter(c => c[0] === 'pick').length, 1); assert.equal(pending.current, true);
    if (outcome.startsWith('stale')) current = false;
    gate.resolve();
    if (outcome.endsWith('error')) await assert.rejects(first, /Injected/); else await first;
    assert.equal(pending.current, false);
    assert.equal(calls.some(c => c[0] === 'photos'), outcome === 'success');
    assert.equal(calls.some(c => c[0] === 'busy' && c[1] === false), current);
    if (outcome === 'success') assert.ok(calls.some(c => c[0] === 'photos' && c[1] === 'existing,new'));
  });
  await test('All app SDK session writes are confined to queued auth adapters', () => {
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(`${dir}/${item.name}`) : [`${dir}/${item.name}`]);
    const files = ['app', 'contexts', 'components', 'lib'].flatMap(dir => walk(root + dir)).filter(file => /\.tsx?$/.test(file));
    const webAdapter = root + 'lib/auth/googleWebOAuth.web.ts';
    const source = ts.createSourceFile(webAdapter, fs.readFileSync(webAdapter, 'utf8'), ts.ScriptTarget.Latest, true);
    let webWrites = 0;
    function visit(node) {
      if (ts.isCallExpression(node) && /^supabase\.auth\.(signOut|updateUser|signInWith\w+|signUp|setSession|exchangeCodeForSession)$/.test(node.expression.getText(source))) {
        webWrites += 1;
        assert.equal(node.expression.getText(source), 'supabase.auth.setSession');
        let parent = node.parent, queued = false;
        while (parent) {
          if (ts.isCallExpression(parent) && parent.expression.getText(source) === 'runAuthMutation') queued = true;
          parent = parent.parent;
        }
        assert.equal(queued, true, 'Google web session adoption must stay inside the shared mutation queue');
      }
      ts.forEachChild(node, visit);
    }
    visit(source); assert.equal(webWrites, 1);
    const bad = files.filter(file => file !== webAdapter && !file.endsWith('/lib/supabase/auth.ts') && /supabase\.auth\.(signOut|updateUser|signInWith\w+|signUp|setSession|exchangeCodeForSession)\s*\(/.test(fs.readFileSync(file, 'utf8')));
    assert.deepEqual(bad, []);
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', checks: results.length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
