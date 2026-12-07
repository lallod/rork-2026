const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadSource, variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const results = [];
const copy = value => JSON.parse(JSON.stringify(value));

function fixture() {
  let active = 'member-a';
  const rows = { blocks: [], profile_hides: [], user_settings: null, dating_preferences: null };
  const ai = { 'member-a': { hide: new Set(['ai-existing']), block: new Set(['ai-existing']) }, 'member-b': { hide: new Set(), block: new Set() } };
  const calls = [];
  const controls = { readError: false, malformed: false, switchOnLookup: false, badAck: false };
  function clientFor(user) {
    return {
      auth: { async getUser() { return { data: { user: { id: active } }, error: null }; } },
      async rpc(name, args) {
        calls.push({ name, args: copy(args), user });
        if (controls.readError) return { error: new Error('read failed'), data: null };
        if (name === 'beta_synthetic_user_profile_ids') {
          return { data: controls.malformed ? null : [...ai[user][args.interaction_type_value]].map(profile_id => ({ profile_id })), error: null };
        }
        if (name === 'beta_synthetic_profile_engagement') {
          if (controls.switchOnLookup) active = 'member-b';
          return { data: args.profile_ids.filter(id => id.startsWith('ai-')).map(profile_id => ({ profile_id })), error: null };
        }
        if (name === 'set_beta_synthetic_profile_interaction') {
          const { profile_id_value: id, interaction_type_value: type, enabled_value: enabled } = args;
          enabled ? ai[user][type].add(id) : ai[user][type].delete(id);
          return { data: { profileId: controls.badAck ? 'wrong' : id, interactionType: type, enabled, count: enabled ? 1 : 0 }, error: null };
        }
        throw new Error(`Unexpected RPC ${name}`);
      },
      from(table) {
        let op = 'read', payload, filters = [];
        const q = {
          select() { return q; }, maybeSingle() { return q; },
          eq(key, value) { filters.push(row => row[key] === value); return q; },
          is(key, value) { filters.push(row => row[key] === value); return q; },
          in(key, values) { filters.push(row => values.includes(row[key])); return q; },
          upsert(value) { op = 'upsert'; payload = copy(value); return q; },
          update(value) { op = 'update'; payload = copy(value); return q; },
          then(ok, fail) {
            return Promise.resolve().then(() => {
              if (op === 'read') return { data: Array.isArray(rows[table]) ? copy(rows[table].filter(row => filters.every(f => f(row)))) : rows[table], error: null };
              calls.push({ table, op, payload, user });
              if (op === 'upsert') {
                if (JSON.stringify(payload).includes('ai-')) return { error: new Error('ordinary foreign key rejects AI profile') };
                const target = table === 'blocks' ? 'blocked_id' : 'hidden_user_id';
                const owner = table === 'blocks' ? 'blocker_id' : 'viewer_id';
                for (const row of payload) {
                  const existing = rows[table].find(item => item[target] === row[target] && item[owner] === row[owner]);
                  existing ? Object.assign(existing, row) : rows[table].push(row);
                }
              } else rows[table].filter(row => filters.every(f => f(row))).forEach(row => Object.assign(row, payload));
              return { data: null, error: null };
            }).then(ok, fail);
          },
        };
        return q;
      },
    };
  }
  const imports = {
    '@/lib/api/client': { apiClient: {} },
    '@/lib/i18n': { normalizeAppLanguage: value => value || 'en' },
    '@/lib/supabase/client': { isSupabaseAuthEnabled: () => true, supabase: clientFor('member-a'),
      verifySupabaseAccessToken: async () => ({ data: { user: { id: active } }, error: null }) },
    '@/lib/supabase/accountScope': { async captureSupabaseAccount(user) {
      const assertCurrent = () => { if (active !== user) throw new Error('account changed'); };
      assertCurrent(); return { accessToken: 'fixture-token', assertCurrent, dispose() {} };
    } },
    '@/lib/api/publicationAccount': {
      async withPublicationAccount(user, run) {
        const assertCurrent = () => { if (active !== user) throw new Error('account changed'); };
        assertCurrent();
        const result = await run({ userId: user, client: clientFor(user), assertCurrent });
        assertCurrent();
        return result;
      },
    },
  };
  const helperPath = 'rork-2026-main/expo/lib/api/profileSafetyPreferences.ts';
  if (fs.existsSync(helperPath)) imports['@/lib/api/profileSafetyPreferences'] = loadSource(helperPath, { imports });
  const api = loadSource('rork-2026-main/expo/lib/api/settings.ts', { imports });
  return { api, rows, ai, calls, controls, setUser(value) { active = value; } };
}

async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
async function main() {
  await check('Saved AI hide and block choices are included in app preferences', async () => {
    const f = fixture();
    f.rows.blocks.push({ blocker_id: 'member-a', blocked_id: 'ordinary', deleted_at: null });
    const prefs = await f.api.fetchLiveUserPreferences('member-a');
    assert.deepEqual(copy(prefs.hiddenProfileIds), ['ai-existing']);
    assert.deepEqual(copy(prefs.blockedProfileIds).sort(), ['ai-existing', 'ordinary']);
  });
  await check('Swipe/settings can add an AI hide without writing an ordinary FK', async () => {
    const f = fixture();
    const prefs = await f.api.updateLiveUserPreferences({ hiddenProfileIds: ['ai-existing', 'ai-new', 'ordinary', 'ordinary', 'member-a'] }, 'member-a');
    assert.deepEqual(copy(prefs.hiddenProfileIds).sort(), ['ai-existing', 'ai-new', 'ordinary']);
    assert.equal(f.rows.profile_hides.length, 1);
    assert.equal(f.rows.profile_hides[0].hidden_user_id, 'ordinary');
  });
  await check('Settings can remove an AI block and preserve another member block', async () => {
    const f = fixture();
    f.rows.blocks.push({ blocker_id: 'member-a', blocked_id: 'ordinary', deleted_at: null });
    await f.api.updateLiveUserPreferences({ blockedProfileIds: ['ordinary'] }, 'member-a');
    assert.equal(f.ai['member-a'].block.size, 0);
    assert.equal(f.rows.blocks[0].deleted_at, null);
  });
  await check('Empty lists clear both kinds of own choices, not another member choices', async () => {
    const f = fixture();
    f.rows.profile_hides.push({ viewer_id: 'member-a', hidden_user_id: 'ordinary', deleted_at: null }, { viewer_id: 'member-b', hidden_user_id: 'ordinary', deleted_at: null });
    f.ai['member-b'].hide.add('ai-existing');
    await f.api.updateLiveUserPreferences({ hiddenProfileIds: [], blockedProfileIds: [] }, 'member-a');
    assert.equal(f.ai['member-a'].hide.size, 0);
    assert.equal(f.ai['member-a'].block.size, 0);
    assert.ok(f.rows.profile_hides[0].deleted_at);
    assert.equal(f.rows.profile_hides[1].deleted_at, null);
    assert.equal(f.ai['member-b'].hide.size, 1);
  });
  await check('Failed AI reads do not silently clear saved preferences', async () => {
    const f = fixture(); f.controls.readError = true;
    await assert.rejects(f.api.updateLiveUserPreferences({ hiddenProfileIds: [] }, 'member-a'), /read failed/);
    assert.equal(f.ai['member-a'].hide.size, 1);
    assert.equal(f.calls.some(c => c.op || c.name === 'set_beta_synthetic_profile_interaction'), false);
  });
  await check('Malformed safety reads fail closed', async () => {
    const f = fixture(); f.controls.malformed = true;
    await assert.rejects(f.api.fetchLiveUserPreferences('member-a'));
  });
  await check('An account switch during target lookup prevents all writes', async () => {
    const f = fixture(); f.controls.switchOnLookup = true;
    await assert.rejects(f.api.updateLiveUserPreferences({ hiddenProfileIds: ['ai-existing', 'ai-new', 'ordinary'] }, 'member-a'), /account changed|current account/);
    assert.equal(f.calls.some(c => c.op || c.name === 'set_beta_synthetic_profile_interaction'), false);
  });
  await check('Wrong AI write acknowledgement is not reported as success', async () => {
    const f = fixture(); f.controls.badAck = true;
    await assert.rejects(f.api.updateLiveUserPreferences({ blockedProfileIds: [] }, 'member-a'), /response/);
  });
  await check('Retries converge after an uncertain acknowledged write', async () => {
    const f = fixture(); f.controls.badAck = true;
    await assert.rejects(f.api.updateLiveUserPreferences({ blockedProfileIds: ['ai-existing', 'ai-new'] }, 'member-a'));
    f.controls.badAck = false;
    const prefs = await f.api.updateLiveUserPreferences({ blockedProfileIds: ['ai-existing', 'ai-new'] }, 'member-a');
    assert.deepEqual(copy(prefs.blockedProfileIds).sort(), ['ai-existing', 'ai-new']);
  });
  await check('Unchanged choices cause no writes', async () => {
    const f = fixture();
    await f.api.updateLiveUserPreferences({ hiddenProfileIds: ['ai-existing'], blockedProfileIds: ['ai-existing'] }, 'member-a');
    assert.equal(f.calls.some(c => c.op || c.name === 'set_beta_synthetic_profile_interaction'), false);
  });
  for (const action of ['hide', 'block']) await check(`Report ${action} refreshes the shared preferences after acknowledgement`, async () => {
    const f = require('./report-draft-safety-check.cjs').fixture(); f.globals.liveTargetIsSynthetic = true;
    await f.run('handleSafetyActionAfterReport', action);
    const key = f.globals.queryKeys.settings.preferences('owner-a', 'live');
    const effect = f.effects.find(row => row[0] === 'cache' && JSON.stringify(row[1]) === JSON.stringify(key));
    assert.ok(effect);
    const updated = effect[2]({ userId: 'owner-a', hiddenProfileIds: ['keep-hidden'], blockedProfileIds: ['keep-blocked'] });
    assert.deepEqual(copy(updated[action === 'hide' ? 'hiddenProfileIds' : 'blockedProfileIds']), [action === 'hide' ? 'keep-hidden' : 'keep-blocked', 'profile-b']);
    assert.ok(f.effects.some(row => row[0] === 'invalidate' && JSON.stringify(row[1].queryKey) === JSON.stringify(key)));
  });
  await check('Settings restoration invalidates both caches, but a stale account cannot', () => {
    const { node, source } = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'preferencesMutation');
    const invalidations = [], pending = [], preferencesQueryKey = ['preferences', 'member-a'];
    const mutation = evaluate(`module.exports = ${node.getText(source)}`, 'settings-mutation.ts', { globals: {
      useMutation: value => value, preferencesQueryKey,
      queryClient: { invalidateQueries: args => { invalidations.push(args.queryKey); return Promise.resolve(); } },
      setPreferencePending: (...args) => pending.push(args),
    } });
    for (const isCurrent of [true, false]) {
      invalidations.length = 0; pending.length = 0;
      mutation.onSettled(undefined, new Error('uncertain'), { account: { isCurrent: () => isCurrent }, preferenceKey: 'restore', updates: { blockedProfileIds: [] } });
      assert.equal(invalidations.length, isCurrent ? 2 : 0);
      assert.equal(pending.length, isCurrent ? 1 : 0);
      if (isCurrent) assert.deepEqual(copy(invalidations), [preferencesQueryKey, ['beta-synthetic-profile-engagement']]);
    }
  });
  console.log(JSON.stringify({ status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', checks: results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
