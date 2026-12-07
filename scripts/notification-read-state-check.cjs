const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const { loadSafetyStore } = require('./lib/local-safety-storage-fixture.cjs');
const results = [];
const row = (id) => ({ id, type: 'comment', userId: 'actor', userName: 'Actor', userAvatar: 'fixture.jpg',
  message: 'A comment', timeAgo: '1h ago', read: false });

function localFixture() {
  let stored = null;
  let failNextWrite = false;
  const storage = {
      async getItem() { return stored; },
      async setItem(_key, value) {
        if (failNextWrite) { failNextWrite = false; throw new Error('Fixture disk error'); }
        stored = value;
      },
  };
  const api = loadSafetyStore('notifications', storage, { artifacts: { isLocalQaArtifactText: () => false } });
  return { api, failWrite() { failNextWrite = true; } };
}

function screenFixture() {
  const account = { userId: 'account-a', mode: 'live' };
  const notificationAccountRef = { current: account };
  const writes = []; const notices = []; const calls = [];
  let cache = [row('one'), row('two')];
  let pending = new Set(['one', 'two']);
  const filename = 'rork-2026-main/expo/app/(tabs)/notifications/index.tsx';
  const { node, source } = variableInitializer(filename, 'markReadMutation');
  const mutation = evaluate(`exports.mutation = ${node.getText(source)};`, filename, { globals: {
    useMutation: (options) => options,
    notificationAccount: account, notificationAccountRef,
    liveCurrentUserId: 'account-b',
    queryKeys: { notifications: { live: (id) => ['live', id], local: (id) => ['local', id] } },
    queryClient: {
      setQueryData(key, value) { writes.push(key); cache = typeof value === 'function' ? value(cache) : value; },
      async invalidateQueries() {},
    },
    markLiveNotificationsRead: async (...args) => { calls.push(args); return []; },
    markLocalNotificationsRead: async (...args) => { calls.push(args); return []; },
    setSyncNotice: (value) => notices.push(value),
    setIsMarkingAllRead() {},
    setPendingReadNotificationIds: (update) => { pending = update(pending); },
  } }).mutation;
  return { mutation, account, notificationAccountRef, writes, notices, calls,
    cache: () => cache, pending: () => pending,
    request: (notificationId = 'one') => ({ account, notificationId, notifications: cache }),
  };
}

async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}

async function main() {
  const legacy = loadSource('rork-2026-main/expo/lib/i18n/soraniLegacy.generated.ts');
  const manual = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts');
  const dynamic = loadSource('rork-2026-main/expo/lib/i18n/soraniDynamic.ts', { imports: {
    './soraniLegacy.generated': legacy, './soraniManual': manual,
  } });
  const i18n = loadSource('rork-2026-main/expo/lib/i18n/index.ts', { imports: {
    './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
    '@/lib/i18n/soraniLegacy.generated': legacy, '@/lib/i18n/soraniManual': manual,
    '@/lib/i18n/soraniDynamic': dynamic,
    // These cases cover message translation; formatter behavior has its own real-runtime suite.
    '@/lib/i18n/formatters': {
      createAppDateFormatter() { throw Error('Unexpected date formatting in message translation'); },
      createAppNumberFormatter() { throw Error('Unexpected number formatting in message translation'); },
    },
  } });
  await check('Fixed social notification messages translate after the actor name is separated', async () => {
    for (const message of ['followed you.', 'connected with you.', 'commented on your post.', 'liked your post.',
      'liked your comment.', 'liked your story.', 'sent you a message.', 'answered your question.',
      'RSVP\u2019d to your event.', 'reviewed your service.', 'wants to message you.', 'accepted your message request.']) {
      const translated = i18n.translate(message, undefined, 'ckb');
      assert.notEqual(translated, message, message);
      assert.match(translated, /[\u0600-\u06ff]/);
      assert.equal(/[a-z]/i.test(translated), false, message);
    }
  });
  await check('Notification accessibility translates the action but preserves the actor name', async () => {
    const translated = i18n.translate('Open notification from Lana Barwari: followed you.', undefined, 'ckb');
    assert.ok(translated.includes('Lana Barwari'));
    assert.equal(translated.includes('followed you'), false);
  });
  await check('Service-contact notification translation preserves the service title', async () => {
    const translated = i18n.translate('contacted you about Narin Studio.', undefined, 'ckb');
    assert.ok(translated.includes('Narin Studio'));
    assert.equal(translated.includes('contacted you about'), false);
  });
  const screenFile = 'rork-2026-main/expo/app/(tabs)/notifications/index.tsx';
  const source = ts.createSourceFile(screenFile, fs.readFileSync(screenFile, 'utf8'), ts.ScriptTarget.Latest, true);
  const sectionNode = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'sectionNotifications');
  assert.ok(sectionNode, 'Actual notification grouping function must exist');
  const group = evaluate(`${sectionNode.getText(source)}; exports.group = sectionNotifications;`, screenFile).group;
  await check('Eleven-day-old notifications are not grouped as Yesterday', async () => {
    assert.equal(group([{ ...row('old'), timeAgo: '11d ago' }])[0].title, 'Earlier');
  });
  await check('A notification before local midnight is grouped as Yesterday', async () => {
    const now = new Date(2026, 8, 12, 0, 30);
    const previousNight = new Date(2026, 8, 11, 23, 30).toISOString();
    assert.equal(group([{ ...row('night'), timeAgo: '1h ago', createdAt: previousNight }], now)[0].title, 'Yesterday');
  });
  await check('Grouping uses the timestamp independently of the displayed language', async () => {
    const now = new Date(2026, 8, 12, 12);
    assert.equal(group([{ ...row('today'), timeAgo: 'localized display text', createdAt: now.toISOString() }], now)[0].title, 'Today');
  });
  await check('Marking two local notifications from a stale list preserves both read flags', async () => {
    const { api } = localFixture(); const rows = [row('one'), row('two')];
    await api.saveLocalNotifications('account-a', rows);
    await api.markLocalNotificationsRead('account-a', rows, 'one');
    await api.markLocalNotificationsRead('account-a', rows, 'two');
    assert.equal((await api.fetchLocalNotifications('account-a')).every(item => item.read), true);
  });
  await check('Concurrent local saves retain both accounts', async () => {
    const { api } = localFixture();
    await Promise.all([api.saveLocalNotifications('account-a', [row('one')]), api.saveLocalNotifications('account-b', [row('two')])]);
    assert.equal((await api.fetchLocalNotifications('account-a')).length, 1);
    assert.equal((await api.fetchLocalNotifications('account-b')).length, 1);
  });
  await check('Stale local read action does not remove newly arrived notifications', async () => {
    const { api } = localFixture();
    await api.saveLocalNotifications('account-a', [row('one'), row('two')]);
    await api.markLocalNotificationsRead('account-a', [row('one')], 'one');
    assert.equal((await api.fetchLocalNotifications('account-a')).length, 2);
  });
  await check('Local write queue recovers after storage failure', async () => {
    const f = localFixture(); f.failWrite();
    await assert.rejects(f.api.saveLocalNotifications('account-a', [row('one')]));
    await f.api.saveLocalNotifications('account-b', [row('two')]);
    assert.equal((await f.api.fetchLocalNotifications('account-b')).length, 1);
  });
  await check('Screen mutation uses the initiating account, not a later render', async () => {
    const f = screenFixture(); await f.mutation.mutationFn(f.request());
    assert.equal(f.calls[0][1], 'account-a');
  });
  await check('Queued action is rejected after account switch', async () => {
    const f = screenFixture(); f.notificationAccountRef.current = { userId: 'account-b', mode: 'live' };
    await assert.rejects(async () => f.mutation.mutationFn(f.request()));
    assert.equal(f.calls.length, 0);
  });
  await check('Late read success cannot recreate cleared data after logout', async () => {
    const f = screenFixture(); f.notificationAccountRef.current = null;
    f.mutation.onSuccess([row('one')], f.request());
    assert.equal(f.writes.length, 0); assert.equal(f.notices.length, 0);
  });
  await check('Late read error cannot change the new account screen', async () => {
    const f = screenFixture(); f.notificationAccountRef.current = { userId: 'account-b', mode: 'live' };
    f.mutation.onError(new Error('Fixture failure'), f.request());
    assert.equal(f.notices.length, 0);
  });
  await check('Out-of-order read responses cannot reset newer cached read flags', async () => {
    const f = screenFixture();
    f.mutation.onSuccess([row('one'), { ...row('two'), read: true }], f.request('two'));
    f.mutation.onSuccess([{ ...row('one'), read: true }, row('two')], f.request('one'));
    assert.equal(f.cache().every(item => item.read), true);
  });
  await check('Every settled item releases its pending flag', async () => {
    const f = screenFixture();
    assert.equal(typeof f.mutation.onSettled, 'function');
    f.mutation.onSettled(undefined, null, f.request('two'));
    f.mutation.onSettled(undefined, new Error('Fixture failure'), f.request('one'));
    assert.equal(f.pending().size, 0);
  });
  const ok = results.every(item => item.status === 'PASS');
  console.log(JSON.stringify({ ok, scope: 'Actual local notification storage and extracted screen mutation options with isolated fixtures; no live data or push delivery.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 2; });
