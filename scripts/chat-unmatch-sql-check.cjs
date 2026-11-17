const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const root = path.resolve(__dirname, '..');
const file = 'supabase/migrations/202610160001_unmatched_conversation_access.sql';
const sql = fs.readFileSync(path.join(root, file), 'utf8');
const original = fs.readFileSync(path.join(root, 'supabase/migrations/202606270008_message_request_boundary.sql'), 'utf8');
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [a,b,c,d] = [1,2,3,4].map(uid);
const match = uid(10), chat = uid(20), requestChat = uid(21), serviceChat = uid(22), group = uid(23);
function definition(source, name) {
  const start = source.indexOf(`create or replace function public.${name}(`);
  assert(start >= 0); const end = source.indexOf('$$;', start); assert(end > start);
  return source.slice(start, end + 3);
}
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
async function main() {
  const db = new PGlite();
  try {
    // Real candidate SQL and existing member/send/RLS definitions, isolated fixtures only.
    await db.exec(`create role authenticated; create role anon; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table matches(id uuid primary key, user_a_id uuid, user_b_id uuid, unmatched_at timestamptz);
      create table conversations(id uuid primary key, match_id uuid, deleted_at timestamptz);
      create table conversation_members(conversation_id uuid, user_id uuid);
      create table messages(id uuid primary key, conversation_id uuid, sender_id uuid, body text, deleted_at timestamptz);
      create table blocks(blocker_id uuid, blocked_id uuid);
      create function public.has_block_between(a uuid, b uuid) returns boolean language sql stable security definer as $$
        select exists(select 1 from blocks where (blocker_id=a and blocked_id=b) or (blocker_id=b and blocked_id=a)) $$;
      create function public.profile_meets_minimum_completion(id uuid) returns boolean language sql stable as $$ select id is not null $$;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      insert into matches values ('${match}','${a}','${b}',null);
      insert into conversations values ('${chat}','${match}',null), ('${requestChat}',null,null), ('${serviceChat}',null,null), ('${group}',null,null);
      insert into conversation_members values ('${chat}','${a}'), ('${chat}','${b}'),
        ('${requestChat}','${a}'), ('${requestChat}','${b}'), ('${serviceChat}','${c}'), ('${serviceChat}','${d}'),
        ('${group}','${a}'), ('${group}','${b}'), ('${group}','${c}');
      insert into messages values ('${uid(30)}','${chat}','${a}','Fixture only',null);
      alter table messages enable row level security;
      alter table conversations enable row level security;
      alter table conversation_members enable row level security;
      grant select on messages, conversations, conversation_members to authenticated;
      grant insert on messages to authenticated;`);
    await db.exec(definition(original, 'is_conversation_member'));
    await db.exec(definition(original, 'can_access_conversation'));
    await db.exec(definition(original, 'can_send_message_to_conversation'));
    const policyStart = original.indexOf('drop policy if exists "conversation_members_select_own"');
    const policyEnd = original.indexOf('drop policy if exists "message_requests_manage_related"');
    await db.exec(original.slice(policyStart, policyEnd));
    const asMember = async (user, run) => {
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user || '']);
      await db.exec('set role authenticated');
      try { return await run(); } finally { await db.exec('reset role'); }
    };
    const access = (user, conversation = chat) => asMember(user, async () => (await db.query(
      'select public.can_access_conversation($1) as read, public.can_send_message_to_conversation($1) as send', [conversation])).rows[0]);
    const ended = value => db.query('update matches set unmatched_at=$1 where id=$2', [value ? '2026-10-16T12:00:00Z' : null, match]);
    await test('Baseline reproduces ended-match access using previous function', async () => {
      await ended(true); assert.deepEqual(await access(a), { read:true, send:true });
    });
    await db.exec(sql);
    for (const user of [a,b]) {
      await test(`Ended linked match denies read and send for member ${user}`, async () => {
        assert.deepEqual(await access(user), { read:false, send:false });
      });
      await test(`Existing real message/conversation/member RLS hides ended chat for ${user}`, async () => {
        await asMember(user, async () => {
          for (const [table, column] of [['messages','conversation_id'], ['conversations','id'], ['conversation_members','conversation_id']]) {
            assert.equal((await db.query(`select count(*)::int as n from ${table} where ${column}=$1`, [chat])).rows[0].n, 0);
          }
        });
      });
      await test(`Existing insert policy rejects sending after unmatch for ${user}`, async () => {
        await asMember(user, async () => assert.rejects(db.query('insert into messages values ($1,$2,$3,$4,null)',
          [uid(40),chat,user,'Must be rejected']), /row-level security/i));
      });
      await test(`Direct conversation created before the match is also denied for ${user}`, async () => {
        assert.deepEqual(await access(user, requestChat), { read:false, send:false });
      });
    }
    await test('Unrelated service/request conversation remains available', async () => {
      assert.deepEqual(await access(c, serviceChat), { read:true, send:true });
      assert.deepEqual(await access(d, serviceChat), { read:true, send:true });
    });
    await test('Unrelated group conversation is not ended by a pair unmatch', async () => {
      assert.deepEqual(await access(a, group), { read:true, send:true });
    });
    await test('Missing identity and outsider remain denied', async () => {
      assert.deepEqual(await access(null), { read:false, send:false });
      assert.deepEqual(await access(c), { read:false, send:false });
    });
    await test('Rows and messages are preserved, including failed sends', async () => {
      assert.equal((await db.query('select count(*)::int as n from messages')).rows[0].n, 1);
      assert.equal((await db.query('select count(*)::int as n from conversations')).rows[0].n, 4);
    });
    await test('Active match still permits both members', async () => {
      await ended(false);
      assert.deepEqual(await access(a), { read:true, send:true });
      assert.deepEqual(await access(b), { read:true, send:true });
      assert.deepEqual(await access(a, requestChat), { read:true, send:true });
    });
    await test('Block in either direction continues to deny both members', async () => {
      for (const [left,right] of [[a,b],[b,a]]) {
        await db.query('insert into blocks values($1,$2)', [left,right]);
        try { for (const user of [a,b]) assert.deepEqual(await access(user), { read:false, send:false }); }
        finally { await db.exec('delete from blocks'); }
      }
    });
    await test('Deleted and missing conversations are denied', async () => {
      await db.query('update conversations set deleted_at=now() where id=$1', [chat]);
      try { assert.deepEqual(await access(a), { read:false, send:false }); }
      finally { await db.query('update conversations set deleted_at=null where id=$1', [chat]); }
      assert.deepEqual(await access(a, uid(999)), { read:false, send:false });
    });
    await test('Missing or inconsistent linked match fails closed', async () => {
      for (const value of [uid(999), uid(11)]) {
        if (value === uid(11)) await db.query('insert into matches values($1,$2,$3,null)', [value,c,d]);
        await db.query('update conversations set match_id=$1 where id=$2', [value,chat]);
        try { assert.deepEqual(await access(a), { read:false, send:false }); }
        finally { await db.query('update conversations set match_id=$1 where id=$2', [match,chat]); }
      }
    });
    await test('Reapplication is idempotent and rollback restores the previous definition', async () => {
      await ended(true); await db.exec(sql); assert.equal((await access(a)).read, false);
      await db.exec(definition(original, 'can_access_conversation')); assert.equal((await access(a)).read, true);
      await db.exec(sql); assert.equal((await access(a)).read, false);
    });
    await test('Only one access function and schema notification are in the migration', async () => {
      assert.equal((sql.match(/create or replace function/gi) || []).length, 1);
      assert.doesNotMatch(sql, /\b(?:insert into|update public|delete from|grant |revoke |drop |alter )/i);
      assert.match(sql, /stable\s+security definer\s+set search_path = public/i);
    });
  } finally { await db.close(); }
  const report = { at:new Date().toISOString(), scope:'B01 isolated PostgreSQL fixture; not live staging or HTTP signing acceptance',
    migration:file, sha256:createHash('sha256').update(sql).digest('hex'), total:results.length,
    passed:results.filter(item => item.status === 'PASS').length, results };
  const index = process.argv.indexOf('--output');
  if (index >= 0) fs.writeFileSync(path.resolve(process.argv[index + 1]), JSON.stringify(report, null, 2) + '\n', { flag:'wx' });
  console.log(JSON.stringify(report)); if (report.passed !== report.total) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode=1; });
