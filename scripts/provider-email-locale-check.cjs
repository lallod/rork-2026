const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), adapterFile = 'supabase/functions/_shared/providerEmailLocale.ts';
const authFile = 'rork-2026-main/expo/lib/supabase/auth.ts';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const plain = value => JSON.parse(JSON.stringify(value));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const api = loadSource(adapterFile, { globals: { AbortController, setTimeout, clearTimeout } });
const user = (id = A, lang = 'ckb') => ({ id, user_metadata: { app_language: lang } });
function client(result) {
  const calls = [], signals = [];
  return Object.assign((id, signal) => {
    calls.push(['read', id]); signals.push(signal);
    return typeof result === 'function' ? result(id, signal) : Promise.resolve(result);
  }, { calls, signals });
}
const row = (app_language, user_id = A) => ({ data: { user_id, app_language }, error: null });
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code && error.message === code && !error.cause);
function auth(os, initial = 'ckb', queue = fn => fn()) {
  let language = initial; const calls = [];
  return { calls, setLanguage(value) { language = value; }, module: loadSource(authFile, { imports: {
    '@/lib/i18n': { getActiveLanguage: () => language }, '@/lib/supabase/accountScope': {}, '@/lib/api/legal': {},
    '@/lib/auth/authMutations': { runAuthMutation: queue },
    'react-native': { Platform: { OS: os } }, 'expo-auth-session/build/QueryParams': {},
    '@/lib/supabase/client': { supabase: { auth: {
      async signUp(payload) { calls.push(['signup', plain(payload)]); return { data: { user: { id: A, user_metadata: payload.options.data } }, error: null }; },
      async resetPasswordForEmail(email, options) { calls.push(['reset', email, plain(options)]); return { error: null }; },
    } } },
  }, globals: { process: { env: {} }, URL } }) };
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp/c02-email-locale-check');
  fs.mkdirSync(out, { recursive: true });
  const checks = [];
  const test = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.stack }); } };
  await test('Only the verified recipient ID is passed to the server-owned settings reader', async () => {
    const c = client(row('ckb')), result = await api.resolveProviderEmailLanguage(c, user());
    assert.deepEqual(c.calls, [['read', A]]);
    assert.deepEqual(plain(result), { code: 'ckb', locale: 'ckb-IQ', direction: 'rtl', source: 'account-settings', fallbackReason: null });
    assert.equal(Object.isFrozen(result), true); assert.equal(c.signals[0].aborted, false);
  });
  await test('Malformed recipient identities fail before a database read', async () => {
    for (const id of ['', null, undefined, [], {}, 'user@example.invalid', A + '\n', '../users', '00000000-0000-0000-0000-000000000000']) {
      const c = client(row('ckb')); await rejects(api.resolveProviderEmailLanguage(c, { id }), 'INVALID_RECIPIENT'); assert.equal(c.calls.length, 0);
    }
    await rejects(api.resolveProviderEmailLanguage(client(row('en')), null), 'INVALID_RECIPIENT');
  });
  await test('Persisted language wins over metadata and untrusted locale hints', async () => {
    for (const [saved, expected] of [['en', 'en'], ['ckb', 'ckb'], ['en-US', 'en'], ['CKB-IQ', 'ckb'], [' sorani ', 'ckb']]) {
      const subject = { ...user(A, saved === 'en' ? 'ckb' : 'en'), locale: 'fr', redirect_to: '?locale=fr', headers: { 'accept-language': 'fr' } };
      const result = await api.resolveProviderEmailLanguage(client(row(saved)), subject);
      assert.equal(result.code, expected); assert.equal(result.source, 'account-settings');
    }
  });
  await test('Missing settings may use allowlisted registration metadata, not arbitrary language families', async () => {
    for (const [value, expected] of [['ckb', 'ckb'], ['ckb-IQ', 'ckb'], ['en-US', 'en'], ['ku-sorani', 'ckb'], ['english', 'en']]) {
      const result = await api.resolveProviderEmailLanguage(client({ data: null, error: null }), user(A, value));
      assert.equal(result.code, expected); assert.equal(result.source, 'registration-metadata');
    }
    for (const value of ['ku', 'ar', 'de', 'ckb-IR', 'ckb-IQ, en;q=1', '<script>', 'ckb\r\nBcc:x', {}, [], true, 'x'.repeat(65)]) {
      const result = await api.resolveProviderEmailLanguage(client({ data: null, error: null }), user(A, value));
      assert.equal(result.code, 'en'); assert.equal(result.source, 'default'); assert.equal(result.fallbackReason, 'unsupported-preference');
    }
  });
  await test('Missing preferences use explicit English default; unrelated metadata is ignored', async () => {
    for (const metadata of [null, undefined, {}, [], { locale: 'ckb', language: 'ckb', country: 'Iraq' }, { app_language: '' }, { app_language: null }, Object.create({ app_language: 'ckb' })]) {
      const result = await api.resolveProviderEmailLanguage(client({ data: null, error: null }), { id: A, user_metadata: metadata });
      assert.equal(result.code, 'en'); assert.equal(result.source, 'default'); assert.equal(result.fallbackReason, 'missing-preference');
    }
  });
  await test('An unsupported stored preference cannot be overridden by registration metadata', async () => {
    for (const value of ['de', 'ckb\u202e', null, '', false, {}]) {
      const result = await api.resolveProviderEmailLanguage(client(row(value)), user(A, 'ckb'));
      assert.equal(result.code, 'en'); assert.equal(result.source, 'default');
    }
  });
  await test('Read errors stop selection and do not leak provider error details or silently use English', async () => {
    for (const response of [{ data: null, error: { message: 'PRIVATE_PROVIDER_DETAIL' } }, { error: null }, null]) {
      await rejects(api.resolveProviderEmailLanguage(client(response), user()), 'SETTINGS_UNAVAILABLE');
    }
    await rejects(api.resolveProviderEmailLanguage(client(() => { throw new Error('PRIVATE_PROVIDER_DETAIL'); }), user()), 'SETTINGS_UNAVAILABLE');
    await rejects(api.resolveProviderEmailLanguage(client(() => Promise.reject(new Error('PRIVATE_PROVIDER_DETAIL'))), user()), 'SETTINGS_UNAVAILABLE');
  });
  await test('Cross-account, duplicate and malformed settings replies are rejected', async () => {
    for (const data of [{ user_id: B, app_language: 'ckb' }, [{ user_id: A, app_language: 'ckb' }], {}, { user_id: A }, false]) {
      await rejects(api.resolveProviderEmailLanguage(client({ data, error: null }), user()), 'SETTINGS_MISMATCH');
    }
  });
  await test('Concurrent recipients do not share locale or cache state', async () => {
    const a = deferred(), b = deferred(), c = client(id => id === A ? a.promise : b.promise);
    const first = api.resolveProviderEmailLanguage(c, user(A)), second = api.resolveProviderEmailLanguage(c, user(B));
    b.resolve(row('en', B)); assert.equal((await second).code, 'en'); a.resolve(row('ckb', A)); assert.equal((await first).code, 'ckb');
    assert.equal(c.signals.length, 2); assert.notEqual(c.signals[0], c.signals[1]);
  });
  await test('Recipient identity and metadata are snapshotted before asynchronous reads', async () => {
    const gate = deferred(), subject = user(), c = client(() => gate.promise);
    const pending = api.resolveProviderEmailLanguage(c, subject); subject.id = B; subject.user_metadata.app_language = 'en';
    gate.resolve({ data: null, error: null }); const result = await pending;
    assert.equal(result.code, 'ckb'); assert.deepEqual(c.calls[0], ['read', A]);
  });
  await test('Pre-cancelled and immediately cancelled work cannot start a read', async () => {
    for (const preCancelled of [true, false]) {
      const controller = new AbortController(), c = client(row('ckb'));
      if (preCancelled) controller.abort();
      const pending = api.resolveProviderEmailLanguage(c, user(), controller.signal); controller.abort();
      await rejects(pending, 'CANCELLED'); assert.equal(c.calls.length, 0);
    }
  });
  await test('Cancellation rejects late reads without unhandled promise failures', async () => {
    const controller = new AbortController(), gate = deferred(), c = client(() => gate.promise);
    const pending = api.resolveProviderEmailLanguage(c, user(), controller.signal); await Promise.resolve(); controller.abort();
    await rejects(pending, 'CANCELLED'); assert.equal(c.signals[0].aborted, true);
    gate.reject(new Error('PRIVATE_LATE_ERROR')); await new Promise(resolve => setImmediate(resolve));
  });
  await test('Three-second bound works even when the data client ignores cancellation; timers are released', async () => {
    let fire, cleared = 0;
    const timed = loadSource(adapterFile, { globals: { AbortController,
      setTimeout(fn, ms) { assert.equal(ms, 3000); fire = fn; return 77; }, clearTimeout(id) { assert.equal(id, 77); cleared++; } } });
    const gate = deferred(), c = client(() => gate.promise), pending = timed.resolveProviderEmailLanguage(c, user());
    await Promise.resolve(); fire(); await rejects(pending, 'TIMEOUT'); assert.equal(c.signals[0].aborted, true); assert.equal(cleared, 1);
    gate.resolve(row('en')); await new Promise(resolve => setImmediate(resolve));
    const control = new AbortController(), success = client(row('ckb'));
    await timed.resolveProviderEmailLanguage(success, user(), control.signal); control.abort();
    assert.equal(success.signals[0].aborted, false); assert.equal(cleared, 2);
  });
  await test('iOS, Android and web registration supply only the explicit allowlisted language preference', async () => {
    for (const os of ['ios', 'android', 'web']) for (const requested of ['ckb', 'en', 'unknown']) {
      const app = auth(os, requested), data = { displayName: 'Fixture', gender: 'female', birthDate: '1995-01-01' };
      const result = await app.module.signUpWithSupabaseEmail('fixture@example.invalid', 'FIXTURE_PASSWORD', data);
      const payload = app.calls[0][1]; assert.equal(payload.options.data.app_language, requested === 'ckb' ? 'ckb' : 'en');
      assert.deepEqual(payload.options.data, { display_name: 'Fixture', registration_gender: 'female', registration_birth_date: '1995-01-01', registration_pending: true, app_language: requested === 'ckb' ? 'ckb' : 'en' });
      assert.equal(payload.options.emailRedirectTo, 'https://kurdlove-beta.pages.dev/auth');
      const selected = await api.resolveProviderEmailLanguage(client({ data: null, error: null }), result.user);
      assert.equal(selected.code, payload.options.data.app_language);
    }
  });
  await test('Queued signup retains the language selected when registration was submitted', async () => {
    const gate = deferred(), app = auth('ios', 'ckb', fn => gate.promise.then(fn));
    const pending = app.module.signUpWithSupabaseEmail('fixture@example.invalid', 'FIXTURE_PASSWORD', { displayName: 'Fixture', gender: 'male' });
    app.setLanguage('en'); gate.resolve(); await pending;
    assert.equal(app.calls[0][1].options.data.app_language, 'ckb');
  });
  await test('Password reset carries no requester language, metadata, recipient lookup or altered return route', async () => {
    for (const os of ['ios', 'android', 'web']) {
      const app = auth(os, 'ckb'); await app.module.requestSupabasePasswordReset('fixture@example.invalid');
      assert.deepEqual(app.calls, [['reset', 'fixture@example.invalid', { redirectTo: 'https://kurdlove-beta.pages.dev/auth?mode=recovery' }]]);
    }
  });
  await test('Both recipient locales select all 13 existing review templates without approving copy or filling unknown subjects', async () => {
    const mapping = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/app/admin/language-export.generated.json'), 'utf8'));
    const templateRules = loadSource('packages/shared/src/languageTemplateRules.ts');
    const text = loadSource('packages/shared/src/providerEmailText.ts', { imports: { './languageTemplateRules': templateRules } });
    for (const choice of ['en', 'ckb']) {
      const selected = await api.resolveProviderEmailLanguage(client(row(choice)), user());
      const fields = mapping.resources.filter(row => row.key.startsWith('email.'));
      assert.equal(fields.length, 48); assert.equal(mapping.providerEmails.templates.length, 13);
      for (const field of fields) {
        const copy = selected.code === 'en' ? field.source : field.translation;
        assert.equal(text.providerEmailTextIssue(field.source, copy), null); assert.equal(field.status, 'requires-review-not-active');
      }
      assert.equal(mapping.providerEmails.missingSubjects.length, 5);
      assert.equal(mapping.providerEmails.templates.filter(template => template.noticeEnabled === false).length, 7);
    }
  });
  await test('Adapter has no sender, handler, global cache or sensitive routing output; existing checks register it locally', async () => {
    const content = fs.readFileSync(path.join(root, adapterFile), 'utf8');
    assert.doesNotMatch(content, /Deno\.|fetch\(|\.insert\(|\.update\(|\.upsert\(|console\.|new Map/);
    const selected = await api.resolveProviderEmailLanguage(client(row('ckb')), { ...user(), email: 'PRIVATE_EMAIL', token: 'PRIVATE_TOKEN', role: 'super_admin' });
    assert.deepEqual(Object.keys(selected).sort(), ['code', 'direction', 'fallbackReason', 'locale', 'source']);
    assert.doesNotMatch(JSON.stringify(selected), /PRIVATE_|11111111|role/);
    assert.equal(require('./master-scan-runner.cjs').stages.find(stage => stage.id === 'provider_email_locale').risk, 'local');
  });
  await test('Server helper passes strict standalone TypeScript validation', () => {
    const program = ts.createProgram([path.join(root, adapterFile)], { noEmit: true, strict: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext });
    const errors = ts.getPreEmitDiagnostics(program);
    assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors, { getCanonicalFileName: file => file, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
  });
  await test('Installed Supabase client makes the exact scoped read and refuses HTTP failures', async () => {
    const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: [path.join(root, 'rork-2026-main/expo')] }));
    const requests = []; let mode = 'row';
    const sdk = createClient('https://fixture-project.supabase.co', 'local-fixture-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: async (input, init) => {
        const url = new URL(input); requests.push({ url, method: init?.method });
        assert.equal(url.origin, 'https://fixture-project.supabase.co'); assert.equal(url.pathname, '/rest/v1/user_settings');
        assert.deepEqual([...url.searchParams], [['select', 'user_id,app_language'], ['user_id', `eq.${A}`]]);
        assert.equal(init.method, 'GET'); assert.equal(init.signal.aborted, false);
        return new Response(JSON.stringify(mode === 'error' ? { message: 'PRIVATE_HTTP_ERROR' } : mode === 'missing' ? [] : [{ user_id: A, app_language: 'ckb' }]),
          { status: mode === 'error' ? 403 : 200, headers: { 'Content-Type': 'application/json' } });
      } },
    });
    const read = (id, signal) => sdk.from('user_settings').select('user_id,app_language').eq('user_id', id).abortSignal(signal).maybeSingle();
    assert.equal((await api.resolveProviderEmailLanguage(read, user(A, 'en'))).code, 'ckb');
    mode = 'missing'; assert.equal((await api.resolveProviderEmailLanguage(read, user(A, 'en'))).code, 'en');
    mode = 'error'; await rejects(api.resolveProviderEmailLanguage(read, user()), 'SETTINGS_UNAVAILABLE');
    assert.equal(requests.length, 3);
  });
  await test('Installed Supabase types satisfy the narrow read-only adapter contract', () => {
    const file = path.join(root, 'rork-2026-main/expo/email-locale-typecheck.ts');
    const source = `import type { SupabaseClient } from '@supabase/supabase-js';
      import { resolveProviderEmailLanguage } from '../../supabase/functions/_shared/providerEmailLocale';
      declare const client: SupabaseClient;
      void resolveProviderEmailLanguage((id, signal) => client.from('user_settings').select('user_id,app_language')
        .eq('user_id', id).abortSignal(signal).maybeSingle(), { id: '${A}' });`;
    const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
    const host = ts.createCompilerHost(options), original = host.getSourceFile.bind(host);
    host.getSourceFile = (name, version, ...args) => path.resolve(name) === file ? ts.createSourceFile(name, source, version, true) : original(name, version, ...args);
    const errors = ts.getPreEmitDiagnostics(ts.createProgram([file], options, host));
    assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors, { getCanonicalFileName: value => value, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
  });
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: checks.every(check => check.status === 'PASS'), checks,
    sourceReferences: ['https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook', 'https://supabase.com/docs/guides/auth/auth-email-templates'],
    boundary: 'Local isolated resolver and real app signup code under mocked SDK only. No Auth hook, sender, deployment, migration, SMTP, account write, email or activation. Future caller must verify the Auth event before recipient lookup. Locale selection never authorizes sending or approves templates.',
    sources: [adapterFile, authFile, 'scripts/provider-email-locale-check.cjs'].map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })) };
  fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
