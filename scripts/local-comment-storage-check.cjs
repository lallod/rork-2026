const assert = require('node:assert/strict');
const { loadLocalFeedStore } = require('./lib/draft-encryption-fixture.cjs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const { ui } = require('./synthetic-comment-safety-check.cjs');
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const row = (patch = {}) => ({ id: 'local-comment-one', postId: 'post', userId: 'owner', userName: 'Member', userAvatar: '',
  text: 'Hello there', timeAgo: 'Now', likes: 0, liked: false, replies: [], createdAt: '2026-09-15T00:00:00.000Z', ...patch });
function fixture(initial = null, hooks = {}) {
  let raw = initial, reads = 0;
  const writes = [];
  const api = loadLocalFeedStore('rork-2026-main/expo/lib/feed/localComments.ts', { imports: {
    '@react-native-async-storage/async-storage': { default: {
      async getItem(key) { assert.equal(key, 'kurdlove_local_post_comments'); const value = raw; await hooks.read?.(++reads); return value; },
      async setItem(key, value) { assert.equal(key, 'kurdlove_local_post_comments'); writes.push(value); await hooks.beforeWrite?.(writes.length); raw = value; await hooks.afterWrite?.(writes.length); },
    } },
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (id, text) => text === 'hidden fixture' },
  } });
  return { api, writes, reads: () => reads, raw: () => raw, rows: () => JSON.parse(raw), replace: value => { raw = value; },
    fetch: (post = 'post', signal) => api.fetchLocalPostComments(post, signal), add: (value = row()) => api.prependLocalPostComment(value),
    remove: (post = 'post', id = 'local-comment-one', owner = 'owner') => api.removeLocalPostComment(post, id, owner) };
}
async function main() {
  const invalidRows = [null, [], {}, ...['id', 'postId', 'userId'].flatMap(key => ['', ' ', ' id ', 1, null].map(value => row({ [key]: value }))),
    ...['userName', 'userAvatar', 'text', 'timeAgo', 'createdAt'].map(key => row({ [key]: 1 })),
    ...['', ' ', 'bad'].map(createdAt => row({ createdAt })), row({ text: '' }), row({ text: ' ' }),
    ...[-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '0', null].map(likes => row({ likes })), row({ liked: 'false' }), row({ replies: {} }),
    row({ replies: [row({ id: 'reply', postId: 'other' })] }), row({ replies: [row({ id: 'reply', likes: -1 })] })];
  const malformed = ['', ' ', '{broken', '{}', 'null', 'false', '1', '"text"', ...invalidRows.map(value => JSON.stringify([value])),
    JSON.stringify([row(), row()]), JSON.stringify([row(), row({ id: 'other', replies: [row()] })]),
    JSON.stringify([row(), row({ id: 'other', userId: 'other-owner', likes: -1 })])];
  for (const [index, raw] of malformed.entries()) await check(`Malformed store ${index} blocks read/add/delete without any byte loss`, async () => {
    const f = fixture(raw); await assert.rejects(f.fetch()); await assert.rejects(f.add()); await assert.rejects(f.remove());
    assert.equal(f.raw(), raw); assert.equal(f.writes.length, 0);
  });
  for (const initial of [null, '[]']) await check(`Missing/empty store ${initial} and repeated create/delete`, async () => {
    const f = fixture(initial); assert.deepEqual(copy(await f.fetch()), []);
    await f.add(); await f.add(); assert.equal(f.rows().length, 1); assert.equal(f.writes.length, 1);
    await f.remove(); await f.remove(); assert.equal(f.rows().length, 0); assert.equal(f.writes.length, 2);
  });
  for (const value of ['', ' ', ' a ', 1, null, undefined, [], {}]) for (const key of ['post', 'comment', 'owner']) await check(`Invalid ${key} ${JSON.stringify(value)} rejected before I/O`, async () => {
    const f = fixture();
    await assert.rejects(f.api.removeLocalPostComment(key === 'post' ? value : 'post', key === 'comment' ? value : 'local-comment-one', key === 'owner' ? value : 'owner'));
    if (key === 'post') await assert.rejects(f.api.fetchLocalPostComments(value));
    assert.equal(f.reads(), 0); assert.equal(f.writes.length, 0);
  });
  for (const value of [row({ id: 'seed' }), row({ text: 'hidden fixture' }), row({ text: 'x'.repeat(1001) }), row({ replies: [row({ id: 'reply' })] }), row({ likes: Infinity })]) {
    await check(`Invalid new comment ${value.id}/${value.text.length}/${value.replies.length}/${value.likes}`, async () => {
      const f = fixture(); await assert.rejects(f.add(value)); assert.equal(f.reads(), 0);
    });
  }
  await check('Short mentions, Sorani text, and deliberate repeated bodies are visible distinct comments', async () => {
    const f = fixture();
    for (const [i, text] of ['@Member thank you', '\u0626\u06d5\u0645\u06d5 \u0632\u06c6\u0631 \u062c\u0648\u0627\u0646\u06d5', 'Hello', 'Hello'].entries()) await f.add(row({ id: `local-comment-${i}`, text }));
    assert.equal((await f.fetch()).length, 4);
  });
  for (const conflict of [{ userId: 'other' }, { postId: 'other' }, { text: 'other' }]) await check(`Same ID cannot overwrite ${JSON.stringify(conflict)}`, async () => {
    const original = JSON.stringify([row()]), f = fixture(original); await assert.rejects(f.add(row(conflict)));
    assert.equal(f.raw(), original); assert.equal(f.writes.length, 0);
  });
  await check('Hidden rows and metadata of all posts/owners preserved during add and delete', async () => {
    const original = [row({ id: 'hidden', text: 'hidden fixture', extra: { retained: true } }), row({ id: 'other', postId: 'other', userId: 'other', extra: [1, 2] })];
    const f = fixture(JSON.stringify(original)); await f.add(); assert.equal((await f.fetch()).length, 1); await f.remove(); assert.deepEqual(f.rows(), original);
  });
  await check('Unknown metadata on an idempotent create remains untouched', async () => {
    const original = JSON.stringify([row({ extra: { retained: true }, likes: 9 })]), f = fixture(original);
    await f.add(); assert.equal(f.raw(), original); assert.equal(f.writes.length, 0);
  });
  for (const args of [['other', 'local-comment-one', 'owner'], ['post', 'local-comment-one', 'other'], ['post', 'seed', 'owner']]) await check(`Delete ownership/post/seed restriction ${args}`, async () => {
    const original = JSON.stringify([row()]), f = fixture(original); await assert.rejects(f.remove(...args)); assert.equal(f.raw(), original); assert.equal(f.writes.length, 0);
  });
  await check('Deleting a parent preserves replies by every owner; deleting a nested reply preserves siblings', async () => {
    const child = row({ id: 'local-comment-child', userId: 'other', replies: [row({ id: 'local-comment-grandchild', userId: 'third' })] });
    const sibling = row({ id: 'local-comment-sibling', userId: 'fourth', extra: 'keep' });
    const f = fixture(JSON.stringify([row({ replies: [child, sibling] })]));
    await f.remove(); assert.deepEqual(f.rows(), [child, sibling]);
    await f.remove('post', 'local-comment-grandchild', 'third'); assert.deepEqual(f.rows(), [{ ...child, replies: [] }, sibling]);
  });
  await check('Duplicate nested identity and cyclic/deep input reject without storage reads', async () => {
    const f = fixture(), cyclic = row(); cyclic.replies.push(cyclic); await assert.rejects(f.add(cyclic));
    let deep = row(); for (let i = 0; i < 35; i++) deep = row({ id: `nested-${i}`, replies: [deep] });
    f.replace(JSON.stringify([deep])); await assert.rejects(f.fetch()); assert.equal(f.writes.length, 0);
  });
  for (const variant of ['same', 'owner', 'post']) await check(`Concurrent ${variant} writes do not lose comments`, async () => {
    const start = deferred(), resume = deferred(), f = fixture(null, { async read(n) { if (n === 1) { start.resolve(); await resume.promise; } } });
    const a = f.add(); await start.promise;
    const second = row(variant === 'same' ? {} : { id: 'local-comment-two', [variant === 'owner' ? 'userId' : 'postId']: 'other' });
    const b = f.add(second); await tick(); assert.equal(f.reads(), 1); resume.resolve(); await Promise.all([a, b]);
    assert.equal(f.rows().length, variant === 'same' ? 1 : 2);
  });
  await check('Input snapshot cannot be changed by the caller while queued', async () => {
    const start = deferred(), resume = deferred(), f = fixture(null, { async read(n) { if (n === 1) { start.resolve(); await resume.promise; } } });
    const first = f.add(); await start.promise; const second = row({ id: 'local-comment-two' }), adding = f.add(second); second.userId = 'mutated';
    resume.resolve(); await Promise.all([first, adding]); assert.equal(f.rows()[0].userId, 'owner');
  });
  await check('Read and delete wait for an earlier accepted add', async () => {
    const start = deferred(), resume = deferred(), f = fixture(null, { async beforeWrite(n) { if (n === 1) { start.resolve(); await resume.promise; } } });
    const a = f.add(); await start.promise; let readDone = false;
    const read = f.fetch().then(rows => { readDone = true; return rows; }), remove = f.remove();
    await tick(); assert.equal(readDone, false); resume.resolve(); await a; assert.equal((await read).length, 1); await remove; assert.deepEqual(f.rows(), []);
  });
  for (const phase of ['read', 'beforeWrite', 'afterWrite']) for (const action of ['add', 'remove']) await check(`${action}: ${phase} failure retains data and retry identity`, async () => {
    const other = row({ id: 'other', postId: 'other' }), original = JSON.stringify(action === 'add' ? [other] : [row(), other]);
    const f = fixture(original, { [phase]: async n => { if (n === 1) throw Error('isolated'); } });
    await assert.rejects(f[action]()); if (phase !== 'afterWrite') assert.equal(f.raw(), original);
    await f[action](); assert.deepEqual(f.rows().find(item => item.id === 'other'), other);
    assert.equal(f.rows().filter(item => item.id === row().id).length, action === 'add' ? 1 : 0);
    if (phase === 'afterWrite') assert.equal(f.writes.length, 1);
  });
  for (const phase of ['before', 'after']) await check(`Cancelled ${phase} read rejects without poisoning next read`, async () => {
    const signal = { aborted: phase === 'before' }, f = fixture('[]', { read: () => { signal.aborted = true; } });
    await assert.rejects(f.fetch('post', signal)); assert.equal(f.reads(), phase === 'before' ? 0 : 1); await f.fetch();
  });
  await check('Corrupt storage recovers only after explicit external repair', async () => {
    const f = fixture('{broken'); await assert.rejects(f.add()); f.replace('[]'); await f.add(); assert.equal(f.rows().length, 1);
  });
  for (const action of ['create', 'delete']) {
    const make = (storage, globals = {}) => ui(action, { local: true, globals: { prependLocalPostComment: storage.api.prependLocalPostComment,
      removeLocalPostComment: storage.api.removeLocalPostComment, findLocalPostComment: storage.api.findLocalPostComment, ...globals } });
    await check(`${action} actual handler: corrupt persistence retains draft/cache and retries`, async () => {
      const storage = fixture('{broken'), f = make(storage); await f.run(); assert.equal(storage.raw(), '{broken');
      assert.equal(f.effects.some(e => ['cache', 'setInputText', 'onCommentCountChange'].includes(e[0])), false);
      storage.replace('[]'); await f.run(); assert.ok(f.effects.some(e => e[0] === 'cache'));
    });
    await check(`${action} actual handler: lost acknowledgement then retry does not duplicate/count twice`, async () => {
      const probe = ui(action, { local: true });
      const initial = action === 'create' ? '[]' : JSON.stringify([row({ id: probe.globals.comment.id, postId: probe.globals.postId, userId: probe.globals.liveCurrentUserId })]);
      const storage = fixture(initial, { afterWrite: n => { if (n === 1) throw Error('ack lost'); } }), f = make(storage);
      await f.run(); assert.equal(f.effects.some(e => e[0] === 'setInputText'), false); await f.run();
      assert.equal(storage.writes.length, 1); assert.equal(f.effects.some(e => e[0] === 'onCommentCountChange'), false);
      if (action === 'create') assert.ok(f.effects.some(e => e[0] === 'setInputText' && e[1] === ''));
      else assert.ok(f.effects.some(e => e[0] === 'setSendNotice' && e[1] === 'Comment deleted'));
    });
    for (const phase of ['cache', 'cancel-after-write', 'invalidate-sync', 'invalidate-async']) await check(`${action} actual handler: ${phase} cannot falsely fail a confirmed mutation`, async () => {
      let cancels = 0;
      const f = ui(action, { local: true, globals: { queryClient: { cancelQueries: async () => { if (++cancels === 2 && phase === 'cancel-after-write') throw Error('cache'); },
        setQueryData: () => { if (phase === 'cache') throw Error('cache'); }, invalidateQueries: () => {
          if (phase === 'invalidate-sync') throw Error('cache');
          return phase === 'invalidate-async' ? Promise.reject(Error('cache')) : Promise.resolve();
        } } } });
      await f.run(); await tick(); assert.equal(f.effects.some(e => e[0] === 'setSendNotice' && e[1]?.startsWith('Could not')), false);
      assert.ok(f.effects.some(e => action === 'create' ? e[0] === 'setInputText' && e[1] === '' : e[0] === 'setSendNotice' && e[1] === 'Comment deleted'));
    });
    await check(`${action} actual handler: invalid acknowledgement keeps draft/confirmed state`, async () => {
      const f = ui(action, { local: true, globals: { [action === 'create' ? 'prependLocalPostComment' : 'removeLocalPostComment']: async () => action === 'create' ? [] : [row({ id: 'local-comment-fixture' })] } });
      await f.run(); assert.equal(f.effects.some(e => ['cache', 'setInputText'].includes(e[0])), false);
    });
  }
  await check('Create keeps its retry identity when the thread closes during confirmed-save cache work', async () => {
    const gate = deferred(); let cancels = 0;
    const f = ui('create', { local: true, cancel: async () => { if (++cancels === 2) await gate.promise; } });
    const sending = f.run(); await tick(); assert.equal(f.writes.length, 1);
    f.stale(); gate.resolve(); await sending;
    assert.ok(f.globals.pendingLocalCommentRef.current);
    assert.equal(f.effects.some(e => e[0] === 'setInputText'), false);
  });
  for (const path of ['components/CommentsSheet.tsx', 'components/PostCard.tsx', 'app/report.tsx']) await check(`${path} actual local query consumes cancellation and has no false empty initialData`, async () => {
    const { node, source } = variableInitializer(`rork-2026-main/expo/${path}`, 'localCommentsQuery');
    const f = fixture('[]'), options = evaluate(`module.exports = ${node.getText(source)}`, 'query.ts', { globals: {
      useQuery: value => value, queryKeys: loadSource('rork-2026-main/expo/lib/api/queryKeys.ts').queryKeys,
      postId: 'post', post: { id: 'post' }, reportPostId: 'post', usingLiveComments: false, useLivePostInteractions: false,
      isLiveMode: false, targetType: 'comment', visible: true, liveCurrentUserId: 'owner', fetchLocalPostComments: f.api.fetchLocalPostComments,
    } });
    assert.equal(options.retry, false); assert.equal(options.initialData, undefined);
    await assert.rejects(options.queryFn({ signal: { aborted: true } })); assert.equal(f.reads(), 0);
  });
  await check('Report comment heading is one complete catalog-translatable phrase', async () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/report.tsx', 'reportTitle');
    const heading = evaluate(`module.exports = ${node.getText(source)}`, 'report-heading.ts', { globals: { targetType: 'comment' } });
    assert.equal(heading, 'Report comment');
    const translation = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts').soraniManualTranslations[heading];
    assert.ok(translation); assert.equal(/[A-Za-z]/.test(translation), false);
    assert.match(source.text, /testID="report-heading"[^>]*>\{reportTitle\}/);
  });
  const failures = results.filter(item => item.status !== 'PASS');
  console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', tests: results.length, passed: results.length - failures.length,
    boundary: 'Actual source with isolated local storage and UI dependencies. No network, backend, real-user writes, or cross-runtime transaction proof.', failures }, null, 2));
  process.exitCode = failures.length ? 1 : 0;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
