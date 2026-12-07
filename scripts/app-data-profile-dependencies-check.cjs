const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const app = 'rork-2026-main/expo/';
const { queryKeys } = loadSource(app + 'lib/api/queryKeys.ts');
const querySlots = new Map([
  queryKeys.profiles.live, queryKeys.profiles.currentUser,
  ['profiles', 'local'], queryKeys.profiles.localCurrentUser,
].map((key, index) => [JSON.stringify(key), index]));
const results = [];
const forbidden = () => { throw new Error('This check must not perform storage or network operations'); };
const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));

// Execute the actual context with persistent hook slots and isolated query results.
// This models dependency identity, not a React renderer or a native device.
function fixture(mode = 'live') {
  const slots = [], options = [], effects = [];
  let index = 0, queryIndex = 0, dirty = false, factory;
  const queries = Array.from({ length: 4 }, () => ({ data: undefined, isLoading: false, isError: false, error: null }));
  const access = { dataSourceMode: mode, authUserId: 'u1', hasLiveAuthSession: true, hasLoadedStoredAccess: true, requiresLegalConsent: false, role: 'member', setRole: value => { access.role = value; } };
  const navigation = { pathname: '/swipe' };
  const account = { mode, isCurrent: () => true };
  const react = {
    useState(initial) {
      const i = index++;
      if (!slots[i]) slots[i] = { value: initial, set(next) {
        const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; }
      } };
      return [slots[i].value, slots[i].set];
    },
    useRef(value) { return slots[index++] ??= { current: value }; },
    useMemo(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, value: fn() }; return slots[i].value; },
    useCallback(fn, deps) { return react.useMemo(() => fn, deps); },
    useEffect(fn, deps) { const i = index++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn); } },
  };
  const queryClient = {};
  loadSource(app + 'contexts/AppDataContext.tsx', { imports: {
    react,
    'expo-router': { usePathname: () => navigation.pathname },
    '@nkzw/create-context-hook': { default: fn => { factory = fn; return [null, null]; } },
    '@tanstack/react-query': { useQueryClient: () => queryClient, useQuery: value => {
      const slot = querySlots.get(JSON.stringify(value.queryKey));
      assert.notEqual(slot, undefined, 'Unexpected query key');
      queryIndex++; options[slot] = value; return queries[slot];
    } },
    '@/contexts/AppAccessContext': { useAppAccess: () => access },
    '@/lib/api/queryKeys': { queryKeys },
    '@/lib/api/userIds': loadSource(app + 'lib/api/userIds.ts'),
    '@/lib/api/profiles': { fetchLiveProfiles: forbidden, fetchLiveCurrentUser: forbidden, updateLiveCurrentUserProfile: forbidden },
    '@/lib/profiles/localCurrentUser': { fetchLocalCurrentUser: forbidden, saveLocalCurrentUser: forbidden },
    '@/lib/profiles/localProfiles': { fetchLocalProfiles: forbidden },
    '@/lib/profiles/currentProfileLoad': loadSource(app + 'lib/profiles/currentProfileLoad.ts', { globals: { Error, AbortController, setTimeout, clearTimeout } }),
    '@/lib/settings/useSettingsAccount': { useSettingsAccount: () => account },
  }, globals: { Error } });
  return { queries, options, access, navigation,
    render() {
      let result, renders = 0;
      do {
        assert.ok(renders++ < 10, 'Context must settle without a render loop');
        index = queryIndex = 0; dirty = false; account.mode = access.dataSourceMode;
        result = factory();
        assert.equal(queryIndex, 4, 'All four unconditional query hooks must remain');
        for (const effect of effects.splice(0)) effect();
      } while (dirty);
      return result;
    },
  };
}

function test(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}

for (const mode of ['live', 'local']) {
  const selected = mode === 'live' ? 0 : 2, inactive = mode === 'live' ? 2 : 0;
  test(`${mode}: absent profiles stay stable across renders and inactive query updates`, () => {
    const f = fixture(mode), first = f.render();
    assert.equal(first.profiles.length, 0);
    for (let i = 0; i < 3; i++) {
      f.queries[inactive].data = [{ id: `inactive-${i}` }];
      const next = f.render();
      assert.strictEqual(next.profiles, first.profiles, 'Empty list identity changed');
      assert.strictEqual(next.allProfiles, first.allProfiles, 'Derived list identity changed');
      assert.strictEqual(next.getUserById, first.getUserById, 'Lookup identity changed');
      assert.strictEqual(next, first, 'Unchanged context identity changed');
    }
  });
  test(`${mode}: loaded, changed and cleared profiles reach the list and lookup`, () => {
    const f = fixture(mode), self = { id: 'u1', name: 'Self' }, other = { id: 'u2', name: 'Before' };
    const rows = Object.freeze([self, other]);
    f.queries[selected + 1].data = self; f.queries[selected].data = rows;
    const first = f.render();
    assert.strictEqual(first.profiles, rows);
    assert.deepEqual(Array.from(first.allProfiles, row => row.id), ['u1', 'u2']);
    assert.strictEqual(first.getUserById('1'), other);
    assert.strictEqual(first.getUserById('me'), self);
    assert.strictEqual(f.render(), first);
    const updated = { ...other, name: 'After' };
    f.queries[selected].data = Object.freeze([updated]);
    const next = f.render();
    assert.notStrictEqual(next, first); assert.strictEqual(next.getUserById('u2'), updated);
    f.queries[selected].data = undefined;
    const cleared = f.render();
    assert.equal(cleared.profiles.length, 0); assert.equal(cleared.getUserById('u2'), undefined);
    assert.strictEqual(f.render(), cleared);
  });
  test(`${mode}: loading and errors update without reconstructing the empty list`, () => {
    const f = fixture(mode), first = f.render();
    f.queries[selected].isLoading = true;
    const loading = f.render();
    assert.equal(loading.isLoading, true); assert.strictEqual(loading.profiles, first.profiles);
    f.queries[selected].isLoading = false; f.queries[selected].isError = true;
    f.queries[selected].error = new Error('Selected query failed');
    const failed = f.render();
    assert.equal(failed.isError, true); assert.equal(failed.errorMessage, 'Selected query failed');
    assert.strictEqual(failed.profiles, first.profiles);
    f.queries[selected].isError = false; f.queries[selected].error = null;
    assert.equal(f.render().errorMessage, null);
  });
}

test('Mode switches select the correct source and preserve query activation guards', () => {
  const f = fixture(), live = [{ id: 'u2' }], local = [{ id: 'u3' }];
  f.queries[1].data = { id: 'u1' };
  f.queries[0].data = live; f.queries[2].data = local;
  assert.strictEqual(f.render().profiles, live);
  assert.deepEqual(f.options.map(row => row.enabled), [true, true, false, false]);
  f.access.dataSourceMode = 'local';
  const switched = f.render();
  assert.strictEqual(switched.profiles, local); assert.equal(switched.getUserById('u2'), undefined);
  assert.deepEqual(f.options.map(row => row.enabled), [false, false, true, true]);
  f.access.dataSourceMode = 'live'; f.access.hasLiveAuthSession = false; f.render();
  assert.deepEqual(f.options.map(row => row.enabled), [false, false, false, false]);
});

test('Cold startup prioritizes the current profile before discovery', () => {
  const f = fixture(); f.queries[1].isLoading = true;
  const state = f.render();
  assert.equal(state.isCurrentUserLoading, true);
  assert.equal(f.options[1].enabled, true);
  assert.equal(f.options[0].enabled, false, 'Discovery competed with the initial private profile load');
});
test('A failed initial profile does not launch a duplicate profile through discovery', () => {
  const f = fixture(); f.queries[1].isError = true; f.queries[1].error = new Error('Could not load profile');
  assert.equal(f.render().isCurrentUserError, true);
  assert.equal(f.options[0].enabled, false);
});
test('Another account cached profile cannot unlock discovery', () => {
  const f = fixture(); f.queries[1].data = { id: 'u2' };
  f.render(); assert.equal(f.options[0].enabled, false);
});
test('An account switch waits for the new account profile before discovery resumes', () => {
  const f = fixture(); f.queries[1].data = { id: 'u1' }; f.render();
  assert.equal(f.options[0].enabled, true);
  f.access.authUserId = 'u2'; f.render(); assert.equal(f.options[0].enabled, false);
  f.queries[1].data = { id: 'u2' }; f.render(); assert.equal(f.options[0].enabled, true);
});
test('A matching profile keeps discovery available during background refresh errors', () => {
  const f = fixture(); f.queries[1].data = { id: 'u1' }; f.render();
  f.queries[1].isError = true; f.queries[1].error = new Error('Could not load profile');
  assert.equal(f.render().isCurrentUserError, false); assert.equal(f.options[0].enabled, true);
});
test('Missing authenticated identity cannot unlock discovery from cached data', () => {
  const f = fixture(); f.queries[1].data = { id: 'u1' }; f.access.authUserId = null;
  f.render(); assert.equal(f.options[0].enabled, false);
});
test('Current-user overrides cannot survive an account switch or logout', () => {
  const f = fixture(), first = { id: 'u1' }, second = { id: 'u2' };
  f.queries[1].data = first; assert.strictEqual(f.render().getUserById('me'), first);
  f.access.authUserId = 'u2';
  assert.equal(f.render().getUserById('me'), undefined);
  f.queries[1].data = second;
  assert.strictEqual(f.render().getUserById('me'), second);
  f.access.hasLiveAuthSession = false;
  assert.equal(f.render().getUserById('me'), undefined);
});
test('A failed first profile load leaves loading, exposes its error and recovers with the correct account', () => {
  const f = fixture();
  f.queries[1].isLoading = true;
  assert.equal(f.render().isCurrentUserLoading, true);
  f.queries[1].isLoading = false;
  f.queries[1].isError = true;
  f.queries[1].error = new Error('Could not load profile');
  const failed = f.render();
  assert.equal(failed.isCurrentUserLoading, false);
  assert.equal(failed.isCurrentUserError, true);
  assert.equal(failed.errorMessage, 'Could not load profile');
  assert.equal(failed.currentUser.id, '__live_current_user_unavailable__');
  f.queries[1].isError = false; f.queries[1].error = null;
  f.queries[1].data = { id: 'u1' };
  const recovered = f.render();
  assert.equal(recovered.isCurrentUserError, false);
  assert.equal(recovered.errorMessage, null);
  assert.equal(recovered.currentUser.id, 'u1');
});

test('A failed background profile refresh preserves the already loaded matching account', () => {
  const f = fixture();
  f.queries[1].data = { id: 'u1' }; f.render();
  f.queries[1].isError = true;
  f.queries[1].error = new Error('Could not load profile');
  const state = f.render();
  assert.equal(state.currentUser.id, 'u1');
  assert.equal(state.isCurrentUserLoading, false);
  assert.equal(state.isCurrentUserError, false);
  f.access.authUserId = 'u2';
  assert.equal(f.render().currentUser.id, '__live_current_user_unavailable__');
});

test('Empty fallback lists are not shared between provider instances', () => {
  assert.notStrictEqual(fixture().render().profiles, fixture().render().profiles);
});

for (const mode of ['live', 'local']) {
  for (const pathname of ['/auth', '/welcome']) {
    test(`${mode}: ${pathname} has a stable empty context without queries or cached profile disclosure`, () => {
      const f = fixture(mode), selected = mode === 'live' ? 0 : 2;
      f.queries[selected].data = [{ id: 'u2' }];
      f.queries[selected + 1].data = { id: 'u1' };
      f.render();
      f.navigation.pathname = pathname;
      const state = f.render();
      assert.deepEqual(f.options.map(row => row.enabled), [false, false, false, false]);
      assert.equal(state.profiles.length, 0);
      assert.equal(state.currentUser.id, '__live_current_user_unavailable__');
      assert.equal(state.isLoading, false);
      f.navigation.pathname = '/swipe';
      assert.equal(f.render().currentUser.id, 'u1');
    });
  }
  for (const gate of ['hasLoadedStoredAccess', 'requiresLegalConsent']) {
    test(`${mode}: ${gate} blocks all data queries and cached profile disclosure`, () => {
      const f = fixture(mode), selected = mode === 'live' ? 0 : 2;
      f.queries[selected].data = [{ id: 'u2' }];
      f.queries[selected + 1].data = { id: 'u1' };
      f.render(); f.access[gate] = gate === 'requiresLegalConsent';
      const state = f.render();
      assert.deepEqual(f.options.map(row => row.enabled), [false, false, false, false]);
      assert.equal(state.profiles.length, 0);
      assert.equal(state.currentUser.id, '__live_current_user_unavailable__');
    });
  }
}

const failed = results.filter(row => row.status === 'FAIL').length;
console.log(JSON.stringify({ check: 'app-data-profile-dependencies', scope: 'Actual context source; simulated hook/query lifecycle; no native or live operations', passed: results.length - failed, failed, results }, null, 2));
process.exitCode = failed ? 1 : 0;
