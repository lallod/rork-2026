const assert = require('node:assert/strict');
const crypto = require('node:crypto');

async function runQuestionAnswerReadCases(db, { member, peer, asUser, fixtures }) {
  const checks = [], { named, anonymous } = fixtures;
  const read = (question, actor = member, role = 'authenticated') => asUser(db, async () => (await db.query('select id,author_id,body,status,deleted_at from public.answers where question_id=$1 order by id', [question.questionId])).rows, actor, role);
  const parent = (question, actor = member) => asUser(db, async () => (await db.query('select * from public.get_visible_questions($1,null,null,null,null,1,0)', [question.questionId])).rows, actor);
  const canRead = (id, actor = member, role = 'authenticated') => asUser(db, async () => (await db.query('select public.can_read_approved_question_answers_parent($1) value', [id])).rows[0].value, actor, role);
  async function check(name, work) {
    await db.query('savepoint answer_read_case');
    try { await work(); checks.push({ name, status: 'PASS' }); }
    finally { await db.query('rollback to savepoint answer_read_case;release savepoint answer_read_case'); }
  }
  async function block(a, b) {
    const existing = (await db.query('select id from public.blocks where blocker_id=$1 and blocked_id=$2', [a, b])).rows;
    if (existing.length) await db.query('update public.blocks set deleted_at=null where id=$1', [existing[0].id]);
    else await asUser(db, () => db.query('insert into public.blocks(blocker_id,blocked_id) values($1,$2)', [a, b]), a);
  }
  async function ownReply() {
    const id = crypto.randomUUID();
    await asUser(db, () => db.query("insert into public.answers(id,question_id,author_id,body,status)values($1,$2,$3,'Neutral pending member reply.','pending')", [id, anonymous.questionId, member]), member);
    return id;
  }
  await check('Approved anonymous question exposes its approved answer but not the question author', async () => {
    const projection = await parent(anonymous); assert.equal(projection.length, 1); assert.equal(projection[0].author_id, null);
    assert.equal((await asUser(db, () => db.query('select id,author_id from public.questions where id=$1', [anonymous.questionId]), member)).rowCount, 0);
    assert.deepEqual((await read(anonymous)).map(r => r.id), [anonymous.answerId]);
  });
  await check('Named question and approved answer remain readable', async () => {
    assert.equal((await parent(named))[0].author_id, peer);
    assert.deepEqual((await read(named)).map(r => r.id), [named.answerId]);
  });
  await check('Anonymous owner retains their own identifier and answer access', async () => {
    assert.equal((await parent(anonymous, peer))[0].author_id, peer);
    assert.equal((await read(anonymous, peer)).length, 1);
  });
  for (const status of ['pending', 'hidden', 'rejected', 'deleted']) await check(status + ' answer is hidden from another member', async () => {
    await db.query('update public.answers set status=$1 where id=$2', [status, anonymous.answerId]);
    assert.equal((await read(anonymous)).length, 0);
    assert.equal((await read(anonymous, peer)).length, 1);
  });
  await check('Soft-deleted answer stays hidden', async () => {
    await db.query('update public.answers set deleted_at=now() where id=$1', [anonymous.answerId]);
    assert.equal((await read(anonymous)).length, 0);
  });
  for (const status of ['pending', 'hidden', 'rejected', 'deleted']) await check(status + ' parent does not expose approved answers', async () => {
    await db.query('update public.questions set status=$1 where id=$2', [status, anonymous.questionId]);
    assert.equal(await canRead(anonymous.questionId), false);
    assert.equal((await read(anonymous)).length, 0);
  });
  await check('Soft-deleted parent revokes other-member answers', async () => {
    await db.query('update public.questions set deleted_at=now() where id=$1', [anonymous.questionId]);
    assert.equal((await read(anonymous)).length, 0);
  });
  await check('Incomplete parent profile stays excluded', async () => {
    await db.query('update public.profiles set completion_score=0 where user_id=$1', [peer]);
    assert.equal(await canRead(anonymous.questionId), false);
    assert.equal((await read(anonymous)).length, 0);
  });
  for (const [a, b, direction] of [[member, peer, 'viewer-to-author'], [peer, member, 'author-to-viewer']]) await check(direction + ' block hides both named and anonymous answers', async () => {
    await block(a, b);
    assert.equal((await read(anonymous)).length, 0);
    assert.equal((await read(named)).length, 0);
    assert.equal((await parent(anonymous)).length, 0);
  });
  await check('A real pending reply is visible only to its own author', async () => {
    const id = await ownReply();
    assert((await read(anonymous)).some(row => row.id === id && row.status === 'pending'));
    assert(!(await read(anonymous, peer)).some(row => row.id === id));
  });
  await check('Controlled approval makes the real member reply visible to the other member', async () => {
    const id = await ownReply(); await db.query("update public.answers set status='approved' where id=$1", [id]);
    assert((await read(anonymous, peer)).some(row => row.id === id && row.author_id === member));
  });
  await check('An unavailable answer author stays excluded from the parent owner', async () => {
    const id = await ownReply(); await db.query("update public.answers set status='approved' where id=$1", [id]);
    await db.query('update public.profiles set completion_score=0 where user_id=$1', [member]);
    assert(!(await read(anonymous, peer)).some(row => row.id === id));
  });
  await check('Answer-author block is enforced independently of parent ownership', async () => {
    const id = await ownReply(); await db.query("update public.answers set status='approved' where id=$1", [id]);
    await block(peer, member);
    assert(!(await read(anonymous, peer)).some(row => row.id === id));
  });
  // SET ROLE exercises RLS, but not guards that explicitly exempt session_user=postgres.
  // Native/API moderation approval needs separate evidence, not this maintenance session.
  await check('Read visibility does not authorize editing or deleting another answer', async () => {
    const original = (await db.query('select to_jsonb(a) value from public.answers a where id=$1', [anonymous.answerId])).rows[0].value;
    assert.equal((await asUser(db, () => db.query("update public.answers set body='Not authorized' where id=$1 returning id", [anonymous.answerId]), member)).rowCount, 0);
    assert.equal((await asUser(db, () => db.query('delete from public.answers where id=$1 returning id', [anonymous.answerId]), member)).rowCount, 0);
    assert.deepEqual((await db.query('select to_jsonb(a) value from public.answers a where id=$1', [anonymous.answerId])).rows[0].value, original);
  });
  await check('Owners can still remove their own pending answer', async () => {
    const id = await ownReply();
    assert.equal((await asUser(db, () => db.query('update public.answers set deleted_at=now() where id=$1 and author_id=$2 returning id', [id, member]), member)).rowCount, 1);
  });
  for (const question of [named, anonymous]) await check('Unauthenticated answer access remains denied: ' + (question.anonymous ? 'anonymous' : 'named'), async () => {
    await assert.rejects(read(question, null, 'anon'), error => error.code === '42501');
  });
  for (const role of ['anon', 'service_role']) await check('No direct helper permission for ' + role, async () => {
    await assert.rejects(canRead(anonymous.questionId, null, role), error => error.code === '42501');
  });
  await check('Missing member identity cannot reveal an anonymous parent', async () => assert.equal(await canRead(anonymous.questionId, null), false));
  await check('Unknown and null question identifiers return only false', async () => {
    assert.equal(await canRead(crypto.randomUUID()), false); assert.equal(await canRead(null), false);
  });
  return checks;
}

module.exports = { runQuestionAnswerReadCases };
