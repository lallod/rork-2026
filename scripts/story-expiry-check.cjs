const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const { loadSource, evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');
const base = 'rork-2026-main/expo/';
const expiry = loadSource(base + 'lib/stories/storyExpiry.ts');
const now = Date.parse('2026-11-06T12:00:00Z');
const story = { id: 'ordinary-story', userId: 'b', isOwn: false,
  createdAt: new Date(now - 86400000).toISOString(), expiresAt: new Date(now).toISOString() };

test('Exact expiry boundary is closed, including a previously cached story', () => {
  assert.equal(expiry.isStoryExpired(story, now - 1), false);
  assert.equal(expiry.isStoryExpired(story, now), true);
  assert.equal(expiry.isStoryExpired(story, now + 1), true);
});
test('Legacy cache entries expire after the existing 24-hour lifetime', () => {
  const legacy = { ...story, expiresAt: undefined };
  assert.equal(expiry.storyExpiresAt(legacy), now);
  assert.equal(expiry.isStoryExpired(legacy, now), true);
});
test('Server expiry takes precedence over creation time', () => {
  assert.equal(expiry.storyExpiresAt({ ...story, createdAt: new Date(now).toISOString() }), now);
});
for (const patch of [{ expiresAt: 'invalid' }, { expiresAt: '' }, { expiresAt: undefined, createdAt: 'invalid' },
  { expiresAt: undefined, createdAt: undefined }]) {
  test('Missing or malformed ordinary-story times cannot create an immortal cached story: ' + JSON.stringify(patch), () => {
    assert.equal(expiry.isStoryExpired({ ...story, ...patch }, now), true);
  });
}
test('Existing AI test stories remain outside the ordinary-story lifetime', () => {
  assert.equal(expiry.isStoryExpired({ id: 'ai:fixture' }, now), false);
  assert.equal(expiry.storyExpiresAt({ ...story, id: 'ai:fixture' }), Infinity);
});
test('The next timer ignores already expired entries and permanent AI fixtures', () => {
  const next = { ...story, expiresAt: new Date(now + 250).toISOString() };
  assert.equal(expiry.nextStoryExpiry([story, { id: 'ai:fixture' }, next], now), now + 250);
  assert.equal(expiry.nextStoryExpiry([story, { id: 'ai:fixture' }], now), Infinity);
});

function clockFixture() {
  let time = now, pending, cleanup, deps, count = 0, nextId = 1, state;
  const timers = new Map(), listeners = new Set();
  const hook = loadSource(base + 'lib/stories/useStoryExpiryClock.ts', {
    imports: {
      react: { useState: initial => { if (state === undefined) state = initial(); return [state, update => {
        assert.equal(update, time); state = update; count++;
      }]; },
        useEffect: (effect, next) => { if (!deps || next.some((value, i) => value !== deps[i])) {
          cleanup?.(); pending = effect; deps = next;
        } } },
      'react-native': { AppState: { addEventListener: (kind, fn) => {
        assert.equal(kind, 'change'); listeners.add(fn); return { remove: () => listeners.delete(fn) };
      } } }, '@/lib/stories/storyExpiry': expiry,
    }, globals: { Date: { now: () => time },
      setTimeout: (fn, delay) => { const id = nextId++; timers.set(id, { fn, delay }); return id; },
      clearTimeout: id => timers.delete(id) },
  });
  return { timers, listeners, get count() { return count; }, setTime: value => { time = value; },
    render: (stories, enabled = true) => { const result = hook.useStoryExpiryClock(stories, enabled);
      if (pending) { cleanup = pending(); pending = null; } return result; },
    event: state => { for (const fn of listeners) fn(state); }, close: () => cleanup?.() };
}
test('An open paused story gets a single expiry tick without polling the server', () => {
  const f = clockFixture(), fresh = { ...story, expiresAt: new Date(now + 100).toISOString() };
  f.render([fresh]); assert.equal(f.timers.size, 1); assert.equal([...f.timers.values()][0].delay, 100);
  f.setTime(now + 100); [...f.timers.values()][0].fn(); assert.equal(f.count, 1);
  assert.equal(expiry.isStoryExpired(fresh, f.render([fresh])), true);
  assert.equal(f.timers.size, 0); f.close(); assert.equal(f.listeners.size, 0);
});
test('Background resume forces expiry evaluation even if a native timer was suspended', () => {
  const f = clockFixture(), fresh = { ...story, expiresAt: new Date(now + 100).toISOString() };
  f.render([fresh]); f.event('background'); assert.equal(f.count, 0);
  f.setTime(now + 500); f.event('active'); assert.equal(f.count, 1);
  assert.equal(expiry.isStoryExpired(fresh, f.render([fresh])), true); f.close();
});
test('Unmount cancels the timer and ignores an already queued callback', () => {
  const f = clockFixture(); f.render([{ ...story, expiresAt: new Date(now + 100).toISOString() }]);
  const callback = [...f.timers.values()][0].fn; f.close(); callback();
  assert.equal(f.count, 0); assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
});
test('Local mode installs neither timer nor app-state subscription', () => {
  const f = clockFixture(); f.render([story], false);
  assert.equal(f.timers.size, 0); assert.equal(f.listeners.size, 0);
});
test('Very distant server expiry is bounded by the native timer maximum', () => {
  const f = clockFixture(); f.render([{ ...story, expiresAt: new Date(now + 3e9).toISOString() }]);
  assert.equal([...f.timers.values()][0].delay, 2147483647); f.close();
});

for (const [name, file] of [['viewer', 'app/story-viewer.tsx'], ['feed', 'app/(tabs)/(feed)/index.tsx']]) {
  function visible(value, live = true, time = now) {
    const { node, source } = variableInitializer(base + file, 'canShowStory');
    const fn = evaluate('module.exports = ' + node.getText(source), file, { globals: {
      useCallback: callback => callback, currentUser: { id: 'a' }, liveCurrentUserId: 'a',
      profiles: [{ id: 'b' }], isPublicProfile: () => true, isSameLiveUserId: (a, b) => a === b,
      isLiveMode: live, dataSourceMode: live ? 'live' : 'local', CREATE_STORY_ID: 'create-story',
      isStoryExpired: expiry.isStoryExpired, storyNow: time,
    } }); return fn(value);
  }
  test(name + ': expired cached ordinary story is hidden, including own stories', () => {
    assert.equal(visible(story), false);
    assert.equal(visible({ ...story, isOwn: true, userId: 'a' }), false);
    assert.equal(visible(story, true, now - 1), true);
  });
  test(name + ': local and AI story behavior remains unchanged', () => {
    assert.equal(visible(story, false), true);
    assert.equal(visible({ ...story, id: 'ai:fixture' }), true);
  });
  test(name + ': existing special entry remains visible', () => {
    assert.equal(visible(name === 'feed' ? { id: 'create-story', isOwn: true, userId: 'a' }
      : { isOwn: false, userId: 'b' }), true);
  });
}

for (const name of ['fetchLiveStories', 'fetchLiveStory']) {
  test(name + ': server expiry is selected and propagated to the query cache', async () => {
    const source = ts.createSourceFile('social.ts', fs.readFileSync(base + 'lib/api/social.ts', 'utf8'), ts.ScriptTarget.Latest, true);
    const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === name);
    const selects = [];
    const row = { id: story.id, author_id: 'b', caption: 'test', created_at: story.createdAt, expires_at: story.expiresAt };
    const profile = { user_id: 'b', display_name: 'Fixture' };
    const supabase = { from(table) { const q = { select(value) { selects.push([table, value]); return q; },
      eq: () => q, is: () => q, gt: () => q, order: () => q, limit: () => q, in: () => q, not: () => q, gte: () => q,
      maybeSingle: async () => ({ data: table === 'stories' ? row : table === 'profiles' ? profile : null, error: null }),
      then(resolve, reject) { return Promise.resolve({ data: table === 'stories' ? [row] : table === 'profiles' ? [profile] : [], error: null }).then(resolve, reject); } }; return q; } };
    const fn = evaluate(node.getText(source) + '\nmodule.exports = ' + name, 'read-story.ts', { globals: {
      isSupabaseAuthEnabled: () => true, getOptionalSupabaseSocialUserId: async () => 'a', supabase,
      attachSignedSupabaseMediaUrls: async () => [], resolvedSupabaseMediaUrl: () => '',
      fetchSyntheticActivities: async () => [], mapSyntheticStoriesWithMemberEngagement: async () => [],
      isSyntheticActivityId: () => false,
    } });
    const result = await fn(story.id), mapped = Array.isArray(result) ? result[0] : result;
    assert.equal(mapped.expiresAt, story.expiresAt);
    assert(selects.find(([table, fields]) => table === 'stories' && fields.split(', ').includes('expires_at')));
  });
}
