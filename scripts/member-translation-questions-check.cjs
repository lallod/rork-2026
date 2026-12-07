const assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const app = 'rork-2026-main/expo/', base = 'supabase/candidates/b01-member-translation/';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, date = '2026-10-18T12:00:00Z';
const plain = v => JSON.parse(JSON.stringify(v)), results = [];
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const generated = (answer = false) => ({ id: 'ai:' + uid(answer ? 3 : 2), activityType: answer ? 'answer' : 'question',
  parentId: answer ? 'ai:' + uid(2) : null, actor: { id: uid(answer ? 5 : 4), isSynthetic: true }, isSynthetic: true,
  occurredAt: date, syntheticDisclosure: 'AI test', title: '  Original title  ', body: '  Original body  ' });
const question = () => ({ id: uid(2), title: '  Original title  ', body: '  Original body  ', author_id: uid(4), is_anonymous: false, created_at: date });
const answer = () => ({ id: uid(3), body: '  Original answer  ', author_id: uid(5), question_id: uid(2), created_at: date,
  parent_author_id: uid(4), parent_is_anonymous: false, parent_created_at: date });
const member = () => ({ id: uid(6), body: '  Real member answer  ', author_id: uid(5), question_activity_id: uid(2), created_at: date,
  parent_actor_id: uid(4), parent_occurred_at: date, parent_disclosure: 'AI test' });
function setup(options = {}) {
  const calls = [], abort = new AbortController(); let current = true, account = true;
  const imports = { '@/lib/api/publicationAccount': { async withPublicationAccount(memberId, run) {
    calls.push({ memberId }); return run({ assertCurrent() { if (!account) throw Error('Account changed'); }, client: {
      rpc(name, args) { calls.push({ name, args }); return { async abortSignal(signal) {
        assert.equal(signal, abort.signal);
        options.onRead?.({ name, args, abort, setCurrent: v => current = v, setAccount: v => account = v });
        let data;
        if (name === 'beta_synthetic_public_activities') data = [{ activity: { ...generated(args.activity_type_value === 'answer'),
          ...(args.activity_type_value === 'answer' ? options.generatedAnswer : options.generatedQuestion) } }];
        else if (name === 'beta_synthetic_activity_engagement') data = options.engagement ?? args.activity_ids.map(id => ({ activity_id: id, hidden: false }));
        else if (name === 'member_translation_question') data = [{ ...question(), ...options.question }];
        else if (name === 'member_translation_answer') data = [{ ...answer(), ...options.answer }];
        else if (name === 'member_translation_ai_question_answer') data = [{ ...member(), ...options.member }];
        else throw Error(name);
        return { data: Object.hasOwn(options, 'rows') ? options.rows : data, error: options.error ?? null };
      } }; },
    } });
  } } };
  return { ...loadSource(app + 'lib/translation/questionTranslationSource.ts', { imports }), calls, abort, current: () => current };
}
const run = (h, kind = 'question', field = kind.includes('answer') ? 'body' : 'title', id, parent, memberId = uid(1)) => {
  const synthetic = kind.startsWith('synthetic-');
  return h.readQuestionTextSource(kind, id ?? (synthetic ? 'ai:' : '') + uid(kind === 'ai-question-member-answer' ? 6 : kind.includes('answer') ? 3 : 2),
    field, parent ?? (synthetic || kind === 'ai-question-member-answer' ? 'ai:' : '') + uid(2), memberId, h.abort.signal, h.current);
};
async function test(name, fn) { await fn(); results.push({ name, status: 'PASS' }); }
async function main() {
  await test('Ordinary title, body and answer use narrow exact-ID RPCs, preserving full raw whitespace', async () => {
    for (const [kind, field, value, rpc] of [['question', 'title', question().title, 'member_translation_question'],
      ['question', 'body', question().body, 'member_translation_question'], ['answer', 'body', answer().body, 'member_translation_answer']]) {
      const h = setup(), row = await run(h, kind, field); assert.equal(row.original, value); assert.equal(row.memberId, uid(1));
      assert.equal(row.questionId, uid(2)); assert.equal(row.questionOwnerId, uid(4)); assert.equal(h.calls[1].name, rpc);
      assert.equal(Object.keys(h.calls[1].args).length, 1); assert.equal(h.calls.length, 2);
    }
  });
  await test('Anonymous sources contain no stable parent author, including answers on anonymous questions', async () => {
    assert.equal((await run(setup({ question: { author_id: null, is_anonymous: true } }))).ownerId, null);
    assert.equal((await run(setup({ answer: { parent_author_id: null, parent_is_anonymous: true } }), 'answer')).questionOwnerId, null);
    assert.equal(await run(setup({ question: { is_anonymous: true } })), null);
    assert.equal(await run(setup({ answer: { parent_is_anonymous: true } }), 'answer'), null);
    assert.equal(await run(setup({ question: { author_id: null } })), null);
  });
  await test('Question and answer source schema, type, parent, date, text and duplicate rows fail closed', async () => {
    for (const patch of [{ id: uid(9) }, { title: null }, { title: 'x'.repeat(2001) }, { title: 'bad\u0000text' },
      { is_anonymous: null }, { author_id: 'ai:' + uid(4) }, { created_at: 'bad' }, { private_email: 'private@example.invalid' }]) assert.equal(await run(setup({ question: patch })), null);
    for (const patch of [{ question_id: uid(9) }, { author_id: null }, { parent_author_id: null }, { parent_created_at: 'bad' }, { body: '' }]) assert.equal(await run(setup({ answer: patch }), 'answer'), null);
    for (const rows of [null, [], [{}], [question(), question()]]) assert.equal(await run(setup({ rows })), null);
    assert.equal(await run(setup({ error: { message: 'Denied' } })), null);
  });
  await test('Generated question and answer bind distinct actors, exact parent and unhidden engagement rows', async () => {
    for (const kind of ['synthetic-question', 'synthetic-answer']) {
      const h = setup(), row = await run(h, kind); assert.equal(row.questionId, 'ai:' + uid(2)); assert.equal(row.questionOwnerId, uid(4));
      assert.equal(row.ownerId, uid(kind === 'synthetic-answer' ? 5 : 4));
      assert.equal(h.questionTextPreview(row, 'display'), 'AI test \u00b7 ' + row.original);
      assert.deepEqual(plain(h.calls.at(-1).args.activity_ids), kind === 'synthetic-answer' ? [uid(3), uid(2)] : [uid(2)]);
    }
    const h = setup(), row = await run(h, 'synthetic-question', 'body'); assert.equal(h.questionTextPreview(row, 'display'), row.original);
  });
  await test('Generated parent/type/actor/disclosure/date mismatches and hidden or missing engagement are denied', async () => {
    for (const generatedQuestion of [{ id: uid(2) }, { activityType: 'post' }, { parentId: 'ai:' + uid(9) }, { isSynthetic: false },
      { actor: { id: uid(4), isSynthetic: false } }, { occurredAt: 'bad' }, { syntheticDisclosure: '' }]) assert.equal(await run(setup({ generatedQuestion }), 'synthetic-question'), null);
    for (const generatedAnswer of [{ parentId: uid(2) }, { parentId: null }, { parentId: 'ai:' + uid(9) }, { activityType: 'post_comment' }]) assert.equal(await run(setup({ generatedAnswer }), 'synthetic-answer'), null);
    for (const engagement of [[], [{ activity_id: uid(2), hidden: false }], [{ activity_id: uid(2), hidden: false }, { activity_id: uid(3), hidden: true }]]) assert.equal(await run(setup({ engagement }), 'synthetic-answer'), null);
  });
  await test('Real answers on AI questions use a separate exact-ID source without generated labeling', async () => {
    const h = setup(), row = await run(h, 'ai-question-member-answer'); assert.equal(row.original, member().body);
    assert.equal(h.questionTextPreview(row, 'display'), member().body); assert.equal(row.ownerId, uid(5));
    assert.deepEqual(plain(h.calls), [{ memberId: uid(1) }, { name: 'member_translation_ai_question_answer', args: { answer_id_value: uid(6) } }]);
    for (const patch of [{ question_activity_id: uid(9) }, { author_id: null }, { parent_actor_id: null }, { parent_disclosure: '' },
      { parent_occurred_at: 'bad' }, { body: 'x'.repeat(2001) }, { private_author: 'hidden' }]) assert.equal(await run(setup({ member: patch }), 'ai-question-member-answer'), null);
  });
  await test('Saved previews bind full canonical text to exact ordinary 80-unit or AI 180-codepoint projections', async () => {
    const original = '\ud83d\udc9a'.repeat(190), h = setup({ generatedQuestion: { title: original }, question: { body: original } });
    const ai = await run(h, 'synthetic-question'); assert.equal(h.questionTextPreview(ai, 'saved-title'), '\ud83d\udc9a'.repeat(180)); assert.equal(ai.original, original);
    const body = await run(h, 'question', 'body'); assert.equal(h.questionTextPreview(body, 'saved-body'), original.slice(0, 80));
    assert.equal(h.questionTextPreview(ai, 'saved-body'), null); assert.equal(h.questionTextPreview(body, 'saved-title'), null);
    assert.equal(h.questionTextPreview(body, 'unknown'), null);
  });
  await test('Source matching rejects member, parent, author, anonymous state, field, kind and preview drift', async () => {
    const h = setup(), row = await run(h), args = ['question', uid(2), 'title', uid(2), uid(1), row.original, 'display', uid(4), uid(4), false];
    assert.equal(h.matchesQuestionText(row, ...args), true);
    for (const [i, value] of [[0, 'answer'], [1, uid(9)], [2, 'body'], [3, uid(9)], [4, uid(9)], [5, row.original.trim()], [6, 'saved-body'], [7, uid(9)], [8, uid(9)], [9, true]]) {
      const changed = [...args]; changed[i] = value; assert.equal(h.matchesQuestionText(row, ...changed), false);
    }
  });
  await test('Invalid IDs/kinds/fields/parent domains cannot start source reads', async () => {
    for (const args of [['question', 'author_id'], ['question', 'title', uid(2), uid(9)], ['answer', 'title'], ['answer', 'body', uid(2)],
      ['synthetic-question', 'title', uid(2)], ['question', 'title', 'ai:' + uid(2)], ['synthetic-answer', 'body', 'ai:' + uid(3), uid(2)],
      ['ai-question-member-answer', 'body', 'ai:' + uid(6)], ['unknown', 'body'], ['question', 'title', uid(2), uid(2), 'local']]) {
      const h = setup(); assert.equal(await run(h, ...args), null); assert.equal(h.calls.length, 0);
    }
  });
  await test('Every source stage rechecks account, view and cancellation, with no late reads after abandonment', async () => {
    for (const [kind, stages] of [['question', 1], ['answer', 1], ['synthetic-question', 2], ['synthetic-answer', 3], ['ai-question-member-answer', 1]]) {
      for (let stage = 1; stage <= stages; stage++) for (const change of [x => x.abort.abort(), x => x.setCurrent(false), x => x.setAccount(false)]) {
        let reads = 0; const h = setup({ onRead: x => { if (++reads === stage) change(x); } });
        await assert.rejects(run(h, kind), /TRANSLATION_UNAVAILABLE|Account changed/); assert.equal(reads, stage);
      }
    }
  });
  await test('All seven Q&A selectors agree across app, runtime and server; metadata/drafts cannot enter transport', () => {
    const appFields = loadSource(app + 'lib/translation/memberTranslationField.ts'), server = loadSource(base + 'contentFields.ts');
    for (const [kind, fields] of [['question', ['title', 'body']], ['answer', ['body']], ['synthetic-question', ['title', 'body']], ['synthetic-answer', ['body']], ['ai-question-member-answer', ['body']]]) {
      for (const field of fields) assert.ok(appFields.memberFieldInput({ kind, id: uid(2), parentId: uid(3), memberId: uid(1), field, original: 'Text', eligible: true }, 'ckb') && server.translationField(kind, field));
      for (const field of ['author_id', 'category', 'city', 'language', 'likes', 'status']) assert.equal(server.translationField(kind, field), null);
      assert.equal(appFields.memberFieldInput({ kind, id: uid(2), memberId: uid(1), field: fields[0], original: 'Text', eligible: true }, 'ckb'), null);
    }
  });
  await test('Actual route wiring covers list/detail/answers/search/saved, preserves raw search and refuses optimistic answers', () => {
    const detail = fs.readFileSync(app + 'app/question-detail.tsx', 'utf8'), list = fs.readFileSync(app + 'app/questions.tsx', 'utf8');
    assert.match(detail, /liveAnswers.includes\(answer\)/); assert.match(detail, /!createAnswerMutation.isPending/);
    assert.match(detail, /field="title" translation=\{questionTranslation\}/); assert.match(detail, /field="body" translation=\{questionTranslation\}/);
    assert.match(list, /liveQuestions.includes\(item\)/); assert.match(list, /normalizeSearchText\(question.title\)/);
    assert.match(fs.readFileSync(app + 'app/search.tsx', 'utf8'), /source.kind === "question"/);
    assert.match(fs.readFileSync(app + 'app/(tabs)/profile/index.tsx', 'utf8'), /previewMode="saved-body"/);
    assert.match(fs.readFileSync(app + 'components/translation/QuestionTextTranslation.tsx', 'utf8'), /!consent\?\.granted/);
    assert.match(fs.readFileSync(app + 'contexts/MemberTranslationContext.tsx', 'utf8'), /MEMBER_TRANSLATION_RUNTIME_ENABLED = false/);
  });
  const files = ['lib/translation/questionTranslationSource.ts', 'lib/translation/useQuestionTranslationAccess.ts', 'components/translation/QuestionTextTranslation.tsx',
    'app/questions.tsx', 'app/question-detail.tsx', 'app/search.tsx', 'app/(tabs)/profile/index.tsx', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'].map(p => app + p);
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_QUESTIONS_BINDINGS_PASS', passedGroups: results.length, results,
    sources: [...files, base + 'questionSources.sql', base + 'contentFields.ts', base + 'supabaseAccess.ts'].map(path => ({ path, sha256: hash(path) })), testSha256: hash(__filename),
    activation: false, deployment: false, realMemberData: false, limits: ['Actual source readers with synthetic ports; route wiring assertions are not hosted, full-route or native acceptance.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-questions-bindings-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, passedGroups: results.length }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
