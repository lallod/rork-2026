const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', route = app + 'app/service-profile.tsx', apiFile = app + 'lib/api/services.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const plain = v => JSON.parse(JSON.stringify(v)), results = [];
const ast = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const fn = (file, name) => ast(file).statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name).getText(ast(file));
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
const source = { id: uid(20), serviceId: uid(11), providerId: uid(10), authorId: uid(3) };
const review = { id: source.id, service_id: source.serviceId, reviewer_id: source.authorId, body: '  Original review text  ', rating: 4,
  status: 'approved', created_at: '2026-10-18T10:00:00Z' };
async function mapped(patch = {}, profilePresent = true) {
  const row = { ...review, ...patch }, calls = [];
  const supabase = { auth: { getUser: async () => ({ data: { user: { id: uid(1) } }, error: null }) }, from(table) {
    const filters = [], call = { table, filters }; calls.push(call);
    const q = { select(v) { call.select = v; return q; }, eq(...v) { filters.push(v); return q; }, in() { return q; }, is() { return q; },
      not() { return q; }, gte() { return q; }, order() { return q; }, limit() { return q; }, then(resolve) {
        return Promise.resolve({ data: table === 'services' ? [{ id: source.serviceId }] : table === 'profiles'
          ? profilePresent ? [{ user_id: row.reviewer_id, display_name: 'Original Person' }] : []
          : filters.find(f => f[0] === 'status')?.[1] === row.status ? [row] : [], error: null }).then(resolve);
      } }; return q;
  } };
  const { fetchLiveServiceReviews } = evaluate(fn(apiFile, 'fetchLiveServiceReviews'), apiFile, { globals: {
    supabase, isSupabaseAuthEnabled: () => true, isSyntheticActivityId: () => false, fetchSupabaseProfileAvatars: async () => new Map(),
  } });
  return { rows: plain(await fetchLiveServiceReviews(source.providerId)), calls };
}
function jsxBindings(file, component) {
  const tree = ast(file), found = []; function walk(n) { if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(tree) === component)
    found.push(Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(p => [p.name.getText(tree), p.initializer?.getText(tree)])));
    ts.forEachChild(n, walk); } walk(tree); return found;
}
async function main() {
  await check('The real review fetch mapper adds exact approved provenance and preserves body/name/rating', async () => {
    const { rows: [row], calls } = await mapped(); assert.deepEqual(row.translationSource, source);
    assert.equal(row.body, review.body); assert.equal(row.rating, 4); assert.equal(row.author.name, 'Original Person');
    assert.ok(calls.filter(c => c.table === 'service_reviews').every(c => c.select === 'id,service_id,reviewer_id,rating,body,status,created_at'));
  });
  await check('Pending, missing-author and non-public review responses do not gain source provenance', async () => {
    assert.equal((await mapped({ status: 'pending' })).rows[0].translationSource, undefined);
    assert.equal((await mapped({}, false)).rows.length, 0);
    assert.equal((await mapped({ reviewer_id: null })).rows[0].translationSource, undefined);
    for (const status of ['hidden', 'reported', 'unknown']) assert.equal((await mapped({ status })).rows.length, 0);
    const synthetic = fn(apiFile, 'mapSyntheticServiceReview'); assert.doesNotMatch(synthetic, /translationSource/);
  });
  const { mapLiveReview } = evaluate('export ' + fn(route, 'mapLiveReview'), route, { globals: {
    formatReviewDate: () => 'Just now', isSameLiveUserId: (a, b) => a === b,
  } });
  await check('Route mapping strips provenance from synthetic/pending/local variants', () => {
    const row = { id: source.id, authorId: source.authorId, body: review.body, status: 'published', translationSource: source };
    assert.deepEqual(plain(mapLiveReview(row).translationSource), source);
    for (const patch of [{ isSynthetic: true }, { status: 'pending' }, { status: undefined }, { translationSource: undefined }])
      assert.equal(mapLiveReview({ ...row, ...patch }).translationSource, undefined);
  });
  const binding = jsxBindings(route, 'MemberTranslationField').find(b => b.kind === '"service-review"');
  const eligible = patch => evaluate('export const value=' + binding.eligible.slice(1, -1), route, { globals: {
    translation: { eligible: true }, review: { id: source.id, authorId: source.authorId, status: 'published' }, providerId: source.providerId, source, ...patch,
  } }).value;
  await check('Review consumer binds body/id/service parent and refuses provider/author/id/status mismatches', () => {
    assert.equal(binding.original, '{review.body}'); assert.equal(binding.parentId, '{source?.serviceId}'); assert.equal(eligible({}), true);
    for (const patch of [{ translation: { eligible: false } }, { source: undefined }, { providerId: uid(99) },
      { source: { ...source, id: uid(99) } }, { source: { ...source, authorId: uid(99) } },
      { review: { id: source.id, authorId: source.authorId, status: 'pending' } }]) assert.ok(!eligible(patch));
  });
  const view = jsxBindings(route, 'ServiceReviewBody')[0];
  const reviewRow = {}, accessBase = { serviceTranslation: { isAccessible: () => true }, liveReviewsQuery: { isSuccess: true, isFetching: false },
    isFeedbackBusy: false, liveReviews: [reviewRow], review: reviewRow, excludedShareProfileIds: [], isSameLiveUserId: (a, b) => a === b };
  const access = patch => evaluate('export const value=' + view.translation.slice(1, -1), route, { globals: { ...accessBase, ...patch } }).value.isAccessible();
  await check('Actual review route checks query freshness, deletion, exact live row and hidden author', () => {
    assert.equal(access({}), true);
    for (const patch of [{ serviceTranslation: { isAccessible: () => false } }, { liveReviewsQuery: { isSuccess: false } },
      { liveReviewsQuery: { isSuccess: true, isFetching: true } }, { isFeedbackBusy: true }, { liveReviews: [] },
      { excludedShareProfileIds: [undefined] }]) assert.equal(access(patch), false);
  });
  const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
  await check('Review and duration references accept only exact allowlisted fields with real parents', () => {
    for (const [kind, field] of [['service-review', 'body'], ['service', 'duration_label'], ['service-offering', 'duration_label']]) {
      const input = { kind, field, id: uid(20), parentId: uid(10), memberId: uid(1), original: '  Original  ', eligible: true };
      for (const target of ['en', 'ckb', 'nb']) assert.equal(memberFieldInput(input, target).original, input.original);
      for (const patch of [{ parentId: undefined }, { parentId: 'ai:' + uid(10) }, { eligible: false }, { field: 'tags' }, { field: 'price_label' }])
        assert.equal(memberFieldInput({ ...input, ...patch }, 'en'), null);
    }
  });
  const categories = loadSource(app + 'constants/serviceCategories.ts', { imports: { 'lucide-react-native': new Proxy({}, { get: () => () => null }) } });
  const { serviceTagLabel } = loadSource(app + 'lib/services/serviceTagLabel.ts', { imports: { '@/constants/serviceCategories': categories } });
  await check('Every known generated category tag resolves to its app label; unknown/raw search keys are untouched', () => {
    for (const cat of categories.serviceCategories) for (const label of [cat.label, ...cat.subcategories]) {
      const tag = '#' + label.toLowerCase().replace(/[^a-z0-9]+/g, ''); assert.equal(serviceTagLabel(tag, s => 'UI:' + s), '#UI:' + label);
    }
    for (const tag of ['#UnknownBrand', '#madeup', 'Flexible', '#HAIR', '#hair extra'])
      assert.equal(serviceTagLabel(tag, () => { throw Error('Unknown tag entered UI translator'); }), tag);
    assert.match(fn(route, 'ServiceTagButton'), /onSearch\(tag\)/); assert.match(fn(route, 'ServiceTagButton'), /translate=\{false\}/);
  });
  await check('Duration consumers use exact source IDs, keep raw prices and leave request drafts unchanged', () => {
    const duration = fs.readFileSync(app + 'components/translation/ServiceDurationText.tsx', 'utf8');
    assert.match(duration, /field="duration_label" original=\{service.duration\}/);
    assert.match(duration, /service.translationSource\?\.providerId === providerId/);
    for (const file of [route, app + 'app/(tabs)/messages/chat.tsx']) assert.equal(jsxBindings(file, 'ServiceDurationText').length, 1);
    assert.match(fs.readFileSync(route, 'utf8'), /duration: selectedRequestService.duration/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const paths = [route, apiFile, app + 'components/translation/ServiceDurationText.tsx', app + 'lib/services/serviceTagLabel.ts',
    app + 'lib/translation/memberTranslationField.ts', app + 'lib/translation/memberTranslationText.ts', app + 'constants/serviceCategories.ts'];
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SERVICE_SECONDARY_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: paths.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual fetch mapper and route expressions with synthetic database ports; not hosted or fully mounted route acceptance.',
      'Known category tag labels only; unknown hashtags stay original search keys. Unapproved/local/synthetic reviews remain untranslated.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-service-secondary-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
