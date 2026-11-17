const assert = require('node:assert/strict');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const feed = 'rork-2026-main/expo/app/(tabs)/(feed)/index.tsx';
const swipe = 'rork-2026-main/expo/app/(tabs)/swipe/index.tsx';

function value(file, name, globals) {
  const { node, source } = variableInitializer(file, name);
  return evaluate(`module.exports = ${node.getText(source)};`, file, { globals: { useCallback: (fn) => fn, ...globals } });
}
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

async function main() {
  const posts = deferred(), stories = deferred(), hidden = deferred();
  const calls = [];
  const state = { refreshing: false, error: false, items: [] };
  const globals = {
    feedRequestGenerationRef: { current: 0 }, loadingMoreRef: { current: false },
    liveFeedOffsetRef: { current: 20 }, liveFeedHasMoreRef: { current: true },
    usingLiveFeed: true, liveCurrentUserId: 'fixture-user', refreshing: false, FEED_PAGE_SIZE: 20,
    setRefreshing: (flag) => { state.refreshing = flag; },
    setFeedPaginationError: (flag) => { state.error = flag; },
    setLiveFeedItems: (updater) => { state.items = updater(state.items); },
    liveFeedPostToPost: (post) => post,
    liveFeedQuery: { refetch: () => { calls.push('posts'); return posts.promise; } },
    liveStoriesQuery: { refetch: () => { calls.push('stories'); return stories.promise; } },
    hiddenPostIdsQuery: { refetch: () => { calls.push('hidden'); return hidden.promise; } },
    localDraftPostsQuery: { refetch: () => { throw new Error('Live refresh must not load local posts'); } },
    localDraftStoriesQuery: { refetch: () => { throw new Error('Live refresh must not load local stories'); } },
  };
  const oldPage = deferred();
  const paginate = value(feed, 'loadMorePosts', { ...globals, fetchLiveFeedPosts: () => oldPage.promise });
  const pendingPage = paginate();
  const refresh = value(feed, 'onRefresh', globals)();
  assert.deepEqual(calls, ['posts', 'stories', 'hidden']);
  assert.equal(state.refreshing, true);
  oldPage.resolve([{ id: 'stale-post' }]);
  await pendingPage;
  assert.equal(state.items.length, 0, 'Pagination started before refresh cannot append stale data');
  posts.resolve([]);
  hidden.resolve([]);
  await Promise.resolve();
  assert.equal(state.refreshing, true, 'Spinner waits for stories too');
  stories.reject(new Error('Fixture story failure'));
  await refresh;
  assert.equal(state.refreshing, false, 'One failed surface cannot leave refresh stuck');

  await value(feed, 'loadMorePosts', { ...globals, fetchLiveFeedPosts: async () => { throw new Error('Offline'); } })();
  assert.equal(state.error, true, 'Pagination failure exposes retry state');
  assert.equal(globals.loadingMoreRef.current, false);
  await value(feed, 'loadMorePosts', { ...globals, fetchLiveFeedPosts: async () => [{ id: 'next' }] })();
  assert.equal(state.error, false);
  assert.equal(state.items.length, 1, 'Pagination recovers after retry');

  const queries = ['liveProfilesQuery', 'preferencesQuery', 'datingActionsQuery', 'membershipQuery'];
  for (const failed of queries) {
    const inputs = { isLiveMode: true, isAppDataLoading: false, isCurrentUserLoading: false };
    for (const name of queries) inputs[name] = { isError: name === failed, isLoading: false };
    const hasDatingLoadError = value(swipe, 'hasDatingLoadError', inputs);
    assert.equal(hasDatingLoadError, true, failed);
    assert.equal(value(swipe, 'hasProfiles', { hasDatingLoadError, shouldCompleteProfile: false, isLoadingProfiles: false, currentIndex: 0, filteredProfiles: [{}] }), false);
  }
  const pending = Object.fromEntries(queries.map((name) => [name, { isLoading: name === 'membershipQuery' }]));
  assert.equal(value(swipe, 'isLoadingProfiles', { ...pending, isLiveMode: true, isAppDataLoading: false, isCurrentUserLoading: false }), true);
  const retried = [];
  await value(swipe, 'retryDatingQueries', Object.fromEntries(queries.map((name) => [name, {
    refetch: async () => { retried.push(name); if (name === 'preferencesQuery') throw new Error('Fixture denial'); },
  }])))();
  assert.deepEqual(retried, queries);
  console.log('Discovery source callbacks: refresh all surfaces, stale pagination, failure/retry, Swipe dependency errors and membership loading pass.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
