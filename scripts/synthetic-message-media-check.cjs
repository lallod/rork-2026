const assert = require('node:assert/strict');
const { fixture } = require('./message-history-account-check.cjs');
const { transport } = require('./chat-image-account-safety-check.cjs');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const peer = uid(2), assetId = uid(3);
const base = { id: uid(1), conversationId: `ai-chat:${peer}`, senderId: 'owner', recipientId: peer,
  createdAt: '2026-09-29T00:00:00.000Z', read: true, text: 'Photo', type: 'image', mediaAssetId: assetId, mediaUri: null };
const asset = { id: assetId, owner_id: 'owner', bucket: 'message-media', storage_path: 'owner/image.jpg',
  external_url: null, status: 'approved', deleted_at: null };
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function mediaFixture({ rows = [base], assets = [asset], ...options } = {}) {
  return fixture({ synthetic: true, recipient: peer,
    rpcResponse: () => ({ data: { messages: rows, hasMore: false }, error: null }),
    transform: (name, data) => name === 'media_assets' ? structuredClone(assets) : data, ...options });
}
(async () => {
  await test('reopened AI image resolves the stored asset through the captured account', async () => {
    const f = mediaFixture(), messages = await f.run();
    assert.equal(messages[0].mediaUri, 'https://media.test/signed');
    assert.ok(f.state.calls.some(call => call.name === 'sign' && call.details.token === 'token-owner'));
  });
  await test('legacy raw image URL is never rendered as an asset fallback', async () => {
    const f = mediaFixture({ rows: [{ ...base, mediaAssetId: null, mediaUri: 'https://untrusted.invalid/image.jpg' }] });
    assert.equal((await f.run())[0].mediaUri, undefined);
    assert.ok(!f.state.calls.some(call => call.name === 'sign'));
  });
  for (const status of ['pending', 'approved']) for (const type of ['image', 'voice']) {
    await test(`own ${status} ${type} resolves after reopening`, async () => {
      const f = mediaFixture({ rows: [{ ...base, type }], assets: [{ ...asset, status }] });
      const messages = await f.run();
      assert.equal(messages[0].type, type); assert.equal(messages[0].mediaUri, 'https://media.test/signed');
      assert.equal(f.state.calls.filter(call => call.name === 'sign').length, 1);
      assert.equal(f.state.listeners.size, 0);
    });
  }
  for (const [label, overrides] of Object.entries({
    foreign: { owner_id: 'other' }, report: { bucket: 'reports-media' }, public: { bucket: 'post-media' },
    hidden: { status: 'hidden' }, rejected: { status: 'rejected' }, deleted: { deleted_at: base.createdAt },
    external: { external_url: 'https://untrusted.invalid/asset.png' }, alias: { storage_path: 'other/image.jpg' },
    noPath: { storage_path: null }, emptyPath: { storage_path: 'owner/' }, traversal: { storage_path: 'owner/../image.jpg' },
    dotSegment: { storage_path: 'owner/./image.jpg' }, escaped: { storage_path: 'owner/%2e%2e/image.jpg' },
    query: { storage_path: 'owner/image.jpg?download=1' }, fragment: { storage_path: 'owner/image.jpg#x' },
    backslash: { storage_path: 'owner/other\\image.jpg' }, doubleSlash: { storage_path: 'owner//image.jpg' },
    missingOwner: { owner_id: undefined }, missingStatus: { status: undefined },
  })) await test(`${label} media is never signed or replaced with a raw URL`, async () => {
    const f = mediaFixture({ assets: [{ ...asset, ...overrides }], rows: [{ ...base, mediaUri: 'https://untrusted.invalid/fallback.png' }] });
    assert.equal((await f.run())[0].mediaUri, undefined);
    assert.ok(!f.state.calls.some(call => call.name === 'sign'));
    assert.equal(f.state.listeners.size, 0);
  });
  for (const assets of [null, {}, [null], [{ ...asset, id: uid(8) }], [asset, asset]]) {
    await test(`malformed or unexpected media response fails closed: ${JSON.stringify(assets)}`, async () => {
      const f = mediaFixture({ assets }); await assert.rejects(f.run(), /Could not load messages/);
      assert.ok(!f.state.calls.some(call => call.name === 'sign'));
      assert.equal(f.state.listeners.size, 0);
    });
  }
  await test('missing or RLS-hidden media keeps text without a broken raw fallback', async () => {
    const f = mediaFixture({ assets: [] }); const messages = await f.run();
    assert.equal(messages[0].mediaUri, undefined); assert.equal(messages[0].text, 'Photo');
    assert.ok(!f.state.calls.some(call => call.name === 'sign'));
  });
  for (const rows of [[], [{ ...base, type: 'text', mediaAssetId: null }]]) {
    await test('empty or text-only history performs no media query or signing', async () => {
      const f = mediaFixture({ rows }); await f.run();
      assert.ok(!f.state.calls.some(call => ['media_assets','sign'].includes(call.name)));
    });
  }
  await test('repeated asset IDs use one bounded account-scoped lookup and one signature', async () => {
    const f = mediaFixture({ rows: [base, { ...base, id: uid(4) }] });
    assert.equal((await f.run()).length, 2);
    const queries = f.state.calls.filter(call => call.name === 'media_assets'); assert.equal(queries.length, 1);
    const filters = JSON.parse(JSON.stringify(queries[0].details.filters));
    for (const expected of [['in','id',[assetId]],['eq','owner_id','owner'],['eq','bucket','message-media'],
      ['in','status',['pending','approved']],['is','deleted_at',null],['is','external_url',null]]) {
      assert.ok(filters.some(value => JSON.stringify(value) === JSON.stringify(expected)), JSON.stringify(expected));
    }
    assert.equal(queries[0].details.token, 'token-owner');
    assert.equal(f.state.calls.filter(call => call.name === 'sign').length, 1);
  });
  for (const phase of ['media_assets','sign']) for (const next of ['other',null,'same-again','screen']) {
    await test(`${next} departure during ${phase} cannot publish old media`, async () => {
      let current = true;
      const f = mediaFixture({ isCurrent: () => current, step(name, state, change) {
        if (name !== phase) return;
        if (next === 'screen') current = false;
        else if (next === 'same-again') { change(null); change('owner'); }
        else change(next);
      } });
      await assert.rejects(f.run(), /Not signed in/);
      if (phase === 'media_assets') assert.ok(!f.state.calls.some(call => call.name === 'sign'));
      assert.equal(f.state.listeners.size, 0);
    });
  }
  for (const phase of ['media_assets','sign']) await test(`transport failure at ${phase} does not fall back to raw media`, async () => {
    const f = mediaFixture({ fail: phase, rows: [{ ...base, mediaUri: 'https://untrusted.invalid/fallback.png' }] });
    await assert.rejects(f.run(), /Injected read failure/); assert.equal(f.state.listeners.size, 0);
  });
  await test('server media permission error remains an error', async () => {
    const f = mediaFixture({ responseError: 'media_assets' });
    await assert.rejects(f.run(), /Server refused read/);
    assert.ok(!f.state.calls.some(call => call.name === 'sign'));
  });
  await test('missed auth event at signing is caught by final session verification', async () => {
    const f = mediaFixture({ step(name, state, change) { if (name === 'sign') change('other',false); } });
    await assert.rejects(f.run(), /Not signed in/); assert.equal(f.state.listeners.size, 0);
  });
  for (const legacy of [false,true]) await test(`${legacy ? 'legacy' : 'versioned'} exact report lookup also resolves owned media`, async () => {
    const f = mediaFixture({ rpcResponse: name => legacy && name === 'beta_synthetic_profile_message_page'
      ? { data: null, error: { code: 'PGRST202' } }
      : { data: legacy ? [{ message: base }] : { messages: [base], hasMore: false }, error: null } });
    const messages = await f.fetchLiveConversationMessages(`ai-chat:${peer}`, 'owner', base.id);
    assert.equal(messages[0].mediaUri, 'https://media.test/signed');
    assert.equal(f.state.calls.filter(call => call.name === 'sign').length, 1);
  });
  for (const type of ['image','voice']) await test(`new ${type} keeps its acknowledged local preview, but sends only its asset ID`, async () => {
    const f = transport(); const payload = { recipientId: peer, recipientIsSynthetic: true, text: 'Photo', type,
      mediaAssetId: assetId, mediaUri: 'https://media.test/upload-preview', clientMessageId: uid(9) };
    const row = await f.send(payload, 'owner', () => true);
    assert.equal(row.mediaUri, payload.mediaUri);
    assert.equal(f.state.lastArgs.media_asset_id_value, assetId); assert.equal(f.state.lastArgs.media_uri_value, null);
  });
  console.log(JSON.stringify({ checks: results.length, passed: results.filter(row => row.status === 'PASS').length, results }, null, 2));
  if (results.some(row => row.status === 'FAIL')) process.exitCode = 1;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
