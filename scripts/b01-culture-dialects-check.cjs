const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const parser = require('libpg-query');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const EVIDENCE = 'docs/verification/b01-discovery-completion-2026-10-20';
const SOURCE = 'supabase/candidates/b01-incoming-likes/culture-dialects.sql';
const BEFORE = `${EVIDENCE}/staging-preflight.json`;
const OUTPUT = `${EVIDENCE}/culture-dialects-check-v2.json`;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const read = file => fs.readFileSync(file, 'utf8');
const expression = "coalesce(nullif(array_to_string(culture.dialects, ', '), ''), culture.dialect) as dialect";

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['location', 'stmt_location', 'stmt_len'].includes(key))
    .map(([key, child]) => [key, normalize(child)]));
}
function definitionTree(sql) {
  const tree = parser.parseSync(sql);
  assert.equal(tree.stmts.length, 1);
  const definition = tree.stmts[0].stmt.CreateFunctionStmt;
  assert.ok(definition);
  const options = definition.options.map(item => item.DefElem);
  const body = options.find(item => item.defname === 'as').arg.List.items[0].String.sval;
  definition.options = options.filter(item => item.defname !== 'as').sort((a, b) => a.defname.localeCompare(b.defname));
  return normalize({ definition, body: parser.parseSync(body) });
}
async function main() {
  assert.ok(!fs.existsSync(OUTPUT), 'Preserve earlier verification evidence');
  await parser.loadModule();
  const previous = JSON.parse(read(BEFORE));
  const live = previous.helpers.find(item => item.signature === 'public_profile_culture(uuid[])');
  assert.ok(live);
  const candidate = read(SOURCE);
  const results = [];
  const test = async (name, run) => {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  };
  await test('Candidate differs from observed staging function only in dialect expression', () => {
    assert.equal(live.definition.split('culture.dialect,').length, 2);
    // pg_get_functiondef omits the visible public schema on this return type.
    const baseline = live.definition.replace('region kurdish_region,', 'region public.kurdish_region,');
    assert.deepEqual(definitionTree(candidate), definitionTree(baseline.replace('culture.dialect,', expression + ',')));
  });
  const db = new PGlite();
  const filters = loadSource('rork-2026-main/expo/lib/social/discoveryFilters.ts');
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create type public.kurdish_region as enum ('fixture');
      create table public.kurdish_culture_info(
        user_id uuid primary key,region public.kurdish_region,hometown text,dialect text,dialects text[],
        tribe text,traditional_dance text[],favorite_kurdish_food text[],favorite_kurdish_music text[],
        kurdish_values text[],kurdish_heroes text[],mother_tongue_level text,other_languages text[],
        diaspora_generation text,newroz_celebration text,connection_to_homeland text);
      create function public.can_view_public_profile(target uuid) returns boolean language sql stable as
        $$select target <> '${id(3)}'::uuid$$;
    `);
    await db.exec(live.definition);
    await db.exec(`revoke all on function public.public_profile_culture(uuid[]) from public,anon;
      grant execute on function public.public_profile_culture(uuid[]) to authenticated;
      grant usage on schema public,auth to anon,authenticated;`);
    for (const n of [2, 3, 4]) await db.query(`insert into public.kurdish_culture_info
      (user_id,dialect,dialects,other_languages,favorite_kurdish_food,kurdish_values,newroz_celebration)
      values($1,'Sorani',array['Sorani','Kurmanji'],array['Norwegian'],array['private'],array['private'],'private')`, [id(n)]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(1)]);
    const fetch = async ids => (await db.query('select * from public.public_profile_culture($1::uuid[])', [ids])).rows;
    const profile = row => ({ kurdishCulture: { dialect: row.dialect, otherLanguages: row.other_languages } });
    await test('Reproduces observed staging omission: second stored dialect cannot match', async () => {
      const [row] = await fetch([id(2)]);
      assert.equal(row.dialect, 'Sorani');
      assert.equal(filters.matchesDiscoveryFilters(profile(row), filters.readDiscoveryFilters({ dialect: 'Kurmanji' })), false);
    });
    await db.exec('begin');
    await db.exec(candidate);
    await test('Both stored dialects match through actual SQL projection and app filter', async () => {
      const [row] = await fetch([id(2)]);
      assert.equal(row.dialect, 'Sorani, Kurmanji');
      for (const dialect of ['Sorani', 'Kurmanji']) {
        assert.equal(filters.matchesDiscoveryFilters(profile(row), filters.readDiscoveryFilters({ dialect })), true);
      }
      assert.equal(filters.matchesDiscoveryFilters(profile(row), filters.readDiscoveryFilters({ dialect: 'Feyli' })), false);
    });
    for (const [label, value] of [['empty', []], ['null', null]]) {
      await test(`${label} dialect array falls back to legacy singular value`, async () => {
        await db.query('update public.kurdish_culture_info set dialects=$1 where user_id=$2', [value, id(2)]);
        assert.equal((await fetch([id(2)]))[0].dialect, 'Sorani');
      });
    }
    await test('Missing dialect remains missing, not a fabricated match', async () => {
      await db.query('update public.kurdish_culture_info set dialect=null where user_id=$1', [id(2)]);
      assert.equal((await fetch([id(2)]))[0].dialect, null);
    });
    await test('Unrequested and denied profiles are still excluded', async () => {
      assert.deepEqual((await fetch([id(2), id(3)])).map(row => row.user_id), [id(2)]);
      assert.deepEqual(await fetch([]), []);
      assert.deepEqual(await fetch(null), []);
    });
    await test('Retired sensitive fields stay blank and public languages stay available', async () => {
      const [row] = await fetch([id(4)]);
      assert.deepEqual(row.favorite_kurdish_food, []);
      assert.deepEqual(row.kurdish_values, []);
      assert.equal(row.newroz_celebration, null);
      assert.deepEqual(row.other_languages, ['Norwegian']);
      assert.equal(Object.keys(row).length, 15);
    });
    await test('Function ACL remains member-only', async () => {
      const [row] = (await db.query(`select has_function_privilege('anon','public.public_profile_culture(uuid[])','execute') as anon,
        has_function_privilege('authenticated','public.public_profile_culture(uuid[])','execute') as member`)).rows;
      assert.deepEqual(row, { anon: false, member: true });
    });
    await test('No authenticated subject returns no public culture rows', async () => {
      await db.query("select set_config('request.jwt.claim.sub','',false)");
      assert.deepEqual(await fetch([id(2), id(4)]), []);
    });
    await test('Candidate can be rolled back without changing the prior function', async () => {
      await db.exec('rollback');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id(1)]);
      assert.equal((await fetch([id(2)]))[0].dialect, 'Sorani');
    });
  } finally { await db.close(); }
  const evidence = { taskIds: ['A01', 'B01'], at: new Date().toISOString(), mode: 'isolated-postgresql-synthetic-only',
    ok: results.every(item => item.status === 'PASS'), results,
    sources: [SOURCE, BEFORE, 'scripts/b01-culture-dialects-check.cjs', 'rork-2026-main/expo/lib/social/discoveryFilters.ts']
      .map(file => ({ file, sha256: sha(fs.readFileSync(file)) })),
    stagingChanged: false, memberDataRead: false,
    limitation: 'Local synthetic profile visibility helper; real two-member authorization and deployed acceptance remain open.' };
  fs.writeFileSync(OUTPUT, JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ok: evidence.ok, checks: results.length, failed: results.filter(item => item.status !== 'PASS'), evidence: OUTPUT }));
  if (!evidence.ok) process.exitCode = 1;
}
module.exports = { definitionTree, expression };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
