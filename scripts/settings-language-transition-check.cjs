const fs = require('node:fs'), assert = require('node:assert/strict');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/settings-detail.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let hydration;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(source) === 'useEffect'
    && node.arguments[0]?.getText(source).includes('const savedLanguage:')) hydration = node;
  ts.forEachChild(node, visit);
}
visit(source); assert(hydration);
const checks = [];
async function check(name, run) { try { await run(); checks.push({ name, status: 'PASS' }); } catch (error) { checks.push({ name, status: 'FAIL', message: error.message }); } }
const noop = () => {};
function hydrate({ language = 'en', saving = false, fetching = false, local = 'ckb' } = {}) {
  const updates = [], global = {
    preferencesQuery: { data: { language }, isFetching: fetching }, isSavingPreferences: saving,
    setInterfaceLanguage: value => updates.push(value), normalizeAppLanguage: value => value,
    DEFAULT_LANGUAGE_EXTRAS: {}, visibilityFromApi: value => value, messagePermissionFromApi: value => value,
  };
  for (const name of ['setKurdishVariant', 'setContentLanguage', 'setAutoTranslate', 'setCity', 'setVisibility', 'setAgeRange', 'setDistance', 'setGenderPreference', 'setIntent', 'setMessagePermission', 'setNotificationPrefs', 'setHiddenProfileIds', 'setBlockedProfileIds']) global[name] = noop;
  const api = evaluate('export const run = ' + hydration.arguments[0].getText(source), file, { globals: global });
  api.run(); return { updates, language: updates.at(-1) ?? local };
}
function options(name, globals) {
  const value = variableInitializer(file, name);
  return evaluate('export const value = ' + value.node.getText(value.source), file, { globals: { useQuery: x => x, useMutation: x => x, ...globals } }).value;
}
function mutation(overrides = {}) {
  const calls = [], account = { userId: 'fixture-a', isCurrent: () => true };
  const globals = {
    preferencesQueryKey: ['preferences', 'fixture-a'],
    queryClient: { cancelQueries: async () => calls.push('cancel'), setQueryData: (...args) => calls.push(['cache', ...args]) },
    updateLiveUserPreferences: async updates => { calls.push('write'); return { language: updates.language, profileVisibility: 'everyone' }; },
    queryKeys: { profiles: { currentUser: ['profile'] } }, updateCurrentUserVisibility: noop, setSaveNotice: noop, setPreferencePending: noop,
    ...overrides,
  };
  return { calls, account, api: options('preferencesMutation', globals), globals };
}
async function main() {
  await check('Idle confirmed server language is applied', () => assert.equal(hydrate({ language: 'en' }).language, 'en'));
  await check('Late old preference response cannot replace an in-flight Sorani choice', () => assert.equal(hydrate({ saving: true }).language, 'ckb'));
  await check('Cached language is not applied while a current read is fetching', () => assert.equal(hydrate({ fetching: true }).language, 'ckb'));
  await check('Settled current Sorani result is applied', () => assert.equal(hydrate({ language: 'ckb', local: 'en' }).language, 'ckb'));
  await check('Hydration reruns after pending or fetching state changes', () => {
    const deps = hydration.arguments[1].elements.map(n => n.getText(source));
    assert(deps.includes('isSavingPreferences')); assert(deps.includes('preferencesQuery.isFetching'));
  });
  await check('Preference queries pause during writes without bypassing identity gating', () => {
    for (const [saving, loading, id, enabled] of [[true, false, 'fixture-a', false], [false, true, 'fixture-a', false], [false, false, '', false], [false, false, 'fixture-a', true]]) {
      assert.equal(options('preferencesQuery', { preferencesQueryKey: ['preferences'], isLiveMode: true, isSavingPreferences: saving, isCurrentUserLoading: loading, liveCurrentUserId: id }).enabled, enabled);
    }
  });
  await check('Preference mutation uses its account-scoped query key', () => assert.deepEqual(Array.from(mutation().api.mutationKey), ['preferences', 'fixture-a']));
  await check('Old reads are cancelled before the preference write', async () => {
    const f = mutation(); await f.api.mutationFn({ updates: { language: 'ckb' }, account: f.account });
    assert.deepEqual(f.calls, ['cancel', 'write']);
  });
  await check('An account change during query cancellation prevents the write', async () => {
    let current = true, writes = 0;
    const f = mutation({ queryClient: { cancelQueries: async () => { current = false; } }, updateLiveUserPreferences: async () => { writes++; } });
    f.account.isCurrent = () => current;
    await assert.rejects(() => Promise.resolve(f.api.mutationFn({ updates: { language: 'ckb' }, account: f.account })), /current user/);
    assert.equal(writes, 0);
  });
  await check('Already stale account cannot cancel queries or write', async () => {
    const f = mutation(); f.account.isCurrent = () => false;
    await assert.rejects(() => Promise.resolve().then(() => f.api.mutationFn({ updates: { language: 'ckb' }, account: f.account })));
    assert.deepEqual(f.calls, []);
  });
  await check('Language options are all disabled during a preference write', () => {
    let pending;
    function find(node) {
      if (ts.isFunctionDeclaration(node) && node.name?.text === 'renderLanguageControls') {
        function inner(n) { if (ts.isVariableDeclaration(n) && n.name.getText(source) === 'isPending') pending = n.initializer; ts.forEachChild(n, inner); }
        inner(node);
      } ts.forEachChild(node, find);
    }
    find(source); assert(pending);
    const result = evaluate('export const value = ' + pending.getText(source), file, { globals: { isSavingPreferences: true, pendingPreferenceKeys: new Set(['app-language-ckb']), preferenceKey: 'app-language-en' } });
    assert.equal(result.value, true);
  });
  await check('Failure rollback remains current-account-only', () => {
    const f = mutation(); let rolledBack = 0;
    f.api.onError(Error('fixture'), { account: f.account, onRollback: () => rolledBack++ });
    f.account.isCurrent = () => false;
    f.api.onError(Error('fixture'), { account: f.account, onRollback: () => rolledBack++ });
    assert.equal(rolledBack, 1);
  });
  await check('Shared busy state observes only this account and local pending writes', () => {
    const value = variableInitializer(file, 'isSavingPreferences');
    for (const [count, pending, expected] of [[0, [], false], [1, [], true], [0, ['app-language-ckb'], true]]) {
      const result = evaluate('export const value = ' + value.node.getText(value.source), file, { globals: {
        preferencesQueryKey: ['preferences', 'fixture-a'], pendingPreferenceKeys: new Set(pending),
        useIsMutating: filter => { assert.deepEqual(Array.from(filter.mutationKey), ['preferences', 'fixture-a']); return count; },
      } });
      assert.equal(result.value, expected);
    }
  });
  await check('Installed query engine discards a cancelled late read and keeps confirmed language', async () => {
    const { createRequire } = require('node:module');
    const rq = createRequire(require('node:path').resolve('rork-2026-main/expo/package.json'))('@tanstack/react-query');
    const client = new rq.QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity }, mutations: { retry: false, gcTime: Infinity } } });
    const key = ['preferences', 'fixture-a'];
    let releaseRead, releaseWrite;
    const oldRead = new Promise(resolve => { releaseRead = resolve; });
    const newWrite = new Promise(resolve => { releaseWrite = resolve; });
    client.setQueryData(key, { language: 'en' });
    const readResult = client.fetchQuery({ queryKey: key, queryFn: () => oldRead }).catch(error => error);
    const f = mutation({ queryClient: client, updateLiveUserPreferences: () => newWrite });
    const observer = new rq.MutationObserver(client, f.api);
    try {
      const write = observer.mutate({ account: f.account, updates: { language: 'ckb' }, preferenceKey: 'app-language-ckb' });
      for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
      assert.equal(client.isMutating({ mutationKey: key }), 1);
      assert.equal(client.isMutating({ mutationKey: ['preferences', 'fixture-b'] }), 0);
      assert.equal((await readResult).language, 'en');
      assert.equal(client.getQueryState(key).fetchStatus, 'idle');
      releaseRead({ language: 'en', stale: true });
      releaseWrite({ language: 'ckb', profileVisibility: 'everyone' });
      await write;
      for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
      assert.equal(client.getQueryData(key).language, 'ckb');
      assert.equal(client.getQueryData(key).stale, undefined);
      assert.equal(client.isMutating({ mutationKey: key }), 0);
    } finally { client.clear(); }
  });
  const result = { suite: 'settings-language-transition', status: checks.every(c => c.status === 'PASS') ? 'PASS' : 'FAIL', passed: checks.filter(c => c.status === 'PASS').length, failed: checks.filter(c => c.status === 'FAIL').length, checks, boundary: 'Actual settings hydration callback, query/mutation options and pending expression with controlled dependencies; no network or native acceptance.' };
  console.log(JSON.stringify(result, null, 2));
  if (checks.some(c => c.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
