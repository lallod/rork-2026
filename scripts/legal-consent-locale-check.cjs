const assert = require('node:assert/strict');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const root = 'rork-2026-main/expo/';
const policies = loadSource(root + 'lib/legal/policies.ts');
const results = [];
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
}
function fixture({ language = 'ckb', platform = 'android', sourceError, transportError, enabled = true, version = '1.0.0' } = {}) {
  const calls = [];
  const client = { async rpc(name, payload) {
    calls.push({ name, payload });
    if (transportError) throw transportError;
    return { error: sourceError ?? null };
  } };
  const fallback = { async rpc() { throw new Error('Must retain the account-scoped client'); } };
  const legal = loadSource(root + 'lib/api/legal.ts', { imports: {
    'expo-constants': { default: { expoConfig: { version } } },
    'react-native': { Platform: { OS: platform } },
    '@/lib/legal/policies': policies,
    '@/lib/supabase/client': { supabase: fallback, isSupabaseAuthEnabled: () => enabled },
    '@/lib/i18n': { getActiveLanguage: () => language },
  } });
  return { legal, client, calls };
}
async function main() {
  await test('Published policy language is explicit and distinct from UI language', () => {
    assert.equal(policies.CURRENT_LEGAL_POLICY_LOCALE, 'en');
    assert.equal(Object.keys(policies.CURRENT_LEGAL_POLICY_VERSIONS).length, 5);
  });
  for (const language of ['en', 'ckb', 'future-language']) {
    for (const platform of ['android', 'ios', 'web']) {
      await test(`${language}/${platform} submits the published document language and all versions`, async () => {
        const f = fixture({ language, platform });
        await f.legal.acceptCurrentLegalPolicies('reconsent', f.client);
        assert.equal(f.calls.length, 1);
        const { name, payload } = f.calls[0];
        assert.equal(name, 'accept_current_legal_policies');
        assert.equal(payload.acceptance_locale, 'en');
        assert.equal(payload.accepted_policy_versions, policies.CURRENT_LEGAL_POLICY_VERSIONS);
        assert.equal(payload.acceptance_source, 'reconsent');
        assert.equal(payload.client_platform, platform);
        assert.equal(payload.client_app_version, '1.0.0');
      });
    }
  }
  for (const source of ['email_registration', 'google_registration', 'apple_registration']) {
    await test(`${source} retains the same policy contract`, async () => {
      const f = fixture();
      await f.legal.acceptCurrentLegalPolicies(source, f.client);
      assert.equal(f.calls[0].payload.acceptance_source, source);
      assert.equal(f.calls[0].payload.acceptance_locale, 'en');
    });
  }
  await test('Server rejection propagates without retry or false acceptance', async () => {
    const error = { code: '22023', message: 'Version mismatch' };
    const f = fixture({ sourceError: error });
    await assert.rejects(f.legal.acceptCurrentLegalPolicies('reconsent', f.client), e => e === error);
    assert.equal(f.calls.length, 1);
  });
  await test('Transport failure propagates without retry', async () => {
    const error = new Error('offline');
    const f = fixture({ transportError: error });
    await assert.rejects(f.legal.acceptCurrentLegalPolicies('reconsent', f.client), e => e === error);
    assert.equal(f.calls.length, 1);
  });
  await test('Disabled Supabase does not submit a consent', async () => {
    const f = fixture({ enabled: false });
    await f.legal.acceptCurrentLegalPolicies('reconsent', f.client);
    assert.equal(f.calls.length, 0);
  });
  await test('Missing app version remains null', async () => {
    const f = fixture({ version: null });
    await f.legal.acceptCurrentLegalPolicies('reconsent', f.client);
    assert.equal(f.calls[0].payload.client_app_version, null);
  });
  console.log(JSON.stringify({ total: results.length, passed: results.filter(r => r.status === 'PASS').length, results }, null, 2));
  if (results.some(r => r.status !== 'PASS')) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
