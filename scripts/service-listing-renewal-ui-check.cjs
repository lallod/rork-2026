const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/', file = root + 'app/service-listing.tsx';
const A = '55555555-5555-4555-8555-000000000001', B = '55555555-5555-4555-8555-000000000002', ID = '55555555-5555-4555-8555-000000000003';
const now = Date.parse('2026-11-04T12:00:00Z');
const initial = { id: ID, ownerId: A, name: 'Neutral service', moderationStatus: 'approved', listings: [{ id: B, provider_id: ID, listing_period: 'month', status: 'active', starts_at: '2026-11-01T00:00:00Z', expires_at: '2026-11-04T12:00:00Z', created_at: '2026-11-01T00:00:00Z' }] };
const listingState = loadSource(root + 'lib/services/listingState.ts'), { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const elements = { createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }) };
function harness(options = {}) {
  const events = [], reads = []; let queryOptions, tree;
  const imports = {
    react: { ...elements, default: elements }, 'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: v => v, hairlineWidth: 1 } },
    'expo-router': { Stack: { Screen: 'Stack.Screen' }, useLocalSearchParams: () => options.params || { providerId: ID } },
    'expo-router/react-navigation': { useIsFocused: () => options.focused ?? true },
    '@tanstack/react-query': { useQuery: value => { queryOptions = value; return { isSuccess: true, isFetching: false, data: value.queryKey[0] === "service-listing-policy" ? (options.policy ?? "paid") : options.data || initial, refetch: async value => reads.push(value), ...options.query }; } },
    'lucide-react-native': { CalendarClock: 'CalendarClock', RefreshCw: 'RefreshCw' }, '@/components/BackIcon': { default: 'BackIcon' },
    '@/components/LocalizedText': { LocalizedText: 'Text', LocalizedTouchableOpacity: 'TouchableOpacity', LocalizedActivityIndicator: 'ActivityIndicator' },
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: {} }) }, '@/contexts/MobileLayoutContext': { useMobileLayout: () => ({ topInset: 24, bottomInset: 16 }) },
    '@/contexts/LanguageContext': { useLanguage: () => ({ language: options.rtl ? 'ckb' : 'en', isRTL: Boolean(options.rtl), t: value => value }) },
    '@/contexts/AppAccessContext': { useAppAccess: () => ({ authUserId: A, dataSourceMode: 'live', ...options.access }) },
    '@/contexts/AppDataContext': { useAppData: () => ({ currentUser: { id: A }, isCurrentUserLoading: false, isCurrentUserError: false, ...options.appData }) },
    '@/lib/routing/navigation': { goBackOrReplace: route => events.push(route) },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => options.supabase ?? true }, '@/lib/api/queryKeys': { queryKeys }, '@/lib/api/userIds': { toLiveUserId: id => id },
    '@/lib/api/serviceListing': { fetchOwnedServiceListings: async () => initial, serviceListingPolicyQuery: () => ({ queryKey: ["service-listing-policy"] }) }, '@/lib/services/listingState': listingState,
    '@/lib/services/useListingClock': { useListingClock: () => now }, '@/lib/i18n': { formatAppDate: (value, settings, language) => language + ':' + value },
  };
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8') + '\nexport { ListingDetails };', { fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = evaluate(compiled, file + '.js', { imports });
  tree = options.details ? loaded.ListingDetails({ data: options.data || initial, now }) : loaded.default();
  const all = (node = tree, values = []) => { if (node && typeof node === 'object') { values.push(node); for (const child of node.children || []) all(child, values); } return values; };
  const find = id => all().find(n => n.props.testID === id);
  return { all, find, events, reads, queryOptions, texts: all().flatMap(n => n.children).filter(n => typeof n === 'string') };
}
const results = [], test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
async function main() {
  for (const [name, options] of Object.entries({ arrayId: { params: { providerId: [ID] } }, invalidId: { params: { providerId: 'bad' } }, guest: { access: { authUserId: null } }, preview: { access: { dataSourceMode: 'local' } }, unfocused: { focused: false }, wrongUser: { appData: { currentUser: { id: B } } }, loading: { appData: { isCurrentUserLoading: true } }, error: { appData: { isCurrentUserError: true } }, wrongBackend: { supabase: false } })) await test('Private route remains closed: ' + name, () => { const f = harness(options); assert.equal(f.queryOptions.enabled, false); assert(!f.all().some(n => typeof n.type === 'function')); assert(!f.find('service-listing-refresh')); });
  await test('Read uses a fresh account-scoped key and does not cache private history', () => { const f = harness(); assert.equal(f.queryOptions.enabled, true); assert.deepEqual([...f.queryOptions.queryKey], [...queryKeys.services.listing(A, ID)]); assert.equal(f.queryOptions.retry, false); assert.equal(f.queryOptions.gcTime, 0); assert.equal(f.queryOptions.refetchOnMount, 'always'); });
  for (const patch of [{ id: B }, { ownerId: B }]) await test('Wrong response identity is never shown: ' + JSON.stringify(patch), () => { const f = harness({ data: { ...initial, ...patch } }); assert(!f.all().some(n => typeof n.type === 'function')); });
  for (const query of [{ isSuccess: false }, { isFetching: true }]) await test('Failed or refreshing data does not show stale history: ' + JSON.stringify(query), () => { const f = harness({ query }); assert(!f.all().some(n => typeof n.type === 'function')); });
  await test('Loading uses a named progress indicator and disables refresh', () => { const f = harness({ query: { isFetching: true } }); assert(f.all().some(n => n.props.accessibilityLabel === 'Loading service listings')); assert.equal(f.find('service-listing-refresh').props.disabled, true); });
  await test('Failure offers explicit retry; no automatic request from render', async () => { const f = harness({ query: { isSuccess: false } }); assert.equal(f.reads.length, 0); await f.find('service-listing-retry').props.onPress(); assert.deepEqual(plain(f.reads), [{ cancelRefetch: false }]); });
  await test('Back returns to owned services without a mutation', () => { const f = harness(); f.find('service-listing-back').props.onPress(); assert.deepEqual(f.events, ['/my-services']); assert.equal(f.reads.length, 0); });
  await test('Renewal boundary is explicit; no buy, renew, or save button is rendered', () => { const f = harness({ details: true }); assert(f.texts.includes('Renewal unavailable')); assert(f.texts.some(t => t.includes('No payment or extension has been made.'))); assert(!f.all().some(n => n.type === 'TouchableOpacity')); });
  await test('An expired period offers free renewal without taking payment', () => {
    const f = harness({ details: true, policy: 'free' });
    assert(f.texts.includes('Free listings')); assert(!f.texts.includes('Renewal unavailable'));
    const action = f.all().find(n => n.type?.name === 'FreeListingAction');
    assert.equal(action.props.renew, true); assert.equal(action.props.listingId,B);
  });
  await test('Free opt-in for previous unpaid intent belongs to the correct owner', () => {
    const f = harness({ details:true, policy:'free', data:{...initial,listings:[{...initial.listings[0], status:'pending_payment'}]} });
    const action = f.all().find(n=>n.type?.name==='FreeListingAction');
    assert.equal(action.props.renew,false); assert.equal(action.props.userId,A);
  });
  for (const status of ['pending_review','cancelled','active','rejected']) await test('No free action for '+status, () => {
    const f = harness({details:true,policy:'free',data:{...initial,listings:[{...initial.listings[0],status,expires_at:'2030-01-02T00:00:00Z'}]}});
    assert(!f.all().some(n=>n.type?.name==='FreeListingAction'));
  });
  await test('Failed policy read never promises a free period', () => {
    const f = harness({details:true,policy:'free',query:{isError:true,isSuccess:false}});
    assert(!f.texts.includes('Free listings')); assert(!f.all().some(n=>n.type?.name==='FreeListingAction'));
  });
  await test('History shows expiry at the exact boundary and localized dates', () => { const f = harness({ details: true }); assert(f.texts.includes('Expired')); assert(!f.texts.includes('Active')); assert(f.texts.includes('en:' + initial.listings[0].expires_at)); });
  await test('Missing dates are labeled, never invented', () => { const f = harness({ details: true, data: { ...initial, listings: [{ ...initial.listings[0], starts_at: null, expires_at: null }] } }); assert.equal(f.texts.filter(t => t === 'Not recorded').length, 2); });
  await test('An empty history is distinct from a read failure', () => { const f = harness({ details: true, data: { ...initial, listings: [] } }); assert(f.texts.includes('No listing periods')); assert(!f.texts.includes('Listing details are unavailable.')); });
  await test('Pending moderation is shown independently of the paid window', () => { const f = harness({ details: true, data: { ...initial, moderationStatus: 'pending' } }); assert(f.texts.includes('Pending review')); });
  await test('Sorani switches date locale and row direction without truncating dates', () => { const f = harness({ details: true, rtl: true }); assert(f.texts.includes('ckb:' + initial.listings[0].expires_at)); assert(f.all().some(n => Array.isArray(n.props.style) && n.props.style.some(s => s?.flexDirection === 'row-reverse'))); assert(!f.all().some(n => n.props.numberOfLines)); });
  await test('Member content remains untranslated', () => { const f = harness({ details: true }); assert(f.all().some(n => n.props.translate === false && n.children.includes(initial.name))); });
  await test('Clock refreshes on native foreground and removes listeners/timer on exit', () => {
    let currentTime = 100, value, effect, callback, timer, cleared = false, removed = false;
    class Clock extends Date { static now() { return currentTime; } }
    const hook = loadSource(root + 'lib/services/useListingClock.ts', { imports: { react: { useState: start => { value = start(); return [value, next => { value = next; }]; }, useEffect: fn => { effect = fn; } }, 'react-native': { AppState: { addEventListener: (event, fn) => { assert.equal(event, 'change'); callback = fn; return { remove: () => { removed = true; } }; } } } }, globals: { Date: Clock, setInterval: fn => { timer = fn; return 5; }, clearInterval: id => { assert.equal(id, 5); cleared = true; } } });
    hook.useListingClock(true); const cleanup = effect(); currentTime = 200; timer(); assert.equal(value, 200); currentTime = 300; callback('active'); assert.equal(value, 300); cleanup(); assert(cleared && removed);
    callback = null; timer = null; hook.useListingClock(false); assert.equal(effect(), undefined); assert.equal(callback, null); assert.equal(timer, null);
  });
  await test('Owner cards require the already supplied lifecycle clock, without a render-time fallback', () => {
    const owner = fs.readFileSync(root + 'app/my-services.tsx', 'utf8');
    assert.match(owner, /function MyServiceCard\([^\n]+now: number/);
    assert.doesNotMatch(owner, /function MyServiceCard\([^\n]+Date\.now/);
    const calls = owner.match(/<MyServiceCard\s[^>]+/g) || [];
    assert(calls.length > 0 && calls.every(call => call.includes('now={now}')));
    assert(owner.includes('const now = useListingClock(isFocused)'));
  });
  await test('New route is included in guest-route checks', () => assert(fs.readFileSync(root + 'scripts/web-route-smoke.cjs', 'utf8').includes('/service-listing?providerId=')));
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  const out = process.argv.indexOf('--out'); if (out >= 0) { const target = path.resolve(process.argv[out + 1]); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
const plain = value => JSON.parse(JSON.stringify(value));
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
