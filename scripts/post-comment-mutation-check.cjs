const assert = require('node:assert/strict');
const { OWNER, OTHER, POST, COMMENT, id } = require('./lib/community-client-fixture.cjs');
const { setup: transport } = require('./synthetic-comment-read-check.cjs');
const { ui } = require('./synthetic-comment-safety-check.cjs');
const results = [];
const test = async (name, run) => {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
};
const comment = () => ({ id: COMMENT, post_id: POST, author_id: OWNER, body: 'Hello', status: 'approved', deleted_at: null, created_at: '2026-09-14T00:00:00Z' });
const reaction = (user = OWNER) => ({ comment_id: COMMENT, user_id: user, reaction: 'like' });
const operation = args => args.find(x => ['insert', 'update', 'upsert', 'delete'].includes(x.method))?.method ?? 'select';
const actions = {
  create: (api, owner = OWNER) => api.createLivePostComment(POST, ' Hello ', owner, COMMENT),
  delete: (api, owner = OWNER) => api.deleteLivePostComment(POST, COMMENT, owner),
  like: (api, owner = OWNER) => api.likeLivePostComment(POST, COMMENT, owner, true),
  unlike: (api, owner = OWNER) => api.likeLivePostComment(POST, COMMENT, owner, false),
};
function setup(action, options = {}) {
  const f = transport(options);
  f.base.state.rows.post_comments = action === 'create' ? [] : [comment()];
  f.base.state.rows.post_comment_reactions = action === 'unlike' ? [reaction(), reaction(OTHER)] : [];
  f.run = (owner = OWNER) => actions[action](f.api, owner);
  return f;
}
const writes = f => f.base.state.writes;
async function main() {
  for (const action of Object.keys(actions)) {
    await test(`${action}: confirmed action uses only initiating token and releases listener`, async () => {
      const f = setup(action), value = await f.run();
      assert.ok(f.calls.length); assert.ok(f.calls.every(x => x.identity === OWNER)); assert.equal(f.listeners.size, 0);
      assert.equal(writes(f).length, 1);
      if (action === 'create') { assert.equal(value.authorId, OWNER); assert.equal(value.body, 'Hello'); }
      if (action === 'delete') assert.ok(f.base.state.rows.post_comments[0].deleted_at);
      if (action === 'like') { assert.equal(value.liked, true); assert.equal(value.likes, 1); }
      if (action === 'unlike') { assert.equal(value.liked, false); assert.equal(value.likes, 1); assert.equal(f.base.state.rows.post_comment_reactions[0].user_id, OTHER); }
    });
    for (const owner of ['', null, OTHER]) await test(`${action}: wrong initiating owner ${owner} cannot read or write`, async () => {
      const f = setup(action); await assert.rejects(() => f.run(owner)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    for (const next of [null, OTHER]) await test(`${action}: departed current owner ${next} cannot dispatch`, async () => {
      const f = setup(action); f.change(next); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0);
    });
    await test(`${action}: account changes during session capture`, async () => {
      const f = setup(action, { session: change => change(OTHER) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0);
    });
    const baseline = setup(action); await baseline.run();
    for (let phase = 0; phase < baseline.calls.length; phase++) for (const back of [false, true]) {
      await test(`${action}: stale response at request ${phase + 1}, signout-back=${back}`, async () => {
        let request = 0;
        const f = setup(action, { onResult: ({ response, change }) => {
          if (request++ === phase) { if (back) { change(null); change(OWNER); } else change(OTHER); }
          return response;
        } });
        await assert.rejects(() => f.run()); assert.equal(f.calls.length, phase + 1);
        assert.ok(f.calls.every(x => x.identity === OWNER)); assert.equal(f.listeners.size, 0);
      });
    }
    for (const throws of [false, true]) await test(`${action}: committed write with lost acknowledgement recovers by read, throw=${throws}`, async () => {
      const f = setup(action, { onResult: ({ args, response }) => {
        if (operation(args) !== 'select') {
          if (throws) throw new Error('Lost acknowledgement');
          return { data: null, error: new Error('Lost acknowledgement') };
        }
        return response;
      } });
      await f.run(); assert.equal(writes(f).length, 1); assert.equal(f.listeners.size, 0);
    });
    await test(`${action}: rejection without persistence is not successful or automatically replayed`, async () => {
      const f = setup(action); f.base.state.fail = query => query.operation !== 'select' ? new Error('Write denied') : null;
      await assert.rejects(() => f.run()); assert.equal(writes(f).length, 0);
      assert.equal(f.base.state.calls.filter(x => x.operation !== 'select').length, 1);
    });
    await test(`${action}: explicit same-action retry is idempotent`, async () => {
      const f = setup(action); await f.run(); await f.run();
      if (action === 'create') assert.equal(f.base.state.rows.post_comments.length, 1);
      if (action === 'delete') assert.equal(writes(f).filter(x => x.affected).length, 1);
      if (action === 'like') assert.equal(f.base.state.rows.post_comment_reactions.length, 1);
      if (action === 'unlike') assert.deepEqual(f.base.state.rows.post_comment_reactions.map(x => x.user_id), [OTHER]);
    });
    await test(`${action}: failed confirmation keeps action retryable without extra stored rows`, async () => {
      let confirmationFails = true;
      const f = setup(action, { onResult: ({ args, name, response }) => {
        if (!confirmationFails) return response;
        const write = operation(args) !== 'select';
        const recovery = action === 'create' || action === 'delete' || name === 'post_comment_reactions';
        return write || recovery ? { data: null, error: new Error('Confirmation unavailable') } : response;
      } });
      await assert.rejects(() => f.run()); assert.equal(writes(f).length, 1);
      confirmationFails = false; await f.run();
      assert.equal(f.base.state.rows.post_comments.length, 1); assert.ok(f.base.state.rows.post_comment_reactions.length <= (action === 'unlike' ? 1 : action === 'like' ? 1 : 0));
    });
  }
  for (const invalid of ['', 'invalid']) {
    for (const action of Object.keys(actions)) await test(`${action}: invalid post ${invalid} stops before transport`, async () => {
      const f = setup(action);
      const run = action === 'create' ? () => f.api.createLivePostComment(invalid, 'Hello', OWNER, COMMENT)
        : action === 'delete' ? () => f.api.deleteLivePostComment(invalid, COMMENT, OWNER)
          : () => f.api.likeLivePostComment(invalid, COMMENT, OWNER, action === 'like');
      await assert.rejects(run); assert.equal(f.calls.length, 0);
    });
  }
  for (const action of ['create', 'delete']) for (const back of [false, true]) await test(`${action}: account change during lost-ACK recovery, signout-back=${back}`, async () => {
    const f = setup(action, { onResult: ({ args, response, change }) => {
      if (operation(args) !== 'select') return { data: null, error: new Error('Lost acknowledgement') };
      if (back) { change(null); change(OWNER); } else change(OTHER);
      return response;
    } });
    await assert.rejects(() => f.run()); assert.equal(f.calls.length, 2); assert.equal(writes(f).length, 1);
    assert.ok(f.calls.every(x => x.identity === OWNER)); assert.equal(f.listeners.size, 0);
  });
  for (const invalid of ['', 'invalid']) for (const action of Object.keys(actions)) await test(`${action}: invalid comment/action ID stops before transport`, async () => {
    const f = setup(action);
    await assert.rejects(() => action === 'create' ? f.api.createLivePostComment(POST, 'Hello', OWNER, invalid)
      : action === 'delete' ? f.api.deleteLivePostComment(POST, invalid, OWNER) : f.api.likeLivePostComment(POST, invalid, OWNER, action === 'like'));
    assert.equal(f.calls.length, 0);
  });
  for (const body of ['', '  ', 'x'.repeat(1001)]) await test(`Create rejects invalid body length ${body.length}`, async () => {
    const f = setup('create'); await assert.rejects(() => f.api.createLivePostComment(POST, body, OWNER, COMMENT)); assert.equal(f.calls.length, 0);
  });
  await test('Create accepts 1000 Unicode code points', async () => {
    const f = setup('create'), body = '\u{1F44B}'.repeat(1000);
    assert.equal((await f.api.createLivePostComment(POST, body, OWNER, COMMENT)).body, body);
  });
  const invalidCreated = [null, undefined, [], {}, ...[
    { id: OTHER }, { post_id: OTHER }, { author_id: OTHER }, { body: 'Changed text' }, { created_at: 'invalid' },
    { created_at: null }, { status: 'pending' }, { deleted_at: '2026-09-14T00:00:00Z' }, { deleted_at: undefined },
  ].map(patch => ({ ...comment(), ...patch }))];
  for (const value of invalidCreated) await test(`Create rejects malformed write and recovery rows ${JSON.stringify(value)}`, async () => {
    const f = setup('create', { onResult: ({ response }) => ({ ...response, data: value, error: null }) });
    await assert.rejects(() => f.run()); assert.equal(writes(f).length, 1); assert.equal(f.calls.length, 2);
  });
  for (const patch of [{ body: 'Other' }, { author_id: OTHER }, { post_id: OTHER }, { status: 'rejected' }, { deleted_at: '2026-09-14T00:00:00Z' }]) {
    await test(`Create cannot adopt a reused ID with different contents ${JSON.stringify(patch)}`, async () => {
      const f = setup('create'); f.base.state.rows.post_comments = [{ ...comment(), ...patch }];
      await assert.rejects(() => f.run()); assert.equal(writes(f).length, 0);
    });
  }
  await test('Two intended comments with identical body and different IDs stay distinct', async () => {
    const f = setup('create'); await f.run(); await f.api.createLivePostComment(POST, 'Hello', OWNER, id(12)); assert.equal(f.base.state.rows.post_comments.length, 2);
  });
  for (const value of [null, undefined, [], {}, ...[{ id: OTHER }, { post_id: OTHER }, { author_id: OTHER }, { deleted_at: null }, { deleted_at: 'invalid' }]
    .map(patch => ({ ...comment(), deleted_at: '2026-09-14T00:00:00Z', ...patch }))]) {
    await test(`Delete rejects malformed or unrelated acknowledgement ${JSON.stringify(value)}`, async () => {
      const f = setup('delete', { onResult: ({ response }) => ({ ...response, data: value, error: null }) }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 2);
    });
  }
  for (const patch of [{ id: OTHER }, { author_id: OTHER }, { post_id: OTHER }]) await test(`Delete cannot affect unrelated row ${JSON.stringify(patch)}`, async () => {
    const f = setup('delete'); f.base.state.rows.post_comments = [{ ...comment(), ...patch }];
    await assert.rejects(() => f.run()); assert.equal(writes(f).some(x => x.affected), false);
  });
  for (const action of ['like', 'unlike']) {
    for (const patch of [null, { post_id: OTHER }, { id: OTHER }, { status: 'pending' }, { deleted_at: '2026-09-14T00:00:00Z' }]) {
      await test(`${action}: unavailable or mismatched target cannot mutate reactions ${JSON.stringify(patch)}`, async () => {
        const f = setup(action); f.base.state.rows.post_comments = patch ? [{ ...comment(), ...patch }] : [];
        await assert.rejects(() => f.run()); assert.equal(writes(f).length, 0);
      });
    }
    for (const value of [undefined, [], {}, { ...reaction(), comment_id: OTHER }, { ...reaction(), user_id: OTHER }, { ...reaction(), reaction: 'wow' }, ...(action === 'like' ? [null] : [reaction()])]) {
      await test(`${action}: own-reaction confirmation is strict ${JSON.stringify(value)}`, async () => {
        const f = setup(action, { onResult: ({ name, args, response }) => name === 'post_comment_reactions' && args.some(x => x.method === 'maybeSingle') ? { ...response, data: value } : response });
        await assert.rejects(() => f.run()); assert.equal(writes(f).length, 1);
      });
    }
    for (const count of [undefined, null, '1', -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1, ...(action === 'like' ? [0] : [])]) {
      await test(`${action}: invalid exact visible count ${String(count)} never becomes zero`, async () => {
        const f = setup(action, { onResult: ({ args, response }) => args.some(x => x.method === 'select' && x.args[1]?.head) ? { ...response, count } : response });
        await assert.rejects(() => f.run()); assert.equal(writes(f).length, 1);
      });
    }
    await test(`${action}: count lookup error is not converted to success`, async () => {
      const f = setup(action, { onResult: ({ args, response }) => args.some(x => x.method === 'select' && x.args[1]?.head) ? { data: null, count: null, error: new Error('Count failed') } : response });
      await assert.rejects(() => f.run()); assert.equal(writes(f).length, 1);
    });
  }
  await test('Reaction result uses visible count only, without inventing a global aggregate', async () => {
    const f = setup('like'); f.base.state.rows.post_comment_reactions = [reaction(OTHER), reaction(id(10))];
    f.base.state.scopeRows = (table, rows) => table === 'post_comment_reactions' ? rows.filter(row => row.user_id === OWNER) : rows;
    const result = await f.run(); assert.equal(result.likes, 1); assert.equal(f.base.state.rows.post_comment_reactions.length, 3);
  });
  await test('Unlike accepts a confirmed absent own row with zero visible count', async () => {
    const f = setup('unlike'); f.base.state.rows.post_comment_reactions = [reaction()];
    const result = await f.run(); assert.equal(result.likes, 0); assert.equal(result.liked, false);
  });
  for (const liked of [null, 'true', 1]) await test(`Nonboolean desired reaction ${liked} cannot dispatch`, async () => {
    const f = setup('like'); await assert.rejects(() => f.api.likeLivePostComment(POST, COMMENT, OWNER, liked)); assert.equal(f.calls.length, 0);
  });
  await test('Regular comment UI preserves action ID after failed send and changes it only for a changed draft', async () => {
    let serial = 20;
    const f = ui('create', { globals: { postId: POST, Crypto: { randomUUID: () => id(serial++) } }, write: () => { throw new Error('Unconfirmed'); } });
    await f.run(); await f.run(); assert.equal(f.writes.length, 2); assert.equal(f.writes[0][3], f.writes[1][3]);
    const edited = ui('create', { globals: { postId: POST, inputText: 'Another draft', pendingCommentSubmissionRef: f.globals.pendingCommentSubmissionRef,
      Crypto: { randomUUID: () => id(serial++) } }, write: () => { throw new Error('Unconfirmed'); } });
    await edited.run(); assert.notEqual(f.writes[1][3], edited.writes[0][3]);
    assert.equal(f.effects.some(x => x[0] === 'setInputText'), false);
  });
  console.log(JSON.stringify({ scope: 'Actual client/account/UI sources with isolated transport; no network writes or executed RLS', passed: results.filter(x => x.status === 'PASS').length, failed: results.filter(x => x.status === 'FAIL').length, results }, null, 2));
  if (results.some(x => x.status === 'FAIL')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
