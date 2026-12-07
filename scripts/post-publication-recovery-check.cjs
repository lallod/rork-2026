const assert = require('node:assert/strict');
const { fixture } = require('./publication-account-recovery-check.cjs');
const { fixture: formFixture } = require('./creation-draft-safety-check.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const uuid = require('../rork-2026-main/expo/node_modules/uuid');
const { postMediaAttemptId } = loadSource('rork-2026-main/expo/lib/api/postPublication.ts', { imports: { uuid } });
const results = [];
const id = n => `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`;
const requestId = id(3);
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
function setup(count = 2, options = {}) {
  const f = fixture('post', options);
  f.payload.media = Array.from({ length: count }, (_, i) => `https://example.test/${i}.jpg`);
  f.payload.mediaAssetIds = Array.from({ length: count }, (_, i) => id(10 + i));
  f.posts = () => f.state.rows.filter(row => row.table === 'posts');
  f.media = () => f.state.rows.filter(row => row.table === 'post_media');
  f.writes = table => f.state.calls.filter(call => call.table === table && call.operation === 'insert');
  return f;
}
function assertComplete(f, count) {
  assert.equal(f.posts().length, 1);
  assert.equal(f.posts()[0].id, requestId);
  assert.equal(f.media().length, count);
  assert.equal(new Set(f.media().map(row => row.id)).size, count);
  f.media().forEach((row, i) => {
    assert.equal(row.id, postMediaAttemptId(requestId, i));
    assert.equal(row.post_id, requestId); assert.equal(row.sort_order, i);
    assert.equal(row.media_asset_id, f.payload.mediaAssetIds[i]); assert.equal(row.media_url, null);
  });
  assert.equal(f.listeners.size, 0);
}
async function main() {
  for (const visibility of ['Private', 'Followers']) await test(`${visibility}: confirmed capability publishes exact audience and retries without duplication`, async () => {
    const f = setup(2, { audienceCapability: true, afterCommitThrows: true });
    f.payload.visibility = visibility;
    assert.equal(await f.create(), requestId); assert.equal(await f.create(), requestId);
    assertComplete(f, 2); assert.equal(f.posts()[0].visibility, visibility.toLowerCase());
  });
  await test('Restricted publication refuses raw media without an owned asset reference', async () => {
    const f = setup(1, { audienceCapability: true }); f.payload.visibility = 'Private'; f.payload.mediaAssetIds = [];
    await assert.rejects(f.create(), /confirm publication/); assert.equal(f.state.calls.length, 0);
  });
  await test('Restricted form binds its post ID before upload and preserves it across lost publication acknowledgements', async () => {
    const f = formFixture('post', { media: true, audienceCapability: true });
    f.globals.visibility = 'Followers'; const uploads = [], publications = [];
    f.globals.uploadComposerImage = async input => { uploads.push(input); return { id: 'asset', url: '' }; };
    f.globals.createLivePost = async payload => { publications.push(payload); throw new Error('lost acknowledgement'); };
    await f.save(); await f.save();
    assert.equal(uploads.length, 1); assert.equal(publications.length, 2);
    assert.equal(uploads[0].restrictedPostId, publications[0].clientActionId);
    assert.equal(publications[0].clientActionId, publications[1].clientActionId);
    f.globals.visibility = 'Private'; await f.save();
    assert.notEqual(uploads[1].restrictedPostId, uploads[0].restrictedPostId);
    assert.equal(f.globals.content, 'My unsent post'); assert.equal(f.globals.visibility, 'Private');
  });
  for (const visibility of ['Private', 'Followers', '', undefined, null, 'unknown']) await test(`Unsupported visibility ${visibility} cannot publish through the API`, async () => {
    const f = setup(); await assert.rejects(f.create({ ...f.payload, visibility }), /not available/);
    assert.equal(f.state.calls.length, 0); assert.equal(f.state.rows.length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const visibility of ['Private', 'Followers']) await test(`${visibility} form stops before upload and retains the draft`, async () => {
    const f = formFixture('post', { media: true }); f.globals.visibility = visibility; await f.save();
    assert.deepEqual(f.calls, []); assert.equal(f.globals.content, 'My unsent post');
    assert.equal(f.effects.filter(effect => effect[0] === 'alert').length, 1);
    assert.equal(f.effects.find(effect => effect[0] === 'alert')[1][0], 'Post visibility unavailable');
    assert.equal(f.effects.some(effect => ['navigate', 'allowExit', 'cache'].includes(effect[0])), false);
    assert.equal(f.globals.submitPending.current, false);
  });
  await test('Public is accepted explicitly and no submission changes a private selection to Public', async () => {
    const f = setup(); await f.create({ ...f.payload, visibility: 'Public' }); assertComplete(f, 2);
    const form = formFixture('post'); form.globals.visibility = 'Private'; await form.save();
    assert.equal(form.globals.visibility, 'Private');
  });
  await test('Visibility warning has nonempty Sorani translations', async () => {
    const { soraniManualTranslations: translations } = loadSource('rork-2026-main/expo/lib/i18n/soraniManual.ts');
    for (const key of ['Post visibility unavailable', 'Private and followers-only posts are not available yet. Your draft has not been published.']) {
      assert.match(translations[key], /[\u0600-\u06ff]/);
    }
  });
  for (const count of [0, 1, 6]) await test(`Normal post with ${count} media rows confirms expected rows`, async () => {
    const f = setup(count); assert.equal(await f.create(), requestId); assertComplete(f, count);
    assert.equal(f.posts()[0].post_type, count > 0 ? 'image' : 'status');
    assert.equal(f.posts()[0].visibility, 'public');
  });
  await test('Selected mood, location and separate hashtags survive publication and repeated confirmation', async () => {
    const f = setup(0); f.payload.mood = 'Happy'; f.payload.location = 'Berlin, Germany'; f.payload.tags = ['Kurdistan'];
    await f.create(); await f.create(); assertComplete(f, 0);
    assert.equal(f.posts()[0].mood, 'Happy'); assert.equal(f.posts()[0].location_label, 'Berlin, Germany');
    assert.deepEqual(Array.from(f.posts()[0].hashtags), ['Kurdistan']);
  });
  await test('Absent or whitespace-only optional metadata is stored as null', async () => {
    const f = setup(0); f.payload.mood = '  '; f.payload.location = ' '; await f.create();
    assert.equal(f.posts()[0].mood, null); assert.equal(f.posts()[0].location_label, null);
  });
  await test('Media IDs are stable across runtimes and separate by post and position', async () => {
    const other = loadSource('rork-2026-main/expo/lib/api/postPublication.ts', { imports: { uuid } });
    const first = postMediaAttemptId(requestId, 0);
    assert.equal(first, other.postMediaAttemptId(requestId, 0)); assert.equal(uuid.version(first), 5);
    assert.notEqual(first, postMediaAttemptId(requestId, 1)); assert.notEqual(first, postMediaAttemptId(id(4), 0));
  });
  for (const fault of ['afterCommitThrows', 'afterCommitError']) await test(`${fault}: parent and batch acknowledgements recovered; retry cannot duplicate`, async () => {
    const f = setup(2, { [fault]: true });
    assert.equal(await f.create(), requestId); assert.equal(await f.create(), requestId); assertComplete(f, 2);
    assert.equal(f.writes('post_media').length, 1);
  });
  for (const failure of ['beforeCommit', 'rejected', 'emptyWrite']) await test(`Parent ${failure} never attaches images or reports success`, async () => {
    const f = setup(2, { [failure]: true }); await assert.rejects(f.create());
    assert.equal(f.posts().length, 0); assert.equal(f.writes('post_media').length, 0); assert.equal(f.listeners.size, 0);
  });
  for (const table of ['posts', 'post_media']) await test(`Lost ${table} acknowledgement with unavailable read stays uncertain, then reconciles`, async () => {
    const f = setup();
    f.state.hook = async (phase, query) => {
      if (query?.table === table && (phase === 'after-query' && query.operation === 'insert'
        || phase === 'before-query' && query.operation === 'select' && f.state.rows.some(row => row.table === table))) {
        throw new Error('connection lost');
      }
    };
    await assert.rejects(f.create()); assert.equal(f.posts().length, 1); assert.equal(f.listeners.size, 0);
    f.state.hook = async () => {}; assert.equal(await f.create(), requestId); assertComplete(f, 2);
  });
  await test('Media preflight failure cannot start a write; later retry reuses the parent', async () => {
    const f = setup(); f.state.hook = async (phase, query) => {
      if (phase === 'before-query' && query.table === 'post_media') throw new Error('read unavailable');
    };
    await assert.rejects(f.create()); assert.equal(f.posts().length, 1); assert.equal(f.writes('post_media').length, 0);
    f.state.hook = async () => {}; await f.create(); assertComplete(f, 2);
  });
  await test('Rejected media batch is retried without a new parent or a destructive cleanup', async () => {
    const f = setup(); f.state.hook = async (phase, query) => {
      if (phase === 'before-query' && query.table === 'post_media' && query.operation === 'insert') throw new Error('denied');
    };
    await assert.rejects(f.create()); assert.equal(f.posts().length, 1); assert.equal(f.media().length, 0);
    f.state.hook = async () => {}; await f.create(); assertComplete(f, 2);
    assert.ok(f.state.calls.every(call => ['insert', 'select'].includes(call.operation)));
  });
  await test('A previously confirmed subset resumes only missing media in original order', async () => {
    const f = setup(3); await f.create();
    const removed = f.media()[2]; f.state.rows.splice(f.state.rows.indexOf(removed), 1);
    const before = f.writes('post_media').length; await f.create(); assertComplete(f, 3);
    assert.equal(f.writes('post_media').length, before + 1);
    assert.deepEqual(Array.from(f.writes('post_media').at(-1).values, row => row.id), [removed.id]);
  });
  await test('Concurrent calls with the same publication ID converge to one parent and one media set', async () => {
    const f = setup(6); await Promise.all([f.create(), f.create(), f.create()]); assertComplete(f, 6);
  });
  for (const change of [
    { author_id: id(2) }, { deleted_at: '2030-01-01' }, { status: 'hidden' },
    { body: 'Different post' }, { hashtags: ['Different'] },
    { mood: 'Different' }, { location_label: 'Different' }, { visibility: 'private' }, { post_type: 'status' },
  ]) await test(`Existing parent mismatch ${Object.keys(change)[0]} cannot attach or report success`, async () => {
    const f = setup(); await f.create(); Object.assign(f.posts()[0], change);
    const before = f.writes('post_media').length; await assert.rejects(f.create());
    assert.equal(f.writes('post_media').length, before); assert.equal(f.listeners.size, 0);
  });
  for (const change of [
    { deleted_at: '2030-01-01' }, { media_asset_id: id(50) }, { media_url: 'https://wrong.test' },
    { sort_order: 9 }, { media_type: 'video' }, { id: id(51) },
  ]) await test(`Existing media mismatch ${Object.keys(change)[0]} is never overwritten or resurrected`, async () => {
    const f = setup(); await f.create(); Object.assign(f.media()[0], change);
    const before = f.writes('post_media').length; await assert.rejects(f.create());
    assert.equal(f.writes('post_media').length, before); assert.equal(f.listeners.size, 0);
  });
  for (const extra of ['duplicate', 'unknown']) await test(`Unexpected ${extra} media row cannot be silently accepted`, async () => {
    const f = setup(); await f.create(); f.state.rows.push({ ...f.media()[0], id: extra === 'unknown' ? id(55) : f.media()[0].id });
    const before = f.writes('post_media').length; await assert.rejects(f.create()); assert.equal(f.writes('post_media').length, before);
  });
  await test('A conflicting row ID on another post cannot be recovered as this post media', async () => {
    const f = setup(); await f.create(); f.media()[0].post_id = id(99);
    await assert.rejects(f.create()); assert.equal(f.media().length, 2); assert.equal(f.listeners.size, 0);
  });
  for (const phase of ['before-query', 'after-query']) await test(`Account switch ${phase} during media handling suppresses success and further writes`, async () => {
    const f = setup(); f.state.hook = async (currentPhase, query) => {
      if (phase === currentPhase && query?.table === 'post_media') f.state.switchUser(id(2));
    };
    await assert.rejects(f.create()); assert.equal(f.writes('post_media').length, 0);
    assert.ok(f.state.calls.every(call => call.token === 'token-a')); assert.equal(f.listeners.size, 0);
  });
  for (const moment of ['insert', 'reconcile']) await test(`Account switch after media ${moment} cannot return success`, async () => {
    const f = setup(); let inserted = false;
    f.state.hook = async (phase, query) => {
      if (query?.table !== 'post_media' || phase !== 'after-query') return;
      if (query.operation === 'insert') {
        inserted = true; if (moment === 'insert') f.state.switchUser(id(2));
        throw new Error('lost response');
      }
      if (inserted) f.state.switchUser(id(2));
    };
    await assert.rejects(f.create()); assert.equal(f.posts().length, 1); assert.equal(f.media().length, 2); assert.equal(f.listeners.size, 0);
  });
  await test('Legacy image URLs remain attached only when no asset ID is supplied', async () => {
    const f = setup(); f.payload.mediaAssetIds = []; await f.create();
    f.media().forEach((row, i) => { assert.equal(row.media_asset_id, null); assert.equal(row.media_url, f.payload.media[i]); });
    await f.create(); assert.equal(f.media().length, 2);
  });
  await test('Reusing an ID with reordered images fails rather than changing the published post', async () => {
    const f = setup(); await f.create(); f.payload.mediaAssetIds.reverse();
    await assert.rejects(f.create()); assert.equal(f.writes('post_media').length, 1);
  });
  await test('Legacy request strips the stable client ID without changing its existing contract', async () => {
    const f = setup(2, { legacy: true }); await f.create();
    assert.equal(f.legacyCalls.length, 1); assert.equal('clientActionId' in f.legacyCalls[0].payload, false);
  });
  await test('Form reuses ID on retry/revert and ignores changed signed URLs for the same asset', async () => {
    const f = formFixture('post', { media: true }); const payloads = [];
    f.globals.createLivePost = async payload => { payloads.push(payload); throw new Error('response lost'); };
    await f.save(); await f.save(); assert.equal(payloads[0].clientActionId, payloads[1].clientActionId);
    f.globals.uploadedImages.current.get('post:file:///photo.jpg').url = 'https://example.test/new-signature';
    await f.save(); assert.equal(payloads[0].clientActionId, payloads[2].clientActionId);
    f.globals.content += ' changed'; await f.save(); assert.notEqual(payloads[0].clientActionId, payloads[3].clientActionId);
    f.globals.content = 'My unsent post'; await f.save(); assert.equal(payloads[0].clientActionId, payloads[4].clientActionId);
    assert.equal(f.effects.some(effect => ['navigate', 'allowExit'].includes(effect[0])), false);
  });
  await require('./post-metadata-check.cjs').runMetadataChecks(test);
  await require('./post-publication-deadline-check.cjs').runDeadlineChecks(test);
  await require('./post-hashtag-search-check.cjs').runHashtagChecks(test);
  console.log(JSON.stringify({ check: 'post-publication-recovery', results, passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
