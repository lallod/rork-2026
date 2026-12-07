const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { FILE, SOURCE_SHA, TARGETS, validateRun, validateCandidate } = require('./a06-reaction-targets-check.cjs');
const { STAGING_REF, STAGING_HOST, hash } = require('./supabase-stage-chat-package.cjs');
const sql = fs.readFileSync(FILE, 'utf8');

test('Only exact candidate and explicit staging rollback modes are permitted', () => {
  assert.equal(hash(sql), SOURCE_SHA);
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  assert.equal(validateRun(env, ['--candidate-rollback']), true);
  assert.equal(validateRun(env, ['--rollback-only']), false);
  for (const args of [[], ['--apply'], ['--candidate-rollback', '--apply']]) assert.throws(() => validateRun(env, args));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' },
    { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) assert.throws(() => validateRun({ ...env, ...patch }, ['--candidate-rollback']));
});

test('Probe cannot commit and requires independent unchanged-state readback', () => {
  const source = fs.readFileSync(require.resolve('./a06-reaction-targets-check.cjs'), 'utf8');
  assert.doesNotMatch(source, /query\(['"]commit['"]\)/i);
  for (const text of ['snapshot(observer)', 'result.afterFingerprint === result.beforeFingerprint',
    'Object.values(result.residue).every(n => n === 0)', 'validateCandidate(before, state, sql)', 'validateApplied(before.core']) assert.ok(source.includes(text), text);
});

test('Actual SQL guards parent boundaries, lifecycle changes and own removal', async t => {
  const db = new PGlite();
  const actor = '00000000-0000-4000-8000-000000000001', owner = '00000000-0000-4000-8000-000000000002';
  const childOwner = '00000000-0000-4000-8000-000000000003', target = '00000000-0000-4000-8000-000000000004';
  try {
    await db.exec(`create table profiles(user_id uuid primary key,active boolean default true,visible boolean default true);
      create table blocks(blocker_id uuid,blocked_id uuid);
      create function public.is_real_active_profile(uuid) returns boolean language sql as $$select exists(select 1 from profiles where user_id=$1 and active)$$;
      create function public.require_real_active_profile(uuid,text) returns void language plpgsql as $$begin if not public.is_real_active_profile($1) then raise exception 'Inactive actor';end if;end;$$;
      create function public.has_block_between(uuid,uuid) returns boolean language sql as $$select exists(select 1 from blocks where (blocker_id=$1 and blocked_id=$2) or (blocker_id=$2 and blocked_id=$1))$$;
      create function public.can_view_public_profile(uuid,uuid) returns boolean language sql as $$select exists(select 1 from profiles where user_id=$1 and visible and active) and not public.has_block_between($1,$2)$$;
      create table posts(id uuid primary key,author_id uuid,visibility text default 'public',status text default 'approved',deleted_at timestamptz);
      create table post_comments(id uuid primary key,post_id uuid,author_id uuid,status text default 'approved',deleted_at timestamptz);
      create table stories(id uuid primary key,author_id uuid,status text default 'approved',deleted_at timestamptz,expires_at timestamptz default now()+interval '1 day');
      create table questions(id uuid primary key,author_id uuid,status text default 'approved',deleted_at timestamptz,is_anonymous boolean default false);
      create table answers(id uuid primary key,question_id uuid,author_id uuid,status text default 'approved',deleted_at timestamptz);`);
    for (const [table, column] of TARGETS) await db.exec(`create table ${table}(${column} uuid,user_id uuid,reaction text,primary key(${column},user_id));`);
    await db.exec(sql);
    const reset = async () => {
      for (const [table] of TARGETS) await db.exec(`delete from ${table}`);
      await db.exec('delete from blocks;delete from profiles;delete from post_comments;delete from posts;delete from stories;delete from answers;delete from questions;');
      for (const id of [actor, owner, childOwner]) await db.query('insert into profiles(user_id) values($1)', [id]);
      await db.query('insert into posts(id,author_id) values($1,$2)', [target, owner]);
      await db.query('insert into post_comments(id,post_id,author_id) values($1,$1,$2)', [target, childOwner]);
      await db.query('insert into stories(id,author_id) values($1,$2)', [target, owner]);
      await db.query('insert into questions(id,author_id) values($1,$2)', [target, owner]);
      await db.query('insert into answers(id,question_id,author_id) values($1,$1,$2)', [target, childOwner]);
    };
    for (const [table, column, targetTable, key] of TARGETS) {
      const insert = (user = actor) => db.query(`insert into ${table}(${column},user_id,reaction) values($1,$2,'like')`, [target, user]);
      const cases = [
        ['inactive actor', () => db.query('update profiles set active=false where user_id=$1', [actor])],
        ['inactive target author', () => db.query('update profiles set active=false where user_id=$1', [key === 'comment' || key === 'answer' ? childOwner : owner])],
        ['deleted target', () => db.exec(`update ${targetTable} set deleted_at=now()`) ],
        ['hidden target', () => db.exec(`update ${targetTable} set status='hidden'`) ],
      ];
      for (const blockedOwner of key === 'comment' || key === 'answer' ? [owner, childOwner] : [owner]) {
        for (const reverse of [false, true]) cases.push([`block ${blockedOwner}/${reverse}`, () => db.query('insert into blocks values($1,$2)', reverse ? [blockedOwner, actor] : [actor, blockedOwner])]);
      }
      if (key === 'post' || key === 'comment') cases.push(['private parent', () => db.exec("update posts set visibility='private'")]);
      if (key === 'comment' || key === 'answer') {
        cases.push(['deleted parent', () => db.exec(`update ${key === 'comment' ? 'posts' : 'questions'} set deleted_at=now()`)]);
        cases.push(['inactive parent author', () => db.query('update profiles set active=false where user_id=$1', [owner])]);
      }
      if (key === 'story') cases.push(['expired story', () => db.exec("update stories set expires_at=now()-interval '1 second'")]);
      if (key === 'story' || key === 'comment') cases.push(['nonpublic author', () => db.query('update profiles set visible=false where user_id=$1', [key === 'comment' ? childOwner : owner])]);
      await t.test(table + ': public insertion and reaction-only update', async () => {
        await reset(); await insert(); await db.exec(`update ${table} set reaction='like'`);
        assert.equal((await db.query(`select count(*)::int as n from ${table}`)).rows[0].n, 1);
      });
      for (const [name, change] of cases) await t.test(table + ': ' + name, async () => {
        await reset(); await change(); await assert.rejects(() => insert(), e => e.code === 'P0001');
        await reset(); await insert(); await change();
        await assert.rejects(() => db.exec(`update ${table} set reaction='like'`), e => e.code === 'P0001');
        await db.exec(`delete from ${table}`);
        assert.equal((await db.query(`select count(*)::int as n from ${table}`)).rows[0].n, 0);
      });
    }
    await t.test('Post owner retains own approved private-post reaction', async () => {
      await reset(); await db.exec("update posts set visibility='private'");
      await db.query('insert into post_reactions values($1,$2,\'like\')', [target, owner]);
    });
    await t.test('Public anonymous question can still receive answer reactions', async () => {
      await reset(); await db.exec('update questions set is_anonymous=true');
      await db.query('insert into answer_reactions values($1,$2,\'like\')', [target, actor]);
    });
  } finally { await db.close(); }
});

test('Candidate validator rejects unrelated changes and preserves reporting/ACL/policies', () => {
  const before = JSON.parse(fs.readFileSync('docs/verification/a06-reaction-targets-2026-09-29/baseline/before.json', 'utf8'));
  const after = structuredClone(before);
  for (const row of after.functions) {
    const start = sql.indexOf(`create or replace function public.${row.proname}()`);
    if (start < 0) continue;
    const bodyStart = sql.indexOf('as $$\n', start) + 6, bodyEnd = sql.indexOf('$$;', bodyStart);
    row.definition = `CREATE OR REPLACE FUNCTION public.${row.proname}()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$\n${sql.slice(bodyStart, bodyEnd)}$function$\n`;
  }
  for (const row of after.triggers) if (row.tgname.endsWith('_visible_target_guard')) {
    const column = TARGETS.find(t => t[0] === row.relname)[1];
    row.definition = row.definition.replace(`UPDATE OF ${column}, user_id`, 'UPDATE');
  }
  validateCandidate(before, after, sql);
  for (const change of [s => s.policies.pop(), s => s.functions[0].acl = 'public', s => s.triggers.pop(), s => s.functions[0].definition += '\n']) {
    const copy = structuredClone(after); change(copy); assert.throws(() => validateCandidate(before, copy, sql));
  }
  assert.throws(() => validateCandidate(before, after, sql + '\n'));
});
