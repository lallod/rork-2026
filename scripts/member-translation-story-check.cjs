const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', file = app + 'lib/translation/storyTranslationSource.ts', route = app + 'app/story-viewer.tsx';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, plain = v => JSON.parse(JSON.stringify(v));
const results = [], hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
const row = () => ({ id: uid(2), author_id: uid(3), caption: '  Exact original caption  ', status: 'approved', deleted_at: null,
  expires_at: new Date(Date.now() + 60000).toISOString() });
const activity = () => ({ id: 'ai:' + uid(2), caption: '  Synthetic original caption  ', activityType: 'story', parentId: null,
  isSynthetic: true, syntheticDisclosure: 'Disclosed AI test', occurredAt: '2026-10-18T10:00:00Z', actor: { id: uid(3), isSynthetic: true } });
function setup(options = {}) {
  const calls = [], abort = new AbortController(); let current = true, accountCurrent = true;
  const source = loadSource(file, { imports: { '@/lib/api/publicationAccount': { async withPublicationAccount(member, run) {
    calls.push({ account: member }); return run({ assertCurrent() { if (!accountCurrent) throw Error('Account changed'); }, client: {
      from(table) { return query({ table }); }, rpc(name, args) { return query({ rpc: name, args }); },
    } });
  } } } });
  function query(call) {
    calls.push(call); const q = { select(s) { call.select = s; return q; }, eq(k, v) { (call.eq ??= []).push([k, v]); return q; },
      is(k, v) { call.is = [k, v]; return q; }, gt(k, v) { call.gt = [k, v]; return q; }, limit(v) { call.limit = v; return q; },
      abortSignal(signal) { assert.equal(signal, abort.signal); return q; }, then(resolve, reject) {
        options.onRead?.({ call, abort, setCurrent: v => current = v, setAccount: v => accountCurrent = v });
        const data = call.table ? options.rows ?? [row()] : call.rpc === 'beta_synthetic_public_activities'
          ? options.activities ?? [{ activity: activity() }] : Object.hasOwn(options, 'profileResult') ? options.profileResult : true;
        return Promise.resolve({ data, error: options.error ?? null }).then(resolve, reject);
      } }; return q;
  }
  return { ...source, calls, abort, run: (id = uid(2), member = uid(1)) => source.readStoryTranslationSource(id, member, abort.signal, () => current) };
}
async function main() {
  await check('Ordinary caption is exact, owner-bound, non-persistent and read using the member account', async () => {
    const h = setup(), result = plain(await h.run()); assert.equal(result.original, row().caption); assert.equal(result.ownerId, uid(3));
    assert.equal(result.kind, 'story'); assert.equal(result.memberId, uid(1)); assert.ok(result.expiresAt > Date.now());
    assert.deepEqual(h.calls[0], { account: uid(1) }); const call = h.calls[1];
    assert.equal(call.select, 'id,caption,author_id,status,deleted_at,expires_at'); assert.deepEqual(call.eq, [['id', uid(2)], ['status', 'approved']]);
    assert.deepEqual(call.is, ['deleted_at', null]); assert.equal(call.gt[0], 'expires_at'); assert.equal(call.limit, 2);
    assert.deepEqual(h.calls.slice(2).map(c => c.rpc), ['is_real_active_profile', 'can_view_public_profile']);
  });
  await check('Synthetic story uses only the existing disclosed projection and never an ordinary table', async () => {
    const h = setup(), result = plain(await h.run('ai:' + uid(2)));
    assert.equal(result.kind, 'synthetic-story'); assert.equal(result.original, activity().caption); assert.equal(result.expiresAt, null);
    assert.equal(h.calls.length, 2); assert.deepEqual(plain(h.calls[1]), { rpc: 'beta_synthetic_public_activities',
      args: { activity_type_value: 'story', activity_id_value: uid(2), parent_activity_id_value: null, result_limit: 1 } });
  });
  await check('Local/photo/optimistic/malformed identifiers and invalid members never reach the account', async () => {
    for (const id of ['profile-photo', 'local-story-1', 'ai:local-1', 'ai:ai:' + uid(2), '', '../stories', '__proto__']) {
      const h = setup(); assert.equal(await h.run(id), null); assert.equal(h.calls.length, 0);
    }
    const h = setup(); assert.equal(await h.run(uid(2), 'local-user'), null); h.abort.abort();
    assert.equal(await h.run(), null); assert.equal(h.calls.length, 0);
  });
  await check('Pending/deleted/expired/malformed/multiple ordinary rows and ineligible authors fail closed', async () => {
    for (const patch of [{ id: uid(99) }, { status: 'pending' }, { deleted_at: '2026-10-18' }, { author_id: null }, { author_id: 'ai:' + uid(3) },
      { expires_at: null }, { expires_at: 'not-a-date' }, { expires_at: new Date(Date.now() - 1000).toISOString() },
      { caption: '' }, { caption: 'x'.repeat(2001) }, { caption: 'bad\u0000text' }]) assert.equal(await setup({ rows: [{ ...row(), ...patch }] }).run(), null);
    for (const rows of [[], [row(), row()], [null], [42], [{}]]) assert.equal(await setup({ rows }).run(), null);
    for (const profileResult of [false, 'true', 1, null]) assert.equal(await setup({ profileResult }).run(), null);
    assert.equal(await setup({ error: { message: 'Synthetic denial' } }).run(), null);
  });
  await check('Synthetic actor/type/ID/parent/disclosure/date/caption mismatches are not translation sources', async () => {
    for (const patch of [{ id: uid(2) }, { id: 'ai:' + uid(99) }, { activityType: 'post' }, { isSynthetic: false }, { parentId: uid(9) },
      { parentId: undefined }, { actor: { id: uid(3), isSynthetic: false } }, { actor: { id: 'bad', isSynthetic: true } },
      { syntheticDisclosure: '' }, { occurredAt: '' }, { caption: null }, { caption: 'x'.repeat(2001) }])
      assert.equal(await setup({ activities: [{ activity: { ...activity(), ...patch } }] }).run('ai:' + uid(2)), null);
    for (const activities of [[], [activity()], [{ activity: activity() }, { activity: activity() }]])
      assert.equal(await setup({ activities }).run('ai:' + uid(2)), null);
  });
  await check('Aborted reads and changed account/access cannot return a cached source', async () => {
    for (const onRead of [({ abort }) => abort.abort(), ({ setCurrent }) => setCurrent(false), ({ setAccount }) => setAccount(false)])
      for (const id of [uid(2), 'ai:' + uid(2)]) await assert.rejects(setup({ onRead }).run(id), /TRANSLATION_UNAVAILABLE|Account changed/);
  });
  await check('UI matching binds exact caption, owner, member, route kind and live expiry', async () => {
    for (const id of [uid(2), 'ai:' + uid(2)]) {
      const h = setup(), source = await h.run(id), caption = id.startsWith('ai:') ? 'AI test \u00b7 ' + source.original : source.original;
      assert.equal(h.matchesStoryTranslation(source, id, uid(3), uid(1), caption), true);
      for (const args of [[id, uid(99), uid(1), caption], [id, uid(3), uid(99), caption], [id, uid(3), uid(1), caption.trim()],
        [uid(99), uid(3), uid(1), caption]]) assert.equal(h.matchesStoryTranslation(source, ...args), false);
      assert.equal(h.matchesStoryTranslation({ ...source, expiresAt: Date.now() - 1 }, id, uid(3), uid(1), caption), false);
      assert.equal(h.matchesStoryTranslation({ ...source, kind: 'post' }, id, uid(3), uid(1), caption), false);
    }
  });
  await check('Story fields require separate kinds, exact caption and real author/actor IDs', () => {
    const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
    for (const kind of ['story', 'synthetic-story']) {
      const source = { kind, id: uid(2), parentId: uid(3), memberId: uid(1), original: 'Exact caption', field: 'caption', eligible: true };
      for (const target of ['en', 'ckb', 'nb']) assert.equal(memberFieldInput(source, target).kind, kind);
      for (const patch of [{ field: 'body' }, { parentId: undefined }, { parentId: 'ai:' + uid(3) }, { id: 'ai:' + uid(2) }, { eligible: false }])
        assert.equal(memberFieldInput({ ...source, ...patch }, 'en'), null);
    }
  });
  const text = fs.readFileSync(route, 'utf8'), tree = ts.createSourceFile(route, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let binding, pause; const walk = n => {
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(tree) === 'StoryCaptionTranslation') binding =
      Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(p => [p.name.getText(tree), p.initializer?.getText(tree)]));
    if (ts.isVariableDeclaration(n) && n.name.getText(tree) === 'shouldPauseProgress') pause = n.initializer.getText(tree);
    ts.forEachChild(n, walk);
  }; walk(tree);
  await check('Actual story route guards loading/error/stale source, focuses member access and pauses on translation', () => {
    const good = { isReplyCurrent: () => true, hasMissingStory: false, isWaitingForRequestedStory: false,
      liveStoriesQuery: { isError: false, isFetching: false }, liveStoryDetailQuery: { isError: false, isFetching: false }, currentStory: { id: uid(2) }, storyId: uid(2) };
    const access = patch => evaluate('export const value=' + binding.isAccessible.slice(1, -1), route, { globals: { ...good, ...patch } }).value();
    assert.equal(access({}), true);
    for (const patch of [{ isReplyCurrent: () => false }, { hasMissingStory: true }, { isWaitingForRequestedStory: true },
      { liveStoriesQuery: { isError: true } }, { liveStoriesQuery: { isFetching: true } }, { liveStoryDetailQuery: { isError: true } }, { liveStoryDetailQuery: { isFetching: true } }])
      assert.equal(access(patch), false);
    let stopped = 0, paused; evaluate('export const action=' + binding.onAction.slice(1, -1), route, { globals: {
      animRef: { current: { stop: () => stopped++ } }, setTranslationPausedStoryId: id => paused = id, currentStory: { id: uid(2) },
    } }).action(); assert.equal(stopped, 1); assert.equal(paused, uid(2));
    const globals = { isHoldingStory: false, isReplyFocused: true, hasMissingStory: false, translationPausedStoryId: uid(2), currentStory: { id: uid(2) }, replyForeground: { active: true }, isWaitingForRequestedStory: false,
      isReplyInputFocused: false, replyText: '', hasReplyRecipient: false, isReplyReady: true, isSendingReply: false, storyLikeQuery: {}, isLiking: false };
    assert.equal(evaluate('export const value=' + pause, route, { globals }).value, true);
    assert.equal(evaluate('export const value=' + pause, route, { globals: { ...globals, currentStory: { id: uid(4) } } }).value, false);
    assert.equal(evaluate('export const value=' + pause, route, { globals: { ...globals, hasMissingStory: true, currentStory: { id: uid(4) } } }).value, true);
  });
  await check('Shipping flags, AI disclosure and original-only local/photo paths remain in place', () => {
    assert.match(text, /story-ai-test-disclosure/); assert.match(binding.eligible, /isLiveMode && !isProfilePhotoStory/);
    const wrapper = fs.readFileSync(app + 'components/translation/StoryCaptionTranslation.tsx', 'utf8');
    assert.match(wrapper, /staleTime: 0, gcTime: 0, retry: false/); assert.match(wrapper, /setExpired\(true\)/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const paths = [file, route, ...['components/translation/StoryCaptionTranslation.tsx', 'components/translation/MemberTranslationField.tsx',
    'components/translation/MemberTranslationControls.tsx', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'].map(f => app + f)];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_STORY_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: paths.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual source reader and route expressions with synthetic account/database ports; not hosted or fully mounted native routes.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-story-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, passedGroups: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
