const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/', file = root + 'app/prepare-service-edit.tsx';
const A = '55555555-5555-4555-8555-000000000001', ID = '55555555-5555-4555-8555-000000000003';
const initial = { id: ID, ownerId: A, name: 'Neutral service', status: 'approved', revision: 'a'.repeat(32) };
const { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const editing = loadSource(root + 'lib/api/serviceEditing.ts', { imports: { './publicationAccount': {} } });
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const unhandled = []; process.on('unhandledRejection', error => unhandled.push(String(error)));
function card(status, listingStatus = 'active') {
  const filename = root + 'app/my-services.tsx', source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declaration = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'MyServiceCard'); assert(declaration);
  const events = [], createElement = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) });
  const compiled = ts.transpileModule(declaration.getText(source) + '\nexport { MyServiceCard };', { fileName: filename, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const globals = { ...loadSource(root + 'lib/services/listingState.ts'), React: { createElement }, styles: {}, useTheme: () => ({ colors: {} }), useLanguage: () => ({ t: text => text }), router: { push: target => events.push(target) } };
  for (const name of ['View','Text','TouchableOpacity','ActivityIndicator','Avatar','BadgeCheck','ChevronRight','MapPin','Star','Pencil','Trash2']) globals[name] = name;
  const loaded = evaluate(compiled, filename + '.js', { globals });
  const tree = loaded.MyServiceCard({ provider: { id: ID, businessName: 'Neutral service', subcategories: [], category: 'Other', location: 'Oslo', rating: 0, reviews: 0, priceIndication: '', moderationStatus: status, listingStatus }, canEdit: true, canRemove: true, pending: false, onRemove: () => {} });
  const nodes = []; const visit = node => { if (node && typeof node === 'object') { nodes.push(node); for (const child of node.children || []) visit(child); } }; visit(tree);
  return { events, nodes, texts: nodes.flatMap(n => n.children).filter(n => typeof n === 'string') };
}
function harness(options = {}) {
  const slots = [], writes = [], events = [], alerts = [], removed = []; let cursor = 0, active = true, tree, queryOptions, reloads = 0;
  const elements = { createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }) };
  const hooks = { ...elements, default: elements, useState(start) { const n = cursor++; if (!(n in slots)) slots[n] = typeof start === 'function' ? start() : start; return [slots[n], value => { slots[n] = typeof value === 'function' ? value(slots[n]) : value; }]; }, useRef(start) { const n = cursor++; return slots[n] ?? (slots[n] = { current: start }); } };
  const props = { initial: { ...initial, ...options.initial }, scope: 'A-live-focused', reload: async () => { reloads++; await options.reload?.(); } };
  const imports = {
    react: hooks, 'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: v => v, hairlineWidth: 1 } },
    'expo-router': { Stack: { Screen: 'Stack.Screen' }, router: { replace: route => events.push(route) }, useLocalSearchParams: () => options.params || { providerId: ID } },
    'expo-router/react-navigation': { useIsFocused: () => options.focused ?? true },
    '@tanstack/react-query': { useQueryClient: () => ({ cancelQueries: async () => { await options.cancel?.(); }, removeQueries: ({ queryKey }) => removed.push(queryKey) }), useQuery: value => { queryOptions = value; return { isSuccess: true, isFetching: false, data: props.initial, refetch: props.reload, ...options.query }; } },
    'lucide-react-native': { Pencil: 'Pencil', RefreshCw: 'RefreshCw' }, '@/components/BackIcon': { default: 'BackIcon' },
    '@/components/LocalizedText': { LocalizedText: 'Text', LocalizedTouchableOpacity: 'TouchableOpacity', LocalizedActivityIndicator: 'ActivityIndicator' },
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: {} }) }, '@/contexts/MobileLayoutContext': { useMobileLayout: () => ({ topInset: 24, bottomInset: 16 }) },
    '@/contexts/AppAccessContext': { useAppAccess: () => ({ authUserId: A, dataSourceMode: 'live', ...options.access }) }, '@/contexts/AppDataContext': { useAppData: () => ({ currentUser: { id: A }, isCurrentUserLoading: false, isCurrentUserError: false, ...options.appData }) },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount: () => ({ isCurrent: () => active }) },
    '@/lib/ui/useUnsavedChanges': { useUnsavedChanges: (dirty, busy, current, guard) => ({ allowSavedExit: () => events.push('allow'), requestLeave: action => { if (current() && !busy && !guard.isBusy()) action(); } }) },
    '@/lib/ui/alerts': { showAppAlert: (...args) => alerts.push(args) }, '@/lib/routing/navigation': { goBackOrReplace: route => events.push(route) },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => options.supabase ?? true }, '@/lib/api/queryKeys': { queryKeys }, '@/lib/api/userIds': { toLiveUserId: id => id }, '@/lib/api/serviceEditing': editing,
    '@/lib/api/serviceRevision': { fetchServiceRevision: async () => props.initial, prepareServiceRevision: async value => { writes.push(value); return options.prepare ? options.prepare(value) : { ...value, status: 'pending' }; } },
  };
  const source = fs.readFileSync(file, 'utf8') + '\nexport { RevisionConfirmation };';
  const compiled = ts.transpileModule(source, { fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = evaluate(compiled, file + '.js', { imports });
  const render = () => { cursor = 0; tree = options.outer ? loaded.default() : loaded.RevisionConfirmation(props); };
  const all = (node = tree, values = []) => { if (node && typeof node === 'object') { values.push(node); for (const child of node.children || []) all(child, values); } return values; };
  const find = id => { const node = all().find(n => n.props.testID === id); assert(node, id); return node; };
  render(); return { all, find, render, events, writes, alerts, removed, get queryOptions() { return queryOptions; }, get reloads() { return reloads; }, leave: () => { active = false; }, press: id => find(id).props.onPress(), flush: async () => { await tick(); await tick(); render(); } };
}
const results = [], test = async (name, run) => { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
async function main() {
  await test('Pending moderation outranks an active paid listing on the owner card', () => { const f = card('pending'); assert(f.texts.includes('Pending review')); assert(!f.texts.includes('Active')); });
  for (const status of ['hidden','rejected']) await test(status + ' card never advertises active visibility', () => { const f = card(status); assert(f.texts.includes('Not active')); assert(!f.texts.includes('Active')); });
  await test('Approved card routes to confirmation; pending card retains direct draft editor', () => { for (const status of ['approved','pending']) { const f = card(status); f.nodes.find(n => n.props.testID === 'my-service-edit-' + ID).props.onPress(); assert.equal(f.events[0].pathname, status === 'approved' ? '/prepare-service-edit' : '/edit-service-profile'); assert.equal(f.events[0].params.providerId, ID); } });
  await test('Screen does not mutate on render; paid-time and review consequences are explicit', () => { const f = harness(); assert.equal(f.writes.length, 0); const text = f.all().flatMap(n => n.children).filter(n => typeof n === 'string').join(' '); assert(text.includes('hidden until it is approved again')); assert(text.includes('does not extend it or issue a refund')); assert.equal(f.find('service-revision-confirm').props.accessibilityLabel, 'Pause and edit'); });
  for (const id of ['back','cancel']) await test(id + ' keeps the existing approved service unchanged', () => { const f = harness(); f.press('service-revision-' + id); assert.equal(f.writes.length, 0); assert.deepEqual(f.events, ['/my-services']); });
  await test('Confirmation clears stale public caches then opens the existing editor', async () => { const f = harness(); f.press('service-revision-confirm'); await f.flush(); assert.equal(f.writes.length, 1); assert.equal(f.removed.length, 5); assert.deepEqual(JSON.parse(JSON.stringify(f.events)), ['allow', { pathname: '/edit-service-profile', params: { providerId: ID } }]); assert.equal(f.alerts.length, 0); });
  await test('Repeated presses cannot double-submit or leave during transition', async () => { const wait = deferred(), f = harness({ prepare: () => wait.promise }); f.press('service-revision-confirm'); f.press('service-revision-confirm'); f.press('service-revision-cancel'); f.render(); assert.equal(f.writes.length, 1); assert.equal(f.events.length, 0); assert.equal(f.find('service-revision-confirm').props.accessibilityState.busy, true); wait.resolve({ ...initial, status: 'pending' }); await f.flush(); });
  await test('Offline error retains confirmation and allows an explicit retry', async () => { let fails = true; const f = harness({ prepare: value => { if (fails) throw Error('offline'); return { ...value, status: 'pending' }; } }); f.press('service-revision-confirm'); await f.flush(); assert.equal(f.events.length, 0); assert.equal(f.find('service-revision-confirm').props.disabled, false); fails = false; f.press('service-revision-confirm'); await f.flush(); assert.equal(f.writes.length, 2); assert.equal(f.events.length, 2); });
  await test('Conflict blocks confirmation until reload and never repeats the mutation', async () => { const f = harness({ prepare: () => { throw new editing.ServiceEditConflictError(); } }); f.press('service-revision-confirm'); await f.flush(); f.press('service-revision-confirm'); assert.equal(f.writes.length, 1); assert.equal(f.find('service-revision-confirm').props.disabled, true); f.press('service-revision-reload'); f.press('service-revision-reload'); await f.flush(); assert.equal(f.reloads, 1); });
  for (const stage of ['prepare','cancel']) await test('Account departure during ' + stage + ' cannot navigate or alter another account cache', async () => { const wait = deferred(), f = harness({ [stage]: () => wait.promise }); f.press('service-revision-confirm'); await tick(); f.leave(); wait.resolve({ ...initial, status: 'pending' }); await f.flush(); assert.equal(f.events.length, 0); assert.equal(f.removed.length, 0); assert.equal(f.alerts.length, 0); });
  await test('Read-confirmed transition is not retried when query cancellation fails', async () => { const f = harness({ cancel: () => { throw Error('cancel failed'); } }); f.press('service-revision-confirm'); await f.flush(); assert.equal(f.writes.length, 1); assert.equal(f.events.length, 2); });
  await test('Pending state uses continue-editing wording', () => { const f = harness({ initial: { status: 'pending' } }); assert.equal(f.find('service-revision-confirm').props.accessibilityLabel, 'Continue editing'); });
  for (const [name, options] of Object.entries({ arrayId: { params: { providerId: [ID] } }, badId: { params: { providerId: 'bad' } }, guest: { access: { authUserId: null } }, local: { access: { dataSourceMode: 'local' } }, unfocused: { focused: false }, wrongUser: { appData: { currentUser: { id: 'other' } } }, loading: { appData: { isCurrentUserLoading: true } }, error: { appData: { isCurrentUserError: true } }, wrongBackend: { supabase: false } })) await test('Route disables reads and confirmation: ' + name, () => { const f = harness({ outer: true, ...options }); assert.equal(f.queryOptions.enabled, false); assert(!f.all().some(n => typeof n.type === 'function' && n.type.name === 'RevisionConfirmation')); });
  await test('Member read uses private fresh account key and no automatic mutation retry', () => { const f = harness({ outer: true }); assert.equal(f.queryOptions.enabled, true); assert.deepEqual([...f.queryOptions.queryKey], [...queryKeys.services.revision(A, ID)]); assert.equal(f.queryOptions.gcTime, 0); assert.equal(f.queryOptions.retry, false); assert.equal(f.queryOptions.refetchOnMount, 'always'); });
  await test('Failed read offers retry instead of a stale confirmation', () => { const f = harness({ outer: true, query: { isSuccess: false } }); assert(f.all().some(n => n.props.accessibilityLabel === 'Try again')); assert(!f.all().some(n => typeof n.type === 'function' && n.type.name === 'RevisionConfirmation')); });
  await test('All pending promises are handled', async () => { await tick(); assert.deepEqual(unhandled, []); });
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, results };
  const index = process.argv.indexOf('--out'); if (index >= 0) { const target = path.resolve(process.argv[index + 1]); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
