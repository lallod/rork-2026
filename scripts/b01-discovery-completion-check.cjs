const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const ROOT = 'rork-2026-main/expo/';
const OUT = 'docs/verification/b01-discovery-completion-2026-10-20';
const SQL = 'supabase/candidates/b01-incoming-likes/read.sql';
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
}
const read = path => fs.readFileSync(path, 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');

async function main() {
  const filters = loadSource(ROOT + 'lib/social/discoveryFilters.ts');
  const sample = { education: "Master's degree", kurdishCulture: { dialect: 'Sorani, Kurmanji', otherLanguages: ['Norwegian', 'English'] }, dating: { smoking: 'never' } };
  for (const [name, selected, expected] of [
    ['No additional criteria', {}, true],
    ['All four fields match', { language: 'Norwegian', dialect: 'Sorani', education: "Master's degree", smoking: 'never' }, true],
    ['Multiple dialects stored as a list', { dialect: 'Kurmanji' }, true],
    ['Exact language, not substring', { language: 'Nor' }, false],
    ['Exact dialect, not substring', { dialect: 'Soran' }, false],
    ['Whitespace and case normalized', { language: ' norwegian ', dialect: 'sorani' }, true],
    ['Education mismatch', { education: "Bachelor's degree" }, false],
    ['Smoking mismatch', { smoking: 'regularly' }, false],
    ['Different categories combine with AND', { language: 'English', dialect: 'Feyli' }, false],
  ]) await test(name, () => assert.equal(filters.matchesDiscoveryFilters(sample, filters.readDiscoveryFilters(selected)), expected));
  await test('Missing smoking answer is not a never-smoker match', () => {
    assert.equal(filters.matchesDiscoveryFilters({ ...sample, dating: { smoking: '' } }, filters.readDiscoveryFilters({ smoking: 'never' })), false);
    const publicMapper = read(ROOT + 'lib/api/profiles.ts').split('async function hydrateSupabasePublicProfiles')[1].split('export async function fetchLiveProfiles')[0];
    assert.ok(publicMapper.includes('smoking: stringValue(dating?.smoking)'));
  });
  await test('Unknown values do not broaden matching; malformed preferences are bounded', () => {
    assert.equal(filters.matchesDiscoveryFilters(sample, filters.readDiscoveryFilters({ education: 'Unknown future option' })), false);
    assert.equal(filters.readDiscoveryFilters({ language: 'a'.repeat(121), smoking: 'bad' }).language, '');
    assert.deepEqual(JSON.parse(JSON.stringify(filters.readDiscoveryFilters(null))), { language: '', dialect: '', education: '', smoking: '' });
  });
  await test('Both reset paths clear only discovery preferences, not privacy or safety lists', () => {
    for (const file of ['app/swipe-filters.tsx', 'app/(tabs)/swipe/index.tsx']) {
      assert.ok(read(ROOT + file).includes('privacyPreferences: { discoveryFilters: EMPTY_DISCOVERY_FILTERS }'));
    }
    assert.ok(read(ROOT + 'lib/api/settings.ts').includes('...(current.privacyPreferences ?? {})'));
    assert.ok(read(ROOT + 'lib/settings/localPreferences.ts').includes('...updates[key]'));
  });

  const row = (n = 2) => ({ viewer_id: id(1), profile_id: id(n), display_name: `Fixture ${n}`, age: 25, verified: false, action: 'like', created_at: '2026-10-20T10:00:00.123456+00:00' });
  function transport(options = {}) {
    const calls = [];
    let current = true;
    const assertCurrent = () => { if (!current) throw Error('Account changed'); };
    const api = loadSource(ROOT + 'lib/api/incomingLikes.ts', { imports: {
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => !options.disabled },
      './publicationAccount': { withPublicationAccount: async (owner, run) => {
        if (owner !== id(1)) throw Error('Wrong account');
        const value = await run({
          assertCurrent,
          client: { rpc: async (name, args) => {
            calls.push({ name, args });
            if (options.leave) current = false;
            return { data: options.data ?? [row()], error: options.error ? Error('Unavailable') : null };
          } },
        });
        assertCurrent(); return value;
      } },
      './profiles': { fetchSupabaseProfileAvatars: async (ids, account) => {
        calls.push({ avatars: ids }); account.assertCurrent();
        if (options.avatarError) throw Error('Photo service unavailable');
        return new Map([[id(2), 'https://example.invalid/private-photo-fixture']]);
      } },
    } });
    return { api, calls };
  }
  await test('Incoming read uses pinned account and sends no caller-selected recipient', async () => {
    const f = transport(); const page = await f.api.fetchIncomingLikes(id(1));
    assert.equal(page.items[0].avatar, 'https://example.invalid/private-photo-fixture');
    assert.deepEqual(JSON.parse(JSON.stringify(f.calls[0])), { name: 'my_incoming_dating_likes', args: { before_created_at: null, before_profile_id: null } });
  });
  for (const option of ['disabled', 'leave', 'error', 'avatarError']) await test(`Incoming read fails closed: ${option}`, async () => {
    const f = transport({ [option]: true });
    await assert.rejects(f.api.fetchIncomingLikes(id(1)));
    if (option !== 'avatarError') assert.equal(f.calls.some(call => call.avatars), false);
  });
  for (const patch of [{ viewer_id: id(3) }, { profile_id: id(1) }, { profile_id: 'bad' }, { age: 17 }, { age: '25' }, { action: 'pass' }, { created_at: 'bad' }, { verified: 'yes' }, { display_name: '' }]) {
    await test(`Reject malformed/foreign incoming row ${JSON.stringify(patch)}`, () => {
      assert.throws(() => transport().api.parseIncomingLikes([{ ...row(), ...patch }], id(1)));
    });
  }
  await test('Lookahead preserves exact microsecond cursor without exposing extra row', () => {
    const page = transport().api.parseIncomingLikes(Array.from({ length: 21 }, (_, n) => row(n + 2)), id(1));
    assert.equal(page.items.length, 20);
    assert.equal(page.nextCursor.profileId, id(21));
    assert.equal(page.nextCursor.createdAt, row().created_at);
  });
  await test('Duplicate, oversized and non-list responses rejected', () => {
    const api = transport().api;
    for (const value of [null, {}, [row(), row()], Array.from({ length: 22 }, (_, n) => row(n + 2))]) assert.throws(() => api.parseIncomingLikes(value, id(1)));
  });
  await test('Missing backend is an error, not empty or fabricated AI likes', async () => {
    const f = transport({ error: true }); await assert.rejects(f.api.fetchIncomingLikes(id(1)));
    assert.ok(!read(ROOT + 'app/incoming-likes.tsx').includes('compatibility'));
    assert.ok(read(ROOT + 'app/incoming-likes.tsx').includes('!likes.isError'));
  });

  const db = new PGlite();
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.user',true),'')::uuid$$;
      create table profiles(user_id uuid primary key, display_name text, birthday date, verified_at timestamptz,
        role text default 'member', available boolean default true);
      create table dating_actions(actor_id uuid,target_id uuid,action text,created_at timestamptz default now(),primary key(actor_id,target_id));
      create table profile_hides(viewer_id uuid,hidden_user_id uuid,deleted_at timestamptz);
      create table fixture_blocks(actor_id uuid,target_id uuid);
      create function is_public_dating_profile(target uuid) returns boolean language sql stable security definer as
        $$select coalesce((select available from profiles where user_id=target),false)$$;
      create function can_view_public_profile(target uuid,viewer uuid) returns boolean language sql stable security definer as
        $$select is_public_dating_profile(target) and not exists(select 1 from fixture_blocks where
          (actor_id=viewer and target_id=target) or (actor_id=target and target_id=viewer))$$;
      alter table dating_actions enable row level security;
      grant select on dating_actions to authenticated;
      grant usage on schema auth to authenticated;
      create policy own_actions on dating_actions for select to authenticated using(actor_id=auth.uid());`);
    await db.exec(read(SQL));
    const seed = async () => {
      await db.exec(`reset role; truncate profiles,dating_actions,profile_hides,fixture_blocks;
        select set_config('fixture.user','${id(1)}',false);
        insert into profiles(user_id,display_name,birthday) values
          ('${id(1)}','Owner','1995-01-01'),('${id(2)}','Peer','1996-01-01'),('${id(3)}','Other','1997-01-01');
        insert into dating_actions values('${id(2)}','${id(1)}','like','2026-10-20T10:00:00Z'),
          ('${id(2)}','${id(3)}','superlike','2026-10-20T10:00:00Z');`);
    };
    const incoming = async (args = []) => query('select * from my_incoming_dating_likes($1,$2)', args.length ? args : [null, null]);
    await test('SQL: only current recipient, not others or own outgoing history', async () => {
      await seed(); const rows = await incoming();
      assert.equal(rows.length, 1); assert.equal(rows[0].profile_id, id(2)); assert.equal(rows[0].viewer_id, id(1));
    });
    await test('SQL: grants deny anonymous execution and retain own-only table RLS', async () => {
      await seed();
      assert.equal((await query("select has_function_privilege('anon','my_incoming_dating_likes(timestamptz,uuid)','execute') ok"))[0].ok, false);
      assert.equal((await query("select has_function_privilege('authenticated','my_incoming_dating_likes(timestamptz,uuid)','execute') ok"))[0].ok, true);
      await db.exec('set role authenticated');
      assert.equal((await query('select * from dating_actions')).length, 0);
      assert.equal((await incoming()).length, 1);
      await db.exec('reset role');
    });
    await test('SQL: absent identity and unavailable viewer denied', async () => {
      await seed(); await db.exec("select set_config('fixture.user','',false)");
      await assert.rejects(incoming(), /Authentication required/);
      await db.exec(`select set_config('fixture.user','${id(1)}',false); update profiles set available=false where user_id='${id(1)}'`);
      await assert.rejects(incoming(), /Profile unavailable/);
    });
    for (const direction of ['outbound', 'inbound']) await test(`SQL: ${direction} block or hide prevents disclosure`, async () => {
      await seed(); const pair = direction === 'outbound' ? [id(1), id(2)] : [id(2), id(1)];
      await query('insert into fixture_blocks values($1,$2)', pair); assert.equal((await incoming()).length, 0);
      await db.exec('truncate fixture_blocks');
      await query('insert into profile_hides(viewer_id,hidden_user_id) values($1,$2)', pair); assert.equal((await incoming()).length, 0);
      await db.exec('update profile_hides set deleted_at=now()'); assert.equal((await incoming()).length, 1);
    });
    await test('SQL: public eligibility helper and member role required', async () => {
      await seed(); await query('update profiles set available=false where user_id=$1', [id(2)]); assert.equal((await incoming()).length, 0);
      await query("update profiles set available=true,role='admin' where user_id=$1", [id(2)]); assert.equal((await incoming()).length, 0);
    });
    for (const action of ['like', 'superlike', 'pass']) await test(`SQL: already handled ${action} excluded`, async () => {
      await seed(); await query('insert into dating_actions(actor_id,target_id,action) values($1,$2,$3)', [id(1), id(2), action]);
      assert.equal((await incoming()).length, 0);
    });
    await test('SQL: withdrawal/pass disappears; superlike retained', async () => {
      await seed(); await query("update dating_actions set action='pass' where target_id=$1", [id(1)]); assert.equal((await incoming()).length, 0);
      await query("update dating_actions set action='superlike' where target_id=$1", [id(1)]); assert.equal((await incoming())[0].action, 'superlike');
      await query('delete from dating_actions where target_id=$1', [id(1)]); assert.equal((await incoming()).length, 0);
    });
    await test('SQL: partial cursor rejected', async () => {
      await seed(); await assert.rejects(incoming(['2026-10-20T10:00:00Z', null]), /Invalid cursor/);
      await assert.rejects(incoming([null, id(2)]), /Invalid cursor/);
    });
    await test('SQL: tied timestamps paginate deterministically without skipped peers', async () => {
      await seed();
      for (let n = 4; n < 30; n++) {
        await query("insert into profiles(user_id,display_name,birthday) values($1,'Fixture','1995-01-01')", [id(n)]);
        await query("insert into dating_actions values($1,$2,'like','2026-10-20T10:00:00Z')", [id(n), id(1)]);
      }
      const before = await query('select * from dating_actions order by actor_id,target_id');
      const first = await incoming(); assert.equal(first.length, 21);
      const last = first[19]; const second = await incoming([last.created_at.toISOString(), last.profile_id]);
      const ids = [...first.slice(0, 20), ...second].map(row => row.profile_id);
      assert.equal(ids.length, 27); assert.equal(new Set(ids).size, 27);
      assert.deepEqual(await query('select * from dating_actions order by actor_id,target_id'), before);
    });
  } finally { await db.close(); }
  const files = [SQL, 'scripts/b01-discovery-completion-check.cjs', ...[
    'lib/social/discoveryFilters.ts', 'lib/api/incomingLikes.ts', 'app/incoming-likes.tsx',
    'app/swipe-filters.tsx', 'app/(tabs)/swipe/index.tsx', 'lib/api/profiles.ts',
  ].map(file => ROOT + file)];
  const evidence = {
    taskIds: ['A01', 'B01'], environment: 'isolated local fixtures only',
    checkedAt: new Date().toISOString(), checks: results.length, passed: results.filter(row => row.status === 'PASS').length,
    results, sourceHashes: Object.fromEntries(files.map(file => [file, sha(read(file))])),
    limitations: [
      'No live migration or deployment. SQL fixture substitutes public eligibility/block helper contracts, not full production schema.',
      'Not a physical mobile or hosted two-account acceptance test.',
      'Advanced filters apply to existing loaded discovery candidates; no new server-wide search claim.',
    ],
  };
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(`${OUT}/local-checks.json`, JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ checks: evidence.checks, passed: evidence.passed, failures: results.filter(row => row.status === 'FAIL') }, null, 2));
  if (evidence.passed !== evidence.checks) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
