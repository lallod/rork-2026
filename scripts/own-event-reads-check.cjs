const assert = require('node:assert/strict');
const { fixture, id, OWNER, OTHER, EVENT } = require('./lib/community-client-fixture.cjs');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const fs = require('node:fs');
const root = 'rork-2026-main/expo/';
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); } }

function setup(options = {}) {
  const base = fixture();
  Object.assign(base.state.rows.events[0], { organizer_id: OWNER, cover_media_asset_id: id(70) });
  base.state.rows.media_assets = [{ id: id(70), bucket: 'events-media', storage_path: `${OWNER}/cover.jpg`, deleted_at: null }];
  base.state.rows.profile_photos = [{ id: id(71), user_id: OWNER, storage_path: `${OWNER}/avatar.jpg`, status: 'approved', is_primary: true, sort_order: 0, deleted_at: null }];
  let current = OWNER;
  const calls = [], listeners = new Set();
  const change = value => { current = value; for (const fn of listeners) fn(value ? 'SIGNED_IN' : 'SIGNED_OUT', value ? { user: { id: value } } : null); };
  async function request(identity, name, args, run) {
    const call = { identity, name, args, index: calls.length + 1 }; calls.push(call);
    await options.before?.(call, change);
    const response = await run();
    return options.after ? options.after(call, response, change) : response;
  }
  const clientFor = identity => ({
    from(name) {
      const query = base.supabase.from(name), args = []; let proxy;
      proxy = new Proxy(query, { get(target, key) {
        if (key === 'then') return (yes, no) => request(identity, name, args, () => Promise.resolve(query)).then(yes, no);
        return typeof target[key] === 'function' ? (...values) => { args.push({ method: key, values }); target[key](...values); return proxy; } : target[key];
      } }); return proxy;
    },
    rpc: (name, args) => request(identity, name, args, () => name === 'media_feature_enabled'
      ? { data: options.v2 ?? false, error: null } : base.supabase.rpc(name, args)),
    storage: { from: bucket => ({ createSignedUrl: (path, ttl) => request(identity, 'sign:' + bucket, { path, ttl }, () => ({ data: { signedUrl: 'https://fixture.test/' + path }, error: null })) }) },
    functions: { invoke: (name, args) => request(identity, name, args, () => ({ data: { media: args.body.photoIds.map(photoId => ({ photoId, url: 'https://fixture.test/private.jpg', accessLevel: 'blur', variantKind: 'avatar', canRequestAccess: true })) }, error: null })) },
  });
  const client = { isSupabaseAuthEnabled: () => true, createAccountSupabaseClient: clientFor, supabase: { ...clientFor('GLOBAL'), auth: {
    getSession: async () => ({ data: { session: current ? { user: { id: current }, access_token: current } : null }, error: null }),
    onAuthStateChange: fn => { listeners.add(fn); return { data: { subscription: { unsubscribe: () => listeners.delete(fn) } } }; },
  } } };
  const scope = loadSource(root + 'lib/supabase/accountScope.ts', { imports: { '@/lib/supabase/client': client } });
  const publication = loadSource(root + 'lib/api/publicationAccount.ts', { imports: { '@/lib/supabase/client': client, '@/lib/supabase/accountScope': scope } });
  const flags = loadSource(root + 'lib/media/mediaPipelineFlags.ts', { imports: { '@/lib/supabase/client': client } });
  const media = loadSource(root + 'lib/supabase/mediaUrls.ts', { imports: { '@/lib/supabase/client': client }, globals: { setTimeout: fn => setImmediate(fn) } });
  const photos = loadSource(root + 'lib/supabase/profilePhotoMedia.ts', { imports: { '@/lib/supabase/client': client, '@/lib/media/mediaPipelineFlags': flags, '@/lib/supabase/mediaUrls': media } });
  const file = root + 'lib/api/profiles.ts';
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const node = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'fetchSupabaseProfileAvatars');
  const avatars = evaluate(node.getText(source), file, { globals: { supabase: client.supabase, resolveProfilePhotoReferences: photos.resolveProfilePhotoReferences } });
  const synthetic = loadSource(root + 'lib/api/syntheticActivity.ts', { imports: { '@/lib/supabase/client': client } });
  const api = loadSource(root + 'lib/api/events.ts', { imports: { ...base.imports, '@/lib/supabase/client': client, '@/lib/api/syntheticActivity': synthetic, './publicationAccount': publication, '@/lib/supabase/mediaUrls': media, '@/lib/api/profiles': avatars } });
  return { base, api, calls, listeners, change, flags, media, photos, publication, run: (user = OWNER) => api.fetchLiveOwnEvents(user) };
}

async function main() {
  for (const v2 of [false, true]) await test(`Owner, attendance, images and privacy pipeline (v2=${v2})`, async () => {
    const f = setup({ v2 }); f.base.state.rows.event_rsvps = [{ event_id: EVENT, user_id: OWNER, status: 'going' }];
    const [event] = await f.run(); assert.equal(event.organizerId, OWNER); assert.equal(event.isRsvp, true); assert.equal(event.attendees, 1);
    assert.ok(event.cover.startsWith('https://')); assert.ok(event.organizerAvatar.startsWith('https://'));
    assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0); assert.equal(f.base.state.writes.length, 0);
    assert.equal(f.calls.some(c => c.name === 'resolve-profile-media'), v2);
    assert.equal(f.calls.some(c => c.name === 'sign:profile-photos'), !v2);
  });
  for (const user of ['', OTHER, null]) await test(`Wrong owner ${user} never dispatches`, async () => { const f = setup(); await assert.rejects(() => f.run(user)); assert.equal(f.calls.length, 0); assert.equal(f.listeners.size, 0); });
  await test('Signed out never dispatches', async () => { const f = setup(); f.change(null); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 0); });
  for (const v2 of [false, true]) {
    const baseline = setup({ v2 }); await baseline.run();
    for (const name of new Set(baseline.calls.map(c => c.name))) for (const back of [false, true]) await test(`Account departure at ${name}, v2=${v2}, return=${back}`, async () => {
      const f = setup({ v2, after: (call, response, change) => { if (call.name === name) { change(OTHER); if (back) change(OWNER); } return response; } });
      await assert.rejects(() => f.run(), /signed in/); assert.ok(f.calls.every(c => c.identity === OWNER)); assert.equal(f.listeners.size, 0); assert.equal(f.base.state.writes.length, 0);
    });
    for (const name of new Set(baseline.calls.map(c => c.name))) await test(`Transport error at ${name}, v2=${v2}`, async () => {
      const f = setup({ v2, after: (call, response) => call.name === name ? { data: null, error: Error('offline') } : response });
      await assert.rejects(() => f.run()); assert.equal(f.listeners.size, 0);
    });
  }
  for (const value of [null, {}, [null], [{}], [{ id: EVENT, organizer_id: OTHER }]]) await test(`Malformed own list ${JSON.stringify(value)}`, async () => {
    const f = setup({ after: (call, response) => call.name === 'events' ? { data: value, error: null } : response });
    await assert.rejects(() => f.run()); assert.equal(f.calls.length, 1);
  });
  await test('Empty own list is legitimate without enrichment', async () => { const f = setup(); f.base.state.rows.events = []; assert.equal((await f.run()).length, 0); assert.equal(f.calls.length, 1); });
  for (const status of ['pending', 'approved', 'hidden', 'reported', 'rejected', 'deleted']) await test(`Own moderation status ${status}`, async () => {
    const f = setup(); f.base.state.rows.events[0].status = status; const [event] = await f.run();
    assert.equal(event.status, status === 'approved' ? 'published' : ['rejected', 'deleted'].includes(status) ? 'hidden' : status);
  });
  for (const patch of [{ id: 'bad' }, { title: {} }, { starts_at: 'bad' }, { status: 'nonsense' }]) await test(`Invalid event fields ${JSON.stringify(patch)}`, async () => { const f = setup(); Object.assign(f.base.state.rows.events[0], patch); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 1); });
  await test('Duplicate events rejected', async () => { const f = setup(); f.base.state.rows.events.push({ ...f.base.state.rows.events[0] }); await assert.rejects(() => f.run()); assert.equal(f.calls.length, 1); });
  for (const name of ['profiles', 'media_assets', 'profile_photos', 'get_event_rsvp_summaries']) for (const data of [null, [{}]]) await test(`Invalid enrichment ${name}/${JSON.stringify(data)}`, async () => {
    const f = setup({ after: (call, response) => call.name === name ? { data, error: null } : response }); await assert.rejects(() => f.run()); assert.equal(f.listeners.size, 0);
  });
  for (const count of [-1, 1.5, true, '01', ' 2', Number.MAX_SAFE_INTEGER + 1]) await test(`Invalid attendance ${count}`, async () => {
    const f = setup({ after: (call, response) => call.name === 'get_event_rsvp_summaries' ? { data: [{ event_id: EVENT, going_count: count, current_status: null }], error: null } : response }); await assert.rejects(() => f.run());
  });
  await test('Bigint string attendance remains supported', async () => { const f = setup({ after: (call, response) => call.name === 'get_event_rsvp_summaries' ? { data: [{ event_id: EVENT, going_count: '9', current_status: null }], error: null } : response }); assert.equal((await f.run())[0].attendees, 9); });
  await test('Unscoped local-storage URL compatibility is preserved', async () => { const f = setup({ after: (call, response) => call.name.startsWith('sign:') ? { data: { signedUrl: 'http://127.0.0.1:54321/storage/test' }, error: null } : response }); assert.equal(await f.media.createSignedSupabaseMediaUrl('profile-photos', 'local/test'), 'http://127.0.0.1:54321/storage/test'); });
  await test('Scoped media flag never reuses global cache', async () => { const f = setup(); await f.flags.isMediaPipelineFeatureEnabled('media_pipeline_v2'); await f.run(); assert.equal(f.calls.filter(c => c.name === 'media_feature_enabled').length, 2); });
  await test('Wrong owner avatar is rejected before signing it', async () => { const f = setup({ after: (call, response) => call.name === 'profile_photos' ? { data: [{ user_id: OTHER, storage_path: `${OTHER}/private.jpg` }], error: null } : response }); await assert.rejects(() => f.run()); assert.ok(!f.calls.some(c => c.name === 'sign:profile-photos')); });
  const keys = loadSource(root + 'lib/api/queryKeys.ts').queryKeys;
  await test('Own query cache is already partitioned by owner', () => { assert.notDeepEqual(keys.events.own(OWNER), keys.events.own(OTHER)); });
  console.log(JSON.stringify({ ok: results.every(x => x.status === 'PASS'), passed: results.filter(x => x.status === 'PASS').length, total: results.length, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (results.some(x => x.status !== 'PASS')) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { setup };
