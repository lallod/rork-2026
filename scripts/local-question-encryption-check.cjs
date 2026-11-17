const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const { evaluate, loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { draftEncryptionFixture } = require('./lib/draft-encryption-fixture.cjs');
const root = 'rork-2026-main/expo/lib/questions/';
const MAX = 2_000_000;
const keys = { questions: 'kurdlove_local_questions', answers: 'kurdlove_local_question_answers' };
const copy = value => JSON.parse(JSON.stringify(value));
const question = (id = 'question-a', extra = {}) => ({ id, authorId: 'owner-a', title: 'Private question ' + id,
  body: 'Private question body', category: 'Community', city: 'Oslo', country: 'Norway', language: 'ckb',
  answersCount: 0, createdAt: '2026-10-04T12:00:00.000Z', status: 'published', isAnonymous: true, ...extra });
const answer = (id = 'answer-a', extra = {}) => ({ id, questionId: 'question-a', authorId: 'owner-a', body: 'Private answer ' + id,
  likes: 0, createdAt: '2026-10-04T12:00:00.000Z', status: 'published', ...extra });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function fixture(platform, legacy = false, options = {}) {
  const memory = options.memory ?? new Map(), calls = [], state = { hook: async () => {} };
  const storage = options.storage ?? {
    async getItem(key) { calls.push(['get', key]); await state.hook('get', key); return memory.get(key) ?? null; },
    async setItem(key, value) { calls.push(['set', key]); await state.hook('set', key, value); memory.set(key, value); await state.hook('ack', key, value); },
    async removeItem(key) { memory.delete(key); }, async getAllKeys() { return [...memory.keys()]; },
  };
  const protection = options.protection ?? draftEncryptionFixture(storage, platform);
  const imports = {
    '@react-native-async-storage/async-storage': { default: storage },
    '@/lib/onboarding/draftEncryption': protection.api,
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/dev/localQaArtifacts': { isLocalQaArtifactText: (...values) => values.some(v => typeof v === 'string' && v.includes('[hidden-qa]')) },
  };
  function runtime() {
    const shared = legacy ? {} : { '@/lib/questions/localQuestionStorage': loadSource(root + 'localQuestionStorage.ts', { imports }) };
    return { ...loadSource(root + 'localQuestions.ts', { imports: { ...imports, ...shared } }),
      ...loadSource(root + 'localAnswers.ts', { imports: { ...imports, ...shared } }) };
  }
  return { memory, calls, state, protection, storage, runtime, api: runtime(),
    seed: (name, raw) => memory.set(keys[name], raw), raw: name => memory.get(keys[name]),
    decoded: name => protection.api.readDraftRecord(keys[name], memory.get(keys[name]), MAX),
    value: name => protection.readRecord(keys[name], MAX), writes: () => calls.filter(x => x[0] === 'set').length };
}
async function baseline() {
  const findings = [];
  for (const name of ['questions', 'answers']) {
    const f = fixture('web', true); f.seed(name, '{broken');
    await (name === 'questions' ? f.api.prependLocalQuestion(question()) : f.api.prependLocalQuestionAnswer(answer()));
    assert.notEqual(f.raw(name), '{broken'); findings.push({ name: name + ': malformed original overwritten', reproduced: true });
  }
  const f = fixture('web', true); f.seed('questions', JSON.stringify([question()])); f.seed('answers', JSON.stringify([answer()]));
  await Promise.all([f.api.removeLocalQuestion('question-a', 'wrong-owner'), f.api.removeLocalQuestionAnswersForQuestion('question-a')]);
  assert.equal(JSON.parse(f.raw('questions')).length, 1); assert.equal(JSON.parse(f.raw('answers')).length, 0);
  findings.push({ name: 'parallel deletion removes answers despite rejected ownership', reproduced: true });
  const folder = 'docs/verification/b05-local-questions-2026-10-04'; fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(folder + '/baseline.json', JSON.stringify({ date: new Date().toISOString(), findings,
    sources: ['localQuestions.ts', 'localAnswers.ts'].map(file => ({ file: root + file, sha256: crypto.createHash('sha256').update(fs.readFileSync(root + file)).digest('hex') })) }, null, 2) + '\n');
  console.log(JSON.stringify(findings, null, 2));
}
const definitions = [
  { name: 'questions', row: question, read: f => f.api.fetchLocalQuestions(), add: (f, row) => f.api.prependLocalQuestion(row),
    write: f => f.api.prependLocalQuestion(question('question-b')), remove: (f, id, owner) => f.api.removeLocalQuestion(id, owner) },
  { name: 'answers', row: answer, read: f => f.api.fetchLocalQuestionAnswers('question-a'), add: (f, row) => f.api.prependLocalQuestionAnswer(row),
    write: f => f.api.prependLocalQuestionAnswer(answer('answer-b')), remove: (f, id, owner) => f.api.removeLocalQuestionAnswer(id, owner) },
];
const results = [];
async function test(name, run) {
  let timer;
  try { await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Test timeout')), 15000); })]); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { clearTimeout(timer); }
}
async function main() {
  for (const platform of ['ios', 'android', 'web']) for (const d of definitions) {
    const check = (name, run) => test(`${platform}/${d.name}: ${name}`, run);
    await check('absent collection creates no record or encryption key', async () => {
      const f = fixture(platform); f.protection.state.available = false;
      assert.deepEqual(copy(await d.read(f)), []); assert.equal(f.memory.size + f.protection.state.calls.length, 0);
    });
    await check('new encrypted content survives restart; web remains unchanged', async () => {
      const f = fixture(platform); await d.write(f); const before = await f.value(d.name);
      if (platform === 'web') assert.equal(f.protection.state.calls.length, 0);
      else { assert.equal(JSON.parse(f.raw(d.name)).format, 'kurdlove.private-draft'); assert.ok(!f.raw(d.name).includes('Private')); }
      f.api = f.runtime(); assert.deepEqual(await f.value(d.name), before); await d.read(f);
    });
    await check('legacy original, anonymity and unknown Unicode metadata are preserved exactly', async () => {
      const f = fixture(platform), raw = JSON.stringify([d.row(undefined, { future: { text: '\u0626\u06ce\u0645\u06d5' } })], null, 2);
      f.seed(d.name, raw); await d.read(f); assert.equal(await f.decoded(d.name), raw);
      const stored = f.raw(d.name), writes = f.writes(); f.api = f.runtime(); await d.read(f);
      assert.equal(f.raw(d.name), stored); assert.equal(f.writes(), writes);
    });
    await check('same-ID retries retain original metadata, time and ciphertext', async () => {
      const f = fixture(platform), raw = JSON.stringify([d.row(undefined, { future: true })], null, 2); f.seed(d.name, raw);
      await d.add(f, d.row()); assert.equal(await f.decoded(d.name), raw);
      const stored = f.raw(d.name), writes = f.writes(); await d.add(f, d.row());
      assert.equal(f.raw(d.name), stored); assert.equal(f.writes(), writes);
    });
    for (const raw of ['', ' ', 'null', 'false', '{}', '{broken', '[null]', '[{}]']) await check('malformed original retained: ' + raw, async () => {
      const f = fixture(platform); f.seed(d.name, raw);
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.remove(f, d.row().id, 'owner-a'));
      assert.equal(f.raw(d.name), raw); assert.equal(f.writes() + f.protection.secrets.size, 0);
    });
    await check('partially malformed and duplicate-ID collections are not pruned', async () => {
      for (const rows of [[d.row(), {}], [d.row(), d.row(undefined, { future: true })]]) {
        const f = fixture(platform), raw = JSON.stringify(rows); f.seed(d.name, raw);
        await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(d.name), raw);
      }
    });
    for (const status of ['published', 'pending', 'hidden', 'reported', ...(d.name === 'answers' ? [undefined] : [])]) await check('retains legacy status: ' + status, async () => {
      const f = fixture(platform), row = d.row(undefined, { status, future: true }); f.seed(d.name, JSON.stringify([row]));
      await d.write(f); assert.deepEqual((await f.value(d.name))[1], copy(row));
    });
    await check('hidden QA and same-text IDs survive reads and mutation', async () => {
      const f = fixture(platform), original = d.row(), hidden = d.row('[hidden-qa]'), duplicate = { ...original, id: 'another-id', future: true };
      f.seed(d.name, JSON.stringify([original, hidden, duplicate])); assert.equal((await d.read(f)).length, 1);
      const visible = await d.write(f); assert.equal(visible.length, 2);
      assert.deepEqual((await f.value(d.name)).slice(1), [original, hidden, duplicate]);
    });
    await check('new inputs cannot change after they are queued', async () => {
      const f = fixture(platform), gate = deferred(), entered = deferred(); let once = true;
      f.state.hook = async phase => { if (phase === 'get' && once) { once = false; entered.resolve(); await gate.promise; } };
      const first = d.read(f); await entered.promise; const row = d.row(undefined, { future: { retained: true } });
      const second = d.add(f, row); row.authorId = 'changed'; row.future.retained = false;
      gate.resolve(); await Promise.all([first, second]); assert.equal((await f.value(d.name))[0].authorId, 'owner-a');
      assert.equal((await f.value(d.name))[0].future.retained, true);
    });
    await check('concurrent owners do not overwrite each other', async () => {
      const f = fixture(platform); await Promise.all([d.add(f, d.row('a')), d.add(f, d.row('b', { authorId: 'owner-b' }))]);
      assert.deepEqual((await f.value(d.name)).map(x => x.id).sort(), ['a', 'b']);
    });
    await check('ownership, target and content conflicts fail without replacement', async () => {
      const f = fixture(platform), raw = JSON.stringify([d.row()]); f.seed(d.name, raw);
      for (const changes of [{ authorId: 'other' }, { body: 'Changed' }, ...(d.name === 'questions' ? [{ isAnonymous: false }, { country: 'Changed' }] : [{ questionId: 'other-question' }])]) {
        await assert.rejects(d.add(f, d.row(undefined, changes)));
      }
      await assert.rejects(d.remove(f, d.row().id, 'other')); await assert.rejects(d.remove(f, d.row().id));
      assert.equal(f.raw(d.name), raw); assert.equal(f.writes(), 0);
    });
    for (const phase of ['get', 'set', 'ack']) await check('storage failure at ' + phase + ' is recoverable without duplicate identity', async () => {
      const f = fixture(platform), raw = JSON.stringify([d.row()]); f.seed(d.name, raw);
      f.state.hook = async current => { if (current === phase) throw Error('disk failed'); };
      await assert.rejects(d.write(f)); if (phase !== 'ack') assert.equal(f.raw(d.name), raw);
      f.state.hook = async () => {}; await d.write(f); assert.equal((await f.value(d.name)).length, 2);
      const writes = f.writes(); await d.write(f); assert.equal(f.writes(), writes);
    });
    for (const over of [false, true]) await check('Unicode payload ' + (over ? 'over' : 'at') + ' size limit', async () => {
      const f = fixture(platform), rows = [d.row(undefined, { future: '' })];
      rows[0].future = '\u0626'.repeat(MAX - JSON.stringify(rows).length + Number(over)); const raw = JSON.stringify(rows); f.seed(d.name, raw);
      if (over) { await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(d.name), raw); assert.equal(f.writes(), 0); }
      else { await d.read(f); assert.equal(await f.decoded(d.name), raw); }
    });
    if (platform === 'web') continue;
    for (const phase of ['available', 'key-read', 'generate', 'key-write', 'import', 'encrypt', 'decrypt']) await check('encryption failure at ' + phase + ' retains original', async () => {
      const f = fixture(platform), raw = JSON.stringify([d.row()]); f.seed(d.name, raw);
      f.protection.state.hook = async current => { if (current === phase) throw Error('private provider error'); };
      await assert.rejects(d.read(f), error => !error.message.includes('private provider error')); assert.equal(f.raw(d.name), raw); assert.equal(f.writes(), 0);
      f.protection.state.hook = async () => {}; await d.read(f); assert.equal(await f.decoded(d.name), raw);
    });
    for (const fault of ['missing-key', 'bad-key', 'wrong-key', 'unavailable', 'tampered', 'truncated', 'future-envelope']) await check(fault + ' does not reset data', async () => {
      const f = fixture(platform); f.seed(d.name, JSON.stringify([d.row()])); await d.read(f);
      const key = 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(keys[d.name]).digest('hex');
      if (fault === 'missing-key') f.protection.secrets.clear();
      if (fault === 'bad-key') f.protection.secrets.set(key, 'bad');
      if (fault === 'wrong-key') f.protection.secrets.set(key, 'ab'.repeat(32));
      if (fault === 'unavailable') f.protection.state.available = false;
      if (fault === 'tampered') { const v = JSON.parse(f.raw(d.name)), bytes = Buffer.from(v.combined, 'base64'); bytes[18] ^= 1; v.combined = bytes.toString('base64'); f.seed(d.name, JSON.stringify(v)); }
      if (fault === 'truncated') f.seed(d.name, f.raw(d.name).slice(0, -8));
      if (fault === 'future-envelope') f.seed(d.name, JSON.stringify({ ...JSON.parse(f.raw(d.name)), version: 99 }));
      const raw = f.raw(d.name), writes = f.writes(); await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); await assert.rejects(d.remove(f, d.row().id, 'owner-a'));
      assert.equal(f.raw(d.name), raw); assert.equal(f.writes(), writes);
    });
    for (const phase of ['encrypt', 'decrypt']) await check('changed authority during ' + phase + ' is retained', async () => {
      const f = fixture(platform); f.seed(d.name, JSON.stringify([d.row()])); await d.read(f); const replacement = JSON.stringify([d.row()], null, 2);
      f.protection.state.hook = async current => { if (current === phase) f.seed(d.name, replacement); };
      await assert.rejects(phase === 'encrypt' ? d.write(f) : d.read(f)); assert.equal(f.raw(d.name), replacement);
    });
    await check('authenticated invalid schema and copied ciphertext fail closed', async () => {
      const f = fixture(platform), keyFor = address => 'kurdlove.private-draft.v1.' + crypto.createHash('sha256').update(address).digest('hex');
      await f.protection.api.writeDraftRecord(keys[d.name], null, '{}', MAX, () => {}); const raw = f.raw(d.name);
      await assert.rejects(d.read(f)); await assert.rejects(d.write(f)); assert.equal(f.raw(d.name), raw);
      f.memory.clear(); const other = keys[d.name] + '.other'; await f.protection.api.writeDraftRecord(other, null, JSON.stringify([d.row()]), MAX, () => {});
      f.seed(d.name, f.memory.get(other)); f.protection.secrets.set(keyFor(keys[d.name]), f.protection.secrets.get(keyFor(other)));
      await assert.rejects(d.read(f));
    });
  }
  for (const platform of ['ios', 'android', 'web']) {
    for (const failure of [false, true]) await test(platform + ': screen waits for ' + (failure ? 'failed' : 'successful') + ' persisted deletion', async () => {
      const f = fixture(platform), id = 'local-question-a', gate = deferred(), entered = deferred();
      f.seed('questions', JSON.stringify([question(id)])); f.seed('answers', JSON.stringify([answer(undefined, { questionId: id })]));
      let once = true, pending, navigations = 0; const notices = [], cacheWrites = [];
      f.state.hook = async phase => { if (phase === 'set' && once) { once = false; entered.resolve(); await gate.promise; if (failure) throw Error('disk failed'); } };
      const { node, source } = variableInitializer('rork-2026-main/expo/app/question-detail.tsx', 'handleRemoveQuestion');
      const handler = evaluate('module.exports = ' + node.getText(source), 'question-delete-ui.ts', { globals: {
        question: question(id), questionId: id, canRemoveQuestion: true, liveCurrentUserId: 'owner-a', questionUsesLiveApi: false,
        isLocalQuestionId: value => value.startsWith('local-question-'), confirmAppAction: (_a, _b, _c, action) => action(),
        navigateToQuestions: () => navigations++, showAppAlert: title => notices.push(title), setTimeout: callback => callback(),
        removeLocalQuestion: (...args) => { pending = f.api.removeLocalQuestion(...args); return pending; },
        queryClient: { setQueryData: (...args) => cacheWrites.push(args) },
        queryKeys: { questions: { localDrafts: ['questions'], localDetail: x => ['local', x], detail: x => ['detail', x], localAnswers: x => ['answers', x], localAnswerCounts: ['counts'] } },
      } });
      handler(); await entered.promise; assert.equal(navigations + cacheWrites.length + notices.length, 0);
      gate.resolve(); await pending.catch(() => {}); await new Promise(resolve => setImmediate(resolve));
      assert.equal(navigations, failure ? 0 : 1); assert.equal(notices[0], failure ? 'Could not delete question' : 'Question deleted');
      assert.equal(cacheWrites.length, failure ? 0 : 5);
    });
    await test(platform + ': deletion verifies owner before touching either collection', async () => {
      const f = fixture(platform), q = JSON.stringify([question()]), a = JSON.stringify([answer()]); f.seed('questions', q); f.seed('answers', a);
      await assert.rejects(f.api.removeLocalQuestion('question-a', 'wrong-owner'));
      assert.equal(f.raw('questions'), q); assert.equal(f.raw('answers'), a); assert.equal(f.writes(), 0);
    });
    await test(platform + ': unreadable answers prevent deleting their parent', async () => {
      const f = fixture(platform), q = JSON.stringify([question()]); f.seed('questions', q); f.seed('answers', '{broken');
      await assert.rejects(f.api.removeLocalQuestion('question-a', 'owner-a')); assert.equal(f.raw('questions'), q); assert.equal(f.raw('answers'), '{broken');
    });
    for (const stage of ['intent', 'answers', 'final']) for (const phase of ['set', 'ack']) await test(platform + ': deletion resumes after ' + stage + '/' + phase + ' failure', async () => {
      const f = fixture(platform), otherQuestion = question('question-other', { authorId: 'other' }), otherAnswer = answer('answer-other', { questionId: 'question-other', authorId: 'other', future: true });
      f.seed('questions', JSON.stringify([question(), otherQuestion])); f.seed('answers', JSON.stringify([answer(), otherAnswer]));
      let questionWrites = 0;
      f.state.hook = async (current, key) => {
        if (current === 'set' && key === keys.questions) questionWrites++;
        const actualStage = key === keys.answers ? 'answers' : questionWrites === 1 ? 'intent' : 'final';
        if (current === phase && actualStage === stage) throw Error('disk interruption');
      };
      await assert.rejects(f.api.removeLocalQuestion('question-a', 'owner-a'));
      f.state.hook = async () => {}; f.api = f.runtime();
      if (stage === 'intent' && phase === 'set') { assert.equal((await f.value('questions'))[0].localDeletionPending, undefined); assert.equal((await f.value('answers')).length, 2); }
      else { await f.api.fetchLocalQuestions(); assert.deepEqual(await f.value('questions'), [otherQuestion]); assert.deepEqual(await f.value('answers'), [otherAnswer]); }
      await f.api.removeLocalQuestion('question-a', 'owner-a'); assert.deepEqual(await f.value('questions'), [otherQuestion]); assert.deepEqual(await f.value('answers'), [otherAnswer]);
    });
    await test(platform + ': posting and deleting a local parent share one queue', async () => {
      const f = fixture(platform), id = 'local-question-a'; await f.api.prependLocalQuestion(question(id));
      await Promise.all([f.api.prependLocalQuestionAnswer(answer('first', { questionId: id })), f.api.removeLocalQuestion(id, 'owner-a')]);
      assert.deepEqual(await f.value('questions'), []); assert.deepEqual(await f.value('answers'), []);
      await assert.rejects(f.api.prependLocalQuestionAnswer(answer('late', { questionId: id })), /NOT_AVAILABLE/);
      assert.deepEqual(await f.value('answers'), []);
    });
    await test(platform + ': pending local deletion rejects new replies and resurrection', async () => {
      const f = fixture(platform), id = 'local-question-a'; f.seed('questions', JSON.stringify([question(id, { localDeletionPending: true })]));
      await assert.rejects(f.api.prependLocalQuestionAnswer(answer(undefined, { questionId: id })));
      await assert.rejects(f.api.prependLocalQuestion(question(id))); assert.equal(f.raw('answers'), undefined);
    });
    await test(platform + ': several persisted deletion intents finish without losing other questions', async () => {
      const f = fixture(platform); f.seed('questions', JSON.stringify([question('a', { localDeletionPending: true }), question('b', { localDeletionPending: true }), question('keep')]));
      f.seed('answers', JSON.stringify([answer('a', { questionId: 'a' }), answer('b', { questionId: 'b' }), answer('keep', { questionId: 'keep' })]));
      assert.equal((await f.api.fetchLocalQuestions()).length, 1); assert.deepEqual((await f.value('answers')).map(row => row.id), ['keep']);
    });
    await test(platform + ': counts ignore pending/hidden/legacy status and support prototype-like IDs', async () => {
      const f = fixture(platform), rows = ['__proto__', 'constructor', 'toString'].map((id, i) => answer('a' + i, { questionId: id }));
      rows.push(answer('pending', { status: 'pending' }), answer('hidden', { status: 'hidden' }), answer('legacy', { status: undefined }));
      f.seed('answers', JSON.stringify(rows)); const counts = await f.api.fetchLocalQuestionAnswerCounts();
      for (const id of ['__proto__', 'constructor', 'toString']) assert.equal(counts[id], 1);
      assert.equal(counts['question-a'], undefined);
    });
    await test(platform + ': anonymous/named variants and delimiter identities do not collapse', async () => {
      const f = fixture(platform); const q = question(); f.seed('questions', JSON.stringify([q, { ...q, id: 'named', isAnonymous: false }]));
      assert.equal((await f.api.fetchLocalQuestions()).length, 2);
      f.seed('answers', JSON.stringify([answer('a', { questionId: 'a|b', authorId: 'c', body: 'x' }), answer('b', { questionId: 'a', authorId: 'b|c', body: 'x' })]));
      assert.equal((await f.api.fetchLocalQuestionAnswers('a')).length, 1); assert.equal((await f.api.fetchLocalQuestionAnswers('a|b')).length, 1);
    });
    if (platform === 'web') continue;
    await test(platform + ': parent replacement while deleting answers stops child commit', async () => {
      const f = fixture(platform); await f.api.prependLocalQuestion(question()); await f.api.prependLocalQuestionAnswer(answer());
      const originalAnswers = f.raw('answers'); let encryptions = 0;
      f.protection.state.hook = async phase => {
        if (phase === 'encrypt' && ++encryptions === 2) f.seed('questions', JSON.stringify([question(undefined, { authorId: 'other' })]));
      };
      await assert.rejects(f.api.removeLocalQuestion('question-a', 'owner-a')); assert.equal(f.raw('answers'), originalAnswers);
    });
    await test(platform + ': changed parent during reply encryption is not ignored', async () => {
      const f = fixture(platform), id = 'local-question-a'; await f.api.prependLocalQuestion(question(id));
      f.protection.state.hook = async phase => { if (phase === 'encrypt') f.seed('questions', JSON.stringify([question(id, { localDeletionPending: true })])); };
      await assert.rejects(f.api.prependLocalQuestionAnswer(answer(undefined, { questionId: id }))); assert.equal(f.raw('answers'), undefined);
    });
    await test(platform + ': retained question metadata keeps shared native image until final deletion', async () => {
      const { fixture: coverFixture } = require('./draft-cover-encryption-check.cjs'); const c = await coverFixture(platform), f = fixture(platform, false, c);
      await f.api.prependLocalQuestion(question(undefined, { author: { id: 'owner-a', avatar: c.uri } }));
      await f.api.prependLocalQuestionAnswer(answer(undefined, { futureImage: c.uri })); await c.lease.release(); assert.equal((await c.collect()).removed, 0);
      await f.api.removeLocalQuestionAnswer('answer-a', 'owner-a'); assert.equal((await c.collect()).removed, 0);
      f.api = f.runtime(); await f.api.removeLocalQuestion('question-a', 'owner-a'); assert.equal((await c.collect()).removed, 1);
    });
  }
  const sources = ['localQuestions.ts', 'localAnswers.ts', 'localQuestionStorage.ts'].map(file => root + file).concat([
    'rork-2026-main/expo/app/question-detail.tsx', 'rork-2026-main/expo/lib/onboarding/draftEncryption.ts',
    'scripts/lib/draft-encryption-fixture.cjs', 'scripts/local-question-encryption-check.cjs']);
  const output = { date: new Date().toISOString(), total: results.length, passed: results.filter(x => x.status === 'PASS').length,
    limitations: 'Real store/encryption/cover code with simulated OS services. Same-runtime ordering and recoverable intent, not a cross-process database transaction or physical T19 acceptance.',
    sources: sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })), results };
  if (process.argv.includes('--save-evidence')) {
    const folder = 'docs/verification/b05-local-questions-2026-10-04'; fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(folder + '/results.json', JSON.stringify(output, null, 2) + '\n');
  }
  console.log(JSON.stringify({ total: output.total, passed: output.passed, failures: results.filter(x => x.status !== 'PASS') }, null, 2));
  if (output.total !== output.passed) process.exitCode = 1;
}
if (require.main === module) (process.argv.includes('--baseline') ? baseline() : main()).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, question, answer, keys, copy, deferred };
