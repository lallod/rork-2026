const assert = require('node:assert/strict'), fs = require('node:fs');
const { loadSource, variableInitializer, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const { setup } = require('./own-event-reads-check.cjs');
const { OWNER, OTHER, id } = require('./lib/community-client-fixture.cjs');
const file = 'rork-2026-main/expo/app/events.tsx', results = [];
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', detail: e.stack }); } }
function deadlineFixture(run) {
  const timers = new Map(), calls = [], listeners = new Set(); let aborted = false, counter = 0;
  const signal = { get aborted() { return aborted; }, addEventListener(type, fn) { assert.equal(type, 'abort'); listeners.add(fn); }, removeEventListener(type, fn) { listeners.delete(fn); } };
  const api = loadSource('rork-2026-main/expo/lib/events/eventDiscoveryRead.ts', { imports: { '@/lib/api/events': { fetchLiveEvents(...args) { calls.push(args); return run(...args); } } }, globals: {
    setTimeout(fn, delay) { assert.equal(delay, 15000); timers.set(++counter, fn); return counter; }, clearTimeout(key) { timers.delete(key); },
  } });
  return { calls, timers, listeners, read: (params = { query: 'Cultural', offset: 20 }, owner = OWNER) => api.readEventDiscoveryPage(params, owner, signal), expire() { for (const fn of [...timers.values()]) fn(); }, abort() { aborted = true; for (const fn of [...listeners]) fn(); } };
}
function callback(name, query, live = true, owner = OWNER) {
  const { node, source } = variableInitializer(file, name);
  return evaluate('module.exports=' + node.getText(source), file, { globals: { useCallback: fn => fn, usingLiveEvents: live, liveCurrentUserId: owner, liveEventsQuery: query } });
}
function footer(options = {}) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  let expression;
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'ListFooterComponent') expression = node.initializer.expression;
    ts.forEachChild(node, visit);
  }
  visit(source); assert(expression);
  const style = variableInitializer(file, 'styles');
  const styles = evaluate('module.exports=' + style.node.getText(style.source), file, { globals: { StyleSheet: { create: x => x, hairlineWidth: 1, absoluteFill: {} } } });
  const query = { isFetching: false, isFetchNextPageError: false, ...options.query };
  let retries = 0;
  const compiled = ts.transpileModule('module.exports=(' + expression.getText(source) + ');', {
    fileName: file, compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const tree = evaluate(compiled, file + '.js', { globals: {
    React: { createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }) },
    View: 'View', Text: 'Text', TouchableOpacity: 'Button', styles, colors: { destructive: '#aa2222', mutedForeground: '#555555' },
    usingLiveEvents: options.live ?? true, filteredEvents: options.empty ? [] : ['event'], liveEventsQuery: query,
    isLoadingMoreEvents: options.loading ?? false, hasMoreLiveEvents: options.more ?? true,
    statusNotice: query.isFetchNextPageError ? 'Could not load more events.' : null, retryLiveEvents: () => { retries++; },
  } });
  const nodes = [];
  function walk(node) { if (!node || typeof node !== 'object') return; nodes.push(node); (node.children || []).forEach(walk); }
  walk(tree);
  return { tree, nodes, text: nodes.flatMap(node => node.children.filter(value => typeof value === 'string')), get retries() { return retries; } };
}
async function main() {
  await test('Next-page failure replaces the misleading footer with reachable error and retry', () => {
    const f = footer({ query: { isFetchNextPageError: true } });
    assert(f.text.includes('Could not load more events.'));
    assert(!f.text.includes('Scroll for more events'));
    const button = f.nodes.find(node => node.props.testID === 'events-pagination-retry'); assert(button);
    assert.equal(button.props.accessibilityLabel, 'Retry'); assert.equal(button.props.disabled, false);
    assert.equal(button.props.style[0].minHeight, 48); button.props.onPress(); assert.equal(f.retries, 1);
  });
  await test('Footer retry is disabled and announced busy while a request is running', () => {
    const f = footer({ query: { isFetchNextPageError: true, isFetching: true }, loading: true });
    const button = f.nodes.find(node => node.props.testID === 'events-pagination-retry'); assert(button);
    assert.equal(button.props.disabled, true); assert.equal(button.props.accessibilityState.busy, true);
    assert(f.text.includes('Loading more events...')); assert(!f.text.includes('Scroll for more events'));
  });
  for (const [options, expected] of [[{}, 'Scroll for more events'], [{ loading: true }, 'Loading more events...'], [{ more: false }, 'All matching events loaded']]) {
    await test('Healthy footer retains ' + expected, () => { const f = footer(options); assert(f.text.includes(expected)); assert(!f.nodes.some(node => node.props.testID === 'events-pagination-retry')); });
  }
  for (const options of [{ live: false }, { empty: true }]) await test('No paging footer for ' + JSON.stringify(options), () => assert.equal(footer(options).tree, null));
  await test('Successful read retains exact owner/filter/page and releases deadline', async () => {
    const f = deadlineFixture(async () => ['event']); assert.deepEqual(await f.read(), ['event']); assert.equal(f.calls.length, 1); assert.equal(f.calls[0][1], OWNER); assert.equal(f.calls[0][0].offset, 20); assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
  });
  for (const sync of [false, true]) await test(`Read rejection cleans deadline, sync=${sync}`, async () => {
    const f = deadlineFixture(() => { if (sync) throw Error('offline'); return Promise.reject(Error('offline')); }); await assert.rejects(f.read(), /offline/); assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
  });
  for (const finish of ['resolve', 'reject']) await test(`Timed-out read cannot accept late ${finish}; retry is a new explicit read`, async () => {
    const gate = deferred(); let first = true; const f = deadlineFixture(() => { if (first) { first = false; return gate.promise; } return Promise.resolve(['retry']); });
    const pending = f.read(), rejected = assert.rejects(pending, /timed out/); f.expire(); await rejected; assert.equal(f.calls.length, 1); assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
    gate[finish](finish === 'resolve' ? ['late'] : Error('late')); await tick(); assert.equal(f.calls.length, 1); assert.deepEqual(await f.read(), ['retry']); assert.equal(f.calls.length, 2);
  });
  await test('Cancelled obsolete filter cannot complete and releases listener', async () => {
    const gate = deferred(), f = deadlineFixture(() => gate.promise); const pending = f.read(), rejected = assert.rejects(pending, /cancelled/); f.abort(); await rejected; gate.resolve(['old']); await tick(); assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Already cancelled filter never dispatches', async () => { const f = deadlineFixture(async () => []); f.abort(); await assert.rejects(f.read(), /cancelled/); assert.equal(f.calls.length, 0); assert.equal(f.timers.size, 0); });
  for (const next of [false, true]) await test(`Explicit retry targets ${next ? 'next page' : 'current query'} only`, async () => {
    const calls = [], q = { isFetching: false, isFetchNextPageError: next, refetch: async options => calls.push(['first', options]), fetchNextPage: async options => calls.push(['next', options]) };
    callback('retryLiveEvents', q)(); await tick(); assert.equal(calls.length, 1); assert.equal(calls[0][0], next ? 'next' : 'first'); assert.equal(calls[0][1].cancelRefetch, false);
  });
  for (const variant of ['busy', 'local', 'ownerless']) await test(`Retry ignored when ${variant}`, () => {
    let calls = 0; callback('retryLiveEvents', { isFetching: variant === 'busy', refetch() { calls++; }, fetchNextPage() { calls++; } }, variant !== 'local', variant === 'ownerless' ? '' : OWNER)(); assert.equal(calls, 0);
  });
  await test('Failed pagination never automatically retries on scroll', () => {
    let calls = 0; callback('loadMoreLiveEvents', { hasNextPage: true, isFetching: false, isFetchNextPageError: true, fetchNextPage() { calls++; } })(); assert.equal(calls, 0);
  });
  await test('Manual read retry failures are contained', async () => { callback('retryLiveEvents', { isFetching: false, refetch: () => Promise.reject(Error('offline')) })(); await tick(); });
  for (const query of ['Cultural', 'cUlTuR', '  cultural  ']) await test(`AI category search supports ${JSON.stringify(query)}`, async () => {
    const f = setup(); f.base.state.rows.events = [];
    const activity = { id: `ai:${id(82)}`, activityType: 'event', isSynthetic: true, syntheticDisclosure: 'Fixture AI', occurredAt: '2030-01-01T12:00:00Z', title: 'Govend Dance', description: 'A neutral fixture', city: 'Oslo', category: 'Cultural', actor: { id: OTHER, name: 'Fixture', avatar: '', isSynthetic: true } };
    f.base.state.rpc.set('beta_synthetic_public_activities', () => ({ data: [{ activity }], error: null }));
    f.base.state.rpc.set('beta_synthetic_activity_engagement', () => ({ data: [], error: null }));
    const found = await f.api.fetchLiveEvents({ query }, OWNER); assert.equal(found.length, 1); assert.equal(found[0].category, 'Cultural'); assert.equal(f.base.state.writes.length, 0);
    const filter = f.calls.find(c => c.name === 'events').args.find(a => a.method === 'or'); assert.match(filter.values[0], /category\.ilike/);
  });
  await test('Search query keeps SQL literals escaped through the existing filter builder', async () => {
    const f = setup(); await f.api.fetchLiveEvents({ query: 'a%,title.eq.fake' }, OWNER);
    const filter = f.calls.find(c => c.name === 'events').args.find(a => a.method === 'or'); assert.match(filter.values[0], /category\.ilike/); assert.match(filter.values[0], /"/); assert.equal(f.base.state.writes.length, 0);
  });
  await test('Native retry remains translated, reachable and duplicate-safe', () => {
    const source = fs.readFileSync(file, 'utf8'); assert.match(source, /queryFn: \(\{ pageParam, signal \}\) => readEventDiscoveryPage/); assert.match(source, /testID="events-retry"/); assert.match(source, /disabled=\{liveEventsQuery\.isFetching\}/); assert.match(source, /onPress=\{retryLiveEvents\}/); assert.match(source, /retryButton: \{ minHeight: 48/);
    const { node, source: ast } = variableInitializer(file, 'liveEventsQuery'); assert.match(node.getText(ast), /retry: false/);
  });
  console.log(JSON.stringify({ ok: results.every(r => r.status === 'PASS'), total: results.length, passed: results.filter(r => r.status === 'PASS').length, failures: results.filter(r => r.status !== 'PASS') }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
