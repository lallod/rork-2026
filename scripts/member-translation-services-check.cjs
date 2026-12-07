const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/';
const apiFile = app + 'lib/api/services.ts', routeFile = app + 'app/service-profile.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const plain = value => JSON.parse(JSON.stringify(value));
const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
const results = [];
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
const parsed = ts.createSourceFile(apiFile, fs.readFileSync(apiFile, 'utf8'), ts.ScriptTarget.Latest, true);
const mapper = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'mapProviderRows').getText(parsed);
const provider = { id: uid(10), owner_id: uid(2), status: 'approved', bio: '  Stored provider biography.  ',
  business_name: 'Untranslated Business', approved_at: '2026-10-01', category: 'all' };
const service = { id: uid(11), provider_id: uid(10), status: 'approved', title: '  Stored service title  ',
  description: 'Not visible on this route', price_label: 'EUR 20', duration_label: '30 min' };
const offering = { id: uid(12), provider_id: uid(10), service_id: uid(11), status: 'approved',
  name: '  Stored offering name  ', price_label: 'EUR 25', duration_label: '45 min' };
async function map({ row = provider, services = [service], offerings = [offering], options = {} } = {}) {
  const calls = [], tables = { services, service_offerings: offerings, service_listings: [{ provider_id: row.id, status: 'active' }], service_gallery: [], service_reviews: [] };
  const supabase = { from(table) {
    const call = { table, filters: [] }; calls.push(call);
    const query = { select(value) { call.select = value; return query; },
      in(...args) { call.filters.push(['in', ...args]); return query; },
      is(...args) { call.filters.push(['is', ...args]); return query; },
      eq(...args) { call.filters.push(['eq', ...args]); return query; },
      order() { return query; }, then(resolve, reject) { return Promise.resolve({ data: tables[table], error: null }).then(resolve, reject); } };
    return query;
  } };
  const { mapProviderRows } = evaluate('export ' + mapper, apiFile, { globals: {
    supabase, loadMediaAssets: async () => new Map(), publicMediaUrl: () => '', categoryAudience: () => 'all',
  } });
  return { rows: plain(await mapProviderRows([row], options)), calls };
}

async function main() {
  await check('The actual mapper preserves provider bio and provenance without translating brands/prices', async () => {
    const { rows: [row] } = await map();
    assert.deepEqual(row.translationSource, { id: provider.id, ownerId: provider.owner_id });
    assert.equal(row.bio, provider.bio); assert.equal(row.businessName, provider.business_name);
    assert.equal(row.servicesOffered[0].price, offering.price_label); assert.equal(row.servicesOffered[0].duration, offering.duration_label);
  });
  await check('Actual offering mapping uses offering.id, not provider.id or linked service_id', async () => {
    const { rows: [row], calls } = await map();
    assert.deepEqual(row.servicesOffered[0].translationSource, { kind: 'service-offering', id: offering.id, providerId: provider.id, field: 'name' });
    assert.equal(row.servicesOffered[0].name, offering.name);
    assert.equal(calls.find(call => call.table === 'service_offerings').select, 'id,provider_id,service_id,name,price_label,duration_label,status');
    assert.ok(calls.find(call => call.table === 'service_offerings').filters.some(filter => JSON.stringify(filter) === '["in","status",["approved"]]'));
  });
  await check('Only an absent offering list uses service.title and its own service ID', async () => {
    const { rows: [row] } = await map({ offerings: [] });
    assert.deepEqual(row.servicesOffered[0].translationSource, { kind: 'service', id: service.id, providerId: provider.id, field: 'title' });
    assert.equal(row.servicesOffered[0].name, service.title); assert.ok(!JSON.stringify(row).includes(service.description));
  });
  await check('Pending provider or offering rows have no translation provenance, including owner views', async () => {
    const { rows: [row] } = await map({ row: { ...provider, status: 'pending' }, offerings: [{ ...offering, status: 'pending' }], options: { includePendingOwned: true } });
    assert.equal(row.translationSource, undefined); assert.equal(row.servicesOffered[0].translationSource, undefined);
    const fallback = await map({ offerings: [], services: [{ ...service, status: 'pending' }], options: { includePendingOwned: true } });
    assert.equal(fallback.rows[0].servicesOffered[0].translationSource, undefined);
  });
  await check('Synthetic provider mapping does not invent ordinary translation provenance', () => {
    const source = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'mapSyntheticService').getText(parsed);
    const { mapSyntheticService } = evaluate('export ' + source, apiFile);
    const row = mapSyntheticService({ id: 'ai:' + uid(50), actor: { id: 'ai:' + uid(51) }, bio: 'Synthetic biography' });
    assert.equal(row.translationSource, undefined); assert.equal(row.isSynthetic, true);
  });
  await check('New route kinds accept only exact visible fields with UUID owner/provider parents', () => {
    for (const [kind, field] of [['service-provider', 'bio'], ['service-offering', 'name'], ['service', 'title']]) {
      const source = { kind, field, id: uid(20), parentId: uid(10), memberId: uid(1), original: '  Original unmodified  ', eligible: true };
      for (const target of ['en', 'ckb', 'nb']) assert.equal(memberFieldInput(source, target).original, source.original);
      for (const parentId of [undefined, '', 'ai:' + uid(10), 'local-service-1']) assert.equal(memberFieldInput({ ...source, parentId }, 'en'), null);
      for (const field of ['business_name', 'price_label', 'description']) assert.equal(memberFieldInput({ ...source, field }, 'en'), null);
    }
  });
  const init = variableInitializer(routeFile, 'serviceTranslation');
  const visible = { id: provider.id, ownerId: provider.owner_id, translationSource: { id: provider.id, ownerId: provider.owner_id }, verified: true, listingStatus: 'active' };
  const base = { authUserId: uid(1), liveCurrentUserId: uid(1), usingLiveProviders: true, providerUsesLiveApi: true, isSyntheticProvider: false,
    provider: visible, liveProvider: visible, providerFromSource: undefined, translationAccount: { isCurrent: () => true },
    isCurrentUserLoading: false, isCurrentUserError: false, liveProviderQuery: { isSuccess: true, isFetching: false },
    liveProvidersQuery: { isSuccess: true, isFetching: false }, preferencesQuery: { isSuccess: true, isFetching: false },
    excludedShareProfileIds: [], isSameLiveUserId: (a, b) => Boolean(a && b && a === b) };
  const guard = patch => evaluate('export const value = (' + init.node.getText(init.source) + ');', routeFile, { globals: { ...base, ...patch } }).value;
  await check('Actual route eligibility requires live approved active ordinary provider and matching provenance', () => {
    assert.equal(guard({}).eligible, true);
    for (const patch of [{ usingLiveProviders: false }, { providerUsesLiveApi: false },
      { provider: { ...visible, verified: false } }, { provider: { ...visible, listingStatus: 'expired' } },
      { provider: { ...visible, translationSource: undefined } },
      { provider: { ...visible, translationSource: { id: uid(99), ownerId: provider.owner_id } } },
      { provider: { ...visible, translationSource: { id: provider.id, ownerId: uid(99) } } }]) assert.equal(guard(patch).eligible, false);
  });
  await check('Actual route access rejects account switches, stale/failed detail reads and blocked owners', () => {
    assert.equal(guard({}).isAccessible(), true);
    for (const patch of [{ translationAccount: { isCurrent: () => false } }, { isCurrentUserLoading: true }, { isCurrentUserError: true },
      { authUserId: uid(99) }, { liveProviderQuery: { isSuccess: false, isFetching: false } }, { liveProviderQuery: { isSuccess: true, isFetching: true } },
      { preferencesQuery: { isSuccess: false } }, { preferencesQuery: { isSuccess: true, isFetching: true } }, { excludedShareProfileIds: [provider.owner_id] }]) {
      assert.equal(guard(patch).isAccessible(), false);
    }
  });
  await check('Actual route fallback is guarded by the source query, not a successful unrelated detail read', () => {
    assert.equal(guard({ liveProvider: undefined, providerFromSource: visible }).isAccessible(), true);
    assert.equal(guard({ liveProvider: undefined, providerFromSource: visible, liveProvidersQuery: { isSuccess: false } }).isAccessible(), false);
    assert.equal(guard({ liveProvider: undefined, providerFromSource: visible, liveProvidersQuery: { isSuccess: true, isFetching: true } }).isAccessible(), false);
    assert.equal(guard({ provider: { ...visible }, liveProvider: undefined, providerFromSource: visible }).isAccessible(), false);
  });
  const route = fs.readFileSync(routeFile, 'utf8');
  const tree = ts.createSourceFile(routeFile, route, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), bindings = [];
  const visit = node => { if (ts.isJsxOpeningElement(node) && ['ServiceBioTranslation','ServiceOfferingTranslation'].includes(node.tagName.getText(tree))) {
    const binding = Object.fromEntries(node.attributes.properties.filter(ts.isJsxAttribute).map(prop => [prop.name.getText(tree), prop.initializer?.getText(tree)]));
    // Request choices are covered by the separate chat-extras suite.
    if (binding.providerId !== '{providerId}') bindings.push(binding);
  } ts.forEachChild(node, visit); }; visit(tree);
  await check('Actual service JSX reads original bio and exact offering source; it does not expose services.description', () => {
    assert.equal(bindings.length, 2); assert.equal(bindings[0].parentId, '{provider.ownerId}'); assert.equal(bindings[0].original, '{provider.bio}');
    assert.equal(bindings[1].service, '{service}'); assert.equal(bindings[1].providerId, '{provider.id}'); assert.equal(bindings[1].field, '"name"');
    const offeringFile='rork-2026-main/expo/components/translation/ServiceOfferingTranslation.tsx';
    const offeringTree=ts.createSourceFile(offeringFile,fs.readFileSync(offeringFile,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let expression;
    function find(node){if(ts.isJsxOpeningElement(node)&&node.tagName.getText(offeringTree)==='MemberTranslationField')
      expression=node.attributes.properties.find(p=>ts.isJsxAttribute(p)&&p.name.getText(offeringTree)==='eligible').initializer.expression.getText(offeringTree);
      ts.forEachChild(node,find);}find(offeringTree);
    const eligible = patch => evaluate('export const value = (' + expression + ');', offeringFile, { globals: {
      translation: { eligible: true }, providerId: visible.id, service: { translationSource: { providerId: visible.id } }, ...patch,
    } }).value;
    assert.equal(eligible({}), true); assert.equal(eligible({ service: {} }), false);
    assert.equal(eligible({ service: { translationSource: { providerId: uid(99) } } }), false);
    assert.doesNotMatch(route, /original=\{(?:provider|service)\.(?:description|businessName|price)/);
  });
  await check('Ask, request, share, pricing and brand handlers still use unmodified source values', () => {
    assert.match(route, /onPress=\{\(\) => askAboutService\(service\)\}/);
    assert.match(route, /onPress=\{\(\) => onSelect\(service.name\)\}/);
    assert.match(route, /onSelect=\{setRequestServiceName\}/);
    const requestCalls = [];
    const findRequest = node => {
      if (ts.isCallExpression(node) && node.expression.getText(tree) === 'openProviderMessage'
        && node.arguments[0]?.getText(tree) === 'draftMessage') requestCalls.push(node);
      ts.forEachChild(node, findRequest);
    };
    findRequest(tree);
    assert.equal(requestCalls.length, 1);
    assert.deepEqual(requestCalls[0].arguments.map(argument => argument.getText(tree)), ['draftMessage', 'selectedRequestService.name', '"request"']);
    assert.match(route, /sharedServiceName: provider.businessName/);
    assert.match(route, /numberOfLines=\{1\}>\{service.price\}<\/Text>/);
  });
  const sources = [apiFile, routeFile, app + 'types/domain.ts', app + 'lib/translation/memberTranslationField.ts', app + 'lib/translation/memberTranslationText.ts'];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SERVICE_BINDINGS_PASS', results, passedGroups: results.length, bindings,
    sourceFiles: sources.map(file => ({ path: file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })),
    testSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual mapper with synthetic database port, actual route access expressions and JSX binding checks; not hosted or full mounted route acceptance.',
      'Provider bio, offering name and fallback service title only. Brands/prices remain original; descriptions not rendered by this route are not added.',
      'Request selection chips, previews, reviews, tags, durations and other remaining surfaces are not covered by these translation consumers.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-service-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
