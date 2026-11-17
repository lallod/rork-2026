const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const file = 'supabase/candidates/c03-admin-profile-search/read.sql';
const sql = fs.readFileSync(file, 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [];
async function main() {
  const db = new PGlite(); await db.waitReady;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; grant usage on schema auth to anon,authenticated;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create type public.user_role as enum ('member','admin','super_admin','service_provider','event_organizer');
      create table public.profiles(user_id uuid primary key,email text,display_name text,role public.user_role,
        status text,verification_status text,completion_score int,is_synthetic_user boolean,
        is_internal_test_account boolean,synthetic_source text,synthetic_batch_id uuid,
        created_at timestamptz,deleted_at timestamptz);
      insert into public.profiles (user_id,email,display_name,role,status,is_synthetic_user,created_at)
        select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
          'fixture'||n||'@example.invalid','Fixture '||n,
          case when n=1 then 'super_admin'::public.user_role else 'member'::public.user_role end,
          'active',false,'2026-01-01'::timestamptz from generate_series(1,1105) n;
      update public.profiles set display_name='Older needle',created_at='2020-01-01' where user_id='${id(1105)}';
      update public.profiles set status='hidden' where user_id='${id(2)}';
      update public.profiles set status='suspended',role='admin' where user_id='${id(3)}';
      update public.profiles set role='admin',deleted_at=now() where user_id='${id(4)}';
      update public.profiles set role='admin',is_synthetic_user=true where user_id='${id(5)}';
      grant select(user_id,display_name) on public.profiles to authenticated;
      alter table public.profiles enable row level security;`);
    await db.exec(fs.readFileSync('supabase/migrations/202607100034_active_real_admin_gate.sql','utf8'));
    const before = (await db.query('select md5(jsonb_agg(to_jsonb(p) order by user_id)::text) hash from public.profiles p')).rows[0].hash;
    await db.exec(sql);
    const query = 'select public.admin_search_profiles($1,$2,$3,$4,$5) result';
    async function request(args = [null,null,null,0,50], actor = id(1), role = 'authenticated') {
      await db.query('begin');
      try {
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [actor ?? '']);
        assert.ok(['authenticated','anon'].includes(role)); await db.query('set local role ' + role);
        return (await db.query(query,args)).rows[0].result;
      } finally { await db.query('rollback'); }
    }
    async function check(name, run) { await run(); results.push({name,status:'PASS'}); }
    await check('one existing eligible admin can search with password-level identity', async () => {
      const value = await request(); assert.equal(value.total,1105); assert.equal(value.rows.length,50);
    });
    await check('status and role filters work without a search term', async () => {
      assert.equal((await request([null,'hidden',null,0,50])).total,1);
      assert.equal((await request([null,'active','super_admin',0,50])).total,1);
    });
    await check('search can find a profile outside the newest 1000', async () => {
      const value = await request(['older needle',null,null,0,50]);
      assert.equal(value.total,1); assert.equal(value.rows[0].user_id,id(1105));
    });
    await check('email and exact UUID searches are protected server reads', async () => {
      assert.equal((await request(['fixture1105@example.invalid',null,null,0,50])).total,1);
      assert.equal((await request([id(1105),null,null,0,50])).total,1);
    });
    await check('SQL pattern characters remain literal data', async () => {
      for(const term of ['%%', "' OR true --", '__']) assert.equal((await request([term,null,null,0,50])).total,0);
    });
    await check('stable paging includes tied timestamps without duplicates', async () => {
      const first=await request([null,null,null,0,100]), second=await request([null,null,null,100,100]);
      assert.equal(new Set([...first.rows,...second.rows].map(row=>row.user_id)).size,200);
      assert.equal(second.total,1105); assert.equal(second.rows[0].user_id,id(101));
    });
    await check('empty result and out-of-range page retain the exact total', async () => {
      assert.deepEqual(await request(['missing fixture',null,null,0,50]),{rows:[],total:0});
      assert.deepEqual(await request([null,null,null,2000,50]),{rows:[],total:1105});
    });
    await check('ordinary, suspended, deleted, synthetic and absent identities are rejected', async () => {
      for(const actor of [id(2),id(3),id(4),id(5),null,id(99999)])
        await assert.rejects(request(undefined,actor),error=>error.code==='42501');
    });
    await check('anonymous role cannot execute the function', async () => {
      await assert.rejects(request(undefined,null,'anon'),error=>error.code==='42501');
    });
    await check('direct private email access is still denied', async () => {
      assert.equal((await db.query("select has_column_privilege('authenticated','public.profiles','email','select') allowed")).rows[0].allowed,false);
    });
    await check('invalid filter and pagination input are rejected', async () => {
      for(const args of [[null,'unknown',null,0,50],[null,null,'owner',0,50],[null,null,null,-1,50],
        [null,null,null,0,0],[null,null,null,0,101],['a'.repeat(81),null,null,0,50]])
        await assert.rejects(request(args),error=>error.code==='22023');
    });
    await check('read-only search leaves profiles unchanged', async () => {
      assert.equal((await db.query('select md5(jsonb_agg(to_jsonb(p) order by user_id)::text) hash from public.profiles p')).rows[0].hash,before);
    });
    console.log(JSON.stringify({status:'PASS',fixtureOnly:true,engine:'PGlite PostgreSQL',candidate:file,
      sha256:createHash('sha256').update(sql).digest('hex'),checks:results.length,results},null,2));
  } finally { await db.close(); }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
