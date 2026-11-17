const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', file = app + 'lib/translation/syntheticPostTranslationSource.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, plain = v => JSON.parse(JSON.stringify(v));
const results = [], hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
const activity = (id, type, parent = null) => ({ id: 'ai:' + id, caption: '  Exact caption #Newroz  ', body: '  Exact comment  ', activityType: type,
  parentId: parent ? 'ai:' + parent : null, isSynthetic: true, syntheticDisclosure: 'Disclosed AI test',
  occurredAt: '2026-10-18T10:00:00Z', actor: { id: uid(3), isSynthetic: true } });
function setup(options = {}) {
  const calls = [], abort = new AbortController(); let current = true, accountCurrent = true;
  const source = loadSource(file, { imports: { '@/lib/api/publicationAccount': { async withPublicationAccount(member, run) {
    calls.push({ account: member }); return run({ assertCurrent() { if (!accountCurrent) throw Error('Account changed'); }, client: {
      from() { throw Error('Direct table access forbidden'); }, rpc(name, args) {
        const call = { rpc: name, args }; calls.push(call);
        return { abortSignal(signal) {
          assert.equal(signal, abort.signal);
          options.onRead?.({ call, abort, setCurrent: v => current = v, setAccount: v => accountCurrent = v });
          const data = name === 'beta_synthetic_activity_engagement'
            ? (Object.hasOwn(options, 'engagement') ? options.engagement : args.activity_ids.map(id => ({ activity_id: id, hidden: false })))
            : options.rows ? options.rows(args) : [{ activity: activity(args.activity_id_value, args.activity_type_value, args.parent_activity_id_value) }];
          return Promise.resolve({ data, error: options.error ?? null });
        } };
      },
    } });
  } } } });
  return { ...source, calls, abort, run: (...args) => {
    const [type, id, parent, member = uid(1)] = args.length ? args : ['post_comment', 'ai:' + uid(2), 'ai:' + uid(4)];
    return source.readSyntheticPostTranslationSource(type, id, parent, member, abort.signal, () => current);
  } };
}
function binding(file) {
  const tree = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); let found;
  const walk = n => { if (ts.isJsxOpeningElement(n) && n.tagName.getText(tree) === 'SyntheticPostTranslation')
    found = Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(p => [p.name.getText(tree), p.initializer?.getText(tree)]));
    ts.forEachChild(n, walk); }; walk(tree); assert.ok(found); return found;
}
async function main() {
  await check('Generated posts and comments read exact member-scoped fields from distinct RPC sources', async () => {
    for (const type of ['post', 'post_comment']) {
      const h = setup(), parent = type === 'post' ? undefined : 'ai:' + uid(4), source = plain(await h.run(type, 'ai:' + uid(2), parent));
      assert.equal(source.kind, type === 'post' ? 'synthetic-post' : 'synthetic-comment'); assert.equal(source.ownerId, uid(3));
      assert.equal(source.original, type === 'post' ? '  Exact caption #Newroz  ' : '  Exact comment  ');
      assert.deepEqual(h.calls[0], { account: uid(1) });
      assert.deepEqual(plain(h.calls[1]), { rpc: 'beta_synthetic_public_activities', args: { activity_type_value: type,
        activity_id_value: uid(2), parent_activity_id_value: type === 'post' ? null : uid(4), result_limit: 1 } });
      assert.equal(h.calls.at(-1).rpc, 'beta_synthetic_activity_engagement');
      if (type !== 'post') assert.equal(h.calls[2].args.activity_id_value, uid(4));
    }
  });
  await check('Ordinary/member/local IDs, wrong parents, self-parenting and unknown types never open an account', async () => {
    for (const args of [['post', uid(2), undefined], ['post', 'ai:' + uid(2), 'ai:' + uid(4)], ['post_comment', 'ai:' + uid(2), uid(4)],
      ['post_comment', 'ai:' + uid(2), undefined], ['post_comment', 'ai:' + uid(2), 'ai:' + uid(2)], ['post', 'local-post-1', undefined],
      ['story', 'ai:' + uid(2), undefined], ['post', 'ai:ai:' + uid(2), undefined], ['post', 'ai:' + uid(2), undefined, 'local-member']]) {
      const h = setup(); assert.equal(await h.run(...args), null); assert.equal(h.calls.length, 0);
    }
  });
  await check('Projection ID/type/parent/actor/disclosure/date/text errors fail closed', async () => {
    for (const patch of [{ id: uid(2) }, { activityType: 'answer' }, { parentId: null }, { parentId: 'ai:' + uid(9) }, { isSynthetic: false },
      { actor: { id: uid(3), isSynthetic: false } }, { actor: { id: 'ai:' + uid(3), isSynthetic: true } }, { syntheticDisclosure: '' },
      { occurredAt: 'invalid' }, { body: null }, { body: '' }, { body: 'x'.repeat(2001) }, { body: 'bad\u0000text' }]) {
      const h = setup({ rows: args => [{ activity: { ...activity(args.activity_id_value, args.activity_type_value, args.parent_activity_id_value),
        ...(args.activity_id_value === uid(2) ? patch : {}) } }] }); assert.equal(await h.run(), null);
    }
    for (const rows of [[], [null], [{}], [{ activity: activity(uid(2), 'post_comment', uid(4)) }, { activity: activity(uid(2), 'post_comment', uid(4)) }]])
      assert.equal(await setup({ rows: () => rows }).run(), null);
    assert.equal(await setup({ error: { message: 'Synthetic failure' } }).run(), null);
  });
  await check('A missing/mismatched parent cannot authorize a generated comment', async () => {
    for (const patch of [null, { activityType: 'story' }, { parentId: 'ai:' + uid(9) }, { isSynthetic: false }, { actor: { id: 'bad', isSynthetic: true } }])
      assert.equal(await setup({ rows: args => args.activity_id_value !== uid(4)
        ? [{ activity: activity(uid(2), 'post_comment', uid(4)) }]
        : patch === null ? [] : [{ activity: { ...activity(uid(4), 'post'), ...patch } }] }).run(), null);
  });
  await check('Both child and parent require exact visible engagement without duplicates', async () => {
    for (const engagement of [null, [], [{ activity_id: uid(2), hidden: false }],
      [{ activity_id: uid(2), hidden: false }, { activity_id: uid(2), hidden: false }],
      [{ activity_id: uid(2), hidden: false }, { activity_id: uid(4), hidden: true }],
      [{ activity_id: uid(2), hidden: 'false' }, { activity_id: uid(4), hidden: false }]])
      assert.equal(await setup({ engagement }).run(), null);
  });
  await check('Every source stage is cancelled on account, access or abort changes', async () => {
    for (const stage of [1, 2, 3]) for (const change of [h => h.abort.abort(), h => h.setCurrent(false), h => h.setAccount(false)]) {
      let reads = 0; await assert.rejects(setup({ onRead: h => { if (++reads === stage) change(h); } }).run(), /TRANSLATION_UNAVAILABLE|Account changed/);
    }
    const h = setup(); h.abort.abort(); assert.equal(await h.run(), null); assert.equal(h.calls.length, 0);
  });
  await check('Matching binds member, actor, parent, exact prefixed original and source kind', async () => {
    const h = setup(), source = await h.run(), args = ['post_comment', 'ai:' + uid(2), 'ai:' + uid(4), uid(3), uid(1), 'AI test \u00b7 ' + source.original];
    assert.equal(h.matchesSyntheticPostSource(source, ...args), true);
    for (const [index, value] of [[0, 'post'], [1, 'ai:' + uid(9)], [2, 'ai:' + uid(9)], [3, uid(9)], [4, uid(9)], [5, source.original]]) {
      const changed = [...args]; changed[index] = value; assert.equal(h.matchesSyntheticPostSource(source, ...changed), false);
    }
    assert.equal(h.matchesSyntheticPostSource({ ...source, field: 'caption' }, ...args), false);
    assert.equal(h.matchesSyntheticPostSource({ ...source, kind: 'comment' }, ...args), false);
  });
  await check('Generated fields are separate from ordinary comments and require resolved UUID context', () => {
    const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
    for (const [kind, field] of [['synthetic-post', 'caption'], ['synthetic-comment', 'body']]) {
      const source = { kind, field, id: uid(2), parentId: uid(4), memberId: uid(1), original: 'Exact text', eligible: true };
      assert.equal(memberFieldInput(source, 'ckb').kind, kind);
      for (const patch of [{ field: 'actor' }, { parentId: undefined }, { parentId: 'ai:' + uid(4) }, { id: 'ai:' + uid(2) }, { eligible: false }])
        assert.equal(memberFieldInput({ ...source, ...patch }, 'ckb'), null);
    }
    assert.equal(memberFieldInput({ kind: 'comment', field: 'body', id: uid(2), parentId: 'ai:' + uid(4), memberId: uid(1), original: 'Member comment', eligible: true }, 'ckb'), null);
  });
  const post = binding(app + 'components/PostCard.tsx'), comment = binding(app + 'components/CommentsSheet.tsx');
  const expression = (value, globals) => evaluate('export const value=' + value.slice(1, -1), file, { globals }).value;
  await check('Actual post binding excludes non-live/non-synthetic identities and hidden authors/posts', () => {
    const good = { useLivePostInteractions: true, post: { isSynthetic: true }, canUseLiveIdentity: true };
    assert.equal(expression(post.eligible, good), true);
    for (const patch of [{ useLivePostInteractions: false }, { post: { isSynthetic: false } }, { canUseLiveIdentity: false }])
      assert.equal(expression(post.eligible, { ...good, ...patch }), false);
    const access = { reactionAccount: { isCurrent: () => true }, hidden: false, isAuthorHiddenByAdmin: false };
    assert.equal(expression(post.isAccessible, access)(), true);
    for (const patch of [{ hidden: true }, { isAuthorHiddenByAdmin: true }, { reactionAccount: { isCurrent: () => false } }])
      assert.equal(expression(post.isAccessible, { ...access, ...patch })(), false);
    assert.equal(post.original, '{post.translationBody ?? ""}'); assert.equal(post.ownerId, '{post.userId}');
  });
  await check('Actual comment binding keeps thread access, optimistic and real-member sources distinct', () => {
    const good = { usesLiveDeletion: true, canUseLiveIdentity: true, comment: { isSynthetic: true }, isPendingLiveComment: false };
    assert.equal(expression(comment.eligible, good), true);
    for (const patch of [{ usesLiveDeletion: false }, { canUseLiveIdentity: false }, { comment: { isSynthetic: false } }, { isPendingLiveComment: true }])
      assert.equal(expression(comment.eligible, { ...good, ...patch }), false);
    assert.equal(expression(comment.isAccessible, { commentAccount: { isCurrent: () => true }, isTranslationCurrent: () => false })(), false);
    assert.equal(comment.parentId, '{postId}'); assert.equal(comment.original, '{comment.text}');
  });
  await check('Default-off, ephemeral sources and original long-press/report/share behavior are retained', () => {
    const wrapper = fs.readFileSync(app + 'components/translation/SyntheticPostTranslation.tsx', 'utf8');
    assert.match(wrapper, /staleTime: 0, gcTime: 0, retry: false/); assert.match(wrapper, /t\("AI test"\)/);
    assert.match(fs.readFileSync(app + 'components/CommentsSheet.tsx', 'utf8'), /onOpenActions\(comment, availableAction\)/);
    assert.match(fs.readFileSync(app + 'components/PostCard.tsx', 'utf8'), /sharedPostName: `\$\{post.userName\}'s post`/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const paths = [file, ...['components/translation/SyntheticPostTranslation.tsx', 'components/PostCard.tsx', 'components/CommentsSheet.tsx',
    'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'].map(f => app + f)];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SYNTHETIC_POST_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: paths.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual source readers and route binding expressions with synthetic account/database ports. Not hosted/native acceptance.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-synthetic-posts-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, passedGroups: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
