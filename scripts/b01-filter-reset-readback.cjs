const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const OUT = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20');
const mode = process.argv[2];
assert(['before', 'selected', 'reset', 'reset-reviewed', 'restored'].includes(mode));
assert.equal(process.argv.length, 3);
const settingKeys = ['age_min', 'age_max', 'distance_km', 'gender_preference', 'relationship_intent',
  'region_preference', 'verified_only', 'online_only', 'with_photos_only'];
const datingKeys = ['min_age', 'max_age', 'max_distance_km', 'gender_preferences', 'region_preferences', 'relationship_intent'];
const sha = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const pick = (value, keys) => Object.fromEntries(keys.map(key => [key, value[key]]));
const omit = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const read = name => JSON.parse(fs.readFileSync(path.join(OUT, `filter-reset-${name}.json`), 'utf8'));

async function main() {
  const file = path.join(OUT, `filter-reset-${mode}.json`);
  assert(!fs.existsSync(file), 'Do not overwrite observed evidence');
  const db = connection();
  let observed;
  try {
    await db.connect();
    await db.query('begin read only');
    await db.query("set local statement_timeout='10s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const result = (await db.query(`select to_jsonb(s) settings,to_jsonb(d) dating
      from public.user_settings s join public.dating_preferences d using(user_id)
      join auth.users u on u.id=s.user_id join public.profiles p on p.user_id=s.user_id
      where u.email=$1 and p.role='member' and p.bio=$2`,
    ['lalo.peshawa@gmail.com', 'STAGING TEST A. Fictional adult profile for app testing only.'])).rows;
    assert.equal(result.length, 1);
    const { settings, dating } = result[0];
    observed = {
      settings: pick(settings, settingKeys), dating: pick(dating, datingKeys),
      discoveryFilters: settings.privacy_preferences.discoveryFilters,
      unrelatedSettingsSha256: sha(omit(settings, [...settingKeys, 'privacy_preferences', 'updated_at'])),
      unrelatedDatingSha256: sha(omit(dating, [...datingKeys, 'updated_at'])),
      unrelatedPrivacySha256: sha(omit(settings.privacy_preferences, ['discoveryFilters'])),
    };
    await db.query('rollback');
  } finally { await db.end(); }
  let error;
  try {
    if (mode !== 'before') {
      const before = read('before').observed;
      for (const key of ['unrelatedSettingsSha256', 'unrelatedDatingSha256', 'unrelatedPrivacySha256'])
        assert.equal(observed[key], before[key], `Unrelated preference changed: ${key}`);
      if (mode === 'restored') assert.deepEqual(observed, before, 'Original filters not restored');
      if (mode === 'selected') assert.deepEqual(observed.discoveryFilters,
        { language: 'English', dialect: 'Sorani', education: "Bachelor's degree", smoking: 'never' });
      if (mode === 'reset' || mode === 'reset-reviewed') {
        assert.deepEqual(observed.discoveryFilters, { language: '', dialect: '', education: '', smoking: '' });
        assert.deepEqual(observed.settings, { age_min: 24, age_max: 34, distance_km: 80,
          gender_preference: 'female', relationship_intent: 'open', region_preference: null,
          verified_only: false, online_only: false, with_photos_only: true });
        assert.deepEqual(observed.dating, { min_age: 24, max_age: 34, max_distance_km: 80,
          gender_preferences: ['female'], region_preferences: [], relationship_intent: 'open' });
      }
    }
  } catch (failure) { error = failure.message; }
  const receipt = { taskId: 'B01', at: new Date().toISOString(), mode, readOnly: true,
    status: error ? 'ASSERTION_FAILED_OBSERVATION_PRESERVED' : 'PASS_INDEPENDENT_READBACK',
    observed, error: error ?? null, sourceSha256: sha(fs.readFileSync(__filename, 'utf8')),
    correction: mode === 'reset-reviewed'
      ? 'Original checker expected null for Any; existing intentValue/intentLabel contract stores open. Original failed observation retained; no second Reset write.'
      : null };
  fs.writeFileSync(file, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(receipt));
  assert(!error, error);
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
