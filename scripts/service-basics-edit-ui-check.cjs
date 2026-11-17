const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const file = root + 'app/edit-service-profile.tsx';
const A = '55555555-5555-4555-8555-000000000001';
const ID = '55555555-5555-4555-8555-000000000002';
const initial = { id: ID, ownerId: A, updatedAt: '2026-11-04T00:00:00Z', businessName: 'Neutral QA service', bio: 'Neutral QA description', location: 'Oslo, Norway', priceIndication: 'Contact provider' };
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const { queryKeys } = loadSource(root + 'lib/api/queryKeys.ts');
const api = loadSource(root + 'lib/api/serviceEditing.ts', { imports: { './publicationAccount': {} } });
const results = [], unhandled = [];
process.on('unhandledRejection', error => unhandled.push(String(error)));
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); } }

function harness(options = {}) {
  const slots = [], writes = [], prompts = [], alerts = [], events = [], cache = new Map();
  let cursor = 0, active = true, tree, reloadCount = 0, queryOptions;
  const props = { initial: { ...initial }, userId: A, scope: 'account-a', enabled: true, reload: async () => { reloadCount++; await options.reload?.(); } };
  const elements = { createElement: (type, properties, ...children) => ({ type, props: properties || {}, children: children.flat(Infinity) }) };
  const hooks = {
    ...elements, default: elements,
    useState(start) { const n = cursor++; if (!(n in slots)) slots[n] = typeof start === 'function' ? start() : start; return [slots[n], next => { slots[n] = typeof next === 'function' ? next(slots[n]) : next; }]; },
    useRef(start) { const n = cursor++; return slots[n] ?? (slots[n] = { current: start }); },
  };
  const ownKey = queryKeys.services.ownProviders(A);
  cache.set(JSON.stringify(ownKey), [{ ...initial, categoryId: 'preserved-category', photos: ['preserved-photo'] }]);
  const client = {
    async cancelQueries() { events.push('cancel'); await options.cancel?.(); },
    setQueryData(key, update) { options.cache?.(); const id = JSON.stringify(key); cache.set(id, update(cache.get(id))); events.push('cache'); },
    invalidateQueries() { events.push('invalidate'); return options.invalidate?.() ?? Promise.resolve(); },
  };
  const query = { isSuccess: true, isFetching: false, data: { ...initial }, refetch: async () => { reloadCount++; return {}; }, ...options.query };
  const imports = {
    react: hooks, 'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value, hairlineWidth: 1 } },
    'expo-router': { Stack: { Screen: 'Stack.Screen' }, router: { canGoBack: () => true, back: () => events.push('back'), replace: () => events.push('replace') }, useLocalSearchParams: () => options.params || { providerId: ID } },
    'expo-router/react-navigation': { useIsFocused: () => options.focused ?? true },
    '@tanstack/react-query': { useQueryClient: () => client, useQuery: opts => { queryOptions = opts; return query; } },
    'lucide-react-native': { Check: 'Check', RefreshCw: 'RefreshCw' },
    '@/components/BackIcon': { default: 'BackIcon' }, '@/components/KeyboardAvoidingFrame': { default: 'KeyboardAvoidingFrame' },
    '@/components/LocalizedText': { LocalizedActivityIndicator: 'ActivityIndicator', LocalizedText: 'Text', LocalizedTextInput: 'TextInput', LocalizedTouchableOpacity: 'TouchableOpacity' },
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '@/contexts/MobileLayoutContext': { useMobileLayout: () => ({ topInset: 24, bottomInset: 16 }) },
    '@/contexts/AppAccessContext': { useAppAccess: () => ({ authUserId: A, dataSourceMode: 'live', ...options.access }) },
    '@/contexts/AppDataContext': { useAppData: () => ({ currentUser: { id: A }, isCurrentUserLoading: false, isCurrentUserError: false, ...options.appData }) },
    '@/lib/settings/useSettingsAccount': { useSettingsAccount: () => ({ isCurrent: () => active }) },
    '@/lib/ui/useUnsavedChanges': { useUnsavedChanges: (dirty, busy, current, guards) => ({ allowSavedExit: () => events.push('allow-saved-exit'), requestLeave: action => { if (!current() || busy || guards.isBusy()) return; if (dirty) prompts.push(action); else action(); } }) },
    '@/lib/ui/alerts': { confirmAppAction: (...args) => prompts.push(args[3]), showAppAlert: (...args) => alerts.push(args) },
    '@/lib/routing/navigation': { goBackOrReplace: route => events.push('exit:' + route) },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => options.supabase ?? true },
    '@/lib/api/queryKeys': { queryKeys }, '@/lib/api/userIds': { toLiveUserId: id => id }, '@/lib/ui/webInput': { WEB_TEXT_INPUT_RESET: {} },
    '@/lib/api/serviceEditing': { ...api, fetchPendingServiceBasics: async () => initial, savePendingServiceBasics: async (original, value) => { writes.push({ original, value }); return options.save ? options.save(original, value) : { ...original, ...value, updatedAt: '2026-11-04T00:01:00Z' }; } },
  };
  const source = fs.readFileSync(file, 'utf8') + '\nexport { ServiceBasicsForm };';
  const compiled = ts.transpileModule(source, { fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loaded = evaluate(compiled, file + '.js', { imports });
  function render() { cursor = 0; tree = options.outer ? loaded.default() : loaded.ServiceBasicsForm(props); return tree; }
  function all(node = tree, values = []) { if (!node || typeof node !== 'object') return values; values.push(node); for (const child of node.children || []) all(child, values); return values; }
  const find = id => { const found = all().find(node => node.props.testID === id); assert(found, id); return found; };
  render();
  return { render, all, find, writes, prompts, alerts, events, cache, props, query, get queryOptions() { return queryOptions; }, get reloadCount() { return reloadCount; }, leave() { active = false; }, change(key, value) { find('edit-service-' + key).props.onChangeText(value); render(); }, press(id) { find(id).props.onPress(); }, async flush() { await tick(); await tick(); render(); } };
}

async function main() {
  await test('Clean editor cannot save; four fields and accessible stable actions are present', () => { const f = harness(); assert.equal(f.find('edit-service-save').props.disabled, true); for (const key of ['businessName','location','priceIndication','bio']) assert.equal(typeof f.find('edit-service-' + key).props.accessibilityLabel, 'string'); for (const id of ['edit-service-back','edit-service-save']) { const node = f.find(id); assert.equal(node.props.accessibilityRole, 'button'); assert.equal(node.props.style[0]?.width ?? node.props.style.width, 44); } f.press('edit-service-save'); assert.equal(f.writes.length, 0); });
  await test('One valid save updates owned cache without dropping photos or category, then returns to the list', async () => { const f = harness(); f.change('businessName','Updated service'); f.press('edit-service-save'); await f.flush(); assert.equal(f.writes.length,1); assert.equal(f.alerts.length,0); assert.equal(f.events.filter(e=>e==='exit:/my-services').length,1); assert(f.events.indexOf('allow-saved-exit')<f.events.indexOf('exit:/my-services')); const row=f.cache.get(JSON.stringify(queryKeys.services.ownProviders(A)))[0]; assert.equal(row.businessName,'Updated service');assert.equal(row.categoryId,'preserved-category');assert.deepEqual(row.photos,['preserved-photo']); });
  await test('Immediate duplicate presses dispatch one write and lock fields/back while saving', async () => { const wait=deferred(),f=harness({save:()=>wait.promise});f.change('bio','Updated description');f.press('edit-service-save');f.press('edit-service-save');f.render();assert.equal(f.writes.length,1);assert.equal(f.find('edit-service-save').props.accessibilityState.busy,true);assert.equal(f.find('edit-service-bio').props.editable,false);f.press('edit-service-back');assert.equal(f.events.length,0);assert.equal(f.prompts.length,0);wait.resolve({...initial,bio:'Updated description'});await f.flush();assert.equal(f.events.filter(e=>e==='exit:/my-services').length,1); });
  for (const key of ['businessName','location','bio']) await test('Missing ' + key + ' never writes', async()=>{const f=harness();f.change(key,' ');f.press('edit-service-save');await f.flush();assert.equal(f.writes.length,0);assert.equal(f.alerts.length,1);});
  await test('Ordinary failure retains user input and allows an explicit retry',async()=>{let fail=true;const f=harness({save:(original,value)=>{if(fail)throw Error('offline');return {...original,...value};}});f.change('bio','Keep my draft');f.press('edit-service-save');await f.flush();assert.equal(f.find('edit-service-bio').props.value,'Keep my draft');assert.equal(f.find('edit-service-save').props.disabled,false);assert.equal(f.events.length,0);fail=false;f.press('edit-service-save');await f.flush();assert.equal(f.writes.length,2);assert(f.events.includes('exit:/my-services'));});
  await test('Conflicting server version blocks more writes and requires confirmed reload',async()=>{const f=harness({save:()=>{throw new api.ServiceEditConflictError();}});f.change('bio','Keep conflicting draft');f.press('edit-service-save');await f.flush();assert.equal(f.find('edit-service-save').props.disabled,true);f.press('edit-service-save');assert.equal(f.writes.length,1);f.press('edit-service-reload');assert.equal(f.reloadCount,0);assert.equal(f.prompts.length,1);f.prompts[0]();f.prompts[0]();await f.flush();assert.equal(f.reloadCount,1);});
  await test('A reload callback from a departed account does nothing',async()=>{const f=harness({save:()=>{throw new api.ServiceEditConflictError();}});f.change('bio','Draft');f.press('edit-service-save');await f.flush();f.press('edit-service-reload');f.leave();f.prompts[0]();await f.flush();assert.equal(f.reloadCount,0);});
  for(const stage of ['write','cancel'])await test('Account departure during '+stage+' cannot update or navigate the new screen',async()=>{const wait=deferred(),f=harness(stage==='write'?{save:()=>wait.promise}:{cancel:()=>wait.promise});f.change('bio','Draft');f.press('edit-service-save');await tick();f.leave();wait.resolve({...initial,bio:'Draft'});await f.flush();assert.equal(f.alerts.length,0);assert(!f.events.includes('cache'));assert(!f.events.includes('exit:/my-services'));});
  for(const kind of ['cancel','cache','invalidate'])await test('Confirmed save remains successful if '+kind+' refresh fails',async()=>{const f=harness({[kind]:()=>{throw Error('refresh failure');}});f.change('bio','Draft');f.press('edit-service-save');await f.flush();assert.equal(f.alerts.length,0);assert(f.events.includes('exit:/my-services'));});
  await test('Back preserves dirty input until the existing discard confirmation is accepted',()=>{const f=harness();f.change('bio','Unsaved draft');f.press('edit-service-back');assert.equal(f.events.length,0);assert.equal(f.find('edit-service-bio').props.value,'Unsaved draft');f.prompts[0]();assert.deepEqual(f.events,['exit:/my-services']);});
  for(const [name,options]of Object.entries({arrayId:{params:{providerId:[ID]}},invalidId:{params:{providerId:'bad'}},guest:{access:{authUserId:null}},mismatchedProfile:{appData:{currentUser:{id:'different'}}},loadingProfile:{appData:{isCurrentUserLoading:true}},failedProfile:{appData:{isCurrentUserError:true}},unfocused:{focused:false},local:{access:{dataSourceMode:'local'}},wrongBackend:{supabase:false}}))await test('Route disables fetching for '+name,()=>{const f=harness({...options,outer:true});assert.equal(f.queryOptions.enabled,false);assert(!f.all().some(n=>typeof n.type==='function'&&n.type.name==='ServiceBasicsForm'));});
  await test('Valid member route uses account-specific key and nonpersistent fresh reads',()=>{const f=harness({outer:true});assert.equal(f.queryOptions.enabled,true);assert.deepEqual([...f.queryOptions.queryKey],[...queryKeys.services.editBasics(A,ID)]);assert.equal(f.queryOptions.gcTime,0);assert.equal(f.queryOptions.refetchOnWindowFocus,false);assert.equal(f.queryOptions.refetchOnMount,'always');});
  await test('Read failure offers retry without exposing any cached form',()=>{const f=harness({outer:true,query:{isSuccess:false}});assert(f.all().some(n=>n.props.accessibilityLabel==='Try again'));assert(!f.all().some(n=>typeof n.type==='function'&&n.type.name==='ServiceBasicsForm'));});
  await test('Owner list retains pending editor and gates approved editing through confirmation',()=>{const screen=fs.readFileSync(root+'app/my-services.tsx','utf8');assert.match(screen,/canEdit=\{isLiveMode && \(provider\.moderationStatus === "pending" \|\| provider\.moderationStatus === "approved"\)\}/);assert.match(screen,/pathname: provider\.moderationStatus === "approved" \? "\/prepare-service-edit" : "\/edit-service-profile", params: \{ providerId: provider\.id \}/);});
  await test('Background promises do not leak unhandled rejections',async()=>{await tick();assert.deepEqual(unhandled,[]);});
  const report={at:new Date().toISOString(),taskId:'B01',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',passed:results.filter(r=>r.status==='PASS').length,total:results.length,scope:'Actual editor source with isolated UI/account/query transport. Native and physical-device acceptance are separate.',sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),results};
  const index=process.argv.indexOf('--out');if(index>=0){const target=path.resolve(process.argv[index+1]);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');}
  console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
