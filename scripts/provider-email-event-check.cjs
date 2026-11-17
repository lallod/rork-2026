const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const standard = require('standardwebhooks');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), file = 'supabase/functions/_shared/providerEmailEvent.ts';
const localeFile = 'supabase/functions/_shared/providerEmailLocale.ts';
const locale = loadSource(localeFile, { globals: { AbortController, setTimeout, clearTimeout } });
const api = loadSource(file, { imports: { 'npm:standardwebhooks@1.0.0': standard, './providerEmailLocale.ts': locale },
  globals: { TextEncoder, TextDecoder, atob, btoa } });
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const secret = Buffer.alloc(32, 7).toString('base64'), otherSecret = Buffer.alloc(32, 8).toString('base64');
const actions = {
  signup: 'confirm-sign-up', invite: 'invite-user', magiclink: 'magic-link-or-otp', email_change: 'change-email-address',
  recovery: 'reset-password', reauthentication: 'reauthentication', password_changed_notification: 'password-changed',
  email_changed_notification: 'email-address-changed', phone_changed_notification: 'phone-number-changed',
  identity_linked_notification: 'sign-in-method-linked', identity_unlinked_notification: 'sign-in-method-removed',
  mfa_factor_enrolled_notification: 'mfa-method-added', mfa_factor_unenrolled_notification: 'mfa-method-removed',
};
const plain = value => JSON.parse(JSON.stringify(value));
const fixture = (action = 'signup', id = A) => ({ user: { id, email: 'fixture@example.invalid', user_metadata: { app_language: 'ckb' } },
  email_data: { email_action_type: action, token: '123456', token_hash: 'pkce_FIXTURE_HASH', token_new: '', token_hash_new: '',
    site_url: 'https://fixture.supabase.co', redirect_to: 'https://fixture.example.invalid/auth', old_email: '', old_phone: '', provider: '', factor_type: '' } });
function signed(event = fixture(), options = {}) {
  const body = typeof event === 'string' ? event : JSON.stringify(event), id = options.id ?? 'fixture_event_1';
  const stamp = String(Math.floor(Date.now() / 1000) + (options.age ?? 0));
  // Independent Node HMAC, not the verifier library's sign() implementation.
  const signature = crypto.createHmac('sha256', Buffer.from(options.secret ?? secret, 'base64')).update(`${id}.${stamp}.${body}`).digest('base64');
  return { body, headers: { 'webhook-id': id, 'webhook-timestamp': stamp, 'webhook-signature': `v1,${signature}` } };
}
function reader(language = 'ckb', options = {}) {
  const calls = [];
  return Object.assign((id, signal) => {
    calls.push({ id, signal });
    return Promise.resolve(options.response ?? { data: { user_id: id, app_language: language }, error: null });
  }, { calls });
}
const select = (event, read, key = secret, signal) => api.selectProviderEmailTemplate(event.body, event.headers, key, read, signal);
async function reject(event, code, key = secret) {
  const read = reader();
  await assert.rejects(select(event, read, key), error => error.code === code && error.message === code && !error.cause);
  assert.equal(read.calls.length, 0);
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp', `c02-email-event-${crypto.randomUUID()}`);
  fs.mkdirSync(out, { recursive: true });
  const checks = [], cases = []; let regressionGroups = 0;
  const test = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.stack }); } };
  await test('Real Standard Webhooks verifies independent HMAC fixtures for all 13 actions and both languages', async () => {
    for (const [action, templateId] of Object.entries(actions)) for (const code of ['en', 'ckb']) {
      const read = reader(code), value = await select(signed(fixture(action)), read);
      assert.equal(read.calls.length, 1); assert.equal(read.calls[0].id, A);
      assert.equal(value.templateId, templateId); assert.equal(value.language.code, code);
      assert.equal(value.language.direction, code === 'ckb' ? 'rtl' : 'ltr');
      assert.equal(value.runtimeReady, false); assert.equal(value.delivery, 'not-requested');
      assert.equal(value.status, 'selection-only-not-connected');
      cases.push({ action, templateId, language: code, status: 'PASS' });
    }
  });
  await test('Wrong project key, bearer credentials and missing signatures cannot authorize account reads', async () => {
    await reject(signed(fixture(), { secret: otherSecret }), 'INVALID_SIGNATURE');
    await reject({ body: signed().body, headers: { authorization: 'Bearer FIXTURE_AUTH_TOKEN' } }, 'INVALID_ENVELOPE');
    for (const key of ['webhook-id', 'webhook-timestamp', 'webhook-signature']) {
      const event = signed(); delete event.headers[key]; await reject(event, 'INVALID_ENVELOPE');
    }
  });
  await test('Changing exact body bytes, recipient ID, language or action invalidates the signature', async () => {
    const event = signed();
    for (const body of [event.body + ' ', event.body.replace(A, B), event.body.replace('ckb', 'en'), event.body.replace('signup', 'recovery')]) {
      await reject({ ...event, body }, 'INVALID_SIGNATURE');
    }
    const changedId = signed(); changedId.headers['webhook-id'] += '_changed'; await reject(changedId, 'INVALID_SIGNATURE');
    const changedTime = signed(); changedTime.headers['webhook-timestamp'] = String(Number(changedTime.headers['webhook-timestamp']) - 1);
    await reject(changedTime, 'INVALID_SIGNATURE');
  });
  await test('Signed UTF-8 Sorani and formatted JSON are verified without normalizing the body', async () => {
    const event = fixture(); event.user.user_metadata.display_name = '\u0695\u06c6\u0698\u06cc\u0646 \u0626\u06d5\u06cc\u0646 \ud83d\udc9a';
    const body = JSON.stringify(event, null, 2), read = reader();
    assert.equal((await select(signed(body), read)).language.code, 'ckb');
    const changed = signed(body); changed.body = JSON.stringify(event); await reject(changed, 'INVALID_SIGNATURE');
  });
  await test('Expired and future events are rejected before any settings read', async () => {
    for (const age of [-360, 360, -86400, 86400]) await reject(signed(fixture(), { age }), 'INVALID_SIGNATURE');
    for (const age of [-60, 60]) assert.equal((await select(signed(fixture(), { age }), reader())).templateId, 'confirm-sign-up');
  });
  await test('Timestamp parser ambiguity, duplicate header casing and malformed signatures are rejected', async () => {
    for (const value of ['1e9', '0', '-1', ' 1234567890', '1234567890tail', '1234567890.0', '1'.repeat(14)]) {
      const event = signed(); event.headers['webhook-timestamp'] = value; await reject(event, 'INVALID_ENVELOPE');
    }
    for (const value of ['', 'v2,abc', 'v1', 'v1,abc', 'v1,' + 'a'.repeat(44), 'x'.repeat(1025)]) {
      const event = signed(); event.headers['webhook-signature'] = value; await reject(event, 'INVALID_ENVELOPE');
    }
    const duplicate = signed(); duplicate.headers['Webhook-Id'] = duplicate.headers['webhook-id']; await reject(duplicate, 'INVALID_ENVELOPE');
    for (const headers of [null, [], {}, { 'webhook-id': 1 }]) await reject({ body: signed().body, headers }, 'INVALID_ENVELOPE');
  });
  await test('Canonical mixed-case headers and multiple rotation signatures retain verification', async () => {
    const event = signed(), bad = signed(fixture(), { secret: otherSecret });
    event.headers['webhook-signature'] = `${bad.headers['webhook-signature']} ${event.headers['webhook-signature']}`;
    event.headers = Object.fromEntries(Object.entries(event.headers).map(([key, value]) => [key.toUpperCase(), value]));
    assert.equal((await select(event, reader())).templateId, 'confirm-sign-up');
  });
  await test('Server secret formats work; empty, weak, malformed and unsupported versions fail closed', async () => {
    for (const key of [secret, `whsec_${secret}`, `v1,whsec_${secret}`]) assert.equal((await select(signed(), reader(), key)).language.code, 'ckb');
    for (const key of ['', null, {}, ' ', 'v2,whsec_' + secret, secret + '\n', Buffer.alloc(16).toString('base64'), 'x'.repeat(201)]) {
      await reject(signed(), 'INVALID_CONFIGURATION', key);
    }
  });
  await test('Payload size is bounded in bytes before verification, including multibyte Sorani', async () => {
    for (const body of ['', null, {}, 'x'.repeat(262145), '\u0626'.repeat(131073), '{"text":"\ud800"}', '{"text":"\udc00"}']) {
      await reject({ body, headers: {} }, 'INVALID_ENVELOPE');
    }
  });
  await test('Malformed signed JSON and incomplete consumed event fields cannot reach account reads', async () => {
    await reject(signed('{'), 'INVALID_SIGNATURE');
    for (const event of [null, [], {}, { user: {} }, { user: { id: A }, email_data: [] }, { user: [], email_data: {} },
      { user: { id: A }, email_data: {} }, { user: { id: 2 }, email_data: { email_action_type: 'signup' } },
      { user: { id: A }, email_data: { email_action_type: {} } }]) await reject(signed(JSON.stringify(event)), 'INVALID_EVENT');
    for (const id of ['', 'not-a-user', A + '\n', '00000000-0000-0000-0000-000000000000']) await reject(signed(fixture('signup', id)), 'INVALID_RECIPIENT');
  });
  await test('Unknown actions and object prototype keys cannot select a fallback template', async () => {
    for (const action of ['email', 'email_change_current', 'email_change_new', 'toString', '__proto__', 'constructor', 'SIGNUP', 'signup ', '', 'delete_user']) {
      await reject(signed(fixture(action)), 'UNSUPPORTED_ACTION');
    }
  });
  await test('Only the authenticated recipient identity controls settings lookup, never metadata or URL hints', async () => {
    const event = fixture('recovery'); event.user.user_metadata.id = B; event.user.user_metadata.recipient_id = B;
    event.email_data.user_id = B; event.email_data.redirect_to += `?user=${B}&locale=en`;
    const read = reader('ckb'), envelope = signed(event); envelope.headers['accept-language'] = 'en';
    const result = await select(envelope, read); assert.equal(read.calls[0].id, A); assert.equal(result.language.code, 'ckb');
    const absent = await select(envelope, reader('en', { response: { data: null, error: null } }));
    assert.equal(absent.language.source, 'registration-metadata'); assert.equal(absent.language.code, 'ckb');
    event.user.user_metadata.app_language = 'unknown';
    const fallback = await select(signed(event), reader('en', { response: { data: null, error: null } }));
    assert.equal(fallback.language.code, 'en'); assert.equal(fallback.language.fallbackReason, 'unsupported-preference');
  });
  await test('Read failures and cross-account rows stop selection without leaking private provider errors', async () => {
    for (const [response, code] of [[{ data: null, error: { message: 'PRIVATE_BACKEND_ERROR' } }, 'SETTINGS_UNAVAILABLE'],
      [{ data: { user_id: B, app_language: 'ckb' }, error: null }, 'SETTINGS_MISMATCH']]) {
      await assert.rejects(select(signed(), reader('ckb', { response })), error => error.code === code && error.message === code && !error.cause);
    }
  });
  await test('Cancellation remains effective before and during a settings read', async () => {
    const controller = new AbortController(), read = reader(); controller.abort();
    await assert.rejects(select(signed(), read, secret, controller.signal), error => error.code === 'CANCELLED'); assert.equal(read.calls.length, 0);
    const active = new AbortController(); let release, lookupSignal;
    const promise = select(signed(), (id, signal) => { lookupSignal = signal; return new Promise(resolve => { release = resolve; }); }, secret, active.signal);
    await Promise.resolve(); active.abort(); await assert.rejects(promise, error => error.code === 'CANCELLED');
    assert.equal(lookupSignal.aborted, true); release({ data: null, error: null });
  });
  await test('Concurrent signed recipients remain isolated and cannot exchange locale or template', async () => {
    const pending = new Map(); const read = (id) => new Promise(resolve => pending.set(id, resolve));
    const first = select(signed(fixture('signup', A)), read), second = select(signed(fixture('recovery', B)), read);
    await Promise.resolve(); pending.get(B)({ data: { user_id: B, app_language: 'en' }, error: null });
    const resultB = await second; assert.equal(resultB.language.code, 'en'); assert.equal(resultB.templateId, 'reset-password');
    pending.get(A)({ data: { user_id: A, app_language: 'ckb' }, error: null });
    const resultA = await first; assert.equal(resultA.language.code, 'ckb'); assert.equal(resultA.templateId, 'confirm-sign-up');
  });
  await test('Repeated verified events select the same copy but never imply delivery deduplication', async () => {
    const envelope = signed(), read = reader(), a = await select(envelope, read), b = await select(envelope, read);
    assert.deepEqual(plain(a), plain(b)); assert.equal(read.calls.length, 2);
    assert.equal(a.delivery, 'not-requested'); assert.equal(a.runtimeReady, false);
  });
  await test('Selection output is immutable and contains no recipient, address, tokens, raw event or authority', async () => {
    const event = fixture(); event.user.role = 'super_admin'; event.user.password = 'PRIVATE_PASSWORD';
    const selected = await select(signed(event), reader());
    assert.equal(Object.isFrozen(selected), true); assert.equal(Object.isFrozen(selected.language), true);
    assert.deepEqual(Object.keys(selected).sort(), ['delivery', 'language', 'runtimeReady', 'status', 'templateId']);
    assert.doesNotMatch(JSON.stringify(selected), /fixture@|11111111|123456|FIXTURE_HASH|PRIVATE_|super_admin|supabase.co/);
  });
  await test('A template-family selection cannot be mistaken for validated delivery fields', async () => {
    const event = { user: { id: A }, email_data: { email_action_type: 'email_change' } };
    const result = await select(signed(event), reader());
    assert.equal(result.templateId, 'change-email-address'); assert.equal(result.runtimeReady, false);
    assert.equal(result.delivery, 'not-requested'); assert.equal('recipients' in result, false); assert.equal('token' in result, false);
  });
  await test('All selected IDs match the existing source-bound email templates without editing unknown subjects or disabled notices', async () => {
    const reviewOut = path.join(out, 'email-regression');
    const child = spawnSync(process.execPath, [path.join(root, 'scripts/admin-language-email-resource-check.cjs'), '--out', reviewOut],
      { cwd: root, encoding: 'utf8', timeout: 90000, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    assert.equal(child.status, 0, child.error?.message || child.stderr || child.stdout);
    const regression = JSON.parse(fs.readFileSync(path.join(reviewOut, 'readback.json'), 'utf8'));
    assert.equal(regression.ok, true); regressionGroups = regression.checks.length;
    const mapping = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/app/admin/language-export.generated.json'), 'utf8'));
    const source = JSON.parse(fs.readFileSync(path.join(root, 'apps/web/app/admin/language-source.generated.json'), 'utf8'));
    assert.deepEqual(Object.values(actions).sort(), mapping.providerEmails.templates.map(value => value.id).sort());
    assert.equal(mapping.providerEmails.missingSubjects.length, 5);
    assert.equal(mapping.providerEmails.templates.filter(template => template.noticeEnabled === false).length, 7);
    for (const code of ['en', 'ckb']) {
      const document = JSON.parse(fs.readFileSync(path.join(reviewOut, `${code}-email-review.json`), 'utf8'));
      assert.equal(document.currentSourceHash, source.sourceHash); assert.equal(document.mappingHash, mapping.sourceHash);
      assert.equal(document.sourceCaptureHash, mapping.providerEmails.sourceHash);
      assert.equal(document.approval, 'not-granted'); assert.equal(document.activation, 'not-requested'); assert.equal(document.runtimeReady, false);
      for (const action of Object.keys(actions)) {
        const selection = await select(signed(fixture(action)), reader(code));
        const matches = document.templates.filter(template => template.id === selection.templateId); assert.equal(matches.length, 1);
        assert.match(matches[0].previewHtml, new RegExp(`lang="${selection.language.locale}" dir="${selection.language.direction}"`));
        assert.equal(document.locale, selection.language.locale);
      }
    }
  });
  await test('Installed Supabase SDK receives only the signed user ID and two allowed settings columns', async () => {
    const { createClient } = require(require.resolve('@supabase/supabase-js', { paths: [path.join(root, 'rork-2026-main/expo')] }));
    let calls = 0;
    const sdk = createClient('https://fixture.supabase.co', 'fixture-key', { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (input, options) => {
        calls++; const url = new URL(input); assert.equal(options.method, 'GET'); assert.equal(url.pathname, '/rest/v1/user_settings');
        assert.deepEqual([...url.searchParams], [['select', 'user_id,app_language'], ['user_id', `eq.${A}`]]);
        return new Response(JSON.stringify([{ user_id: A, app_language: 'ckb' }]), { headers: { 'Content-Type': 'application/json' } });
      } } });
    const read = (id, signal) => sdk.from('user_settings').select('user_id,app_language').eq('user_id', id).abortSignal(signal).maybeSingle();
    const result = await select(signed(fixture('recovery')), read); assert.equal(result.templateId, 'reset-password'); assert.equal(calls, 1);
    await assert.rejects(select(signed(fixture(), { secret: otherSecret }), read)); assert.equal(calls, 1);
  });
  await test('Strict server TypeScript resolves the actual pinned verifier types and locale adapter', () => {
    const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022,
      allowImportingTsExtensions: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      paths: { 'npm:standardwebhooks@1.0.0': [path.join(root, 'node_modules/standardwebhooks/dist/index.d.ts')] } };
    const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([path.join(root, file)], options));
    assert.equal(diagnostics.length, 0, ts.formatDiagnosticsWithColorAndContext(diagnostics, { getCanonicalFileName: x => x, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
  });
  await test('No handler, sender, environment access, persistence or provider activation was added', () => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /Deno\.|process\.|fetch\(|console\.|\.insert\(|\.update\(|\.upsert\(|new Response|new Map/);
    assert.equal(require('../package.json').devDependencies.standardwebhooks, '1.0.0');
    assert.equal(require('standardwebhooks/package.json').version, '1.0.0');
    assert.equal(require('./master-scan-runner.cjs').stages.find(stage => stage.id === 'provider_email_event').risk, 'local');
  });
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: checks.every(check => check.status === 'PASS'), checks, cases, regressionGroups,
    boundary: 'Local signature verification and template-family/language selection only. No HTTP handler, sender, recipient/token/URL materialization, delivery acknowledgement, durable replay prevention, SMTP, deployment, database writes, account changes or activation. Signed consumed fields are validated; output is not delivery-ready.',
    sourceReferences: ['https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook',
      'https://github.com/supabase/auth/blob/master/internal/mailer/mailer.go', 'https://github.com/supabase/auth/blob/master/internal/api/mail.go',
      'https://github.com/standard-webhooks/standard-webhooks/tree/main/libraries/javascript'],
    sources: [file, localeFile, 'scripts/provider-email-event-check.cjs'].map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })) };
  fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
