const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const { matchesDiscoveryCity: matches, prioritizeDiscoveryCity: prioritize } = loadSource(app + 'lib/settings/discoveryCity.ts');
const checks = [];
function check(name, run) { run(); checks.push(name); }
const rows = Object.freeze([
  Object.freeze({ id: '1', city: 'Berlin', country: 'Germany', allowed: true }),
  Object.freeze({ id: '2', city: 'Oslo', country: 'Norway', allowed: true }),
  Object.freeze({ id: '3', city: 'Oslo', country: 'United States', allowed: true }),
  Object.freeze({ id: '4', city: 'Oslo', country: 'Norway', allowed: false }),
  Object.freeze({ id: '5', allowed: true }),
]);
const ids = values => Array.from(values, item => item.id);
check('exact city and country', () => assert(matches('Oslo, Norway', rows[1])));
check('same city in another country does not match', () => assert(!matches('Oslo, Norway', rows[2])));
check('unknown country does not match a specified country', () => assert(!matches('Oslo, Norway', { city: 'Oslo' })));
check('city-only preference', () => assert(matches('Oslo', rows[2])));
check('no substring false positives', () => assert(!matches('York', { city: 'New York' })));
check('case and whitespace', () => assert(matches('  OSLO ,  norway  ', rows[1])));
check('public location label fallback', () => assert(matches('Berlin, Germany', { location: 'Berlin, Germany' })));
check('structured fields take precedence over venue label', () => assert(matches('Oslo, Norway', { city: 'Oslo', country: 'Norway', location: 'Community hall' })));
check('unknown location stays unknown', () => assert(!matches('Oslo', {})));
check('sorani city and country', () => assert(matches('\u0647\u06d5\u0648\u0644\u06ce\u0631, \u0639\u06ce\u0631\u0627\u0642', { city: '\u0647\u06d5\u0648\u0644\u06ce\u0631', country: '\u0639\u06ce\u0631\u0627\u0642' })));
check('stable priority and stable nonmatching order', () => assert.deepEqual(ids(prioritize(rows, 'Oslo, Norway', x => x)), ['2', '4', '1', '3', '5']));
check('clear returns original order and array', () => assert.equal(prioritize(rows, '', x => x), rows));
check('unmatched city returns original array', () => assert.equal(prioritize(rows, 'Stockholm, Sweden', x => x), rows));
check('does not add removed or unauthorized items', () => assert.deepEqual(ids(prioritize(rows.filter(x => x.allowed), 'Oslo, Norway', x => x)), ['2', '1', '3', '5']));
check('does not mutate any rows or their membership', () => {
  const result = prioritize(rows, 'Oslo, Norway', x => x);
  assert.equal(result.length, rows.length);
  assert.deepEqual([...result].sort((a,b) => a.id.localeCompare(b.id)), [...rows]);
  assert.deepEqual(ids(rows), ['1', '2', '3', '4', '5']);
});
let access = { dataSourceMode: 'live', authUserId: 'member-a' };
let context = { currentUser: { id: 'member-a' }, isCurrentUserLoading: false, isCurrentUserError: false };
let queryData = { userId: 'member-a', city: 'Oslo, Norway' };
let queryOptions;
const hook = loadSource(app + 'lib/settings/useDiscoveryCity.ts', { imports: {
  '@tanstack/react-query': { useQuery(options) { queryOptions = options; return { data: queryData }; } },
  '@/contexts/AppAccessContext': { useAppAccess: () => access },
  '@/contexts/AppDataContext': { useAppData: () => context },
  '@/lib/api/settings': { fetchLiveUserPreferences: id => ({ mode: 'live', id }) },
  '@/lib/api/queryKeys': { queryKeys: { settings: { preferences: (id, mode) => [mode, id] } } },
  '@/lib/api/userIds': { toLiveUserId: id => id, isSameLiveUserId: (left, right) => Boolean(left) && left === right },
  './localPreferences': { fetchLocalUserPreferences: id => ({ mode: 'local', id }) },
} });
check('shared account-scoped preference query', () => {
  assert.equal(hook.useDiscoveryCity(), 'Oslo, Norway');
  assert.equal(queryOptions.enabled, true);
  assert.deepEqual(Array.from(queryOptions.queryKey), ['live', 'member-a']);
  assert.equal(queryOptions.queryFn().id, 'member-a');
});
check('different cached account is ignored', () => { queryData = { userId: 'member-b', city: 'Paris' }; assert.equal(hook.useDiscoveryCity(), ''); });
check('account switch disables stale-profile query', () => { access.authUserId = 'member-b'; assert.equal(hook.useDiscoveryCity(), ''); assert.equal(queryOptions.enabled, false); });
check('logged out ignores previous preference', () => { access.authUserId = ''; assert.equal(hook.useDiscoveryCity(), ''); assert.equal(queryOptions.enabled, false); });
check('loading and error do not use stale account', () => {
  access.authUserId = 'member-a'; queryData = { userId: 'member-a', city: 'Oslo' };
  context.isCurrentUserLoading = true; assert.equal(hook.useDiscoveryCity(), '');
  context.isCurrentUserLoading = false; context.isCurrentUserError = true; assert.equal(hook.useDiscoveryCity(), '');
  context.isCurrentUserError = false;
});
check('local mode uses local account preferences', () => {
  access = { dataSourceMode: 'local', authUserId: '' };
  assert.equal(hook.useDiscoveryCity(), 'Oslo');
  assert.equal(queryOptions.queryFn().mode, 'local');
});
for (const file of ['app/(tabs)/(feed)/index.tsx', 'app/(tabs)/(feed)/discover.tsx', 'app/events.tsx', 'app/(tabs)/swipe/index.tsx']) {
  check('connected screen: ' + file, () => {
    const source = fs.readFileSync(path.join(__dirname, '..', app, file), 'utf8');
    assert.match(source, /prioritizeDiscoveryCity\(/);
    assert.match(source, file.includes('/swipe/') ? /activeFilters\.city/ : /useDiscoveryCity\(\)/);
  });
}
console.log(JSON.stringify({ status: 'PASS', checks: checks.length, cases: checks }));
