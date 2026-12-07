const assert = require('node:assert/strict');
const { fixture, id, profile, OWNER, OTHER, EVENT, POST, COMMENT, PROVIDER, SERVICE, REVIEW } = require('./lib/community-client-fixture.cjs');

const comment = (overrides = {}) => ({ id: COMMENT, post_id: POST, author_id: OWNER, body: 'Fixture comment', status: 'approved', created_at: '2026-08-30', deleted_at: null, ...overrides });
const review = (overrides = {}) => ({ id: REVIEW, service_id: SERVICE, reviewer_id: OWNER, body: 'Fixture review', rating: 4, status: 'approved', created_at: '2026-08-30', deleted_at: null, ...overrides });
const rsvp = (userId, status = 'going') => ({ event_id: EVENT, user_id: userId, status });
const affected = (state) => state.writes.reduce((total, write) => total + write.affected, 0);

async function events(test) {
  await test('Signed-out RSVP is rejected without writes', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('events').rsvpLiveEvent(EVENT, true, OTHER), /signed in/);
    assert.equal(affected(f.state), 0);
  });
  await test('Own-event listing requires the initiating identity', async () => {
    const f = fixture(); f.state.rows.events[0].organizer_id = OWNER;
    await assert.rejects(() => f.api('events').fetchLiveOwnEvents(OTHER), /signed in/);
    assert.equal(f.state.calls.length, 0);
    assert.equal((await f.api('events').fetchLiveOwnEvents(OWNER))[0].organizerId, OWNER);
    assert.ok(f.state.calls.some((q) => q.table === 'events' && q.filters.some((x) => x.key === 'organizer_id' && x.value === OWNER)));
  });
  await test('Foreign event deletion returns failure and preserves row', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('events').deleteLiveEvent(EVENT, OWNER), /confirm event removal/);
    assert.equal(f.state.rows.events[0].deleted_at, null);
    assert.equal(affected(f.state), 0);
  });
  await test('Own event deletion changes only its row', async () => {
    const f = fixture(); f.state.rows.events[0].organizer_id = OWNER;
    await f.api('events').deleteLiveEvent(EVENT, OWNER);
    assert.equal(affected(f.state), 1);
    assert.ok(f.state.rows.events[0].deleted_at);
  });
  await test('Own pending event remains available', async () => {
    const f = fixture(); Object.assign(f.state.rows.events[0], { organizer_id: OWNER, status: 'pending' });
    assert.equal((await f.api('events').fetchLiveEvent(EVENT, OWNER)).status, 'pending');
  });
  await test('Other member pending event is rejected', async () => {
    const f = fixture(); f.state.rows.events[0].status = 'pending';
    await assert.rejects(() => f.api('events').fetchLiveEvent(EVENT, OWNER), /not available/);
  });
  await test('RSVP rejects a mismatched initiating owner before any request', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('events').rsvpLiveEvent(EVENT, true, OTHER));
    assert.equal(f.state.calls.length, 0);
    assert.equal(affected(f.state), 0);
  });
  await test('Repeated RSVP upserts use matching initiating identity and one composite-key fixture row', async () => {
    const f = fixture(); const api = f.api('events');
    await api.rsvpLiveEvent(EVENT, true, OWNER);
    await api.rsvpLiveEvent(EVENT, true, OWNER);
    assert.equal(f.state.rows.event_rsvps.length, 1);
    assert.equal(f.state.rows.event_rsvps[0].user_id, OWNER);
  });
  await test('Cancel RSVP preserves another attendee', async () => {
    const f = fixture({ event_rsvps: [rsvp(OWNER), rsvp(OTHER)] });
    await f.api('events').rsvpLiveEvent(EVENT, false, OWNER);
    assert.equal(f.state.rows.event_rsvps.length, 1);
    assert.equal(f.state.rows.event_rsvps[0].user_id, OTHER);
  });
  await test('Available going rows produce correct count and current RSVP', async () => {
    const f = fixture({ event_rsvps: [rsvp(OWNER), rsvp(OTHER), rsvp(id(9))] });
    const event = await f.api('events').fetchLiveEvent(EVENT, OWNER);
    assert.equal(event.attendees, 3);
    assert.equal(event.isRsvp, true);
  });
  await test('Total attendance must not be inferred only from owner-filtered RSVP rows', async () => {
    const f = fixture({ event_rsvps: [rsvp(OWNER), rsvp(OTHER), rsvp(id(9))] });
    f.state.scopeRows = (table, rows) => table === 'event_rsvps' ? rows.filter((row) => row.user_id === OWNER) : rows;
    const event = await f.api('events').fetchLiveEvent(EVENT, OWNER);
    assert.equal(event.attendees, 3, 'Client displays only the visible owner row as the total attendance');
  });
  await test('Non-going RSVP rows must not count as attendance or current going state', async () => {
    const f = fixture({ event_rsvps: [rsvp(OWNER, 'interested'), rsvp(OTHER), rsvp(id(9), 'declined')] });
    const event = await f.api('events').fetchLiveEvent(EVENT, OWNER);
    assert.deepEqual({ attendees: event.attendees, isRsvp: event.isRsvp }, { attendees: 1, isRsvp: false }, 'Client counts every RSVP status and treats an interested RSVP as going');
  });
  await test('RSVP lookup failure must not become zero attendees and not-going', async () => {
    const f = fixture(); f.state.fail = (q) => q.rpc === 'get_event_rsvp_summaries' ? new Error('Fixture RSVP lookup failed') : null;
    await assert.rejects(() => f.api('events').fetchLiveEvent(EVENT, OWNER), /RSVP lookup failed/);
  });
  await test('RSVP write rejection propagates without mutation', async () => {
    const f = fixture(); f.state.fail = (q) => q.table === 'event_rsvps' && q.operation === 'upsert' ? new Error('Fixture capacity rejection') : null;
    await assert.rejects(() => f.api('events').rsvpLiveEvent(EVENT, true, OWNER), /capacity rejection/);
    assert.equal(affected(f.state), 0);
  });
}

async function comments(test) {
  await test('Comment uses the matching initiating author and trimmed text', async () => {
    const f = fixture();
    const saved = await f.api('social').createLivePostComment(POST, '  Fixture text  ', OWNER);
    assert.equal(saved.authorId, OWNER);
    assert.equal(saved.body, 'Fixture text');
    assert.equal(f.state.rows.post_comments.length, 1);
  });
  await test('Empty comment is rejected before insertion', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('social').createLivePostComment(POST, '   ', OWNER), /empty/);
    assert.equal(affected(f.state), 0);
  });
  await test('Retrying one comment action ID returns one stored comment', async () => {
    const f = fixture(); const api = f.api('social'); const actionId = id(88);
    const first = await api.createLivePostComment(POST, 'Same action', OWNER, actionId);
    const retried = await api.createLivePostComment(POST, 'Same action', OWNER, actionId);
    assert.equal(first.id, retried.id);
    assert.equal(f.state.rows.post_comments.length, 1);
  });
  await test('Two intentional comments with the same text remain distinct', async () => {
    const f = fixture(); const api = f.api('social');
    await api.createLivePostComment(POST, 'Repeated text', OWNER, id(87));
    await api.createLivePostComment(POST, 'Repeated text', OWNER, id(86));
    assert.equal(f.state.rows.post_comments.length, 2);
  });
  await test('Signed-out comment is rejected before insertion', async () => {
    const f = fixture(); f.state.user = null;
    await assert.rejects(() => f.api('social').createLivePostComment(POST, 'Fixture text', OWNER), /signed in/);
    assert.equal(affected(f.state), 0);
  });
  await test('Own comment deletion soft-deletes its row', async () => {
    const f = fixture({ post_comments: [comment()] });
    await f.api('social').deleteLivePostComment(POST, COMMENT, OWNER);
    assert.ok(f.state.rows.post_comments[0].deleted_at);
  });
  await test('Foreign comment deletion fails without changing the row', async () => {
    const f = fixture({ post_comments: [comment({ author_id: OTHER })] });
    await assert.rejects(() => f.api('social').deleteLivePostComment(POST, COMMENT, OWNER), /cannot be deleted/);
    assert.equal(affected(f.state), 0);
  });
  await test('Comment deletion cannot be applied through the wrong post', async () => {
    const f = fixture({ post_comments: [comment()] });
    await assert.rejects(() => f.api('social').deleteLivePostComment(id(90), COMMENT, OWNER), /cannot be deleted/);
    assert.equal(affected(f.state), 0);
  });
  await test('Seeded AI comment is not deleted as a member-owned comment', async () => {
    const f = fixture();
    await assert.rejects(() => f.api('social').deleteLivePostComment(`ai:${POST}`, `ai:${COMMENT}`, OWNER), /view-only/);
    assert.equal(affected(f.state), 0);
  });
  await test('Real comment on AI post requires positive delete RPC result', async () => {
    const f = fixture(); f.state.rpc.set('delete_beta_synthetic_post_comment', () => ({ data: false, error: null }));
    await assert.rejects(() => f.api('social').deleteLivePostComment(`ai:${POST}`, COMMENT, OWNER), /cannot be deleted/);
  });
  await test('Comments from server-filtered authors are not hydrated', async () => {
    const f = fixture({ post_comments: [comment({ author_id: OTHER })], profiles: [profile()] });
    assert.equal((await f.api('social').fetchLivePostComments(POST, OWNER)).length, 0);
  });
  await test('Comment primary read errors propagate', async () => {
    const f = fixture(); f.state.fail = (q) => q.table === 'post_comments' ? new Error('Fixture comment read failed') : null;
    await assert.rejects(() => f.api('social').fetchLivePostComments(POST, OWNER), /comment read failed/);
  });
  await test('Comment reaction lookup errors propagate', async () => {
    const f = fixture({ post_comments: [comment()] }); f.state.fail = (q) => q.table === 'post_comment_reactions' ? new Error('Fixture reaction lookup failed') : null;
    await assert.rejects(() => f.api('social').fetchLivePostComments(POST, OWNER), /reaction lookup failed/);
  });
  await test('Retry after post-insert author lookup failure must not duplicate a comment', async () => {
    const f = fixture(); const api = f.api('social');
    f.state.fail = (q) => q.table === 'profiles' ? new Error('Fixture author lookup failed') : null;
    let firstError;
    try { await api.createLivePostComment(POST, 'Fixture retry text', OWNER); } catch (error) { firstError = error; }
    assert.equal(f.state.rows.post_comments.length, 1);
    if (firstError) {
      f.state.fail = () => null;
      await api.createLivePostComment(POST, 'Fixture retry text', OWNER);
    }
    assert.equal(f.state.rows.post_comments.length, 1, 'A committed insert was reported as failed and retry created a duplicate');
  });
}

async function services(test) {
  await test('Own service cannot be reviewed', async () => {
    const f = fixture(); f.state.rows.service_providers[0].owner_id = OWNER;
    await assert.rejects(() => f.api('services').createLiveServiceReview(PROVIDER, 'Fixture text', 4, OWNER), /own service/);
    assert.equal(affected(f.state), 0);
  });
  await test('Own service cannot receive a contact request', async () => {
    const f = fixture(); f.state.rows.service_providers[0].owner_id = OWNER;
    await assert.rejects(() => f.api('services').createLiveServiceContact({ providerId: PROVIDER, userId: OWNER }), /own service/);
    assert.equal(affected(f.state), 0);
  });
  await test('Pending provider cannot be reviewed', async () => {
    const f = fixture(); f.state.rows.service_providers[0].status = 'pending';
    await assert.rejects(() => f.api('services').createLiveServiceReview(PROVIDER, 'Fixture text', 4, OWNER), /not available/);
    assert.equal(affected(f.state), 0);
  });
  await test('Provider whose owner was server-filtered cannot be contacted', async () => {
    const f = fixture({ profiles: [profile()] });
    await assert.rejects(() => f.api('services').createLiveServiceContact({ providerId: PROVIDER, userId: OWNER }), /not available/);
    assert.equal(affected(f.state), 0);
  });
  await test('Review is submitted for current user as pending', async () => {
    const f = fixture();
    const saved = await f.api('services').createLiveServiceReview(PROVIDER, 'Fixture text', 4, OWNER);
    assert.equal(saved.authorId, OWNER);
    assert.equal(saved.status, 'pending');
    assert.equal(f.state.rows.service_reviews[0].status, 'pending');
  });
  await test('Approved review is available after reload', async () => {
    const f = fixture({ service_reviews: [review()] });
    assert.equal((await f.api('services').fetchLiveServiceReviews(PROVIDER))[0].id, REVIEW);
  });
  await test('Own submitted review must remain available as pending after reload', async () => {
    const f = fixture(); const api = f.api('services');
    const saved = await api.createLiveServiceReview(PROVIDER, 'Fixture text', 4, OWNER);
    const reloaded = await api.fetchLiveServiceReviews(PROVIDER);
    assert.ok(reloaded.some((item) => item.id === saved.id && item.status === 'pending'), 'The client filters out its own submitted pending review');
  });
  await test('Another member pending review is excluded', async () => {
    const f = fixture({ service_reviews: [review({ reviewer_id: OTHER, status: 'pending' })] });
    assert.equal((await f.api('services').fetchLiveServiceReviews(PROVIDER)).length, 0);
  });
  await test('Deleted review is excluded', async () => {
    const f = fixture({ service_reviews: [review({ deleted_at: '2026-08-30' })] });
    assert.equal((await f.api('services').fetchLiveServiceReviews(PROVIDER)).length, 0);
  });
  await test('Own review deletion soft-deletes its row', async () => {
    const f = fixture({ service_reviews: [review()] });
    await f.api('services').deleteLiveServiceReview(PROVIDER, REVIEW, OWNER);
    assert.ok(f.state.rows.service_reviews[0].deleted_at);
  });
  await test('Another member review is not deleted', async () => {
    const f = fixture({ service_reviews: [review({ reviewer_id: OTHER })] });
    await assert.rejects(() => f.api('services').deleteLiveServiceReview(PROVIDER, REVIEW, OWNER), /cannot be deleted/);
    assert.equal(affected(f.state), 0);
  });
  await test('Resubmitting a deleted pending review must not return success with a deleted row', async () => {
    const f = fixture({ service_reviews: [review({ status: 'pending' })] }); const api = f.api('services');
    await api.deleteLiveServiceReview(PROVIDER, REVIEW, OWNER);
    const saved = await api.createLiveServiceReview(PROVIDER, 'Fixture replacement', 5, OWNER);
    assert.equal(saved.status, 'pending');
    assert.equal(f.state.rows.service_reviews.length, 1);
    assert.equal(f.state.rows.service_reviews[0].deleted_at, null, 'Upsert preserves deleted_at while reporting a saved pending review');
  });
  await test('Reviewer lookup failure must not become an empty successful list', async () => {
    const f = fixture({ service_reviews: [review()] });
    f.state.fail = (q) => q.table === 'profiles' ? new Error('Fixture reviewer lookup failed') : null;
    await assert.rejects(() => f.api('services').fetchLiveServiceReviews(PROVIDER), /reviewer lookup failed/);
  });
  await test('Service contact uses current identity and trimmed message', async () => {
    const f = fixture();
    await f.api('services').createLiveServiceContact({ providerId: PROVIDER, userId: OWNER, serviceName: 'Fixture service', message: '  Fixture request  ' });
    assert.equal(f.state.rows.service_contacts[0].requester_id, OWNER);
    assert.equal(f.state.rows.service_contacts[0].message, 'Fixture request');
  });
  await test('No approved service prevents contact insertion', async () => {
    const f = fixture({ services: [] });
    await assert.rejects(() => f.api('services').createLiveServiceContact({ providerId: PROVIDER, userId: OWNER }), /no contactable service/);
    assert.equal(affected(f.state), 0);
  });
}

async function main() {
  const area = process.argv[2]?.replace(/^--area=/, '');
  const suites = { events, comments, services };
  if (process.argv.length !== 3 || !Object.hasOwn(suites, area)) throw new Error('Use exactly --area=events, --area=comments or --area=services');
  const results = [];
  await suites[area](async (name, run) => {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) {
      if (error.code !== 'ERR_ASSERTION') throw error;
      results.push({ name, status: 'FINDING', message: error.message });
    }
  });
  const ok = results.every((result) => result.status === 'PASS');
  console.log(JSON.stringify({ ok, area, scope: 'Actual API client sources with a bounded in-memory query model. Owner-filtered/blocked rows and conflict behavior are fixtures, not executed PostgreSQL/RLS. No database writes, real posts, reviews, RSVP, notifications, delivery or rendered screens. Sequential retry checks do not prove database concurrency.', results }, null, 2));
  if (!ok) process.exitCode = 1;
}

main().catch((error) => { console.error(`Community harness error: ${error.message}`); process.exitCode = 2; });
