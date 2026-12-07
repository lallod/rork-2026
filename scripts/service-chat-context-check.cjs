const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { evaluate, loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const userIds = 'rork-2026-main/expo/lib/api/userIds.ts';
const identities = loadSource(userIds);
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const cache = new Map(), results = [];
function init(name, globals) {
  if (!cache.has(name)) { const found = variableInitializer(file, name); cache.set(name, found.node.getText(found.source)); }
  return evaluate('export const value=' + cache.get(name), file, { globals: { useMemo: fn => fn(), ...identities, ...globals } }).value;
}
function check(name, run) {
  try { run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
const uid = n => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const owner = uid(1), other = uid(2);
const globals = patch => ({ providerContextId: undefined, sharedId: undefined, resolvedUserId: owner, resolvedUserName: 'Studio', profile: undefined, serviceProviderSource: [], ...patch });
function permutations(rows) {
  if (!rows.length) return [[]];
  return rows.flatMap((row, i) => permutations(rows.filter((_, j) => j !== i)).map(rest => [row, ...rest]));
}

for (const synthetic of [false, true]) {
  const type = synthetic ? 'AI' : 'real';
  const prefix = synthetic ? 'ai:' : '';
  const selected = { id: prefix + uid(10), ownerId: owner, businessName: 'Studio', location: 'Halabja, Iraq', rating: 4.7, reviews: 3, isSynthetic: synthetic };
  const sibling = { ...selected, id: prefix + uid(11), location: 'Zakho, Iraq', rating: 4.5, reviews: 2 };
  const foreign = { ...selected, id: prefix + uid(12), ownerId: other, location: 'Oslo, Norway' };
  const get = patch => init('serviceRecipient', globals({ serviceProviderSource: [foreign, sibling, selected], ...patch }));
  for (const [index, providers] of permutations([foreign, sibling, selected]).entries()) {
    check(`${type}: explicit service wins independently of list order ${index + 1}`, () => {
      assert.equal(get({ providerContextId: selected.id, sharedId: sibling.id, serviceProviderSource: providers }), selected);
    });
  }
  check(`${type}: selected service location and aggregate stay together`, () => {
    const result = get({ providerContextId: selected.id });
    assert.equal(result.location, 'Halabja, Iraq'); assert.equal(result.rating, 4.7); assert.equal(result.reviews, 3);
  });
  check(`${type}: explicit service still works when its owner profile is loaded`, () => {
    assert.equal(get({ providerContextId: selected.id, profile: { id: owner } }), selected);
  });
  for (const providers of [[], [sibling], [foreign]]) {
    check(`${type}: missing selected service never falls back to ${providers[0]?.location || 'empty data'}`, () => {
      assert.equal(get({ providerContextId: selected.id, serviceProviderSource: providers }), undefined);
    });
  }
  check(`${type}: missing explicit service does not fall back to a shared service`, () => {
    assert.equal(get({ providerContextId: prefix + uid(99), sharedId: sibling.id }), undefined);
  });
  check(`${type}: foreign explicit service cannot replace the route recipient`, () => {
    assert.equal(get({ providerContextId: foreign.id }), undefined);
  });
  check(`${type}: an explicit context needs a recipient`, () => {
    assert.equal(get({ providerContextId: selected.id, resolvedUserId: undefined }), undefined);
  });
  check(`${type}: sharing a foreign service does not change an ordinary profile chat`, () => {
    assert.equal(get({ sharedId: foreign.id, profile: { id: owner } }), undefined);
  });
  check(`${type}: a shared service may describe its actual owner only`, () => {
    assert.equal(get({ sharedId: selected.id }), selected);
  });
  check(`${type}: matching business name cannot select another owner`, () => {
    assert.equal(get({ serviceProviderSource: [foreign] }), undefined);
  });
  check(`${type}: no ambiguous owner-only selection among multiple services`, () => {
    assert.equal(get({ serviceProviderSource: [sibling, selected] }), undefined);
  });
  check(`${type}: a unique owner-only legacy service remains supported`, () => {
    assert.equal(get({ serviceProviderSource: [foreign, selected] }), selected);
  });
  check(`${type}: a direct provider identifier remains supported`, () => {
    assert.equal(get({ resolvedUserId: selected.id }), selected);
  });
  check(`${type}: exact provider identifier wins before another listing's owner match`, () => {
    const misleading = { ...foreign, ownerId: selected.id };
    assert.equal(get({ resolvedUserId: selected.id, serviceProviderSource: [misleading, selected] }), selected);
  });
  check(`${type}: changing explicit context switches to its own service`, () => {
    assert.equal(get({ providerContextId: sibling.id }), sibling);
    assert.equal(get({ providerContextId: selected.id }), selected);
  });
  check(`${type}: current review queries use the selected service identity`, () => {
    const serviceRecipient = get({ providerContextId: selected.id });
    const live = init('liveServiceReviewsQuery', { serviceRecipient, dataSourceMode: 'live', hasLiveBackend: true,
      useQuery: options => options, queryKeys: { services: { reviews: id => ['service-reviews', id] } }, fetchLiveServiceReviews: id => id });
    assert.equal(live.queryFn(), selected.id); assert.equal(live.queryKey[1], selected.id); assert.equal(live.enabled, true);
    const local = init('localServiceReviewsQuery', { serviceRecipient, dataSourceMode: 'demo', useQuery: options => options, fetchLocalServiceReviews: id => id });
    assert.equal(local.queryFn(), selected.id); assert.equal(local.queryKey[2], selected.id);
  });
  check(`${type}: selected service keeps navigation on its own profile`, () => {
    const serviceRecipient = get({ providerContextId: selected.id });
    const node = [];
    function visit(n) { if (ts.isJsxSelfClosingElement(n) && n.tagName.getText(source) === 'ServiceConversationIntro') node.push(n); ts.forEachChild(n, visit); }
    visit(source); assert.equal(node.length, 1);
    const handler = node[0].attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(source) === 'onViewProfile').initializer.expression;
    const calls = [];
    evaluate('export const value=' + handler.getText(source), file, { globals: { serviceRecipient, router: { push: value => calls.push(value) } } }).value();
    assert.equal(calls[0].params.providerId, selected.id);
  });
}
check('An explicit user ID cannot be overwritten by a same-name profile', () => {
  assert.equal(init('resolvedUserId', { rawUserId: owner, legacyNamedProfile: { id: other } }), owner);
});
check('An explicit user ID retains its original legacy spelling', () => {
  assert.equal(init('resolvedUserId', { rawUserId: '2', legacyNamedProfile: { id: 'u3' } }), '2');
});
check('Name-only legacy links still use the matched profile', () => {
  assert.equal(init('resolvedUserId', { rawUserId: undefined, legacyNamedProfile: { id: owner } }), owner);
});
check('No ID and no named profile remains unresolved', () => {
  assert.equal(init('resolvedUserId', { rawUserId: undefined, legacyNamedProfile: undefined }), undefined);
});
check('Legacy user-ID aliases match service owners', () => {
  const provider = { id: 'local-service:legacy', ownerId: 'u3', businessName: 'Legacy' };
  assert.equal(init('serviceRecipient', globals({ resolvedUserId: '2', providerContextId: provider.id, serviceProviderSource: [provider] })), provider);
});
for (const profile of [undefined, { id: owner }]) {
  check(`Unavailable explicit service blocks conversation resolution with profile=${Boolean(profile)}`, () => {
    assert.equal(init('hasResolvedRecipient', { hasRecipient: true, providerContextId: 'missing', profile, serviceRecipient: undefined }), false);
  });
}
check('Ordinary profile conversation remains resolved without service context', () => {
  assert.equal(init('hasResolvedRecipient', { hasRecipient: true, providerContextId: undefined, profile: { id: owner }, serviceRecipient: undefined }), true);
});
check('Valid explicit service conversation remains resolved', () => {
  assert.equal(init('hasResolvedRecipient', { hasRecipient: true, providerContextId: 'service', profile: undefined, serviceRecipient: { id: 'service' } }), true);
});
check('Service context cannot create a recipient when no route recipient exists', () => {
  assert.equal(init('hasResolvedRecipient', { hasRecipient: false, providerContextId: 'service', profile: undefined, serviceRecipient: { id: 'service' } }), false);
});
const report = { status: results.every(row => row.status === 'PASS') ? 'PASS' : 'FAIL', passed: results.filter(row => row.status === 'PASS').length, total: results.length,
  scope: 'Actual chat recipient/context selectors and consumers in isolated source tests. No network, native or physical-device claim.',
  sources: Object.fromEntries([file, userIds].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])), results };
const output = process.argv.indexOf('--out');
if (output >= 0) { const target = path.resolve(process.argv[output + 1]); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n'); }
console.log(JSON.stringify(report, null, 2));
if (report.status !== 'PASS') process.exitCode = 1;
