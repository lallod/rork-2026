const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate } = require('./lib/isolated-source-test.cjs');

const filename = path.resolve(__dirname, '../rork-2026-main/expo/lib/api/profiles.ts');
const source = fs.readFileSync(filename, 'utf8');
const profile = (id, overrides = {}) => ({
  user_id: id, display_name: `Member ${id}`, status: 'active', completion_score: 80,
  profile_completed_at: '2026-08-01', deleted_at: null, profile_visibility: 'everyone',
  birthday: '1990-01-01', online: true, ...overrides,
});

function fixture({ authenticated = true, deniedIds = [], failedSource = '', syntheticTarget = false, mutation } = {}) {
  const state = { queries: [], resolvedPhotos: [], syntheticFollowingReads: 0 };
  const members = [profile('b'), profile('a'), profile('gone', { deleted_at: '2026-08-01' }),
    profile('incomplete', { completion_score: 69 }), profile('unfinished', { profile_completed_at: null }),
    profile('suspended', { status: 'suspended' }), profile('private', { profile_visibility: 'none' }), profile('blocked')];
  const relationshipIds = ['a', 'b', 'a', 'owner', 'gone', 'incomplete', 'unfinished', 'suspended', 'private', 'blocked'];
  const tables = {
    profiles: members,
    profile_follows: relationshipIds.flatMap((id) => [
      { follower_id: id, followed_id: 'owner', deleted_at: null },
      { follower_id: 'owner', followed_id: id, deleted_at: null },
      { follower_id: 'other', followed_id: id, deleted_at: null },
    ]),
    profile_connections: [
      { requester_id: 'owner', receiver_id: 'a', status: 'accepted', deleted_at: null },
      { requester_id: 'b', receiver_id: 'owner', status: 'accepted', deleted_at: null },
      { requester_id: 'owner', receiver_id: 'pending', status: 'pending', deleted_at: null },
      { requester_id: 'owner', receiver_id: 'gone', status: 'accepted', deleted_at: '2026-08-01' },
    ],
    profile_photos: [
      { id: 'photo-a', user_id: 'a', status: 'approved', deleted_at: null, sort_order: 0 },
      { id: 'photo-b', user_id: 'b', status: 'approved', deleted_at: null, sort_order: 0 },
      { id: 'photo-pending', user_id: 'a', status: 'pending', deleted_at: null, sort_order: 1 },
      { id: 'photo-removed', user_id: 'a', status: 'approved', deleted_at: '2026-08-01', sort_order: 2 },
    ],
    user_settings: [{ user_id: 'a', show_online_status: false }, { user_id: 'b', show_online_status: true }],
    user_locations: [], kurdish_culture_info: [], dating_preferences: [],
  };

  // These are query/result fixtures, not a simulation or proof of PostgreSQL RLS.
  function query(name, inputRows) {
    let rows = inputRows.filter((row) => name !== 'profiles' || !deniedIds.includes(row.user_id));
    const call = { name, filters: [], columns: null };
    state.queries.push(call);
    const result = (single = false) => ({ data: single ? rows[0] ?? null : rows, error: name === failedSource ? new Error(`Fixture denial: ${name}`) : null });
    const builder = {
      select(columns) { call.columns = columns; return builder; },
      eq(key, value) { call.filters.push(['eq', key, value]); rows = rows.filter((row) => row[key] === value); return builder; },
      is(key, value) { call.filters.push(['is', key, value]); rows = rows.filter((row) => row[key] === value); return builder; },
      not(key, operator, value) { assert.equal(operator, 'is'); rows = rows.filter((row) => row[key] !== value); return builder; },
      gte(key, value) { rows = rows.filter((row) => row[key] >= value); return builder; },
      in(key, values) { rows = rows.filter((row) => values.includes(row[key])); return builder; },
      limit(count) { assert.ok(count > 0 && count <= 200); rows = rows.slice(0, count); return builder; },
      order(key) { rows = [...rows].sort((a, b) => a[key] - b[key]); return builder; },
      or(expression) {
        const alternatives = expression.split(',').map((part) => part.split('.'));
        rows = rows.filter((row) => alternatives.some(([key, op, value]) => op === 'eq' && row[key] === value));
        return builder;
      },
      maybeSingle() { return Promise.resolve(result(true)); },
      then(resolve, reject) { return Promise.resolve(result()).then(resolve, reject); },
    };
    return builder;
  }

  const imports = {
    '@/lib/api/client': { apiClient: { get() { throw new Error('Unexpected legacy API fallback'); } } },
    '@/lib/api/userIds': { isSameLiveUserId: (a, b) => a === b },
    '@/lib/supabase/client': {
      isSupabaseAuthEnabled: () => true,
      supabase: {
        auth: { getSession: async () => ({ data: { session: authenticated ? { user: { id: 'owner' } } : null }, error: null }) },
        from(name) { assert.ok(Object.hasOwn(tables, name), `Unexpected table: ${name}`); return query(name, tables[name]); },
        rpc(name, args = {}) {
          const publicIds = (args.target_user_ids ?? []).filter((id) => !deniedIds.includes(id));
          const rpcRows = {
            public_profile_locations: publicIds.map((id) => ({ user_id: id, city: 'Erbil', country: 'Iraq' })),
            public_profile_ages: publicIds.map((id) => ({ user_id: id, age: 30 })),
            profile_active_interests: publicIds.map((id) => ({ user_id: id, interests: ['Music'] })),
            public_profile_culture: [], public_profile_dating: [],
            get_my_private_profile: [],
            beta_synthetic_dating_profiles: args.requested_profile_id === 'synthetic-visible'
              ? [{ profile: { id: 'synthetic-visible', name: 'AI test', verified: true, premium: true, online: true } }] : [],
          };
          assert.ok(Object.hasOwn(rpcRows, name), `Unexpected RPC: ${name}`);
          return query(name, rpcRows[name]);
        },
      },
    },
    '@/lib/supabase/profilePhotoMedia': {
      resolveProfilePhotoReferences: async (rows, size) => {
        state.resolvedPhotos.push(...rows.map((row) => ({ id: row.id, size })));
        return rows.map((row) => ({ url: `https://fixture.invalid/${row.id}`, accessLevel: row.user_id === 'a' ? 'blur' : 'full', canRequestAccess: row.user_id === 'a' }));
      },
    },
    '@/lib/profiles/profileCompletion': {},
    '@/lib/supabase/accountScope': {},
    '@/lib/api/syntheticInteractions': {
      fetchSyntheticProfileEngagement: async (ids) => new Map(syntheticTarget ? ids.map((id) => [id, {}]) : []),
      fetchSyntheticProfileFollowerIds: async () => ['a', 'private', 'blocked'],
      fetchSyntheticUserProfileIds: async () => { state.syntheticFollowingReads += 1; return ['synthetic-visible', 'synthetic-denied']; },
    },
  };
  const module = evaluate(mutation ? mutation(source) : source, filename, { imports });
  return { ...module, state };
}

async function main() {
  let passed = 0;
  async function check(name, run) { await run(); passed += 1; console.log(`PASS ${name}`); }
  const deniedIds = ['private', 'blocked'];
  await check('signed-out access fails before querying profiles', async () => {
    const app = fixture({ authenticated: false });
    await assert.rejects(() => app.fetchLiveSocialProfiles('owner', 'followers'), /Not signed in/);
    assert.equal(app.state.queries.length, 0);
  });
  for (const mode of ['followers', 'following', 'connections']) {
    await check(`${mode}: real hydration, ordering, deduplication and eligible rows`, async () => {
      const app = fixture({ deniedIds });
      const result = await app.fetchLiveSocialProfiles(mode === 'following' ? 'other' : 'owner', mode);
      assert.deepEqual(Array.from(result, (item) => item.id), ['a', 'b']);
      assert.equal(result[0].name, 'Member a');
      assert.equal(result[0].age, 30);
      assert.equal(result[0].birthDate, '');
      assert.equal(result[0].location, 'Erbil, Iraq');
      assert.equal(result[0].photoAccessLevel, 'blur');
      assert.equal(result[0].canRequestPhotoAccess, true);
      assert.equal(result[0].online, false);
      assert.equal(result[1].online, true);
      assert.deepEqual(app.state.resolvedPhotos.map((photo) => photo.id).sort(), ['photo-a', 'photo-b']);
      assert.equal(app.state.syntheticFollowingReads, 0);
      for (const call of app.state.queries.filter((item) => item.name === 'profiles')) {
        assert.ok(!call.columns.includes('birthday'));
      }
    });
  }
  for (const failedSource of ['profile_follows', 'profiles', 'public_profile_ages', 'profile_photos', 'user_settings']) {
    await check(`failure of ${failedSource} propagates without legacy fallback`, async () => {
      const app = fixture({ deniedIds, failedSource });
      await assert.rejects(() => app.fetchLiveSocialProfiles('owner', 'followers'), /Fixture denial/);
    });
  }
  await check('own following preserves AI disclosure and skips denied synthetic results', async () => {
    const app = fixture({ deniedIds });
    const result = await app.fetchLiveSocialProfiles('owner', 'following');
    assert.deepEqual(Array.from(result, (item) => item.id), ['a', 'b', 'synthetic-visible']);
    const synthetic = result[2];
    assert.equal(app.state.syntheticFollowingReads, 1);
    assert.equal(synthetic.isSynthetic, true);
    assert.ok(synthetic.syntheticDisclosure.includes('not a real person'));
    assert.equal(synthetic.verified, false);
    assert.equal(synthetic.premium, false);
    assert.equal(synthetic.online, false);
  });
  await check('server-filtered private/blocked rows are not reconstructed from relationships', async () => {
    const app = fixture({ deniedIds: ['a', 'b', ...deniedIds] });
    assert.equal((await app.fetchLiveSocialProfiles('owner', 'followers')).length, 0);
    assert.equal(app.state.resolvedPhotos.length, 0);
  });
  await check('AI profile followers still use the real public profile mapper', async () => {
    const app = fixture({ deniedIds, syntheticTarget: true });
    const result = await app.fetchLiveSocialProfiles('ai-target', 'followers');
    assert.deepEqual(Array.from(result, (item) => item.id), ['a']);
    assert.equal(result[0].name, 'Member a');
  });
  await check('negative control detects removal of public profile hydration', async () => {
    const marker = 'const realProfiles = await hydrateSupabasePublicProfiles(orderedRows);';
    assert.equal(source.split(marker).length, 2);
    const app = fixture({ deniedIds, mutation: (text) => text.replace(marker, 'const realProfiles = orderedRows;') });
    const result = await app.fetchLiveSocialProfiles('owner', 'followers');
    assert.notEqual(result[0].name, 'Member a');
    assert.equal(result[0].birthDate, undefined);
  });
  console.log(JSON.stringify({ ok: true, passed, scope: 'Actual client source with mocked data boundaries. Private/block RLS and real two-user access are NOT verified by this test.' }));
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
