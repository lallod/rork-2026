const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { TABLES, REACTIONS, OLD, NEW, FILE, SOURCE_SHA, validateRun, validateCandidate } = require('./a06-reaction-values-check.cjs');
const { STAGING_REF, STAGING_HOST, hash } = require('./supabase-stage-chat-package.cjs');
const sql = fs.readFileSync(FILE, 'utf8');
const values = (file, name) => {
  const { node, source } = variableInitializer(file, name);
  return evaluate('module.exports = ' + node.getText(source), 'reaction-list.ts');
};

test('Pinned candidate matches the actual picker and both client contracts', () => {
  assert.equal(hash(sql), SOURCE_SHA);
  const picker = values('rork-2026-main/expo/components/PostCard.tsx', 'CLEAN_REACTION_EMOJIS');
  assert.deepEqual(['like', ...Array.from(picker, x => x.type)].sort(), [...REACTIONS].sort());
  assert.deepEqual(Array.from(values('rork-2026-main/expo/lib/api/postReactions.ts', 'REACTIONS')).sort(), [...REACTIONS].sort());
  assert.deepEqual(Array.from(values('rork-2026-main/expo/lib/api/syntheticInteractions.ts', 'ACTIVITY_REACTIONS')).sort(), [...REACTIONS, 'laugh', 'angry'].sort());
});

test('Remote probe accepts only staging rollback with explicit confirmation and verified TLS', () => {
  const env = { SUPABASE_TARGET_PROJECT_REF: STAGING_REF, SUPABASE_TARGET_CONFIRM: STAGING_REF,
    SUPABASE_TARGET_DB_HOST: STAGING_HOST, SUPABASE_TARGET_DB_CA_FILE: __filename };
  assert.equal(validateRun(env, ['--rollback-only']), false);
  assert.equal(validateRun(env, ['--candidate-rollback']), true);
  for (const args of [[], ['--apply'], ['--candidate-rollback', '--apply']]) assert.throws(() => validateRun(env, args));
  for (const patch of [{ SUPABASE_TARGET_PROJECT_REF: 'production' }, { SUPABASE_TARGET_CONFIRM: '' },
    { SUPABASE_TARGET_DB_HOST: 'localhost' }, { SUPABASE_TARGET_DB_CA_FILE: '' }]) {
    assert.throws(() => validateRun({ ...env, ...patch }, ['--candidate-rollback']));
  }
});

test('Candidate scope rejects data, ACL, unrelated schema or missing constraints', () => {
  const before = { data: { rows: 7 }, constraints: [], rpc: [{ definition: 'FUNCTION public.set_beta_synthetic_activity_interaction(' + OLD, acl: 'unchanged' }] };
  const after = structuredClone(before);
  after.rpc[0].definition = after.rpc[0].definition.replace(OLD, NEW);
  after.constraints = TABLES.slice(0, 5).map(relname => ({ relname, conname: relname + '_reaction_value_check', convalidated: true }));
  validateCandidate(before, after);
  for (const change of [x => x.data.rows++, x => x.rpc[0].acl = 'public', x => x.constraints.pop(),
    x => x.constraints[0].convalidated = false, x => x.constraints[0].relname = 'profiles',
    x => x.rpc[0].definition += 'other change']) {
    const changed = structuredClone(after); change(changed); assert.throws(() => validateCandidate(before, changed));
  }
});

test('Probe requires independent rollback readback and creates no admin', () => {
  const source = fs.readFileSync(require.resolve('./a06-reaction-values-check.cjs'), 'utf8');
  assert.match(source, /snapshot\(observer\)/);
  assert.match(source, /result.afterFingerprint===result.beforeFingerprint/);
  assert.match(source, /Object.values\(result.residue\).every\(n=>n===0\)/);
  assert.match(source, /hash\(sql\),SOURCE_SHA/);
  assert.match(source, /role='member'/);
  assert.doesNotMatch(source, /query\(['"]commit['"]\)/i);
  assert.doesNotMatch(source, /role='(?:admin|super_admin)'/);
});

test('Actual SQL validates ordinary and AI stored values without silently rewriting history', async t => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth;
      create function auth.uid() returns uuid language sql as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;
      create function public.require_real_active_profile(uuid,text) returns void language sql as $$ select $$;
      create function public.is_visible_beta_synthetic_activity(uuid,text) returns boolean language sql as $$ select true $$;
      create table beta_synthetic_activities(id uuid primary key, activity_type text);
      create table beta_synthetic_activity_interactions(activity_id uuid,user_id uuid,interaction_type text,reaction text,updated_at timestamptz,
        primary key(activity_id,user_id,interaction_type));`);
    for (const table of TABLES.slice(0, 4)) await db.exec(`create table ${table}(id int primary key,reaction text not null default 'like')`);
    await db.exec("insert into post_reactions values(1,'invalid')");
    await db.exec('begin');
    await assert.rejects(() => db.exec(sql), e => e.code === '23514');
    await db.exec('rollback');
    assert.equal((await db.query('select reaction from post_reactions')).rows[0].reaction, 'invalid');
    await db.exec('delete from post_reactions');
    await db.exec(sql);
    for (const table of TABLES.slice(0, 4)) {
      for (const value of table === 'post_reactions' ? REACTIONS : ['like']) await t.test(table + ': stores ' + value, async () => {
        await db.query(`insert into ${table} values(1,$1) on conflict(id) do update set reaction=excluded.reaction`, [value]);
        assert.equal((await db.query(`select reaction from ${table}`)).rows[0].reaction, value);
      });
      for (const value of ['', 'invalid', ' LIKE ', null, ...(table === 'post_reactions' ? ['laugh','angry'] : ['love'])]) await t.test(table + ': rejects ' + JSON.stringify(value), async () => {
        for (const statement of [`insert into ${table} values(2,$1)`, `update ${table} set reaction=$1 where id=1`]) {
          await assert.rejects(() => db.query(statement, [value]), e => e.code === (value === null ? '23502' : '23514'));
        }
      });
    }
    const target = '00000000-0000-4000-8000-000000000002';
    await db.query("insert into beta_synthetic_activities values($1,'post')", [target]);
    for (const value of [...REACTIONS,'laugh','angry',' LOVE ']) await t.test('RPC preserves normalized reaction: ' + value, async () => {
      const result = await db.query("select public.set_beta_synthetic_activity_interaction($1,'like',true,$2) as result", [target,value]);
      assert.equal(result.rows[0].result.reaction,value.trim().toLowerCase());
    });
    for (const [action,value] of [['like',null],['like','invalid'],['save','like'],['view','wow'],['rsvp','love']]) await t.test('AI check rejects ' + action + '/' + value, async () => {
      await assert.rejects(() => db.query('insert into beta_synthetic_activity_interactions values($1,$1,$2,$3,now())', [target,action,value]), e => e.code === '23514');
    });
    const unlike = await db.query("select public.set_beta_synthetic_activity_interaction($1,'like',false,'like') as result", [target]);
    assert.equal(unlike.rows[0].result.reaction, null);
    assert.equal(unlike.rows[0].result.enabled, false);
  } finally { await db.close(); }
});
