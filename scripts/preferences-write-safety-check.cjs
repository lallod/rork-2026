const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { PostAccessStore } = loadSource('rork-2026-main/expo/lib/feed/postAccessStore.ts');

const clone = value => JSON.parse(JSON.stringify(value));
const results = [];
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function fixture(options = {}) {
  const access = new PostAccessStore(async (userId, ids) => ({ ids, accessToken: userId + '-token' }));
  access.configure('member-a', true); access.watch('member-a', ['post']);
  let activeUser = 'member-a';
  let readError = options.readError;
  let settingsReadCount = 0;
  let verificationCount = 0;
  const writes = [];
  const records = {
    user_settings: {
      user_id: activeUser, profile_visibility: 'none', show_online_status: false,
      show_read_receipts: false, message_permission: 'nobody', app_language: 'en',
      notification_preferences: { Push: true, Email: false, Sounds: true },
      privacy_preferences: { discoveryConsent: false },
    },
    dating_preferences: {
      user_id: activeUser, min_age: 25, max_age: 50, max_distance_km: 10000,
      gender_preferences: ['female', 'non-binary'], region_preferences: ['bakur', 'bashur'],
    },
    profiles: { user_id: activeUser, profile_visibility: 'none' },
    blocks: [], profile_hides: [],
  };
  const imports = {
      '@/lib/feed/postAccess': { suspendPostAccess: userId => access.pause(userId) },
      '@/lib/api/client': { apiClient: {} },
      '@/lib/i18n': { normalizeAppLanguage: value => value || 'en' },
      '@/lib/supabase/client': {
        isSupabaseAuthEnabled: () => true,
        async verifySupabaseAccessToken(token) {
          verificationCount++;
          await options.onVerification?.(verificationCount);
          return { data: { user: activeUser ? { id: activeUser } : null }, error: null };
        },
        supabase: {
          auth: { async getUser() { return { data: { user: activeUser ? { id: activeUser } : null }, error: null }; } },
          async rpc(name) {
            assert.equal(name, 'beta_synthetic_user_profile_ids');
            return { data: [], error: null };
          },
          from(table) {
            let operation = 'read';
            let payload;
            const query = {
              select() { return query; }, eq() { return query; }, is() { return query; }, in() { return query; },
              maybeSingle() { return query; },
              upsert(value) { operation = 'upsert'; payload = clone(value); return query; },
              update(value) { operation = 'update'; payload = clone(value); return query; },
              then(fulfilled, rejected) {
                return (async () => {
                  if (operation === 'read') {
                    const data = clone(records[table]);
                    if (table === 'user_settings') {
                      settingsReadCount += 1;
                      await options.onSettingsRead?.(settingsReadCount);
                      if (readError) { const error = readError; readError = null; return { error, data: null }; }
                    }
                    return { data, error: null };
                  }
                  writes.push({ table, payload });
                  records[table] = { ...records[table], ...payload };
                  return { data: null, error: null };
                })().then(fulfilled, rejected);
              },
            };
            return query;
          },
        },
      },
  };
  imports['@/lib/supabase/accountScope'] = {
    async captureSupabaseAccount(userId) {
      assert.equal(activeUser, userId, 'account changed');
      let disposed = false;
      return { accessToken: 'fixture-token', assertCurrent() {
        assert.equal(disposed, false); assert.equal(activeUser, userId, 'account changed');
      }, dispose() { disposed = true; } };
    },
  };
  imports['@/lib/api/profileSafetyPreferences'] = loadSource('rork-2026-main/expo/lib/api/profileSafetyPreferences.ts', {
    imports: { '@/lib/api/publicationAccount': {
      async withPublicationAccount(userId, run) {
        const assertCurrent = () => assert.equal(activeUser, userId, 'account changed');
        assertCurrent();
        const result = await run({ userId, client: imports['@/lib/supabase/client'].supabase, assertCurrent });
        assertCurrent();
        return result;
      },
    } },
  });
  const api = loadSource('rork-2026-main/expo/lib/api/settings.ts', { imports });
  return { api, records, writes, access, setUser(value) { activeUser = value; } };
}

async function check(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FINDING', detail: error.message }); }
}

async function main() {
  await check('A queued block hides restricted cards before its write starts and releases on read failure', async () => {
    const started = deferred(), resume = deferred();
    const f = fixture({ async onSettingsRead(count) { if (count === 1) { started.resolve(); await resume.promise; } else if (count > 2) throw Error('offline block read'); } });
    await f.access.tick(); assert.equal(f.access.allowed('member-a', 'post'), true);
    const first = f.api.updateLiveUserPreferences({ language: 'en' }, 'member-a');
    await started.promise;
    const block = f.api.updateLiveUserPreferences({ blockedProfileIds: ['peer'] }, 'member-a');
    const rejected = assert.rejects(block, /offline block read/);
    assert.equal(f.access.allowed('member-a', 'post'), false);
    await f.access.tick(); assert.equal(f.access.allowed('member-a', 'post'), false);
    resume.resolve(); await first; await rejected;
    await f.access.tick(); assert.equal(f.access.allowed('member-a', 'post'), true);
    assert.equal(f.writes.some(row => row.table === 'blocks'), false);
  });
  await check('A timed-out identity read writes nothing and permits a fresh retry', async () => {
    const f = fixture({ onVerification(count) { if (count === 1) throw new Error('Account verification timed out'); } });
    await assert.rejects(f.api.updateLiveUserPreferences({ notifications: { Sounds: false } }, 'member-a'), /timed out/);
    assert.equal(f.writes.length, 0);
    await f.api.updateLiveUserPreferences({ notifications: { Sounds: false } }, 'member-a');
    assert.equal(f.records.user_settings.notification_preferences.Sounds, false);
  });

  await check('Switching accounts while identity verification is pending prevents the write', async () => {
    const started = deferred(), resume = deferred();
    const f = fixture({ async onVerification(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const pending = f.api.updateLiveUserPreferences({ notifications: { Sounds: false } }, 'member-a');
    const rejected = assert.rejects(pending, /account changed/);
    await started.promise; f.setUser('member-b'); resume.resolve(); await rejected;
    assert.equal(f.writes.length, 0);
  });
  await check('A failed preference read never writes default privacy settings', async () => {
    const f = fixture({ readError: new Error('temporary read failure') });
    await assert.rejects(f.api.updateLiveUserPreferences({ language: 'ckb' }, 'member-a'), /temporary read failure/);
    assert.equal(f.writes.length, 0);
    assert.equal(f.records.user_settings.profile_visibility, 'none');
    await f.api.updateLiveUserPreferences({ language: 'ckb' }, 'member-a');
    assert.equal(f.records.user_settings.app_language, 'ckb', 'A failed write must not poison the queue');
  });

  await check('Independent concurrent notification changes both survive', async () => {
    const started = deferred();
    const resume = deferred();
    const f = fixture({ async onSettingsRead(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const first = f.api.updateLiveUserPreferences({ notifications: { Email: true } }, 'member-a');
    await started.promise;
    const second = f.api.updateLiveUserPreferences({ notifications: { Sounds: false } }, 'member-a');
    await new Promise(resolve => setImmediate(resolve));
    resume.resolve();
    await Promise.all([first, second]);
    assert.equal(f.records.user_settings.notification_preferences.Email, true);
    assert.equal(f.records.user_settings.notification_preferences.Sounds, false);
  });

  await check('Unrelated preference edits preserve multi-valued filters and distance', async () => {
    const f = fixture();
    const datingBefore = clone(f.records.dating_preferences);
    await f.api.updateLiveUserPreferences({ language: 'ckb' }, 'member-a');
    assert.deepEqual(f.records.dating_preferences, datingBefore);
    assert.equal(f.writes.some(write => write.table === 'dating_preferences'), false);
    assert.deepEqual(Object.keys(f.writes.find(write => write.table === 'user_settings').payload).sort(), ['app_language', 'user_id']);
  });

  await check('A stale account identifier cannot read or modify the new account', async () => {
    const f = fixture();
    f.setUser('member-b');
    await assert.rejects(f.api.fetchLiveUserPreferences('member-a'));
    await assert.rejects(f.api.updateLiveUserPreferences({ profileVisibility: 'everyone' }, 'member-a'));
    assert.equal(f.writes.length, 0);
  });

  await check('An account switch during a settings read stops the pending write', async () => {
    const started = deferred();
    const resume = deferred();
    const f = fixture({ async onSettingsRead(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const update = f.api.updateLiveUserPreferences({ language: 'ckb' }, 'member-a');
    const rejected = assert.rejects(update);
    await started.promise;
    f.setUser('member-b');
    resume.resolve();
    await rejected;
    assert.equal(f.writes.length, 0);
  });

  await check('Queued edits retain their original account and submitted values', async () => {
    const started = deferred();
    const resume = deferred();
    const f = fixture({ async onSettingsRead(count) { if (count === 1) { started.resolve(); await resume.promise; } } });
    const first = f.api.updateLiveUserPreferences({ language: 'ckb' }, 'member-a');
    await started.promise;
    const updates = { notifications: { Email: true } };
    const second = f.api.updateLiveUserPreferences(updates, 'member-a');
    updates.notifications.Email = false;
    resume.resolve();
    await Promise.all([first, second]);
    assert.equal(f.records.user_settings.notification_preferences.Email, true);
  });

  await check('Explicit privacy and dating edits still persist, including false values', async () => {
    const f = fixture();
    await f.api.updateLiveUserPreferences({
      profileVisibility: 'none', notifications: { 'Online status': false, 'Read receipts': false },
      ageRange: '30-45', distance: '50 km', genderPreference: 'Men', region: 'Rojava',
      verifiedOnly: false, withPhotosOnly: false, messagePermission: 'matches_only',
      city: 'Berlin, Germany', languageExtras: { kurdishVariant: 'Sorani', contentLanguage: 'Same as app', autoTranslate: false },
    }, 'member-a');
    assert.equal(f.records.user_settings.show_online_status, false);
    assert.equal(f.records.user_settings.show_read_receipts, false);
    assert.equal(f.records.user_settings.with_photos_only, false);
    assert.equal(f.records.user_settings.city, 'Berlin');
    assert.equal(f.records.user_settings.country, 'Germany');
    assert.equal(f.records.user_settings.message_permission, 'matches_only');
    assert.equal(f.records.user_settings.privacy_preferences.discoveryConsent, false);
    assert.equal(f.records.user_settings.privacy_preferences.languageExtras.autoTranslate, false);
    assert.deepEqual(f.records.dating_preferences.gender_preferences, ['male']);
    assert.deepEqual(f.records.dating_preferences.region_preferences, ['rojava']);
    assert.equal(f.records.dating_preferences.min_age, 30);
    assert.equal(f.records.dating_preferences.max_age, 45);
    assert.equal(f.records.dating_preferences.max_distance_km, 50);
    assert.equal(f.records.profiles.profile_visibility, 'none');
  });

  console.log(JSON.stringify({ status: results.every(item => item.status === 'PASS') ? 'PASS' : 'FINDINGS', checks: results }, null, 2));
  if (results.some(item => item.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
