const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadSource, ts } = require('./lib/isolated-source-test.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), file = 'supabase/functions/_shared/providerEmailBinding.ts';
const localeFile = 'supabase/functions/_shared/providerEmailLocale.ts', eventFile = 'supabase/functions/_shared/providerEmailEvent.ts';
const locale = loadSource(localeFile, { globals: { AbortController, setTimeout, clearTimeout } });
const eventApi = loadSource(eventFile, { imports: { 'npm:standardwebhooks@1.0.0': require('standardwebhooks'), './providerEmailLocale.ts': locale },
  globals: { TextEncoder, TextDecoder, atob, btoa } });
const api = loadSource(file, { imports: { 'node:crypto': crypto, './providerEmailEvent.ts': eventApi }, globals: { TextEncoder, TextDecoder, URL } });
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const pairHash = (email, token, pkce = false) => (pkce ? 'pkce_' : '') + crypto.createHash('sha224').update(email + token).digest('hex');
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const key = Buffer.alloc(32, 9).toString('base64');
const appRedirect = 'https://kurdlove-beta.pages.dev/auth?mode=recovery';
const adminRedirect = 'https://kurdlove-admin-staging.pages.dev/admin?mode=recovery&context=admin';
const actions = ['signup', 'invite', 'magiclink', 'email_change', 'recovery', 'reauthentication', 'password_changed_notification',
  'email_changed_notification', 'phone_changed_notification', 'identity_linked_notification', 'identity_unlinked_notification',
  'mfa_factor_enrolled_notification', 'mfa_factor_unenrolled_notification'];
function fixture(action = 'signup') {
  const user = { id: A, email: 'fixture+one@example.invalid', new_email: 'next@example.invalid', phone: '+4799999999', user_metadata: { app_language: 'ckb' } };
  return { user, email_data: { email_action_type: action, token: '000123', token_hash: pairHash(user.email, '000123'),
    token_new: '', token_hash_new: '', site_url: 'https://fixture-project.supabase.co', redirect_to: appRedirect,
    old_email: 'previous@example.invalid', old_phone: '+4788888888', provider: 'google', factor_type: 'totp',
    ...(action === 'email_change' ? { token_new: '000456', token_hash: pairHash(user.new_email, '000456'), token_hash_new: pairHash(user.email, '000123') } : {}) } };
}
function signed(value, secret = key) {
  const body = JSON.stringify(value), id = 'binding_fixture', timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', Buffer.from(secret, 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64');
  return { body, headers: { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` } };
}
function reader(code = 'ckb') {
  const calls = [];
  return Object.assign((id, signal) => { calls.push({ id, signal }); return Promise.resolve({ data: { user_id: id, app_language: code }, error: null }); }, { calls });
}
function prepare(value, policy, code = 'ckb', read = reader(code), signal) {
  const envelope = signed(value);
  return api.prepareProviderEmailBinding(envelope.body, envelope.headers, key, read, policy, signal);
}
function mutateDraft(policy, code, mutate, pin = true) {
  const next = structuredClone(policy), doc = JSON.parse(next.drafts[code].json); mutate(doc);
  next.drafts[code].json = JSON.stringify(doc); if (pin) next.drafts[code].sha256 = sha(next.drafts[code].json);
  return next;
}
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code && error.message === code && !error.cause);
function links(html) {
  const { parseFragment } = require('parse5'), found = [], tags = [];
  const visit = node => { if (node.tagName) { tags.push(node.tagName); for (const attr of node.attrs || []) {
    assert.ok(!attr.name.startsWith('on')); if (attr.name === 'href') found.push(new URL(attr.value));
  } } for (const child of node.childNodes || []) visit(child); };
  visit(parseFragment(html)); assert.ok(tags.every(tag => ['div', 'h2', 'p', 'a', 'bdi'].includes(tag))); return found;
}
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : path.join(root, 'tmp', `c02-email-binding-${crypto.randomUUID()}`);
  fs.mkdirSync(out, { recursive: true }); const checks = [], cases = []; let regressionGroups = 0, policy;
  const test = async (name, fn) => { try { await fn(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.stack }); } };
  await test('Fresh signed-event and real English/Sorani Excel regressions provide pinned review drafts', () => {
    const regressionOut = path.join(out, 'event-regression');
    const child = spawnSync(process.execPath, [path.join(root, 'scripts/provider-email-event-check.cjs'), '--out', regressionOut],
      { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    assert.equal(child.status, 0, child.error?.message || child.stderr || child.stdout);
    const regression = JSON.parse(fs.readFileSync(path.join(regressionOut, 'readback.json'), 'utf8'));
    assert.equal(regression.ok, true); regressionGroups = regression.checks.length + regression.regressionGroups;
    const draft = code => { const json = fs.readFileSync(path.join(regressionOut, 'email-regression', `${code}-email-review.json`), 'utf8'); return { json, sha256: sha(json) }; };
    policy = { projectOrigin: 'https://fixture-project.supabase.co', allowedRedirects: [appRedirect, adminRedirect], secureEmailChange: true,
      drafts: { en: draft('en'), ckb: draft('ckb') } };
  });
  if (policy) {
    await test('Twelve complete action payloads bind in both locales; unlink is explicitly blocked in both', async () => {
      for (const action of actions) for (const code of ['en', 'ckb']) {
        if (action === 'identity_unlinked_notification') {
          await rejects(prepare(fixture(action), policy, code), 'RECIPIENT_UNRESOLVED');
          cases.push({ action, code, outcome: 'SAFELY_BLOCKED_RECIPIENT_UNRESOLVED' }); continue;
        }
        const result = await prepare(fixture(action), policy, code);
        assert.equal(result.language.code, code); assert.equal(result.runtimeReady, false); assert.equal(result.delivery, 'not-requested');
        assert.equal(result.approval, 'not-granted'); assert.equal(result.activation, 'not-requested');
        for (const message of result.messages) {
          assert.match(message.html, new RegExp(`lang="${code === 'ckb' ? 'ckb-IQ' : 'en-US'}" dir="${code === 'ckb' ? 'rtl' : 'ltr'}"`));
          assert.doesNotMatch(message.html + message.text + message.subject, /\{\{ \./); links(message.html);
        }
        cases.push({ action, code, outcome: 'BOUND_REVIEW_ONLY', messages: result.messages.length });
      }
    });
    await test('Bad signatures never read accounts or bind token values', async () => {
      const envelope = signed(fixture(), Buffer.alloc(32, 1).toString('base64')), read = reader();
      await rejects(api.prepareProviderEmailBinding(envelope.body, envelope.headers, key, read, policy), 'INVALID_SIGNATURE');
      assert.equal(read.calls.length, 0);
    });
    await test('Approved project URL wins over signed site_url, metadata and injected URLs', async () => {
      const value = fixture(); value.email_data.site_url = 'https://evil.example.invalid';
      value.user.user_metadata.ConfirmationURL = 'javascript:alert(1)'; value.email_data.ConfirmationURL = 'https://evil.example.invalid';
      const result = await prepare(value, policy); const [url] = links(result.messages[0].html);
      assert.equal(url.origin, policy.projectOrigin); assert.equal(url.pathname, '/auth/v1/verify');
      assert.deepEqual([...url.searchParams.keys()], ['token', 'type', 'redirect_to']);
      assert.equal(url.searchParams.get('token'), value.email_data.token_hash); assert.equal(url.searchParams.get('type'), 'signup');
      assert.doesNotMatch(result.messages[0].html, /evil|javascript/);
    });
    await test('App and admin HTTPS redirects are preserved exactly without converting the destination', async () => {
      for (const redirect of [appRedirect, adminRedirect]) {
        const value = fixture('recovery'); value.email_data.redirect_to = redirect;
        const result = await prepare(value, policy); const [url] = links(result.messages[0].html);
        assert.equal(url.searchParams.get('redirect_to'), redirect); assert.equal(url.searchParams.get('type'), 'recovery');
        assert.ok(result.messages[0].text.includes(url.href)); assert.equal([...url.searchParams].length, 3);
      }
    });
    await test('Unsafe, local, unlisted, duplicate-query and lookalike redirect destinations are rejected', async () => {
      for (const redirect of ['http://127.0.0.1/auth', 'https://localhost/auth', 'https://127.0.0.1/auth', 'exp://host/auth', 'javascript:alert(1)',
        'https://evil.example.invalid/auth', appRedirect + '&redirect_to=https://evil.example.invalid', appRedirect + '#token',
        appRedirect.replace('pages.dev', 'pages.dev.evil.invalid'), 'https://user:pass@kurdlove-beta.pages.dev/auth', appRedirect + '\n',
        appRedirect.replace('/auth', '/%61uth'), appRedirect.replace('https:', 'https:\\'), appRedirect + '&mode=signup']) {
        const value = fixture(); value.email_data.redirect_to = redirect; await rejects(prepare(value, policy), 'UNSAFE_REDIRECT');
      }
    });
    await test('Invalid trusted policy stops before account access and cannot allow insecure transport', async () => {
      for (const change of [p => p.projectOrigin = 'http://fixture.invalid', p => p.projectOrigin += '/nested', p => p.allowedRedirects = [],
        p => p.allowedRedirects = ['https://127.0.0.1/auth'], p => p.allowedRedirects = ['https://host.local/auth'],
        p => p.secureEmailChange = undefined, p => p.drafts.ckb.sha256 = 'invalid']) {
        const p = structuredClone(policy); change(p); const read = reader();
        await rejects(prepare(fixture(), p, 'ckb', read), 'INVALID_POLICY'); assert.equal(read.calls.length, 0);
      }
    });
    await test('OTP/hash/recipient pairing is checked, including PKCE and leading zero codes', async () => {
      const value = fixture(); value.email_data.token_hash = pairHash(value.user.email, value.email_data.token, true);
      const [url] = links((await prepare(value, policy)).messages[0].html); assert.equal(url.searchParams.get('token'), value.email_data.token_hash);
      for (const mutate of [v => v.user.email = 'other@example.invalid', v => v.email_data.token = '999999',
        v => v.email_data.token_hash = 'f'.repeat(56), v => v.email_data.token_hash += '&type=recovery',
        v => v.email_data.token_hash = v.email_data.token_hash.toUpperCase()]) {
        const changed = fixture(); mutate(changed); await rejects(prepare(changed, policy), 'INVALID_TOKEN_PAIR');
      }
      for (const token of ['', 123, '12345', '12345678901', '123456\n', '<b>123456</b>']) {
        const changed = fixture(); changed.email_data.token = token; await rejects(prepare(changed, policy), 'INVALID_VALUE');
      }
    });
    await test('Secure email change keeps current/new recipients with their counterintuitive correct hashes', async () => {
      const value = fixture('email_change'), result = await prepare(value, policy);
      assert.equal(result.messages.length, 2);
      assert.equal(result.messages[0].recipient, value.user.email); assert.equal(result.messages[1].recipient, value.user.new_email);
      assert.equal(links(result.messages[0].html)[0].searchParams.get('token'), value.email_data.token_hash_new);
      assert.equal(links(result.messages[1].html)[0].searchParams.get('token'), value.email_data.token_hash);
      assert.ok(result.messages.every(message => message.text.includes(value.user.new_email)));
      const swapped = fixture('email_change'); [swapped.email_data.token_hash, swapped.email_data.token_hash_new] = [swapped.email_data.token_hash_new, swapped.email_data.token_hash];
      await rejects(prepare(swapped, policy), 'INVALID_TOKEN_PAIR');
      const missing = fixture('email_change'); missing.email_data.token_hash_new = ''; await rejects(prepare(missing, policy), 'INVALID_TOKEN_PAIR');
    });
    await test('Single-pair email change supports both documented fields and first email on a phone-only account', async () => {
      for (const tokenField of ['token', 'token_new']) for (const phoneOnly of [false, true]) {
        const value = fixture('email_change'); value.email_data.token = ''; value.email_data.token_new = ''; value.email_data.token_hash_new = '';
        value.email_data[tokenField] = '000456'; if (phoneOnly) value.user.email = '';
        const result = await prepare(value, { ...policy, secureEmailChange: phoneOnly });
        assert.equal(result.messages.length, 1); assert.equal(result.messages[0].recipient, value.user.new_email);
        assert.equal(links(result.messages[0].html)[0].searchParams.get('token'), value.email_data.token_hash);
      }
      const conflict = fixture('email_change'); conflict.email_data.token_hash_new = '';
      await rejects(prepare(conflict, { ...policy, secureEmailChange: false }), 'INVALID_TOKEN_PAIR');
    });
    await test('Changed-address notices target the previous address, not the current one', async () => {
      const value = fixture('email_changed_notification'), result = await prepare(value, policy);
      assert.equal(result.messages[0].recipient, value.email_data.old_email); assert.equal(result.messages[0].purpose, 'previous-email');
      assert.ok(result.messages[0].text.includes(value.email_data.old_email)); assert.ok(result.messages[0].text.includes(value.user.email));
      assert.equal(links(result.messages[0].html).length, 0);
    });
    await test('Unlink refuses the promoted account address even if extra payload fields claim another recipient', async () => {
      const value = fixture('identity_unlinked_notification'); value.email_data.recipient_email = 'removed@example.invalid';
      value.user.user_metadata.recipient_email = 'removed@example.invalid';
      await rejects(prepare(value, policy), 'RECIPIENT_UNRESOLVED');
    });
    await test('HTML-like values are inert escaped text and are never recursively interpreted as templates', async () => {
      for (const payload of ['<img src=x onerror=alert(1)>', 'A & B "quoted"', '{{ .Token }}', '\u0626\u06d5\u0648\u200c\u0626\u06d5\u06cc\u0646']) {
        const value = fixture('identity_linked_notification'); value.email_data.provider = payload;
        const message = (await prepare(value, policy)).messages[0]; links(message.html);
        assert.ok(message.text.includes(payload)); assert.doesNotMatch(message.html, /<img|<script/);
        if (payload.includes('Token')) { assert.ok(message.html.includes('{{ .Token }}')); assert.ok(!message.html.includes('000123')); }
      }
    });
    await test('CRLF, hidden bidi overrides, broken Unicode and oversized values fail with redacted errors', async () => {
      for (const text of ['x\r\nBcc: private@example.invalid', 'google\u202e', 'google\u2066', 'x\u0000', '\ud800', 'x'.repeat(129)]) {
        const value = fixture('identity_linked_notification'); value.email_data.provider = text;
        await rejects(prepare(value, policy), 'INVALID_VALUE');
      }
      for (const email of ['a@example.invalid,b@example.invalid', 'x\r\n@example.invalid', '<x>@example.invalid', 'not-an-address']) {
        const value = fixture(); value.user.email = email; await rejects(prepare(value, policy), 'INVALID_VALUE');
      }
    });
    await test('Sorani dynamic addresses and verification numbers receive isolated LTR spans', async () => {
      const value = fixture('email_changed_notification'), message = (await prepare(value, policy)).messages[0];
      assert.ok(message.html.includes(`<bdi dir="ltr">${value.email_data.old_email}</bdi>`));
      const otpMessage = (await prepare(fixture('reauthentication'), policy)).messages[0];
      assert.ok(otpMessage.html.includes('<bdi dir="ltr">000123</bdi>')); assert.ok(otpMessage.subject.includes('000123'));
      assert.equal(links(otpMessage.html).length, 0); assert.doesNotMatch(otpMessage.subject, /<|>|\r|\n/);
    });
    await test('Draft fingerprint, locale, inactive gates and template identities cannot drift', async () => {
      await rejects(prepare(fixture(), mutateDraft(policy, 'ckb', doc => doc.templates[0].blocks[0].text += '!', false)), 'INVALID_DRAFT');
      for (const mutate of [d => d.locale = 'en-US', d => d.direction = 'ltr', d => d.approval = 'granted', d => d.activation = 'requested',
        d => d.runtimeReady = true, d => d.configurationVerified = true, d => d.delivery = 'ready',
        d => d.templates[1].id = d.templates[0].id, d => d.templates.pop()]) {
        await rejects(prepare(fixture(), mutateDraft(policy, 'ckb', mutate)), 'INVALID_DRAFT');
      }
    });
    await test('Untrusted markup fields are ignored; changed block types, parameters and copy injection are rejected', async () => {
      const ignored = mutateDraft(policy, 'ckb', doc => doc.templates[0].previewHtml = '<script>alert(1)</script>');
      assert.doesNotMatch((await prepare(fixture(), ignored)).messages[0].html, /script/);
      for (const mutate of [d => d.templates[0].blocks[0].tag = 'script', d => d.templates[0].blocks[0].text = '<script>bad</script>',
        d => d.templates[0].blocks[1].text += ' {{ .Token }}', d => d.templates[0].blocks[1].text += ' {{ .Data.secret }}',
        d => d.templates[0].subject = 'Subject\r\nBcc: private@example.invalid', d => d.templates[0].blocks.splice(2, 1)]) {
        await rejects(prepare(fixture(), mutateDraft(policy, 'ckb', mutate)), 'INVALID_DRAFT');
      }
    });
    await test('Missing subjects and disabled notices stay explicit blockers, never invented copy or activation', async () => {
      for (const action of ['invite', 'email_change', 'password_changed_notification', 'email_changed_notification', 'phone_changed_notification']) {
        const result = await prepare(fixture(action), policy); assert.ok(result.messages.every(message => message.subject === null));
        assert.ok(result.blockers.includes('missing-subject'));
      }
      for (const action of actions.filter(action => action.endsWith('_notification') && !action.startsWith('identity_unlinked'))) {
        const result = await prepare(fixture(action), policy); assert.ok(result.blockers.includes('notice-disabled'));
        assert.ok(result.blockers.includes('sending-disabled')); assert.equal(result.runtimeReady, false);
      }
    });
    await test('Policy and draft inputs cannot change during the recipient settings await', async () => {
      const p = structuredClone(policy); let release;
      const pending = prepare(fixture(), p, 'ckb', () => new Promise(resolve => { release = resolve; }));
      await Promise.resolve(); p.projectOrigin = 'https://evil.example.invalid'; p.allowedRedirects.length = 0; p.drafts.ckb.json = '{}';
      release({ data: { user_id: A, app_language: 'ckb' }, error: null });
      assert.equal(links((await pending).messages[0].html)[0].origin, policy.projectOrigin);
    });
    await test('Cancellation and wrong-account replies cannot return partially bound messages', async () => {
      const abort = new AbortController(); abort.abort();
      await rejects(prepare(fixture(), policy, 'ckb', reader(), abort.signal), 'CANCELLED');
      await rejects(prepare(fixture(), policy, 'ckb', () => Promise.resolve({ data: { user_id: B, app_language: 'en' }, error: null })), 'SETTINGS_MISMATCH');
    });
    await test('Results and all nested collections are frozen, with no delivery dispatch capability', async () => {
      const result = await prepare(fixture(), policy);
      for (const part of [result, result.language, result.blockers, result.messages, ...result.messages]) assert.equal(Object.isFrozen(part), true);
      assert.equal(result.status, 'bound-review-only-not-connected'); assert.equal(result.runtimeReady, false);
      assert.doesNotMatch(Object.keys(result).join(','), /secret|event|user|headers|dispatch/);
    });
  }
  await test('Strict TypeScript checks the actual Node crypto, pinned verifier and server reader types', () => {
    const options = { noEmit: true, strict: true, skipLibCheck: true, types: [], target: ts.ScriptTarget.ES2022, allowImportingTsExtensions: true,
      module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      paths: { 'npm:standardwebhooks@1.0.0': [path.join(root, 'node_modules/standardwebhooks/dist/index.d.ts')] } };
    const errors = ts.getPreEmitDiagnostics(ts.createProgram([path.join(root, file)], options));
    assert.equal(errors.length, 0, ts.formatDiagnosticsWithColorAndContext(errors, { getCanonicalFileName: x => x, getCurrentDirectory: () => root, getNewLine: () => '\n' }));
  });
  await test('No sender, environment access, network, logs, DB writes or deployment are present', () => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(source, /Deno\.|process\.|fetch\(|console\.|\.insert\(|\.upsert\(|new Response/);
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    const imports = ast.statements.filter(ts.isImportDeclaration).map(node => node.moduleSpecifier.text);
    assert.deepEqual(imports, ['node:crypto', './providerEmailEvent.ts', './providerEmailLocale.ts']);
    const inspect = node => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'update') {
        const receiver = node.expression.expression;
        assert.ok(ts.isCallExpression(receiver) && ts.isIdentifier(receiver.expression) && receiver.expression.text === 'createHash',
          'Only a local createHash().update() call is allowed, not a database update');
      }
      ts.forEachChild(node, inspect);
    };
    inspect(ast);
    assert.equal(require('./master-scan-runner.cjs').stages.find(stage => stage.id === 'provider_email_binding').risk, 'local');
  });
  const report = { task: 'C02', checkedAt: new Date().toISOString(), ok: checks.every(check => check.status === 'PASS'), checks, cases, regressionGroups,
    boundary: 'Local authenticated binding with synthetic values only. Twelve action types render in two locales; identity unlink intentionally blocks because the current provider event cannot identify the removed recipient. No real payload, inbox, send, activation, endpoint, live lookup, provider write or deployment. Missing subjects, disabled notices and review gates remain open. Actual mobile inbox/native deep-link acceptance and durable send deduplication are not claimed.',
    sourceReferences: ['https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook',
      'https://github.com/supabase/auth/blob/master/internal/mailer/templatemailer/templatemailer.go',
      'https://github.com/supabase/auth/blob/master/internal/crypto/crypto.go', 'https://github.com/supabase/auth/blob/master/internal/api/mail.go'],
    sources: [file, eventFile, localeFile, 'scripts/provider-email-binding-check.cjs'].map(file => ({ file, sha256: sha(fs.readFileSync(path.join(root, file))) })) };
  fs.writeFileSync(path.join(out, 'readback.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2)); if (!report.ok) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
