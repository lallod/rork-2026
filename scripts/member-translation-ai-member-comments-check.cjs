const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource, evaluate, ts } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', file = app + 'lib/translation/aiPostMemberCommentSource.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, plain = value => JSON.parse(JSON.stringify(value));
const sample = () => ({ id: uid(2), body: '  AI test is a phrase written by a member. #Newroz  ', author_id: uid(3), post_activity_id: uid(4),
  created_at: '2026-10-18T10:00:00Z', parent_actor_id: uid(5), parent_occurred_at: '2026-10-18T09:00:00Z', parent_disclosure: 'Disclosed AI post' });
function setup(options = {}) {
  const calls = [], abort = new AbortController(); let current = true, account = true;
  const source = loadSource(file, { imports: { '@/lib/api/publicationAccount': { async withPublicationAccount(member, run) {
    calls.push({ member }); return run({ assertCurrent() { if (!account) throw Error('Account changed'); }, client: {
      from() { throw Error('No table access'); }, rpc(rpc, args) { calls.push({ rpc, args }); return { async abortSignal(signal) {
        assert.equal(signal, abort.signal); options.onRead?.({ abort, setCurrent: value => current = value, setAccount: value => account = value });
        return { data: Object.hasOwn(options, 'data') ? options.data : [sample()], error: options.error ?? null };
      } }; },
    } });
  } } } });
  return { ...source, calls, abort, run: (...args) => source.readAiPostMemberCommentSource(...(args.length ? args : [uid(2), 'ai:' + uid(4), uid(1)]), abort.signal, () => current) };
}
const results = [], hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
async function main() {
  await check('Member source is a single member-JWT RPC with only the comment UUID and exact unlabelled body', async () => {
    const h = setup(), row = plain(await h.run());
    assert.deepEqual(row, { kind: 'ai-post-member-comment', field: 'body', id: uid(2), parentId: uid(4), ownerId: uid(3), memberId: uid(1), original: sample().body });
    assert.deepEqual(plain(h.calls), [{ member: uid(1) }, { rpc: 'member_translation_ai_post_comment', args: { comment_id_value: uid(2) } }]);
  });
  await check('Generated/optimistic IDs and ordinary/missing/invalid parents cannot open an account', async () => {
    for (const args of [['ai:' + uid(2), 'ai:' + uid(4), uid(1)], ['local-comment', 'ai:' + uid(4), uid(1)],
      [uid(2), uid(4), uid(1)], [uid(2), '', uid(1)], [uid(2), 'ai:ai:' + uid(4), uid(1)], [uid(2), 'ai:' + uid(4), 'invalid']]) {
      const h = setup(); assert.equal(await h.run(...args), null); assert.equal(h.calls.length, 0);
    }
  });
  await check('Response cardinality, fixed projection, exact parent and member-author metadata are validated', async () => {
    for (const data of [null, [], [null], [{}], [sample(), sample()], ...[{ id: uid(9) }, { post_activity_id: uid(9) },
      { author_id: 'ai:' + uid(3) }, { parent_actor_id: null }, { created_at: 'bad' }, { parent_occurred_at: null }, { parent_disclosure: '' },
      { body: '' }, { body: 'x'.repeat(1001) }, { body: 'bad\u0000text' }, { body: null }, { email: 'private@example.invalid' }].map(patch => [{ ...sample(), ...patch }])])
      assert.equal(await setup({ data }).run(), null);
    assert.equal(await setup({ error: { message: 'Denied' } }).run(), null);
  });
  await check('Account/access/abort changes stop source reads and reject late source output', async () => {
    for (const onRead of [h => h.abort.abort(), h => h.setCurrent(false), h => h.setAccount(false)])
      await assert.rejects(setup({ onRead }).run(), /TRANSLATION_UNAVAILABLE|Account changed/);
    const h = setup(); h.abort.abort(); assert.equal(await h.run(), null); assert.equal(h.calls.length, 0);
  });
  await check('Exact body, real owner, parent and member bind the displayed comment without adding/removing AI labels', async () => {
    const h = setup(), row = await h.run(), args = [uid(2), 'ai:' + uid(4), uid(3), uid(1), sample().body];
    assert.equal(h.matchesAiPostMemberComment(row, ...args), true);
    for (const [index, value] of [[0, uid(9)], [1, 'ai:' + uid(9)], [2, uid(9)], [3, uid(9)], [4, sample().body.trim()]]) {
      const changed = [...args]; changed[index] = value; assert.equal(h.matchesAiPostMemberComment(row, ...changed), false);
    }
    assert.equal(h.matchesAiPostMemberComment({ ...row, kind: 'synthetic-comment' }, ...args), false);
  });
  await check('New member field is distinct, UUID-only and restricted to the body', () => {
    const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
    const source = { kind: 'ai-post-member-comment', field: 'body', id: uid(2), parentId: uid(4), memberId: uid(1), original: sample().body, eligible: true };
    assert.equal(memberFieldInput(source, 'ckb').kind, source.kind);
    for (const patch of [{ parentId: undefined }, { parentId: 'ai:' + uid(4) }, { id: 'ai:' + uid(2) }, { field: 'author_id' }, { eligible: false }])
      assert.equal(memberFieldInput({ ...source, ...patch }, 'ckb'), null);
  });
  await check('Actual comment binding excludes generated, pending and non-live comments and retains thread/account access', () => {
    const path = app + 'components/CommentsSheet.tsx', tree = ts.createSourceFile(path, fs.readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let props; const walk = n => { if (ts.isJsxOpeningElement(n) && n.tagName.getText(tree) === 'AiPostMemberCommentTranslation')
      props = Object.fromEntries(n.attributes.properties.filter(ts.isJsxAttribute).map(p => [p.name.getText(tree), p.initializer?.getText(tree)])); ts.forEachChild(n, walk); }; walk(tree);
    assert.ok(props); const expression = (value, globals) => evaluate('export const value=' + value.slice(1, -1), file, { globals }).value;
    const good = { usesLiveDeletion: true, canUseLiveIdentity: true, comment: { isSynthetic: false }, isPendingLiveComment: false };
    assert.equal(expression(props.eligible, good), true);
    for (const patch of [{ usesLiveDeletion: false }, { canUseLiveIdentity: false }, { comment: { isSynthetic: true } }, { isPendingLiveComment: true }])
      assert.equal(expression(props.eligible, { ...good, ...patch }), false);
    for (const denied of ['account', 'thread']) assert.equal(expression(props.isAccessible,
      { commentAccount: { isCurrent: () => denied !== 'account' }, isTranslationCurrent: () => denied !== 'thread' })(), false);
    assert.equal(props.original, '{comment.text}'); assert.equal(props.ownerId, '{comment.userId}'); assert.equal(props.parentId, '{postId}');
  });
  await check('Consent subscription, ephemeral reads, default-off switches and original long-press data are retained', () => {
    const wrapper = fs.readFileSync(app + 'components/translation/AiPostMemberCommentTranslation.tsx', 'utf8');
    assert.match(wrapper, /runtime\?\.session\.getSnapshot/); assert.match(wrapper, /!consent\?\.granted/);
    assert.match(wrapper, /staleTime: 0, gcTime: 0, retry: false/); assert.doesNotMatch(wrapper, /t\("AI test"\)|localStorage|AsyncStorage/);
    assert.match(fs.readFileSync(app + 'components/CommentsSheet.tsx', 'utf8'), /onOpenActions\(comment, availableAction\)/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const files = [file, ...['components/CommentsSheet.tsx', 'components/translation/AiPostMemberCommentTranslation.tsx',
    'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'].map(f => app + f)];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_AI_MEMBER_COMMENT_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: files.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual source reader and binding expressions with synthetic ports; not hosted/native acceptance.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-ai-member-comments-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, passedGroups: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
