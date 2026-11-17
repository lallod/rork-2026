const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', file = app + 'lib/translation/sharedSyntheticPostSource.ts';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, plain = value => JSON.parse(JSON.stringify(value));
const results = [], hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const caption = '  Complete shared AI caption ' + '\ud83c\udf3b Kurdish community. '.repeat(30);
const preview = text => Array.from('AI test: ' + text).slice(0, 300).join('');
async function check(name, run) { await run(); results.push({ name, status: 'PASS' }); }
function setup(options = {}) {
  const calls = [], abort = new AbortController(); let current = true, accountCurrent = true;
  const account = { async withPublicationAccount(member, run) {
    calls.push({ account: member }); return run({ assertCurrent() { if (!accountCurrent) throw Error('Account changed'); }, client: {
      from() { throw Error('Direct table access forbidden'); }, rpc(name, args) { return { async abortSignal(signal) {
        assert.equal(signal, abort.signal); const call = { name, args }; calls.push(call);
        options.onRead?.({ call, abort, setCurrent: v => current = v, setAccount: v => accountCurrent = v });
        const activity = { id: 'ai:' + uid(2), activityType: 'post', parentId: null, isSynthetic: true,
          syntheticDisclosure: 'Disclosed test content', occurredAt: '2026-10-18T12:00:00Z', actor: { id: uid(3), isSynthetic: true }, caption,
          ...options.activity };
        const data = name === 'beta_synthetic_public_activities' ? [{ activity }]
          : name === 'beta_synthetic_activity_engagement' ? [{ activity_id: uid(2), hidden: Boolean(options.hidden) }]
          : [{ type: 'post', id: uid(2), routeId: 'ai:' + uid(2), isSynthetic: true, title: preview(caption), ...options.share }];
        return { data: options.data ? options.data(name, data) : data, error: options.errorAt === name ? { message: 'Denied' } : null };
      } }; },
    } });
  } };
  const original = loadSource(app + 'lib/translation/syntheticPostTranslationSource.ts', { imports: { '@/lib/api/publicationAccount': account } });
  const source = loadSource(file, { imports: { '@/lib/api/publicationAccount': account, './syntheticPostTranslationSource': original } });
  return { ...source, calls, abort, run: (kind = 'post', id = 'ai:' + uid(2), member = uid(1)) =>
    source.readSharedSyntheticPostSource(kind, id, member, abort.signal, () => current) };
}
async function main() {
  await check('Canonical complete caption, visible engagement and current share are read with the same member identity', async () => {
    const h = setup(), source = await h.run(); assert.ok(Object.isFrozen(source));
    assert.deepEqual(plain(source), { kind: 'synthetic-post', field: 'caption', id: uid(2), routeId: 'ai:' + uid(2), ownerId: uid(3), memberId: uid(1), original: caption, preview: preview(caption) });
    assert.equal(Array.from(source.preview).length, 300); assert.ok(source.preview.length > 300); assert.ok(source.original.length > source.preview.length);
    assert.deepEqual(plain(h.calls.filter(c => c.name).map(c => c.name)), ['beta_synthetic_public_activities', 'beta_synthetic_activity_engagement', 'beta_message_shared_entities']);
    assert.deepEqual(plain(h.calls.at(-1).args), { entities: [{ type: 'post', id: uid(2) }] });
    assert.ok(h.calls.filter(c => c.account).every(c => c.account === uid(1)));
  });
  await check('Ordinary, local, event, service, profile and invalid member references never read a source', async () => {
    for (const args of [['post', uid(2)], ['post', 'local-id'], ['event', 'ai:' + uid(2)], ['service', 'ai:' + uid(2)],
      ['profile', 'ai:' + uid(2)], ['post', 'ai:ai:' + uid(2)], ['post', 'ai:' + uid(2), 'local-member']]) {
      const h = setup(); assert.equal(await h.run(...args), null); assert.equal(h.calls.length, 0);
    }
    const h = setup(); h.abort.abort(); assert.equal(await h.run(), null); assert.equal(h.calls.length, 0);
  });
  await check('Stale content, generic legacy title, wrong route/type/AI flag and forged projection fail closed', async () => {
    for (const share of [{ title: 'AI test: post' }, { title: 'AI test: Different content' }, { title: caption }, { title: 'AI test: ' + caption },
      { routeId: uid(2) }, { id: uid(9) }, { type: 'event' }, { isSynthetic: false }, { title: null }])
      assert.equal(await setup({ share }).run(), null);
    for (const rows of [null, {}, [], [null], [[]], [{}, {}]])
      assert.equal(await setup({ data: (name, data) => name === 'beta_message_shared_entities' ? rows : data }).run(), null);
  });
  await check('Hidden, unavailable, wrong actor and wrong canonical caption prevent share resolution', async () => {
    for (const options of [{ hidden: true }, { activity: { actor: { id: uid(3), isSynthetic: false } } }, { activity: { caption: 'Changed caption' } },
      { activity: { parentId: 'ai:' + uid(4) } }, { activity: { caption: '' } }, { activity: { caption: 'bad\u0000text' } }])
      assert.equal(await setup(options).run(), null);
    for (const name of ['beta_synthetic_public_activities', 'beta_synthetic_activity_engagement', 'beta_message_shared_entities'])
      assert.equal(await setup({ errorAt: name }).run(), null);
  });
  await check('Account, access and cancellation changes at each RPC reject late results', async () => {
    for (const stage of [1, 2, 3]) for (const change of [h => h.abort.abort(), h => h.setCurrent(false), h => h.setAccount(false)]) {
      let reads = 0; await assert.rejects(setup({ onRead: h => { if (++reads === stage) change(h); } }).run(), /TRANSLATION_UNAVAILABLE|Account changed/);
    }
  });
  await check('Rendered preview matching binds route, source, full caption, member and exact PostgreSQL prefix', async () => {
    const h = setup(), source = await h.run(), args = ['post', 'ai:' + uid(2), uid(1), preview(caption)];
    assert.equal(h.matchesSharedSyntheticPost(source, ...args), true);
    for (const [index, value] of [[0, 'event'], [1, uid(2)], [2, uid(9)], [3, 'AI test: post']]) {
      const changed = [...args]; changed[index] = value; assert.equal(h.matchesSharedSyntheticPost(source, ...changed), false);
    }
    for (const patch of [{ kind: 'post' }, { field: 'body' }, { id: uid(9) }, { routeId: 'ai:' + uid(9) }, { original: 'Changed' }])
      assert.equal(h.matchesSharedSyntheticPost({ ...source, ...patch }, ...args), false);
  });
  await check('Shared source uses existing reference-only synthetic field, with ephemeral consent-bound UI and retained disclosure', () => {
    const { memberFieldInput } = loadSource(app + 'lib/translation/memberTranslationField.ts');
    const input = memberFieldInput({ kind: 'synthetic-post', field: 'caption', id: uid(2), parentId: uid(3), memberId: uid(1), original: caption, eligible: true }, 'ckb');
    assert.equal(input.kind, 'synthetic-post'); assert.equal(input.id, uid(2)); assert.equal(input.field, 'caption');
    assert.equal(input.original, caption); assert.equal(input.target, 'ckb');
    const ui = fs.readFileSync(app + 'components/translation/SharedSyntheticPostTranslation.tsx', 'utf8');
    for (const pattern of [/!consent\?\.granted/, /session\.subscribe/, /staleTime: 0, gcTime: 0, retry: false/,
      /props\.previewMode === "exact"/, /props\.isOwnerAccessible\(row\.ownerId\)/, /t\("AI test"\)/, /displayText=\{props\.original\}/]) assert.match(ui, pattern);
    assert.match(fs.readFileSync(app + 'components/translation/SharedMemberTranslation.tsx', 'utf8'), /<SharedSyntheticPostTranslation \{\.\.\.props\}/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
    assert.match(fs.readFileSync(app + 'app/settings-detail.tsx', 'utf8'), /COMMUNITY_LANGUAGE_TOOLS_AVAILABLE = false/);
  });
  const files = [file, app + 'lib/translation/syntheticPostTranslationSource.ts', app + 'components/translation/SharedSyntheticPostTranslation.tsx',
    app + 'components/translation/SharedMemberTranslation.tsx', app + 'lib/api/social.ts', 'supabase/candidates/b01-member-translation/sharedPostPreview.sql'];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_SHARED_AI_POST_BINDINGS_PASS', passedGroups: results.length, results,
    sourceFiles: files.map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename), activation: false, deployment: false, realMemberData: false,
    limits: ['Actual canonical and shared source readers with synthetic account/RPC ports. Hosted/native acceptance remains pending.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-shared-ai-posts-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, passedGroups: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
