const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { hash } = require('./supabase-stage-chat-package.cjs');
const { CANDIDATE_FILE, CANDIDATE_SHA, POLICY_NAMES, validateCandidate } = require('./a06-report-policy-edges-check.cjs');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('Read candidate has exact hash and only two policy changes', () => {
  assert.equal(hash(fs.readFileSync(CANDIDATE_FILE)), CANDIDATE_SHA);
  const before = { core: { data: [1], policies: [] }, policies: [] }, after = structuredClone(before);
  after.policies = POLICY_NAMES.map(policyname => ({ policyname, tablename: policyname.split('_')[0], permissive: 'RESTRICTIVE', cmd: 'SELECT' }));
  validateCandidate(before, after);
  for (const mutate of [x => x.core.data.push(2), x => x.policies.pop(), x => x.policies[0].cmd = 'ALL', x => x.policies[0].permissive = 'PERMISSIVE']) {
    const changed = structuredClone(after); mutate(changed); assert.throws(() => validateCandidate(before, changed));
  }
});

test('Actual PostgreSQL audience policies compose with existing moderation and ownership', async t => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select coalesce(current_setting('test.admin',true),'')='true' $$;
      create table blocks(a uuid,b uuid);
      create function public.has_block_between(x uuid,y uuid) returns boolean language sql stable security definer as $$
        select exists(select 1 from blocks where (a=x and b=y) or (b=x and a=y)) $$;
      create table posts(id uuid primary key,author_id uuid,visibility text,status text,deleted_at timestamptz,body text);
      create table events(id uuid primary key,organizer_id uuid,visibility text,status text,deleted_at timestamptz,body text);
      alter table posts enable row level security; alter table events enable row level security;
      create policy posts_old on posts for select using (is_admin() or author_id=auth.uid() or (status='approved' and deleted_at is null and not has_block_between(auth.uid(),author_id)));
      create policy events_old on events for select using (is_admin() or organizer_id=auth.uid() or (status='approved' and deleted_at is null));
      create policy posts_write on posts for update using(author_id=auth.uid()) with check(author_id=auth.uid());
      create policy events_write on events for update using(organizer_id=auth.uid()) with check(organizer_id=auth.uid());
      grant usage on schema auth to anon,authenticated,service_role;
      grant select on posts,events to anon,authenticated,service_role;
      grant update on posts,events to authenticated;`);
    await db.exec(fs.readFileSync(CANDIDATE_FILE, 'utf8'));
    const asRole = async (role, actor, admin, work) => {
      await db.query("select set_config('test.uid',$1,false),set_config('test.admin',$2,false)", [actor || '', String(admin)]);
      await db.exec('set role ' + role);
      try { return await work(); } finally { await db.exec('reset role'); }
    };
    for (const [table, field] of [['posts', 'author_id'], ['events', 'organizer_id']]) {
      await db.query(`insert into ${table}(id,${field},visibility,status,body) values($1,$2,'public','approved','Fixture')`, [id(1), id(2)]);
      const read = (actor = id(3), admin = false, role = 'authenticated') => asRole(role, actor, admin, async () => (await db.query(`select count(*)::int as n from ${table}`)).rows[0].n);
      await t.test(table + ': public content remains visible', async () => assert.equal(await read(), 1));
      for (const visibility of ['private', 'followers', '', null]) await t.test(table + ': nonpublic value ' + String(visibility) + ' fails closed for nonowners', async () => {
        await db.query(`update ${table} set visibility=$1`, [visibility]);
        assert.equal(await read(), 0);
        assert.equal(await read(null, false, 'anon'), 0);
        assert.equal(await read(id(2)), 1);
        assert.equal(await read(id(3), true), 1);
        assert.equal(await read(id(3), false, 'service_role'), 1);
      });
      await t.test(table + ': owner can update private target', async () => {
        const changed = await asRole('authenticated', id(2), false, () => db.query(`update ${table} set body='Owner change' returning id`));
        assert.equal(changed.rows.length, 1);
      });
      await db.query(`update ${table} set visibility='public'`);
      for (const pair of [[id(2), id(3)], [id(3), id(2)]]) await t.test(table + ': block direction ' + pair[0] + ' denied', async () => {
        await db.query('insert into blocks(a,b) values($1,$2)', pair);
        assert.equal(await read(), 0); assert.equal(await read(id(2)), 1);
        assert.equal(await read(id(3), true), 1);
        await db.exec('delete from blocks');
      });
      await t.test(table + ': pending/deleted stays hidden, owners retain management', async () => {
        await db.query(`update ${table} set status='pending'`);
        assert.equal(await read(), 0); assert.equal(await read(id(2)), 1);
        await db.query(`update ${table} set status='approved',deleted_at=now()`);
        assert.equal(await read(), 0); assert.equal(await read(id(2)), 1);
      });
    }
    await t.test('Restrictive policies cannot create a grant without existing permissive policy', async () => {
      await db.exec('drop policy posts_old on posts; drop policy events_old on events');
      await db.exec("update posts set visibility='public',status='approved',deleted_at=null; update events set visibility='public',status='approved',deleted_at=null");
      await asRole('authenticated', id(3), false, async () => {
        assert.equal((await db.query('select * from posts')).rows.length, 0);
        assert.equal((await db.query('select * from events')).rows.length, 0);
      });
    });
  } finally { await db.close(); }
});
