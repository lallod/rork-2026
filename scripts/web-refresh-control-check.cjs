const assert = require('node:assert/strict');
const fs = require('node:fs');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/components/AccessibleRefreshControl.web.tsx';
const { node, source } = variableInitializer(file, 'responder');
let passed = 0;
function test(name, run) { run(); passed++; console.log(`PASS ${name}`); }
function fixture(overrides = {}) {
  let refreshes = 0;
  const container = {};
  const scroller = { overflowY: 'auto', scrollHeight: 900, clientHeight: 400, scrollTop: 0, parentElement: container };
  const target = { overflowY: 'visible', parentElement: scroller };
  const values = [];
  const latest = { current: { enabled: true, refreshing: false, reducedMotion: false, onRefresh() { refreshes++; }, ...overrides } };
  const pendingRefresh = { current: false };
  const handlers = evaluate(`module.exports = ${node.getText(source)}`, file, { globals: {
    useRef: current => ({ current }), PanResponder: { create: value => value }, latest, pendingRefresh,
    containerRef: { current: container }, reachedThreshold: { current: false },
    pull: { setValue: value => values.push(value), stopAnimation() {} },
    getComputedStyle: value => value,
  } });
  return { handlers, target, scroller, latest, pendingRefresh, values, count: () => refreshes,
    capture(dy = 90, dx = 0) { return handlers.onMoveShouldSetPanResponder({ target }, { dy, dx }); },
    move(dy) { handlers.onPanResponderMove({}, { dy }); },
  };
}
test('Pull begins only downward at the top of the nearest scroll area', () => {
  const f = fixture(); assert.equal(f.capture(), true);
  assert.equal(f.capture(-90), false); assert.equal(f.capture(8), false); assert.equal(f.capture(80, 70), false);
  f.scroller.scrollTop = 12; assert.equal(f.capture(), false);
});
test('Nested scrolling cannot refresh the outer list while partway down', () => {
  const f = fixture(); f.target.parentElement = { overflowY: 'scroll', scrollTop: 10, scrollHeight: 300, clientHeight: 100, parentElement: f.scroller };
  assert.equal(f.capture(), false);
});
for (const overrides of [{ enabled: false }, { refreshing: true }]) test(`No gesture capture with ${JSON.stringify(overrides)}`, () => assert.equal(fixture(overrides).capture(), false));
test('A short pull returns to rest without refreshing', () => {
  const f = fixture(); f.handlers.onPanResponderGrant(); f.move(50); f.handlers.onPanResponderRelease();
  assert.equal(f.count(), 0); assert.equal(f.values.at(-1), 0);
});
test('A completed pull refreshes once, even before React updates refreshing', () => {
  const f = fixture(); f.move(90); f.handlers.onPanResponderRelease(); f.move(90); f.handlers.onPanResponderRelease();
  assert.equal(f.count(), 1); assert.equal(f.capture(), false);
});
test('A cancelled pull does not refresh and clears the threshold', () => {
  const f = fixture(); f.move(90); f.handlers.onPanResponderTerminate(); f.handlers.onPanResponderRelease();
  assert.equal(f.count(), 0); assert.equal(f.values.at(-1), 0);
});
test('Dragging back below the threshold cancels refresh', () => {
  const f = fixture(); f.move(100); f.move(20); f.handlers.onPanResponderRelease(); assert.equal(f.count(), 0);
});
test('Latest disabled state wins over a gesture already in progress', () => {
  const f = fixture(); f.move(90); f.latest.current.enabled = false; f.handlers.onPanResponderRelease(); assert.equal(f.count(), 0);
});
test('Latest callback is used without rebuilding child component types', () => {
  const f = fixture(); let current = 0; f.latest.current.onRefresh = () => current++; f.move(90); f.handlers.onPanResponderRelease();
  assert.equal(current, 1); assert.equal(f.count(), 0);
});
test('Reduced motion preserves refresh without moving list content', () => {
  const f = fixture({ reducedMotion: true }); f.move(90); assert.deepEqual(f.values, []); f.handlers.onPanResponderRelease(); assert.equal(f.count(), 1);
});
test('Large pulls remain bounded and upward motion does not translate content', () => {
  const f = fixture(); f.move(900); assert.equal(f.values.at(-1), 76); f.move(-20); assert.equal(f.values.at(-1), 0);
});
test('The web wrapper preserves child identity instead of creating animated component types', () => {
  const text = fs.readFileSync(file, 'utf8'); assert.doesNotMatch(text, /createAnimatedComponent|cloneElement|children\.type/);
  assert.match(text, /<Animated\.View[\s\S]*\{children\}/);
  assert.match(text, /LocalizedActivityIndicator as ActivityIndicator/);
});
for (const usingLiveFeed of [false, true]) test(`Feed refresh reads the actual ${usingLiveFeed ? 'live' : 'local'} sources and ignores stale completion`, () => {
  const feed = 'rork-2026-main/expo/app/(tabs)/(feed)/index.tsx';
  const { node, source } = variableInitializer(feed, 'onRefresh');
  const calls = [], busy = [], generation = { current: 2 };
  let finish;
  const globals = { usingLiveFeed, useCallback: callback => callback, feedRequestGenerationRef: generation,
    loadingMoreRef: { current: true }, setFeedPaginationError() {}, setRefreshing: value => busy.push(value),
    Promise: { allSettled: values => ({ finally(callback) { finish = callback; return values; } }) },
  };
  for (const name of ['liveFeedQuery', 'liveStoriesQuery', 'hiddenPostIdsQuery', 'localDraftPostsQuery', 'localDraftStoriesQuery']) globals[name] = { refetch() { calls.push(name); return name; } };
  const refresh = evaluate(`module.exports = ${node.getText(source)}`, feed, { globals });
  refresh();
  assert.deepEqual(calls, usingLiveFeed ? ['liveFeedQuery', 'liveStoriesQuery', 'hiddenPostIdsQuery'] : ['localDraftPostsQuery', 'localDraftStoriesQuery', 'hiddenPostIdsQuery']);
  finish(); assert.deepEqual(busy, [true, false]);
  refresh(); generation.current++; finish(); assert.deepEqual(busy, [true, false, true]);
});
test('Local feed does not invent empty pagination work', () => {
  const feed = 'rork-2026-main/expo/app/(tabs)/(feed)/index.tsx';
  const { node, source } = variableInitializer(feed, 'loadMorePosts');
  const loadMore = evaluate(`module.exports = ${node.getText(source)}`, feed, { globals: { usingLiveFeed: false, liveCurrentUserId: 'me', refreshing: false, useCallback: callback => callback } });
  assert.equal(loadMore(), undefined);
});
test('Notification refresh state follows the active queries instead of a constant false value', () => {
  const file = 'rork-2026-main/expo/app/(tabs)/notifications/index.tsx';
  const { node, source } = variableInitializer(file, 'isRefreshing');
  for (const isLiveMode of [false, true]) for (const busy of [false, true]) {
    const globals = { isLiveMode, liveNotificationsQuery: { isRefetching: busy }, localNotificationsQuery: { isRefetching: false }, localEventsQuery: { isRefetching: false }, localEventVisibilityStateQuery: { isRefetching: busy } };
    assert.equal(evaluate(`module.exports = ${node.getText(source)}`, file, { globals }), busy);
  }
});
console.log(JSON.stringify({ passed, failed: 0 }));
