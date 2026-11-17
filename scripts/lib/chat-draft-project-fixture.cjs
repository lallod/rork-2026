const { loadSource } = require('./isolated-source-test.cjs');

function projectFixture(url = 'https://fixture.invalid', provider = 'supabase') {
  return loadSource('rork-2026-main/expo/lib/messages/chatDraftProject.ts', {
    imports: {
      '@/lib/api/client': { getApiBaseUrl: () => url },
      '@/lib/supabase/client': { isSupabaseAuthEnabled: () => provider === 'supabase' },
    }, globals: { URL, process: { env: { EXPO_PUBLIC_SUPABASE_URL: url } } },
  });
}
module.exports = { projectFixture };
