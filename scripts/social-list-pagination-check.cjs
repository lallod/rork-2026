const assert = require('node:assert/strict');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/social-list.tsx';
const { node, source } = variableInitializer(file, 'loadMoreLivePosts');
const results = [];
const json = value => JSON.parse(JSON.stringify(value));
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function fixture(options = {}) {
  let current = true, resolve, reject;
  const request = new Promise((res, rej) => { resolve = res; reject = rej; });
  const state = { calls: [], posts: [{ id: 'first', authorId: 'owner' }], loading: false, error: false, more: true, updates: [] };
  const set = key => value => { state.calls.push([key, value]); state[key] = value; };
  const globals = {
    useCallback: fn => fn, dataSourceMode: 'live', mode: 'posts', postsFocused: true,
    postsAccount: { isCurrent: () => current }, paginationAttempt: { current: null },
    isLoadingMorePosts: false, postsPaginationError: false, hasMoreLivePosts: true,
    livePostsQuery: { isLoading: false, isError: false }, liveCurrentUserId: 'viewer', liveOwnerProfileId: 'owner',
    SOCIAL_POSTS_PAGE_SIZE: 20, livePosts: state.posts,
    setIsLoadingMorePosts: set('loading'), setPostsPaginationError: set('error'), setHasMoreLivePosts: set('more'),
    setLivePosts(update) { if (options.deferState) state.updates.push(update); else state.posts = update(state.posts); },
    fetchLiveFeedPosts(input) { state.calls.push(['fetch', input]); return request; },
    ...options.globals,
  };
  const run = evaluate('module.exports = ' + node.getText(source), file, { globals });
  return { state, globals, run, resolve, reject, leave() { current = false; },
    flushState() { for (const update of state.updates.splice(0)) state.posts = update(state.posts); },
    async settle() { await new Promise(resolve => setImmediate(resolve)); },
  };
}
async function main() {
  await test('One synchronous pagination request, even before rerender', async () => {
    const f = fixture(); f.run(); f.run();
    assert.equal(f.state.calls.filter(row => row[0] === 'fetch').length, 1);
    assert.deepEqual(json(f.state.calls.find(row => row[0] === 'fetch')[1]), { authorId: 'owner', limit: 20, offset: 1 });
    f.resolve([{ id: 'first' }, { id: 'next', authorId: 'owner' }]); await f.settle();
    assert.deepEqual(json(f.state.posts.map(row => row.id)), ['first', 'next']); assert.equal(f.state.loading, false); assert.equal(f.state.more, false);
  });
  for (const action of ['resolve', 'reject']) await test(`Departed account/profile ignores ${action}`, async () => {
    const f = fixture(); f.run(); f.leave(); const count = f.state.calls.length;
    f[action](action === 'resolve' ? [{ id: 'private-other-owner' }] : Error('Offline')); await f.settle();
    assert.equal(f.state.calls.length, count); assert.deepEqual(f.state.posts.map(row => row.id), ['first']);
  });
  await test('Failure is visible and releases the request lock', async () => {
    const f = fixture(); f.run(); f.reject(Error('Offline')); await f.settle();
    assert.equal(f.state.error, true); assert.equal(f.state.loading, false); assert.equal(f.globals.paginationAttempt.current, null);
  });
  await test('Automatic scrolling does not retry a failed page', async () => {
    const f = fixture({ globals: { postsPaginationError: true } }); f.run(); assert.equal(f.state.calls.length, 0);
    f.run(true); assert.equal(f.state.calls.filter(row => row[0] === 'fetch').length, 1);
    f.resolve([]); await f.settle();
  });
  await test('Deferred React update survives successful request cleanup', async () => {
    const f = fixture({ deferState: true }); f.run(); f.resolve([{ id: 'next' }]); await f.settle(); f.flushState();
    assert.deepEqual(json(f.state.posts.map(row => row.id)), ['first', 'next']);
  });
  await test('Deferred React update rejects a later account change', async () => {
    const f = fixture({ deferState: true }); f.run(); f.resolve([{ id: 'next' }]); await f.settle(); f.leave(); f.flushState();
    assert.deepEqual(f.state.posts.map(row => row.id), ['first']);
  });
  for (const globals of [
    { dataSourceMode: 'local' }, { mode: 'followers' }, { postsFocused: false }, { liveCurrentUserId: '' }, { liveOwnerProfileId: '' },
    { isLoadingMorePosts: true }, { hasMoreLivePosts: false }, { livePostsQuery: { isError: true } }, { livePostsQuery: { isLoading: true } },
  ]) await test(`Pagination gate ${JSON.stringify(globals)}`, async () => {
    const f = fixture({ globals }); f.run(); assert.equal(f.state.calls.length, 0);
  });
  assert.match(source.text, /loadedPostsScope === postsScope/);
  assert.match(source.text, /\[postsAccount\]/);
  assert.match(source.text, /social-posts-retry/);
  for (const result of results) console.log(`${result.status} ${result.name}${result.detail ? '\n' + result.detail : ''}`);
  console.log(JSON.stringify({ passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
