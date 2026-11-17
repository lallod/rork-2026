const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const migration = 'supabase/migrations/202611040009_event_host_checkin.sql';
const id = n => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`, A = id(1), B = id(2), E = id(3), T = '2026-11-04T10:00:00.000Z';
const results = [], test = async (name, work) => { try { await work(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
async function fixture() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    grant usage on schema auth,public to anon,authenticated,service_role;
    create table profiles(user_id uuid primary key,display_name text,status text default 'active',deleted_at timestamptz,is_synthetic_user boolean default false,is_internal_test_account boolean default false,completion_score integer default 100,profile_completed_at timestamptz default now());
    create table events(id uuid primary key,organizer_id uuid references profiles(user_id) on delete cascade,title text,status text,capacity integer,deleted_at timestamptz,starts_at timestamptz);
    create table event_rsvps(event_id uuid references events on delete cascade,user_id uuid references profiles(user_id) on delete cascade,status text default 'going',created_at timestamptz default clock_timestamp(),primary key(event_id,user_id));
    alter table event_rsvps enable row level security;
    create policy own_rsvp on event_rsvps to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
    grant select,insert,update,delete on event_rsvps to authenticated;
    insert into profiles(user_id,display_name) values('${A}','Owner'),('${B}','Guest');
    insert into events values('${E}','${A}','Neutral event','approved',50,null,'2099-01-01');
    insert into event_rsvps(event_id,user_id,created_at) values('${E}','${B}','${T}');`);
  const active = fs.readFileSync('supabase/migrations/202608150004_internal_test_account_integrity.sql','utf8').match(/create or replace function public\.is_real_active_profile\([\s\S]*?\$\$;/i)[0];
  await db.exec(active); await db.exec(fs.readFileSync(migration,'utf8'));
  let serial = 0;
  const scoped = async work => { await db.exec('begin'); try { return await work(); } finally { await db.exec('rollback'); } };
  const asUser = async (work, user = A, role = 'authenticated') => {
    const sp = 'actor_' + ++serial; await db.exec('savepoint ' + sp);
    try { await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user || '']); await db.exec('set local role ' + role); const value = await work(); await db.exec('reset role;release savepoint ' + sp); return value; }
    catch (error) { await db.exec('rollback to savepoint ' + sp + ';release savepoint ' + sp); throw error; }
  };
  const read = (user = A, after = null, role = 'authenticated') => asUser(async () => (await db.query('select get_event_host_attendance($1,$2) v',[E,after])).rows[0].v,user,role);
  const write = (overrides = {}, actor = A, role = 'authenticated') => asUser(async () => (await db.query('select set_event_guest_checkin($1,$2,$3,$4,$5,$6) v',Object.values({ event:E,user:B,created:T,revision:0,checked:true,action:id(4),...overrides }))).rows[0].v,actor,role);
  const snapshot = async () => (await db.query('select to_jsonb(r) value from event_rsvps r order by event_id,user_id')).rows;
  return { db, scoped, asUser, read, write, snapshot };
}
async function main() {
  const f = await fixture(), {db,scoped,asUser,read,write,snapshot}=f;
  try {
    const initial=await snapshot();
    await test('Owner reads stored attendance without contact data',()=>scoped(async()=>{const p=await read();assert.equal(p.going,1);assert.equal(p.checkedIn,0);assert.equal(p.guests[0].name,'Guest');assert.deepEqual(Object.keys(p.guests[0]).sort(),['userId','name','createdAt','checkedInAt','revision','available'].sort());}));
    await test('Check-in persists and changes neither RSVP nor capacity',()=>scoped(async()=>{const r=await write();assert(r.checkedInAt);assert.equal(r.revision,1);assert.equal((await read()).checkedIn,1);assert.equal((await read()).going,1);assert.equal((await read()).capacity,50);assert.equal((await snapshot())[0].value.status,'going');}));
    await test('Identical replay returns identical receipt without a second revision',()=>scoped(async()=>{const r=await write(),before=await snapshot();assert.deepEqual(await write(),r);assert.deepEqual(await snapshot(),before);}));
    await test('Undo is persisted and stale check-in cannot undo it',()=>scoped(async()=>{await write();const r=await write({revision:1,checked:false,action:id(5)});assert.equal(r.checkedInAt,null);assert.equal(r.revision,2);await assert.rejects(write(),e=>e.code==='PT409');assert.equal((await read()).checkedIn,0);}));
    await test('Independent stale actions cannot overwrite the winner',()=>scoped(async()=>{await write();const before=await snapshot();await assert.rejects(write({action:id(6)}),e=>e.code==='PT409');assert.deepEqual(await snapshot(),before);}));
    await test('Reused action ID cannot be changed into another operation',()=>scoped(async()=>{await write();await assert.rejects(write({revision:1,checked:false}),e=>e.code==='PT409');}));
    for(const actor of [null,B]) await test('Foreign or missing actor cannot read or change: '+actor,()=>scoped(async()=>{await assert.rejects(read(actor),e=>e.code==='42501');await assert.rejects(write({},actor),e=>e.code==='42501');assert.deepEqual(await snapshot(),initial);}));
    for(const role of ['anon','service_role']) await test('No RPC permission for '+role,()=>scoped(async()=>{await assert.rejects(read(A,null,role),e=>e.code==='42501');await assert.rejects(write({},A,role),e=>e.code==='42501');}));
    for(const status of ['pending','hidden','rejected']) await test('Unapproved event cannot accept check-in: '+status,()=>scoped(async()=>{await db.query('update events set status=$1',[status]);await assert.rejects(write(),e=>e.code==='42501');if(status==='pending')assert.equal((await read()).status,'pending');else await assert.rejects(read(),e=>e.code==='42501');}));
    await test('Deleted event cannot be read or changed',()=>scoped(async()=>{await db.exec('update events set deleted_at=now()');await assert.rejects(read(),e=>e.code==='42501');await assert.rejects(write(),e=>e.code==='42501');}));
    for(const field of ["status='hidden'",'deleted_at=now()','is_synthetic_user=true','is_internal_test_account=true','completion_score=20','profile_completed_at=null']) await test('Unavailable owner refused: '+field,()=>scoped(async()=>{await db.exec('update profiles set '+field+` where user_id='${A}'`);await assert.rejects(read(),e=>e.code==='42501');await assert.rejects(write(),e=>e.code==='42501');}));
    await test('Unavailable guest name is hidden and check-in refused',()=>scoped(async()=>{await db.query("update profiles set status='hidden' where user_id=$1",[B]);const p=await read();assert.equal(p.guests[0].name,null);assert.equal(p.guests[0].available,false);await assert.rejects(write(),e=>e.code==='42501');}));
    await test('Organizer cannot check themselves in',()=>scoped(async()=>{await db.query('insert into event_rsvps(event_id,user_id)values($1,$2)',[E,A]);await assert.rejects(write({user:A}),e=>e.code==='42501');}));
    for(const field of ["checkin_at=now()",'checkin_revision=1',`checkin_action_id='${id(9)}'`,`checkin_actor_id='${A}'`]) await test('Member cannot forge check-in metadata: '+field,()=>scoped(async()=>{await assert.rejects(asUser(()=>db.exec('update event_rsvps set '+field),B),e=>e.code==='42501');assert.deepEqual(await snapshot(),initial);}));
    await test('Member insert cannot forge check-in',()=>scoped(async()=>{await db.exec('delete from event_rsvps');await assert.rejects(asUser(()=>db.query('insert into event_rsvps(event_id,user_id,checkin_at)values($1,$2,now())',[E,B]),B),e=>e.code==='42501');}));
    await test('Existing member upsert keeps host check-in unchanged',()=>scoped(async()=>{await write();const before=await snapshot();await asUser(()=>db.query("insert into event_rsvps(event_id,user_id,status)values($1,$2,'going')on conflict(event_id,user_id)do update set status=excluded.status",[E,B]),B);assert.deepEqual(await snapshot(),before);}));
    await test('Cancellation clears check-in and invalidates old receipt',()=>scoped(async()=>{await write();await asUser(()=>db.exec("update event_rsvps set status='not_going'"),B);assert.equal((await read()).checkedIn,0);assert.equal((await snapshot())[0].value.checkin_at,null);await assert.rejects(write(),e=>e.code==='PT409');}));
    await test('Leave/rejoin cannot be changed by an old request',()=>scoped(async()=>{await asUser(()=>db.exec('delete from event_rsvps'),B);await asUser(()=>db.query('insert into event_rsvps(event_id,user_id)values($1,$2)',[E,B]),B);await assert.rejects(write(),e=>e.code==='PT409');}));
    await test('Profile deletion cascades RSVP and its check-in metadata',()=>scoped(async()=>{await write();await db.query('delete from profiles where user_id=$1',[B]);assert.equal((await snapshot()).length,0);}));
    await test('Paged guest list has no duplicates or missing final row',()=>scoped(async()=>{for(let n=10;n<75;n++){await db.query('insert into profiles(user_id,display_name)values($1,$2)',[id(n),'Guest '+n]);await db.query('insert into event_rsvps(event_id,user_id)values($1,$2)',[E,id(n)]);}const found=[],pages=[];let cursor=null;do{const p=await read(A,cursor);pages.push(p.guests.length);found.push(...p.guests.map(g=>g.userId));cursor=p.nextCursor;}while(cursor);assert.deepEqual(pages,[30,30,6]);assert.equal(new Set(found).size,66);assert.equal(found.length,66);}));
    for(const key of ['event','user','created','revision','checked','action']) await test('Null '+key+' rejected before write',()=>scoped(async()=>{await assert.rejects(write({[key]:null}),e=>e.code==='22023');assert.deepEqual(await snapshot(),initial);}));
    await test('Empty/unlimited event returns accurate zeroes',()=>scoped(async()=>{await db.exec('delete from event_rsvps;update events set capacity=null');const p=await read();assert.equal(p.going,0);assert.equal(p.checkedIn,0);assert.equal(p.nextCursor,null);assert.equal(p.capacity,null);assert.deepEqual(p.guests,[]);}));
    await test('All functions have an empty fixed search path; trigger is invoker',async()=>{const rows=(await db.query("select proname,prosecdef,proconfig from pg_proc where proname in('guard_event_checkin_authority','get_event_host_attendance','get_event_host_guest','set_event_guest_checkin')")).rows;assert.equal(rows.length,4);for(const r of rows){assert.deepEqual(r.proconfig,['search_path=""']);assert.equal(r.prosecdef,r.proname!=='guard_event_checkin_authority');}});
    await test('All test mutations rolled back',async()=>assert.deepEqual(await snapshot(),initial));
  } finally {await db.close();}
  const report={at:new Date().toISOString(),taskId:'B01',screenId:'S14',status:results.every(r=>r.status==='PASS')?'PASS':'FAIL',total:results.length,results};
  const i=process.argv.indexOf('--out');if(i>=0){const target=path.resolve(process.argv[i+1]);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n');}console.log(JSON.stringify(report,null,2));if(report.status!=='PASS')process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
module.exports={fixture,migration,A,B,E,T,id};
