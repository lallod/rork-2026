const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { Client } = require('pg');
const root = path.resolve(__dirname, '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, i, values) => i % 2 ? pairs : [...pairs, [value.slice(2), values[i + 1]]], []));
const out = path.resolve(args.out || '');
assert(out.startsWith(path.join(root, 'docs/verification') + path.sep));
assert(args.run && args.data && args.port && process.env.C02_LOCAL_POSTGRES_PASSWORD);
const options = { host: '127.0.0.1', port: Number(args.port), user: 'postgres', database: 'postgres',
  password: process.env.C02_LOCAL_POSTGRES_PASSWORD, connectionTimeoutMillis: 5000,
  application_name: 'kurdlove-isolated-answer-retry', statement_timeout: 10000 };
const migrationFile = 'supabase/migrations/202610270001_synthetic_question_answer_idempotency.sql';
const migration = fs.readFileSync(path.join(root, migrationFile), 'utf8');
const baseline = JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/b01-question-answer-idempotency-2026-10-27/baseline.json')));
const legacy = baseline.functions[0].definition;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const member = crypto.randomUUID(), other = crypto.randomUUID(), inactive = crypto.randomUUID();
const q1 = crypto.randomUUID(), q2 = crypto.randomUUID(), actor = crypto.randomUUID();
const body = 'Neutral isolated database test.';
const results = [];
let db;
async function test(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', code: error.code, message: error.message }); }
}
async function call(user, id, text = body, question = q1, role = 'authenticated') {
  const client = new Client(options);
  try {
    await client.connect(); await client.query('begin');
    assert(['authenticated', 'anon'].includes(role));
    await client.query('set local role ' + role);
    await client.query("select set_config('request.jwt.claim.sub',$1,true)", [user || '']);
    const response = (await client.query('select public.create_beta_synthetic_question_answer($1::uuid,$2::text,$3::uuid) as answer', [question, text, id])).rows[0].answer;
    await client.query('commit'); return response;
  } finally { await client.end(); }
}
const count = async id => (await db.query('select count(*)::int as count from public.beta_synthetic_question_answers where id=$1', [id])).rows[0].count;
async function main() {
  db = new Client(options); await db.connect();
  const identity = (await db.query("select current_setting('data_directory') as data,current_setting('cluster_name') as cluster,host(inet_server_addr()) as host")).rows[0];
  assert.equal(path.resolve(identity.data), path.resolve(args.data));
  assert.equal(identity.cluster, 'c02_' + args.run); assert.equal(identity.host, '127.0.0.1');
  await db.query(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated;
    create type public.moderation_status as enum ('pending','approved','rejected','hidden');
    create table public.profiles(user_id uuid primary key, active boolean not null);
    create table public.beta_synthetic_activities(id uuid primary key, actor_profile_id uuid not null, visible boolean not null default true);
    create table public.beta_synthetic_profile_interactions(user_id uuid,profile_id uuid,interaction_type text);
    create table public.beta_synthetic_question_answers(
      id uuid not null default gen_random_uuid() primary key,
      question_activity_id uuid not null references public.beta_synthetic_activities(id) on delete cascade,
      author_id uuid not null references public.profiles(user_id) on delete cascade,
      body text not null check (char_length(trim(body)) between 1 and 2000),
      status public.moderation_status not null default 'approved',created_at timestamptz not null default now(),deleted_at timestamptz
    );
    create function public.require_real_active_profile(user_value uuid,label_value text) returns void language plpgsql as $$
    begin if not exists(select 1 from public.profiles where user_id=user_value and active) then
      raise exception 'Active member required.' using errcode='42501'; end if; end; $$;
    create function public.is_visible_beta_synthetic_activity(id_value uuid,types_value text[]) returns boolean language sql stable as $$
      select exists(select 1 from public.beta_synthetic_activities where id=id_value and visible) $$;
  `);
  await db.query('insert into public.profiles values($1,true),($2,true),($3,false)', [member, other, inactive]);
  await db.query('insert into public.beta_synthetic_activities(id,actor_profile_id) values($1,$3),($2,$3)', [q1, q2, actor]);
  await db.query(legacy);
  const oldDefinition = async () => (await db.query("select pg_get_functiondef('public.create_beta_synthetic_question_answer(uuid,text)'::regprocedure) as definition")).rows[0].definition;
  const oldHash = sha(await oldDefinition());
  await db.query(migration);

  await test('A committed answer with a lost result is returned by the same attempt', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    const response = await call(member, id);
    assert.equal(response.id, id); assert.equal(response.authorId, member); assert.equal(response.questionId, 'ai:' + q1);
    assert.equal(await count(id), 1);
  });
  await test('Concurrent identical attempts create exactly one answer', async () => {
    const id = crypto.randomUUID(), answers = await Promise.all(Array.from({ length: 6 }, () => call(member, id)));
    assert.equal(await count(id), 1); assert.equal(new Set(answers.map(a => a.id)).size, 1);
    assert.equal(new Set(answers.map(a => a.createdAt)).size, 1);
  });
  await test('An explicit new ID preserves intentional repeated text', async () => {
    const a = await call(member, crypto.randomUUID()), b = await call(member, crypto.randomUUID()); assert.notEqual(a.id, b.id);
  });
  await test('Trimmed equivalent bodies confirm the original answer', async () => {
    const id = crypto.randomUUID(), a = await call(member, id, '  ' + body + '  '), b = await call(member, id, body);
    assert.deepEqual(a, b); assert.equal(a.body, body);
  });
  await test('An attempt ID cannot be reused with another body', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    await assert.rejects(call(member, id, 'Different neutral text'), error => error.code === '22023');
    assert.equal((await db.query('select body from public.beta_synthetic_question_answers where id=$1', [id])).rows[0].body, body);
  });
  await test('An attempt ID cannot be reused for another question', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    await assert.rejects(call(member, id, body, q2), error => error.code === '22023'); assert.equal(await count(id), 1);
  });
  await test('Another member cannot recover or overwrite the answer by its ID', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    await assert.rejects(call(other, id), error => error.code === '22023');
    assert.equal((await db.query('select author_id from public.beta_synthetic_question_answers where id=$1', [id])).rows[0].author_id, member);
  });
  await test('Concurrent cross-member ID collision leaves one immutable owner', async () => {
    const id = crypto.randomUUID(), responses = await Promise.allSettled([call(member, id), call(other, id)]);
    assert.equal(responses.filter(r => r.status === 'fulfilled').length, 1);
    assert.equal(responses.find(r => r.status === 'rejected').reason.code, '22023'); assert.equal(await count(id), 1);
  });
  await test('Deleted answers cannot be recreated by replay', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    await db.query('update public.beta_synthetic_question_answers set deleted_at=now() where id=$1', [id]);
    await assert.rejects(call(member, id), error => error.code === '22023'); assert.equal(await count(id), 1);
  });
  await test('Hidden and pending answers are not exposed as published by replay', async () => {
    for (const status of ['hidden', 'pending', 'rejected']) {
      const id = crypto.randomUUID(); await call(member, id);
      await db.query('update public.beta_synthetic_question_answers set status=$2 where id=$1', [id, status]);
      await assert.rejects(call(member, id), error => error.code === '22023');
    }
  });
  await test('A newly blocked author prevents replay and new writes', async () => {
    const id = crypto.randomUUID(); await call(member, id);
    await db.query("insert into public.beta_synthetic_profile_interactions values($1,$2,'block')", [member, actor]);
    try {
      await assert.rejects(call(member, id), error => error.code === '42501');
      const fresh = crypto.randomUUID(); await assert.rejects(call(member, fresh), error => error.code === '42501'); assert.equal(await count(fresh), 0);
    } finally { await db.query('delete from public.beta_synthetic_profile_interactions'); }
  });
  await test('Unavailable questions reject replay and new writes', async () => {
    const id = crypto.randomUUID(); await call(member, id); await db.query('update public.beta_synthetic_activities set visible=false where id=$1', [q1]);
    try { await assert.rejects(call(member, id), error => error.code === '22023'); }
    finally { await db.query('update public.beta_synthetic_activities set visible=true where id=$1', [q1]); }
    await assert.rejects(call(member, crypto.randomUUID(), body, crypto.randomUUID()), error => error.code === '22023');
  });
  await test('Inactive and unauthenticated members cannot write', async () => {
    await assert.rejects(call(inactive, crypto.randomUUID()), error => error.code === '42501');
    await assert.rejects(call(null, crypto.randomUUID()), error => error.code === '42501');
  });
  await test('Anonymous role cannot execute the new function', async () => {
    await assert.rejects(call(null, crypto.randomUUID(), body, q1, 'anon'), error => error.code === '42501');
    const permissions = (await db.query(`select has_function_privilege('anon','public.create_beta_synthetic_question_answer(uuid,text,uuid)','execute') as anon,
      has_function_privilege('authenticated','public.create_beta_synthetic_question_answer(uuid,text,uuid)','execute') as member,
      has_table_privilege('authenticated','public.beta_synthetic_question_answers','insert,update,delete') as direct_write`)).rows[0];
    assert.deepEqual(permissions, { anon: false, member: true, direct_write: false });
  });
  await test('Null attempt IDs and blank or oversized content are rejected', async () => {
    for (const [id, text] of [[null, body], [crypto.randomUUID(), '  '], [crypto.randomUUID(), 'x'.repeat(2001)]]) {
      await assert.rejects(call(member, id, text), error => error.code === '22023');
    }
  });
  await test('Applying the migration again preserves the legacy overload and existing answers', async () => {
    const before = (await db.query('select * from public.beta_synthetic_question_answers order by id')).rows;
    await db.query(migration); assert.equal(sha(await oldDefinition()), oldHash);
    assert.deepEqual((await db.query('select * from public.beta_synthetic_question_answers order by id')).rows, before);
  });
  await test('Rollback removes only the new overload and preserves rows and old clients', async () => {
    const before = (await db.query('select * from public.beta_synthetic_question_answers order by id')).rows;
    await db.query('drop function public.create_beta_synthetic_question_answer(uuid,text,uuid)');
    assert.equal(sha(await oldDefinition()), oldHash);
    assert.deepEqual((await db.query('select * from public.beta_synthetic_question_answers order by id')).rows, before);
  });
  const result = { taskId: 'B01', at: new Date().toISOString(), status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL',
    scope: 'Isolated local PostgreSQL with synthetic fixtures and stubbed visibility/account prerequisites; actual legacy and new function SQL. Not staging or native acceptance.',
    projectChanged: false, realMemberDataUsed: false, migrationFile, migrationSha256: sha(migration), legacySha256: oldHash, results };
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'PASS') process.exitCode = 1;
}
main().catch(error => { console.error(JSON.stringify({ code: error.code || error.name, message: error.message })); process.exitCode = 1; }).finally(async () => { if (db) await db.end(); });
