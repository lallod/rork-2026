const assert = require('node:assert/strict');
const { fixture, id, profile, OWNER, OTHER, POST } = require('./lib/community-client-fixture.cjs');
const { variableInitializer, evaluate, loadSource } = require('./lib/isolated-source-test.cjs');

const QUESTION = id(20), ANSWER = id(21), STORY = id(22), MEDIA = id(23);
const question = (overrides = {}) => ({ id: QUESTION, author_id: OTHER, title: 'Fixture question', body: 'Fixture question body', category: 'Community', city: '', country: '', language: 'English', is_anonymous: false, status: 'approved', created_at: '2026-08-01', deleted_at: null, ...overrides });
const answer = (overrides = {}) => ({ id: ANSWER, question_id: QUESTION, author_id: OWNER, body: 'Fixture answer', status: 'approved', is_best_answer: false, created_at: '2026-08-01', deleted_at: null, ...overrides });
const story = (overrides = {}) => ({ id: STORY, author_id: OTHER, media_asset_id: MEDIA, caption: 'Fixture story', status: 'approved', expires_at: '2100-01-01T00:00:00Z', created_at: '2026-08-01', deleted_at: null, ...overrides });
const media = () => ({ id: MEDIA, external_url: 'https://fixture.invalid/image.jpg', deleted_at: null });
const affected = (f) => f.state.writes.reduce((n, write) => n + write.affected, 0);
const payload = () => ({ userId: OWNER, title: 'Fixture question', body: 'Fixture text', category: 'Community', city: '', isAnonymous: false });

async function questions(test) {
  await test('Signed-out question creation cannot write', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('questions').createLiveQuestion(payload()), /signed in/);
    assert.equal(affected(f), 0);
  });
  await test('Question creation verifies requested author and preserves pending status', async () => {
    const f = fixture(); const saved = await f.api('questions').createLiveQuestion(payload());
    assert.equal(saved.authorId, OWNER); assert.equal(saved.status, 'pending');
    assert.equal(f.state.rows.questions[0].author_id, OWNER);
  });
  await test('Question creation rejects a changed account instead of substituting the new author', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('questions').createLiveQuestion({ ...payload(), userId: OTHER }), /signed in/);
    assert.equal(affected(f), 0);
  });
  await test('Question and answer retries reuse one client action row', async () => {
    const f = fixture(); const api = f.api('questions');
    const questionActionId = id(81), answerActionId = id(82);
    const firstQuestion = await api.createLiveQuestion({ ...payload(), clientActionId: questionActionId });
    const retriedQuestion = await api.createLiveQuestion({ ...payload(), clientActionId: questionActionId });
    const firstAnswer = await api.createLiveQuestionAnswer(QUESTION, 'Retry answer', OWNER, answerActionId);
    const retriedAnswer = await api.createLiveQuestionAnswer(QUESTION, 'Retry answer', OWNER, answerActionId);
    assert.equal(firstQuestion.id, retriedQuestion.id);
    assert.equal(firstAnswer.id, retriedAnswer.id);
    assert.equal(f.state.rows.questions.length, 1);
    assert.equal(f.state.rows.answers.length, 1);
  });
  await test('Intentional same-text questions and answers remain distinct', async () => {
    const f = fixture(); const api = f.api('questions');
    await api.createLiveQuestion({ ...payload(), clientActionId: id(83) });
    await api.createLiveQuestion({ ...payload(), clientActionId: id(84) });
    await api.createLiveQuestionAnswer(QUESTION, 'Same answer', OWNER, id(85));
    await api.createLiveQuestionAnswer(QUESTION, 'Same answer', OWNER, id(86));
    assert.equal(f.state.rows.questions.length, 2);
    assert.equal(f.state.rows.answers.length, 2);
  });
  await test('Own pending question remains readable by its ID', async () => {
    const f = fixture({ questions: [question({ author_id: OWNER, status: 'pending' })] });
    assert.equal((await f.api('questions').fetchLiveQuestion(QUESTION, OTHER)).status, 'pending');
  });
  await test('Foreign pending question is rejected despite supplied viewer ID', async () => {
    const f = fixture({ questions: [question({ status: 'pending' })] });
    await assert.rejects(() => f.api('questions').fetchLiveQuestion(QUESTION, OTHER), /not available/);
  });
  await test('Own question deletion changes only the owned row', async () => {
    const f = fixture({ questions: [question({ author_id: OWNER }), question({ id: id(24) })] });
    await f.api('questions').deleteLiveQuestion(QUESTION);
    assert.ok(f.state.rows.questions[0].deleted_at); assert.equal(f.state.rows.questions[1].deleted_at, null);
  });
  await test('Foreign question deletion fails without mutation', async () => {
    const f = fixture({ questions: [question()] });
    await assert.rejects(() => f.api('questions').deleteLiveQuestion(QUESTION), /cannot be deleted/);
    assert.equal(affected(f), 0);
  });
  await test('Published answer count excludes pending and deleted rows', async () => {
    const f = fixture({ questions: [question()], answers: [answer(), answer({ id: id(25), status: 'pending' }), answer({ id: id(26), deleted_at: '2026-08-02' })] });
    assert.equal((await f.api('questions').fetchLiveQuestion(QUESTION)).answersCount, 1);
  });
  await test('Anonymous foreign question must not disclose stable author identity', async () => {
    const f = fixture({ questions: [question({ is_anonymous: true })] });
    const result = await f.api('questions').fetchLiveQuestion(QUESTION);
    assert.equal(result.isAnonymous, true); assert.equal(result.author, undefined);
    const authorRead = f.state.calls.some((call) => call.table === 'profiles' && call.filters.some((filter) => filter.key === 'user_id' && filter.op === 'in' && filter.value.includes(OTHER)));
    assert.deepEqual({ authorId: result.authorId, authorRead }, { authorId: '', authorRead: false }, 'Anonymous label still returns the other member author ID and queries that profile');
  });
  await test('Question primary read error propagates', async () => {
    const f = fixture(); f.state.fail = (q) => q.rpc === 'get_visible_questions' ? new Error('Fixture question read failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestions(), /question read failed/);
  });
  await test('Answer-count read failure must not silently produce zero', async () => {
    const f = fixture({ questions: [question()] }); f.state.fail = (q) => q.table === 'answers' ? new Error('Fixture count failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestion(QUESTION), /count failed/);
  });
  await test('Question-author read failure must not become an empty success list', async () => {
    const f = fixture({ questions: [question()] }); f.state.fail = (q) => q.table === 'profiles' ? new Error('Fixture author read failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestions(), /author read failed/);
  });
  await test('Own pending answer remains visible after reload', async () => {
    const f = fixture(); const api = f.api('questions');
    const saved = await api.createLiveQuestionAnswer(QUESTION, 'Fixture new answer', OTHER);
    assert.ok((await api.fetchLiveQuestionAnswers(QUESTION)).some((row) => row.id === saved.id && row.status === 'pending'), 'Client removes its own pending answer on reload');
  });
  await test('Other pending answers and deleted answers stay out of public list', async () => {
    const f = fixture({ answers: [answer({ author_id: OTHER, status: 'pending' }), answer({ id: id(25), deleted_at: '2026-08-02' })] });
    assert.equal((await f.api('questions').fetchLiveQuestionAnswers(QUESTION)).length, 0);
  });
  await test('Answer creation uses current author and pending status', async () => {
    const f = fixture(); const result = await f.api('questions').createLiveQuestionAnswer(QUESTION, 'Fixture answer', OTHER);
    assert.equal(result.authorId, OWNER); assert.equal(result.status, 'pending');
  });
  await test('Signed-out answer creation cannot write', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('questions').createLiveQuestionAnswer(QUESTION, 'Fixture answer', OWNER), /signed in/);
    assert.equal(affected(f), 0);
  });
  await test('Own answer deletion succeeds', async () => {
    const f = fixture({ answers: [answer()] });
    await f.api('questions').deleteLiveQuestionAnswer(QUESTION, ANSWER);
    assert.ok(f.state.rows.answers[0].deleted_at);
  });
  await test('Foreign answer and wrong-question deletion both fail', async () => {
    const f = fixture({ answers: [answer({ author_id: OTHER }), answer({ id: id(25) })] });
    await assert.rejects(() => f.api('questions').deleteLiveQuestionAnswer(QUESTION, ANSWER), /cannot be deleted/);
    await assert.rejects(() => f.api('questions').deleteLiveQuestionAnswer(id(99), id(25)), /cannot be deleted/);
    assert.equal(affected(f), 0);
  });
  await test('Answer reaction read failure must not silently remove all likes', async () => {
    const f = fixture({ answers: [answer()] }); f.state.fail = (q) => q.table === 'answer_reactions' ? new Error('Fixture reactions failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestionAnswers(QUESTION), /reactions failed/);
  });
  await test('Answer author read failure must not become an empty success list', async () => {
    const f = fixture({ answers: [answer()] }); f.state.fail = (q) => q.table === 'profiles' ? new Error('Fixture authors failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestionAnswers(QUESTION), /authors failed/);
  });
  for (const area of ['question', 'answer']) {
    await test(`Retry after committed ${area} and failed author lookup must not duplicate content`, async () => {
      const f = fixture(); const api = f.api('questions');
      const submit = () => area === 'question' ? api.createLiveQuestion(payload()) : api.createLiveQuestionAnswer(QUESTION, 'Fixture repeat answer', OWNER);
      f.state.fail = (q) => q.table === 'profiles' ? new Error('Fixture hydration failed') : null;
      let failed = false;
      try { await submit(); } catch { failed = true; }
      assert.equal(f.state.rows[area === 'question' ? 'questions' : 'answers'].length, 1);
      if (failed) { f.state.fail = () => null; await submit(); }
      assert.equal(f.state.rows[area === 'question' ? 'questions' : 'answers'].length, 1, 'Committed content was reported as failed and then inserted twice');
    });
  }
  await test('Question category read errors propagate', async () => {
    const f = fixture(); f.state.fail = (q) => q.table === 'question_categories' ? new Error('Fixture categories failed') : null;
    await assert.rejects(() => f.api('questions').fetchLiveQuestionCategories(), /categories failed/);
  });
}

async function stories(test) {
  await test('Expired, pending and deleted stories are excluded from list', async () => {
    const f = fixture({ stories: [story(), story({ id: id(24), expires_at: '2020-01-01' }), story({ id: id(25), status: 'pending' }), story({ id: id(26), deleted_at: '2026-08-02' })], media_assets: [media()] });
    const result = await f.api('social').fetchLiveStories();
    assert.equal(result.length, 1); assert.equal(result[0].id, STORY); assert.equal(result[0].imageUrl, media().external_url);
  });
  await test('Expired story cannot be loaded by direct ID', async () => {
    const f = fixture({ stories: [story({ expires_at: '2020-01-01' })] });
    await assert.rejects(() => f.api('social').fetchLiveStory(STORY), /not found/);
  });
  await test('Server-filtered story author is rejected', async () => {
    const f = fixture({ stories: [story()], profiles: [profile()], media_assets: [media()] });
    await assert.rejects(() => f.api('social').fetchLiveStory(STORY), /author is not available/);
  });
  await test('Own story is already seen without another view row', async () => {
    const f = fixture({ stories: [story({ author_id: OWNER })], media_assets: [media()] });
    const result = await f.api('social').fetchLiveStory(STORY);
    assert.equal(result.seen, true); assert.equal(result.hasNew, false); assert.equal(result.isOwn, true);
  });
  await test('Repeated views use current user and one composite-key fixture row', async () => {
    const f = fixture(); const api = f.api('social');
    await api.markLiveStoryViewed(STORY, OWNER); await api.markLiveStoryViewed(STORY, OWNER);
    assert.equal(f.state.rows.story_views.length, 1); assert.equal(f.state.rows.story_views[0].viewer_id, OWNER);
  });
  await test('Another viewer does not mark this member story as seen', async () => {
    const f = fixture({ stories: [story()], media_assets: [media()], story_views: [{ story_id: STORY, viewer_id: OTHER }] });
    assert.equal((await f.api('social').fetchLiveStory(STORY)).seen, false);
  });
  await test('Signed-out story creation and viewed writes fail', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('social').createLiveStory({ userId: OWNER, mediaAssetId: MEDIA }), /signed in/);
    await assert.rejects(() => f.api('social').markLiveStoryViewed(STORY, OWNER), /signed in/);
    assert.equal(affected(f), 0);
  });
  await test('Story creation rejects an external URL without a media asset', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('social').createLiveStory({ userId: OWNER, mediaUrl: media().external_url }), /Choose a photo/);
    assert.equal(affected(f), 0);
  });
  await test('Story creation uses current author and returns stored ID', async () => {
    const f = fixture(); const saved = await f.api('social').createLiveStory({ userId: OWNER, mediaAssetId: MEDIA });
    assert.equal(f.state.rows.stories[0].id, saved); assert.equal(f.state.rows.stories[0].author_id, OWNER);
  });
  await test('Only own story can be deleted', async () => {
    const f = fixture({ stories: [story(), story({ id: id(24), author_id: OWNER })] });
    await assert.rejects(() => f.api('social').deleteLiveStory(STORY), /cannot be deleted/);
    await f.api('social').deleteLiveStory(id(24));
    assert.equal(f.state.rows.stories[0].deleted_at, null); assert.ok(f.state.rows.stories[1].deleted_at);
  });
  await test('Like retries and unlike preserve another member reaction', async () => {
    const f = fixture({ story_reactions: [{ story_id: STORY, user_id: OTHER, reaction: 'like' }] }); const api = f.api('social');
    await api.setLiveStoryLike(STORY, true, OWNER); await api.setLiveStoryLike(STORY, true, OWNER);
    assert.equal(f.state.rows.story_reactions.length, 2); assert.equal(await api.fetchLiveStoryLike(STORY, OWNER), true);
    await api.setLiveStoryLike(STORY, false, OWNER);
    assert.equal(f.state.rows.story_reactions.length, 1); assert.equal(f.state.rows.story_reactions[0].user_id, OTHER);
  });
  for (const table of ['stories', 'profiles', 'media_assets', 'story_views']) {
    await test(`Story ${table} read failure propagates`, async () => {
      const f = fixture({ stories: [story()], media_assets: [media()] });
      f.state.fail = (q) => q.table === table ? new Error('Fixture story read failed') : null;
      await assert.rejects(() => f.api('social').fetchLiveStories(), /story read failed/);
    });
  }
}

function reportMediaFixture() {
  const f = require('./report-media-safety-check.cjs').fixture();
  return {
    ...f,
    api: (name) => name === 'reports' ? f.reports : f.api(name),
    get pending() { return new Set(f.pending().map((item) => `${item.bucket}/${item.path}`)); },
    get active() { return new Set(f.pending().filter((item) => f.queue.isMediaUploadActive(item.bucket, item.path))); },
  };
}

function reportSubmit(f, overrides = {}) {
  const ui = { submitting: false, submitted: false, error: null, evidence: overrides.evidenceImageUris ?? ['fixture-image'] };
  const evidenceImages = loadSource('rork-2026-main/expo/lib/media/pickedImageDraft.ts').createPickedImageDraft();
  const { node, source } = variableInitializer('rork-2026-main/expo/app/report.tsx', 'handleSubmit');
  const globals = {
    localEventReadBlocked: false,
    account: { isCurrent: () => true }, submitPending: { current: false }, pickerPending: { current: false }, reportAttempted: { current: false }, submitted: false,
    draftNavigation: { allowSavedExit() {} }, setSubmissionUncertain() {},
    isSubmitting: false, isOwnTarget: false, isOwnLiveTarget: false, hasValidTarget: true,
    targetType: 'post', targetId: POST, reason: 'Spam', details: '', isLiveMode: true,
    liveCurrentUserId: OWNER, isCurrentUserLoading: false, isCurrentUserError: false,
    selectedReportCategory: { slug: 'spam', severity: 'low' }, hasRecognizedTarget: true,
    dataSourceMode: 'live', liveTargetExists: true, isSupabaseAuthEnabled: () => true,
    evidenceImages, evidenceImageUris: ui.evidence, uploadSupabaseReportImages: f.media.uploadSupabaseReportImages,
    setEvidenceImageUris: (value) => { ui.evidence = value; }, LocalModerationStorageError: class extends Error {},
    finalizeSupabaseReportImages: f.media.finalizeSupabaseReportImages,
    discardSupabaseReportImages: f.media.discardSupabaseReportImages,
    createLiveReport: f.api('reports').createLiveReport, localTargetId: undefined, liveTargetIsSynthetic: false,
    queryClient: { invalidateQueries: async () => undefined }, queryKeys: { moderation: { queue: ['fixture'] } },
    getReportSubmitError: (_error, fallback) => fallback,
    setIsSubmitting: (value) => { ui.submitting = value; }, setSubmitted: (value) => { ui.submitted = value; },
    setSubmitError: (value) => { ui.error = value; }, ...overrides,
  };
  const submit = evaluate(`export const submit = ${node.getText(source)};`, source.fileName, { globals }).submit;
  return { ui, submit };
}

async function reports(test) {
  const reportPayload = () => ({ entityType: 'post', entityId: POST, reason: 'Spam', reporterId: OTHER, details: '  Fixture detail  ' });
  await test('Signed-out report is rejected before insertion', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('reports').createLiveReport(reportPayload()), /Sign in/);
    assert.equal(affected(f), 0);
  });
  await test('Report uses authenticated reporter and normalized category', async () => {
    const f = fixture(); const result = await f.api('reports').createLiveReport(reportPayload());
    const saved = f.state.rows.reports[0];
    assert.equal(saved.id, result); assert.equal(saved.reporter_id, OWNER);
    assert.equal(saved.category, 'spam'); assert.equal(saved.severity, 'low');
    assert.equal(saved.details, 'Fixture detail'); assert.equal(saved.target_user_id, null);
  });
  await test('AI target normalization does not pretend a synthetic profile is an auth user', async () => {
    const f = fixture(); await f.api('reports').createLiveReport({ ...reportPayload(), entityType: 'profile', entityId: `ai:${OTHER}`, isSyntheticTarget: true });
    assert.equal(f.state.rows.reports[0].target_id, OTHER); assert.equal(f.state.rows.reports[0].target_user_id, null);
  });
  await test('Server report rejection propagates without a successful local insert', async () => {
    const f = fixture(); f.state.fail = (q) => q.table === 'reports' ? new Error('Fixture target rejected') : null;
    await assert.rejects(() => f.api('reports').createLiveReport(reportPayload()), /target rejected/);
    assert.equal(affected(f), 0);
  });
  await test('Report category query only returns active categories', async () => {
    const f = fixture({ report_categories: [{ slug: ' spam ', label: ' Spam ', severity: ' low ', active: true, sort_order: 1 }, { slug: 'retired', label: 'Retired', active: false }] });
    const result = await f.api('reports').fetchLiveReportCategories();
    assert.equal(result.length, 1); assert.equal(result[0].slug, 'spam');
  });
  await test('Report category read errors propagate', async () => {
    const f = fixture(); f.state.fail = () => new Error('Fixture categories failed');
    await assert.rejects(() => f.api('reports').fetchLiveReportCategories(), /categories failed/);
  });
  await test('Successful evidence upload uses reports-media bucket and pending owner metadata', async () => {
    const f = reportMediaFixture(); const result = await f.media.uploadSupabaseReportImages(OWNER, ['fixture-image']);
    assert.equal(result.length, 1); assert.equal(f.objects.size, 1); assert.equal(f.pending.size, 1); assert.equal(f.active.size, 0);
    assert.equal(f.state.rows.media_assets[0].bucket, 'reports-media'); assert.equal(f.state.rows.media_assets[0].owner_id, OWNER);
    assert.equal(f.state.rows.media_assets[0].status, 'pending');
    await f.media.finalizeSupabaseReportImages(result);
    assert.equal(f.pending.size, 0);
  });
  await test('Invalid first evidence image does not create a stored object', async () => {
    const f = reportMediaFixture();
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['invalid']), /not an image/);
    assert.equal(f.objects.size, 0); assert.equal(affected(f), 0);
  });
  await test('Evidence metadata failure retains the individual object and recovery identity', async () => {
    const f = reportMediaFixture(); f.state.fail = (q) => q.table === 'media_assets' && q.operation === 'insert' ? new Error('Fixture metadata failed') : null;
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['fixture-image']), /metadata failed/);
    assert.equal(f.objects.size, 1); assert.equal(f.pending.size, 1); assert.equal(f.state.rows.media_assets.length, 0); assert.equal(f.active.size, 0);
  });
  await test('Actual recovery preserves private evidence with unconfirmed media metadata', async () => {
    const f = reportMediaFixture();
    const path = `${OWNER}/fixture-interrupted.jpg`;
    await f.supabase.storage.from('reports-media').upload(path, { type: 'image/jpeg', size: 4 });
    await f.recovery.trackPendingMediaUpload(OWNER, 'reports-media', path);
    assert.equal(f.pending.size, 1);
    const result = await f.recovery.recoverPendingMediaUploads();
    assert.equal(result.checked, 1); assert.equal(result.recovered, 0);
    assert.equal(f.objects.size, 1); assert.equal(f.pending.size, 1);
  });
  await test('Partial evidence batch hands completed unused uploads to server cleanup without deleting storage', async () => {
    const f = reportMediaFixture();
    await assert.rejects(() => f.media.uploadSupabaseReportImages(OWNER, ['fixture-image', 'invalid']), /not an image/);
    await f.recovery.recoverPendingMediaUploads();
    const handedOff = f.state.calls.find((call) => call.rpc === 'queue_unlinked_report_media_for_deletion');
    assert.deepEqual(Array.from(handedOff.args.target_media_asset_ids), [f.state.rows.media_assets[0].id]);
    assert.equal(f.objects.size, 1); assert.equal(f.pending.size, 0);
  });
  await test('Actual report submit callback links successful evidence and marks success', async () => {
    const f = reportMediaFixture(); const action = reportSubmit(f); await action.submit();
    assert.equal(action.ui.submitted, true); assert.equal(action.ui.submitting, false); assert.equal(action.ui.error, null);
    assert.equal(f.state.rows.reports[0].evidence_media_asset_ids[0], f.state.rows.media_assets[0].id);
    assert.equal(action.ui.evidence.length, 0);
  });
  await test('Actual submit preserves invalid evidence and exits its submitting state without a remote write', async () => {
    const f = reportMediaFixture(); const action = reportSubmit(f, { evidenceImageUris: ['invalid'] }); await action.submit();
    assert.equal(action.ui.submitted, false); assert.equal(action.ui.submitting, false);
    assert.match(action.ui.error, /Could not save this report/);
    assert.deepEqual(action.ui.evidence, ['invalid']);
    assert.equal(f.objects.size, 0); assert.equal(affected(f), 0);
  });
  await test('Actual submit rejects own content before upload or report insertion', async () => {
    const f = reportMediaFixture(); const action = reportSubmit(f, { isOwnLiveTarget: true }); await action.submit();
    assert.equal(action.ui.submitted, false); assert.match(action.ui.error, /own content/); assert.equal(affected(f), 0);
  });
  await test('Actual submit rejects missing target before upload', async () => {
    const f = reportMediaFixture(); const action = reportSubmit(f, { hasValidTarget: false }); await action.submit();
    assert.equal(action.ui.submitted, false); assert.ok(action.ui.error); assert.equal(affected(f), 0);
  });
  await test('Failed report insertion must not lose recovery tracking of its uploaded evidence', async () => {
    const f = reportMediaFixture(); f.state.fail = (q) => q.table === 'reports' ? new Error('Fixture report rejected') : null;
    const action = reportSubmit(f); await action.submit();
    assert.equal(action.ui.submitted, false); assert.equal(action.ui.submitting, false); assert.ok(action.ui.error);
    assert.deepEqual(action.ui.evidence, ['fixture-image']);
    assert.equal(f.state.rows.reports.length, 0);
    await f.recovery.recoverPendingMediaUploads();
    const untracked = [...f.objects.keys()].filter((path) => !f.pending.has(path));
    assert.equal(untracked.length, 0, 'The report fails but its completed media asset is retained outside upload recovery tracking');
  });
}

async function main() {
  const suites = { questions, stories, reports };
  const arg = process.argv[2];
  const area = arg?.startsWith('--area=') ? arg.slice(7) : null;
  if (process.argv.length !== 3 || !Object.hasOwn(suites, area)) throw new Error('Use exactly --area=questions, --area=stories or --area=reports');
  const results = [];
  await suites[area](async (name, run) => {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error;
      results.push({ name, status: 'FINDING', message: error.message });
    }
  });
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, area, scope: 'Actual API sources with a limited in-memory query model. Report cases also use actual report submit callback, media upload, compensation and recovery sources with mocked storage, file decoding and AsyncStorage. No rendering, SQL/RLS, real files, uploads, reports, delivery or database writes. Sequential retries are not concurrency proof; later server cleanup is not tested.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}
main().catch((error) => { console.error(`Discussion safety harness error: ${error.message}`); process.exitCode = 2; });
