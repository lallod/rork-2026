const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const { snapshot } = require('./c05-worker-rejection-acceptance.cjs');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const OUT = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20');
const TARGET = 'jajzwkfwuoxkvisvznet';
const PREFIX = 'hosted-pagination-culture-v2';
const id = n => `b0100020-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = Array.from({ length: 46 }, (_, i) => id(i + 1));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => fs.writeFileSync(path.join(OUT, `${PREFIX}-${name}.json`),
  JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const asJson = value => JSON.parse(JSON.stringify(value));
const relations = ['auth.users', 'public.profiles', 'public.user_locations',
  'public.profile_photos', 'public.user_legal_consents', 'public.kurdish_culture_info', 'public.dating_actions'];

async function main() {
  assert.deepEqual(process.argv.slice(2), ['--rollback-only']);
  assert(!fs.existsSync(path.join(OUT, `${PREFIX}-started.json`)), 'Preserve completed or uncertain attempts');
  const previous = JSON.parse(fs.readFileSync(path.join(OUT, 'hosted-pagination-culture-result.json'), 'utf8'));
  assert(previous.rolledBack && previous.unchanged && !previous.committed);
  assert.equal(previous.failure?.code, '42804', 'Only the reviewed fixture enum-cast failure may be retried');
  const before = await snapshot();
  const db = connection();
  const checks = [];
  let begun = false;
  let rolledBack = false;
  let failure = null;
  let definitions = [];
  let triggers = [];
  let pageSizes = [];
  const { parseIncomingLikes } = loadSource('rork-2026-main/expo/lib/api/incomingLikes.ts', {
    imports: {
      '@/lib/supabase/client': {},
      './publicationAccount': {},
      './profiles': {},
    },
  });
  const filters = loadSource('rork-2026-main/expo/lib/social/discoveryFilters.ts');
  try {
    await db.connect();
    await db.query('begin isolation level serializable');
    begun = true;
    await db.query("set local statement_timeout='10s'; set local lock_timeout='2s'; set local idle_in_transaction_session_timeout='30s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: TARGET, environment: 'staging' }]);
    assert.equal((await db.query('select count(*)::int n from auth.users where id=any($1::uuid[])', [ids])).rows[0].n, 0);
    assert.equal((await db.query('select count(*)::int n from public.profiles where user_id=any($1::uuid[])', [ids])).rows[0].n, 0);
    definitions = (await db.query(`select oid::regprocedure::text signature,prosrc,proacl,proconfig
      from pg_proc where oid=any($1::regprocedure[]) order by 1`,
    [['public.my_incoming_dating_likes(timestamptz,uuid)', 'public.public_profile_culture(uuid[])']])).rows;
    assert.equal(definitions.length, 2);
    triggers = (await db.query(`select t.tgrelid::regclass::text relation,pg_get_triggerdef(t.oid) definition,
      pg_get_functiondef(p.oid) body from pg_trigger t join pg_proc p on p.oid=t.tgfoid
      where not t.tgisinternal and t.tgrelid=any($1::regclass[]) order by 1,2`, [relations])).rows;
    assert(triggers.every(t => !/\b(http|net|dblink|pg_notify|cron)\b/i.test(t.body)), 'External trigger requires review');
    assert(!triggers.some(t => t.relation === 'profiles' && /\bDELETE\b/.test(t.definition)),
      'Fixture-only replacement requires no profile DELETE triggers');
    const interests = (await db.query(`select distinct o.label from public.profile_options o
      join public.profile_option_groups g on g.slug=o.group_slug
      where o.active and g.active and o.group_slug like 'interest_%' order by o.label limit 3`)).rows.map(r => r.label);
    assert.equal(interests.length, 3);
    save('started', { taskId: 'B01', at: new Date().toISOString(), projectRef: TARGET,
      mode: 'Single serializable transaction, always ROLLBACK, no COMMIT path',
      fixtureProfiles: 46, actualAuthSessions: false, authPasswordsOrIdentitiesCreated: false,
      scriptSha256: sha(fs.readFileSync(__filename)), baselineSha256: sha(JSON.stringify(before)),
      definitionsSha256: sha(JSON.stringify(definitions)), triggersSha256: sha(JSON.stringify(triggers)) });

    // These uncommitted identities have no password, provider identity, session, or real email.
    await db.query(`insert into auth.users(id,email,raw_user_meta_data)
      select value,'b01-rollback-'||ordinality||'@example.invalid',
        jsonb_build_object('display_name','B01 rollback fixture '||ordinality)
      from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [ids]);
    // Replace only the just-created incomplete fixture rows, avoiding status UPDATE cleanup triggers.
    const deleted = await db.query('delete from public.profiles where user_id=any($1::uuid[])', [ids]);
    assert.equal(deleted.rowCount, 46);
    await db.query(`insert into public.profiles(user_id,display_name,gender,birthday,bio,about,
        interests,role,status,profile_completed_at,completion_score,profile_visibility)
      select value,'B01 rollback fixture '||ordinality,'man','1990-01-01',
        'FICTIONAL B01 TRANSACTION FIXTURE. Never committed.',
        'Fictional pagination test only. This profile does not represent a person.',
        $2::text[],'member','active',now(),100,'everyone'
      from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [ids, interests]);
    await db.query(`insert into public.user_locations(user_id,city,country,latitude,longitude)
      select value,'Berlin','Germany',52.52,13.405 from unnest($1::uuid[]) value`, [ids]);
    await db.query(`insert into public.profile_photos(user_id,is_primary,status,external_url)
      select value,true,'approved','https://example.invalid/b01-rollback-photo.png'
      from unnest($1::uuid[]) value`, [ids]);
    await db.query(`insert into public.user_legal_consents(user_id,subject_hash,policy_id,policy_type,
        policy_version,policy_title,policy_checksum,source,evidence)
      select value,encode(sha256(convert_to(value::text,'UTF8')),'hex'),p.id,p.policy_type,
        p.version,p.title,p.checksum,'reconsent',
        '{"fixture":"B01 transaction only; not actual legal acceptance; never committed"}'::jsonb
      from unnest($1::uuid[]) value cross join public.legal_policy_versions p
      where p.status='current' and p.required and p.locale='en'`, [ids]);
    assert.equal((await db.query(`select count(*)::int n from public.profiles
      where user_id=any($1::uuid[]) and public.is_public_dating_profile(user_id)`, [ids])).rows[0].n, 46);
    checks.push({ name: 'All 46 transaction-only profiles pass installed full eligibility helpers', status: 'PASS' });
    await db.query(`insert into public.dating_actions(actor_id,target_id,action,created_at)
      select value,$2::uuid,(case when ordinality%2=0 then 'like' else 'superlike' end)::public.dating_action_type,
        '2026-10-01T12:00:00Z'::timestamptz - (ordinality/8)*interval '1 second'
      from unnest($1::uuid[]) with ordinality fixture(value,ordinality)`, [ids.slice(1), ids[0]]);

    async function memberRead(sql, params = []) {
      await db.query('savepoint member_read');
      try {
        await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
          [ids[0], JSON.stringify({ sub: ids[0], role: 'authenticated' })]);
        await db.query('set local role authenticated');
        assert.equal((await db.query('select auth.uid() subject')).rows[0].subject, ids[0]);
        return asJson((await db.query(sql, params)).rows);
      } finally {
        await db.query('rollback to savepoint member_read');
        await db.query('release savepoint member_read');
      }
    }
    const incoming = cursor => memberRead('select * from public.my_incoming_dating_likes($1,$2)',
      [cursor?.createdAt ?? null, cursor?.profileId ?? null]);
    const expected = (await db.query(`select actor_id from public.dating_actions
      where target_id=$1 order by created_at desc,actor_id desc`, [ids[0]])).rows.map(r => r.actor_id);
    let cursor = null;
    const seen = [];
    const rawSizes = [];
    for (let pageNumber = 0; pageNumber < 4; pageNumber++) {
      const rows = await incoming(cursor);
      rawSizes.push(rows.length);
      const page = parseIncomingLikes(rows, ids[0]);
      pageSizes.push(page.items.length);
      seen.push(...page.items.map(row => row.profileId));
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    assert.deepEqual(rawSizes, [21, 21, 5]);
    assert.deepEqual(pageSizes, [20, 20, 5]);
    assert.deepEqual(seen, expected);
    assert.equal(new Set(seen).size, 45);
    assert.equal(cursor, null);
    checks.push({ name: 'Installed RPC plus actual app parser yields pages 20/20/5, no gaps or duplicates', status: 'PASS' });
    checks.push({ name: 'Equal timestamps are ordered by UUID across page boundaries', status: 'PASS' });
    const last = (await db.query('select created_at,actor_id from public.dating_actions where actor_id=$1 and target_id=$2',
      [expected.at(-1), ids[0]])).rows[0];
    assert.deepEqual(await incoming({ createdAt: last.created_at.toISOString(), profileId: last.actor_id }), []);
    checks.push({ name: 'Cursor after final row yields an empty terminal page', status: 'PASS' });
    const firstPage = parseIncomingLikes(await incoming(null), ids[0]);
    await db.query('savepoint changed_page');
    await db.query("update public.dating_actions set created_at='2026-10-02T12:00:00Z' where actor_id=$1 and target_id=$2",
      [expected[0], ids[0]]);
    await db.query('delete from public.dating_actions where actor_id=$1 and target_id=$2', [expected[22], ids[0]]);
    const changed = parseIncomingLikes(await incoming(firstPage.nextCursor), ids[0]);
    assert.deepEqual(asJson(changed.items.map(row => row.profileId)), expected.slice(20).filter(value => value !== expected[22]).slice(0, 20));
    checks.push({ name: 'An updated head and withdrawn later row do not shift or repeat the cursor page', status: 'PASS' });
    await db.query('rollback to savepoint changed_page');
    await db.query('release savepoint changed_page');

    await db.query(`insert into public.kurdish_culture_info(user_id,dialect,dialects,other_languages,
        favorite_kurdish_food,kurdish_values,newroz_celebration)
      values($1,'Sorani',array['Sorani','Kurmanji'],array['Norwegian'],array['private fixture'],
        array['private fixture'],'private fixture')`, [ids[1]]);
    const readCulture = () => memberRead('select * from public.public_profile_culture($1::uuid[])', [[ids[1]]]);
    const [culture] = await readCulture();
    assert.equal(culture.dialect, 'Sorani, Kurmanji');
    const profile = { kurdishCulture: { dialect: culture.dialect, otherLanguages: culture.other_languages } };
    for (const dialect of ['Sorani', 'Kurmanji']) {
      assert.equal(filters.matchesDiscoveryFilters(profile, filters.readDiscoveryFilters({ dialect })), true);
    }
    assert.equal(filters.matchesDiscoveryFilters(profile, filters.readDiscoveryFilters({ dialect: 'Feyli' })), false);
    checks.push({ name: 'Both stored dialects survive installed SQL projection and match actual app filter code', status: 'PASS' });
    assert.deepEqual(culture.favorite_kurdish_food, []);
    assert.deepEqual(culture.kurdish_values, []);
    assert.equal(culture.newroz_celebration, null);
    assert.deepEqual(culture.other_languages, ['Norwegian']);
    checks.push({ name: 'Private culture fields remain blank while public languages remain available', status: 'PASS' });
    await db.query("update public.kurdish_culture_info set dialects='{}' where user_id=$1", [ids[1]]);
    assert.equal((await readCulture())[0].dialect, 'Sorani');
    checks.push({ name: 'Empty dialect array retains legacy singular fallback on installed function', status: 'PASS' });
    await db.query('update public.kurdish_culture_info set dialect=null where user_id=$1', [ids[1]]);
    assert.equal((await readCulture())[0].dialect, null);
    checks.push({ name: 'Missing dialect remains missing instead of a fabricated match', status: 'PASS' });
    await db.query('rollback');
    rolledBack = true;
  } catch (error) {
    failure = { name: error.name, code: error.code ?? null, message: error.message };
  } finally {
    if (begun && !rolledBack) {
      await db.query('rollback');
      rolledBack = true;
    }
    await db.end();
  }
  const after = await snapshot();
  const unchanged = JSON.stringify(before) === JSON.stringify(after);
  save('result', { taskId: 'B01', at: new Date().toISOString(), projectRef: TARGET,
    status: !failure && unchanged && rolledBack ? 'PASS_HOSTED_PAGINATION_CULTURE_ROLLBACK' : 'FAILED_OR_CHANGED',
    previousAttempt: 'hosted-pagination-culture-result.json',
    fixtureCorrection: 'Explicit cast from CASE text to existing public.dating_action_type; no product change.',
    checks, pageSizes, failure, rolledBack, committed: false, unchanged,
    tablesCompared: Object.keys(before.tables).length,
    beforeSha256: sha(JSON.stringify(before)), afterSha256: sha(JSON.stringify(after)),
    scriptSha256: sha(fs.readFileSync(__filename)), definitionsSha256: sha(JSON.stringify(definitions)),
    triggersSha256: sha(JSON.stringify(triggers)), actualAuthSessions: false,
    limitations: ['SQL role/subject simulation, not browser or native acceptance.',
      '46 temporary fixture identities had no passwords, provider identities or sessions and were never committed.',
      'No real member, existing admin, MFA, redirect, storage object, notification or publication change.',
      'Real authenticated dating-action writes, visible card interactions and physical mobile acceptance remain open.'] });
  assert.ifError(failure);
  assert(rolledBack && unchanged, 'Independent cleanup verification failed');
  console.log(JSON.stringify({ status: 'PASS_HOSTED_PAGINATION_CULTURE_ROLLBACK', checks: checks.length,
    pageSizes, rolledBack, committed: false, unchanged, tablesCompared: Object.keys(before.tables).length }));
}
if (require.main === module) main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
