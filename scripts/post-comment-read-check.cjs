const assert = require('node:assert/strict');
const { setup } = require('./synthetic-comment-read-check.cjs');
const { id, OWNER, OTHER, POST, COMMENT, profile } = require('./lib/community-client-fixture.cjs');
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};
const comment = () => ({ id: COMMENT, post_id: POST, author_id: OTHER, body: 'Member comment', created_at: '2026-09-14T00:00:00Z', status: 'approved', deleted_at: null });
const reaction = (user = OWNER) => ({ comment_id: COMMENT, user_id: user });
const photo = () => ({ user_id: OTHER, storage_path: `${OTHER}/v2/image/full.jpg`, external_url: null, is_primary: true, status: 'approved', deleted_at: null });
function fixture(options = {}) {
  const f = setup({ postId: POST, ...options });
  f.base.state.rows.post_comments = [comment()];
  f.base.state.rows.post_comment_reactions = [reaction(), reaction(OTHER)];
  return f;
}

async function main() {
  await test('Regular public reader uses one fixed account for comments, author, photo, signing and reactions', async () => {
    const f = fixture(), value = await f.run();
    assert.equal(value.length, 1); assert.equal(value[0].id, COMMENT); assert.equal(value[0].postId, POST);
    assert.equal(value[0].author.id, OTHER); assert.match(value[0].author.avatar, /^https:/);
    assert.equal(value[0].likes, 2); assert.equal(value[0].liked, true);
    assert.equal(f.calls.length, 5); assert.ok(f.calls.every(call => call.identity === OWNER));
    assert.equal(f.base.state.writes.length, 0); assert.equal(f.listeners.size, 0);
    const query = f.base.state.calls.find(call => call.table === 'post_comments');
    assert.equal(query.limit, 100);
    for (const [key, value] of [['post_id', POST], ['status', 'approved'], ['deleted_at', null]]) assert.ok(query.filters.some(filter => filter.key === key && filter.value === value));
    assert.deepEqual(query.orders.map(order => order.key), ['created_at', 'id']);
    assert.equal(f.calls.some(call => call.name === 'user_settings'), false);
  });
  for (const owner of ['', null, OTHER]) await test(`Wrong/missing requested owner ${owner} does not dispatch`, async () => {
    const f = fixture(); await assert.rejects(() => f.run(owner)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const current of [OTHER, null]) await test(`Wrong/signed-out current account ${current} cannot return another account's likes`, async () => {
    const f = fixture(); f.change(current); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
  });
  await test('Account changes during session capture prevent requests', async () => {
    const f = fixture({ session: change => change(OTHER) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0);
  });
  for (const target of ['', 'bad', `ai:bad`, `${POST}/comments`, 1, null]) await test(`Invalid target ${target} is rejected before data requests`, async () => {
    const f = fixture(); await assert.rejects(() => f.run(OWNER, undefined, target)); assert.equal(f.calls.length, 0);
  });
  for (const phase of ['post_comments', 'profiles', 'profile_photos', 'sign', 'post_comment_reactions']) {
    for (const back of [false, true]) await test(`${phase}: departure${back ? ' and sign-in to same ID' : ''} cannot complete the old read`, async () => {
      const f = fixture({ onRequest: (name, change) => { if (name === phase) { change(back ? null : OTHER); if (back) change(OWNER); } } });
      await assert.rejects(() => f.run()); assert.ok(f.calls.every(call => call.identity === OWNER)); assert.equal(f.listeners.size, 0);
      assert.equal(f.calls.at(-1).name, phase);
    });
    await test(`${phase}: backend failure is not converted to empty success`, async () => {
      const f = fixture({ error: phase }); await assert.rejects(() => f.run()); assert.equal(f.listeners.size, 0);
    });
    await test(`${phase}: canceled read discards data and stops the next phase`, async () => {
      const controller = new AbortController();
      const f = fixture({ onRequest: name => { if (name === phase) controller.abort(); } });
      await assert.rejects(() => f.run(OWNER, controller.signal)); assert.equal(f.calls.at(-1).name, phase); assert.equal(f.listeners.size, 0);
    });
  }
  await test('Already canceled query does not dispatch data requests', async () => {
    const f = fixture(), c = new AbortController(); c.abort(); await assert.rejects(() => f.run(OWNER, c.signal)); assert.equal(f.calls.length, 0);
  });
  for (const response of [null, {}, [null], [[]], [{}], [comment(), comment()], Array.from({ length: 101 }, (_, index) => ({ ...comment(), id: id(100 + index) }))]) {
    await test(`Invalid comment collection rejected: ${JSON.stringify(response).slice(0, 100)}`, async () => {
      const f = fixture({ responses: { post_comments: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 1);
    });
  }
  for (const change of [{ id: 'bad' }, { id: `ai:${COMMENT}` }, { post_id: OTHER }, { author_id: null }, { author_id: 'bad' }, { body: null }, { body: '' }, { body: '   ' }, { body: 'x'.repeat(1001) }, { created_at: null }, { created_at: 'not-a-date' }, { status: 'pending' }, { status: 'removed' }, { deleted_at: '2026-09-14' }, { deleted_at: undefined }]) {
    await test(`Invalid comment fields rejected: ${JSON.stringify(change).slice(0, 100)}`, async () => {
      const f = fixture({ responses: { post_comments: [{ ...comment(), ...change }] } }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 1);
    });
  }
  await test('1000 Unicode codepoints and line breaks remain unchanged', async () => {
    const body = '\n' + '\u{1F44B}'.repeat(1000) + '\n';
    const f = fixture({ responses: { post_comments: [{ ...comment(), body }] } }); assert.equal((await f.run())[0].body, body);
  });
  await test('Empty comments do not request authors, images or reactions', async () => {
    const f = fixture({ responses: { post_comments: [] } }); assert.equal((await f.run()).length, 0); assert.equal(f.calls.length, 1);
  });
  await test('Missing author removes the comment without fetching their photo or reactions', async () => {
    const f = fixture({ responses: { profiles: [] } }); assert.equal((await f.run()).length, 0); assert.equal(f.calls.length, 2);
  });
  await test('Author visibility constraints and primary approved image constraints remain', async () => {
    const f = fixture(); await f.run();
    for (const [table, expected] of [['profiles', [['status', 'active'], ['completion_score', 70], ['is_synthetic_user', false], ['deleted_at', null]]], ['profile_photos', [['is_primary', true], ['status', 'approved'], ['deleted_at', null]]]]) {
      const filters = f.base.state.calls.find(call => call.table === table).filters;
      for (const [key, value] of expected) assert.ok(filters.some(filter => filter.key === key && filter.value === value));
    }
  });
  for (const response of [null, {}, [{}], [profile(OTHER), profile(OTHER)], [profile(OWNER)], ...[{ display_name: 1 }, { status: 'inactive' }, { profile_completed_at: null }, { completion_score: 69 }, { completion_score: '100' }, { is_synthetic_user: true }, { deleted_at: '2026-09-14' }].map(change => [{ ...profile(OTHER), ...change }])]) {
    await test(`Invalid author projection prevents media fetch: ${JSON.stringify(response).slice(0, 110)}`, async () => {
      const f = fixture({ responses: { profiles: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.at(-1).name, 'profiles');
    });
  }
  for (const response of [null, {}, [{}], [photo(), photo()], ...[{ user_id: OWNER }, { status: 'pending' }, { is_primary: false }, { deleted_at: '2026-09-14' }, { storage_path: `${OWNER}/other.jpg` }, { storage_path: `${OTHER}/../image.jpg` }, { storage_path: `${OTHER}/%2e%2e/image.jpg` }, { external_url: 'javascript:alert(1)' }, { external_url: 'https://name:pass@example.test/a' }].map(change => [{ ...photo(), ...change }])]) {
    await test(`Invalid photo projection never signs: ${JSON.stringify(response).slice(0, 110)}`, async () => {
      const f = fixture({ responses: { profile_photos: response } }); await assert.rejects(() => f.run()); assert.equal(f.calls.some(call => call.name === 'sign'), false);
    });
  }
  for (const signed of [null, {}, { signedUrl: '' }, { signedUrl: 'http://example.test/a' }]) await test('Malformed signing response fails the read', async () => {
    const f = fixture({ responses: { sign: signed } }); await assert.rejects(() => f.run()); assert.equal(f.calls.some(call => call.name === 'post_comment_reactions'), false);
  });
  await test('Missing photo preserves author and comment with empty avatar', async () => {
    const f = fixture({ responses: { profile_photos: [] } }); assert.equal((await f.run())[0].author.avatar, ''); assert.equal(f.calls.some(call => call.name === 'sign'), false);
  });
  await test('Approved HTTPS external photo does not need signing', async () => {
    const f = fixture({ responses: { profile_photos: [{ ...photo(), external_url: 'https://images.example.test/a.jpg' }] } });
    assert.equal((await f.run())[0].author.avatar, 'https://images.example.test/a.jpg'); assert.equal(f.calls.some(call => call.name === 'sign'), false);
  });
  for (const response of [null, {}, [null], [{}], [reaction(), reaction()], [{ comment_id: POST, user_id: OWNER }], [{ comment_id: COMMENT, user_id: 'bad' }]]) await test(`Invalid reactions rejected: ${JSON.stringify(response)}`, async () => {
    const f = fixture({ responses: { post_comment_reactions: response }, count: Array.isArray(response) ? response.length : 0 }); await assert.rejects(() => f.run());
  });
  for (const count of [null, undefined, '2', -1, 1.5, Infinity, 10001, 1, 3]) await test(`Missing/malformed/mismatched exact reaction count ${count} cannot be shown as complete`, async () => {
    const f = fixture({ responses: { post_comment_reactions: [reaction(), reaction(OTHER)] }, count }); await assert.rejects(() => f.run());
  });
  await test('No reactions is a valid unliked zero; other users cannot set own liked state', async () => {
    const f = fixture(); f.base.state.rows.post_comment_reactions = [];
    const empty = (await f.run())[0]; assert.equal(empty.likes, 0); assert.equal(empty.liked, false);
    f.base.state.rows.post_comment_reactions = [reaction(OTHER)]; const other = (await f.run())[0]; assert.equal(other.likes, 1); assert.equal(other.liked, false);
  });
  await test('More than one response page is counted without truncation', async () => {
    const f = fixture(); f.base.state.rows.post_comment_reactions = Array.from({ length: 1001 }, (_, i) => reaction(id(100 + i)));
    const value = (await f.run())[0]; assert.equal(value.likes, 1001); assert.equal(value.liked, false);
    const queries = f.base.state.calls.filter(call => call.table === 'post_comment_reactions');
    assert.deepEqual(queries.map(call => call.start), [0, 500, 1000]);
    assert.ok(queries.every(call => call.selectOptions.count === 'exact'));
    assert.ok(f.calls.every(call => call.identity === OWNER));
  });
  for (const mode of ['cancel', 'account', 'count-change', 'duplicate', 'short-page']) await test(`Reaction pagination ${mode} rejects partial results`, async () => {
    let pages = 0; const c = new AbortController();
    const f = fixture({ onRequest: (name, change) => {
      if (name !== 'post_comment_reactions' || ++pages !== 2) return;
      if (mode === 'cancel') c.abort();
      if (mode === 'account') change(OTHER);
      if (mode === 'count-change') f.base.state.rows.post_comment_reactions.pop();
      if (mode === 'duplicate') f.responses.post_comment_reactions = [reaction(id(100))];
      if (mode === 'short-page') f.responses.post_comment_reactions = [];
    }, count: 501 });
    f.base.state.rows.post_comment_reactions = Array.from({ length: 501 }, (_, i) => reaction(id(100 + i)));
    await assert.rejects(() => f.run(OWNER, c.signal)); assert.equal(pages, 2); assert.equal(f.listeners.size, 0);
  });
  for (const total of [500, 10000]) await test(`Exact full-page reaction boundary ${total} terminates without extra requests`, async () => {
    const f = fixture(); f.base.state.rows.post_comment_reactions = Array.from({ length: total }, (_, i) => reaction(id(100 + i)));
    assert.equal((await f.run())[0].likes, total);
    assert.equal(f.calls.filter(call => call.name === 'post_comment_reactions').length, total / 500);
  });
  await test('Reactions are requested only for comments with visible authors', async () => {
    const f = fixture(); f.base.state.rows.post_comments.push({ ...comment(), id: id(99), author_id: OWNER });
    await f.run();
    const query = f.base.state.calls.find(call => call.table === 'post_comment_reactions');
    assert.deepEqual(Array.from(query.filters.find(filter => filter.key === 'comment_id').value), [COMMENT]);
  });
  await test('Sorting is stable for tied creation times and list remains capped', async () => {
    const f = fixture(); f.base.state.rows.post_comments = Array.from({ length: 102 }, (_, i) => ({ ...comment(), id: id(200 + i) })).reverse();
    f.base.state.rows.post_comment_reactions = [];
    const value = await f.run(); assert.equal(value.length, 100); assert.equal(value[0].id, id(200)); assert.equal(value.at(-1).id, id(299));
  });
  console.log(JSON.stringify({ scope: 'Actual source with fixed-account transport, modeled tables and signing; no network, writes or RLS acceptance', passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
