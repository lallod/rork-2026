const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadSource, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const sourcePath = 'supabase/candidates/b01-member-translation/memberBoundary.ts';
const transportPath = 'supabase/candidates/b01-member-translation/pilotTransport.ts';
const contractPath = 'supabase/candidates/b01-member-translation/pilotContract.ts';
const contract = loadSource(contractPath);
const fieldsPath = 'supabase/candidates/b01-member-translation/contentFields.ts';
const fields = loadSource(fieldsPath);
const transport = loadSource(transportPath, {
  imports: { './pilotContract.ts': contract },
  globals: { AbortController, TextDecoder, setTimeout, clearTimeout },
});
const boundary = loadSource(sourcePath, {
  imports: { './pilotContract.ts': contract, './pilotTransport.ts': transport, './contentFields.ts': fields },
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const memberA = '11111111-1111-4111-8111-111111111111';
const memberB = '22222222-2222-4222-8222-222222222222';
const contentId = '33333333-3333-4333-8333-333333333333';
const consentId = '44444444-4444-4444-8444-444444444444';
const request = () => ({ kind: 'post', id: contentId, field: 'body', target: 'nb' });
const envelope = (translation = 'Hei') => new Response(JSON.stringify({ success: true, result: { choices: [{
  finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ translation }) },
}] } }), { headers: { 'content-type': 'application/json' } });
const reject = (reason, quotaDebitAttempted = false, requestAttempted = false) => ({
  status: 'rejected', reason, quotaDebitAttempted, requestAttempted, automaticRetry: false,
});
const review = (translation = 'Hei') => ({
  status: 'review-required', translation, semanticAcceptance: false,
  requestAttempted: true, automaticRetry: false, quotaDebitAttempted: true,
});

function setup() {
  const state = {
    policy: { enabled: true, memberProcessingApproved: true, languageQualityApproved: true,
      provider: 'cloudflare-workers-ai', model: '@cf/google/gemma-4-26b-a4b-it', version: 'synthetic-v1' },
    member: { id: memberA, status: 'active', adultVerified: true },
    consent: { id: consentId, memberId: memberA, provider: 'cloudflare-workers-ai',
      policyVersion: 'synthetic-v1', granted: true, revokedAt: null },
    content: { forMemberId: memberA, id: contentId, kind: 'post', field: 'body', revision: 'r1',
      source: 'en', text: 'Hello', preserve: [] },
  };
  const calls = { policy: 0, auth: 0, consent: [], content: [], quota: [], fetch: [] };
  const ports = {
    async readPolicy() { calls.policy++; return state.policy; },
    async authenticate() { calls.auth++; return state.member; },
    async readConsent(...args) { calls.consent.push(args); return state.consent; },
    async readAuthorizedContent(...args) { calls.content.push(args); return state.content; },
    async debitQuota(...args) { calls.quota.push(args); return true; },
  };
  const options = { accountId: 'a'.repeat(32), apiToken: 'synthetic-only-not-a-key',
    async fetch(...args) { calls.fetch.push(args); return envelope(); } };
  const run = async (input = request()) => plain(await boundary.runMemberTranslationBoundary(input, ports, options));
  return { state, calls, ports, options, run };
}

async function check() {
  const tests = [];
  const test = async (name, run) => { await run(); tests.push({ name, status: 'PASS' }); };
  await test('Client input accepts only a content reference and supported target; it cannot supply identity, text, consent or budget', async () => {
    for (const input of [null, [], {}, { ...request(), id: 'https://example.invalid' },
      { ...request(), kind: '__proto__' }, { ...request(), target: 'ku' }, { ...request(), target: 'en-US' },
      { ...request(), field: undefined }, { ...request(), field: 'email' }, { ...request(), field: 'body,author_id' },
      ...['text', 'memberId', 'source', 'preserve', 'autoTranslate', 'consent', 'limit', 'apiToken', 'endpoint']
        .map((key) => ({ ...request(), [key]: 'injected' }))]) {
      const h = setup();
      assert.deepEqual(await h.run(input), reject('invalid-request'));
      assert.equal(h.calls.policy, 0);
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Missing server dependencies fail closed before policy, auth or provider calls', async () => {
    const h = setup();
    assert.deepEqual(plain(await boundary.runMemberTranslationBoundary(request(), null, h.options)), reject('invalid-configuration'));
    for (const name of Object.keys(h.ports)) {
      assert.deepEqual(plain(await boundary.runMemberTranslationBoundary(request(), { ...h.ports, [name]: null }, h.options)), reject('invalid-configuration'));
    }
    assert.deepEqual(plain(await boundary.runMemberTranslationBoundary(request(), h.ports, null)), reject('invalid-configuration'));
    assert.deepEqual(plain(await boundary.runMemberTranslationBoundary(request(), h.ports, { ...h.options, fetch: null })), reject('invalid-configuration'));
    assert.equal(h.calls.policy, 0);
  });
  await test('Invalid provider configuration does not debit a member budget before the transport rejects it', async () => {
    for (const change of [{ accountId: null }, { accountId: '../other' }, { apiToken: '' },
      { apiToken: 'bad\r\nHeader:value' }, { timeoutMs: 999 }, { timeoutMs: 30001 }, { timeoutMs: NaN }]) {
      const h = setup(); Object.assign(h.options, change);
      assert.deepEqual(await h.run(), reject('invalid-configuration'));
      assert.equal(h.calls.policy, 0); assert.equal(h.calls.quota.length, 0); assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Enabled, privacy and language approvals plus the exact model/provider/version are all mandatory server facts', async () => {
    for (const change of [{ enabled: false }, { enabled: undefined }, { memberProcessingApproved: false },
      { languageQualityApproved: undefined }, { provider: 'other' }, { model: 'other' }, { version: '' }, { version: 1 }]) {
      const h = setup(); Object.assign(h.state.policy, change);
      assert.deepEqual(await h.run(), reject('unavailable'));
      assert.equal(h.calls.auth, 0);
      assert.equal(h.calls.quota.length, 0);
    }
  });
  await test('Unauthenticated, suspended, deleted, unverified-adult and malformed identities cannot read member content', async () => {
    for (const value of [null, {}, { id: memberA, status: 'suspended', adultVerified: true },
      { id: memberA, status: 'deleted', adultVerified: true }, { id: memberA, status: 'active', adultVerified: false },
      { id: 'not-a-user', status: 'active', adultVerified: true }]) {
      const h = setup(); h.state.member = value;
      assert.deepEqual(await h.run(), reject('unauthorized'));
      assert.equal(h.calls.consent.length, 0);
      assert.equal(h.calls.content.length, 0);
    }
  });
  await test('Legacy autoTranslate, another member receipt, revoked or stale consent never authorizes external processing', async () => {
    for (const value of [null, { autoTranslate: true }, {}, ...[
      { id: undefined }, { memberId: memberB }, { granted: false }, { revokedAt: '2026-10-17' },
      { revokedAt: undefined }, { policyVersion: 'older-v0' }, { provider: 'other' },
    ].map((change) => ({ ...setup().state.consent, ...change }))]) {
      const h = setup(); h.state.consent = value;
      assert.deepEqual(await h.run(), reject('consent-required'));
      assert.equal(h.calls.content.length, 0);
      assert.equal(h.calls.quota.length, 0);
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Inaccessible, wrong-owner/reference, invalid, empty and oversized content share one non-disclosing denial', async () => {
    for (const value of [null, {}, ...[
      { forMemberId: memberB }, { id: memberB }, { kind: 'message' }, { field: 'about' }, { field: undefined }, { revision: '' }, { source: 'ku' },
      { source: 'nb' }, { text: '' }, { text: 'x'.repeat(2001) }, { preserve: ['absent'] }, { preserve: [1] },
    ].map((change) => ({ ...setup().state.content, ...change }))]) {
      const h = setup(); h.state.content = value;
      assert.deepEqual(await h.run(), reject('content-unavailable'));
      assert.equal(h.calls.quota.length, 0);
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Approved server facts produce exactly one quota debit and one protected transport call; text still requires review', async () => {
    const h = setup();
    assert.deepEqual(await h.run(), review());
    assert.equal(h.calls.policy, 3);
    assert.equal(h.calls.auth, 3);
    assert.equal(h.calls.consent.length, 3);
    assert.equal(h.calls.content.length, 3);
    assert.equal(h.calls.quota.length, 1);
    assert.deepEqual(plain(h.calls.quota[0].slice(0, 3)), [memberA, request(), 'synthetic-v1']);
    assert.equal(h.calls.fetch.length, 1);
    const [url, init] = h.calls.fetch[0];
    assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${'a'.repeat(32)}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    const payload = JSON.parse(init.body);
    assert.deepEqual(JSON.parse(payload.messages[1].content), {
      source_language: 'English', target_language: 'Norwegian Bokmal', text: 'Hello', preserve: [],
    });
    for (const secret of [memberA, contentId, consentId, 'synthetic-v1', 'synthetic-only-not-a-key']) {
      assert.ok(!init.body.includes(secret));
    }
  });
  await test('All nine fields require the same independent member, content and field binding', async () => {
    for (const [kind, field] of [['post', 'body'], ['comment', 'body'], ['message', 'body'],
      ['profile', 'bio'], ['profile', 'about'], ['event', 'title'], ['event', 'description'], ['service', 'title'], ['service', 'description']]) {
      const h = setup(); h.state.content.kind = kind; h.state.content.field = field;
      assert.deepEqual(await h.run({ ...request(), kind, field }), review());
      assert.equal(h.calls.quota.length, 1);
    }
  });
  await test('Quota denial, non-boolean success and failed durable storage never fall back to an unmetered call', async () => {
    for (const value of [false, undefined, 1, 'true', { allowed: true }]) {
      const h = setup(); h.ports.debitQuota = async () => value;
      assert.deepEqual(await h.run(), reject('quota-unavailable', true));
      assert.equal(h.calls.fetch.length, 0);
    }
    const h = setup(); h.ports.debitQuota = async () => { throw new Error('database credentials and private query'); };
    assert.deepEqual(await h.run(), reject('service-unavailable', true));
    assert.equal(h.calls.fetch.length, 0);
  });
  await test('Three concurrent requests obey one atomic adapter debit; this is not a real database concurrency test', async () => {
    const h = setup(); let units = 1; let attempts = 0;
    h.ports.debitQuota = async () => { attempts++; if (units === 0) return false; units--; return true; };
    const results = await Promise.all([h.run(), h.run(), h.run()]);
    assert.equal(results.filter((r) => r.status === 'review-required').length, 1);
    assert.equal(results.filter((r) => r.reason === 'quota-unavailable').length, 2);
    assert.equal(attempts, 3);
    assert.equal(h.calls.fetch.length, 1);
  });
  await test('Session expiry, account switching or inactive status during quota work prevents dispatch', async () => {
    for (const change of [(s) => { s.member = null; }, (s) => { s.member.id = memberB; },
      (s) => { s.member.status = 'suspended'; }]) {
      const h = setup(); h.ports.debitQuota = async () => { change(h.state); return true; };
      assert.deepEqual(await h.run(), reject('access-changed', true));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Revocation or a replaced consent receipt after quota work prevents dispatch', async () => {
    for (const change of [{ granted: false }, { revokedAt: '2026-10-17' }, { id: memberB }]) {
      const h = setup(); h.ports.debitQuota = async () => { Object.assign(h.state.consent, change); return true; };
      assert.deepEqual(await h.run(), reject('access-changed', true));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Content edits, deletion or loss of read access during quota work prevent dispatch, even with an unchanged revision', async () => {
    for (const change of [(s) => { s.content.text = 'New content'; }, (s) => { s.content.revision = 'r2'; },
      (s) => { s.content = null; }, (s) => { s.content.forMemberId = memberB; }]) {
      const h = setup(); h.ports.debitQuota = async () => { change(h.state); return true; };
      assert.deepEqual(await h.run(), reject('access-changed', true));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Disabled processing or a changed accepted policy after quota work prevents dispatch', async () => {
    for (const change of [{ enabled: false }, { memberProcessingApproved: false }, { languageQualityApproved: false },
      { version: 'synthetic-v2' }]) {
      const h = setup(); h.ports.debitQuota = async () => { Object.assign(h.state.policy, change); return true; };
      assert.deepEqual(await h.run(), reject('access-changed', true));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Revoked access or edited content while the provider is responding withholds translated text after one charged attempt', async () => {
    for (const change of [(s) => { s.member = null; }, (s) => { s.consent.granted = false; },
      (s) => { s.content = null; }, (s) => { s.content.text = 'Changed'; }, (s) => { s.policy.enabled = false; }]) {
      const h = setup(); let calls = 0;
      h.options.fetch = async () => { calls++; change(h.state); return envelope(); };
      assert.deepEqual(await h.run(), reject('access-changed', true, true));
      assert.equal(calls, 1);
      assert.equal(h.calls.quota.length, 1);
    }
  });
  await test('Request and server credential options are snapshotted before asynchronous authorization', async () => {
    const h = setup(); const input = request();
    h.ports.authenticate = async () => {
      input.id = memberB; input.target = 'ckb'; input.text = 'injected';
      h.options.accountId = 'b'.repeat(32); h.options.apiToken = 'changed';
      return h.state.member;
    };
    assert.deepEqual(await h.run(input), review());
    assert.equal(h.calls.content[0][1].id, contentId);
    assert.equal(h.calls.fetch[0][1].headers.Authorization, 'Bearer synthetic-only-not-a-key');
    assert.ok(h.calls.fetch[0][0].includes('a'.repeat(32)));
  });
  await test('Provider transport cannot be replaced by editing the configuration object during authorization', async () => {
    const h = setup();
    h.ports.authenticate = async () => { h.options.fetch = () => { throw new Error('replacement must not run'); }; return h.state.member; };
    assert.deepEqual(await h.run(), review());
    assert.equal(h.calls.fetch.length, 1);
  });
  await test('Protected literal arrays are copied; mutating server content while waiting cannot alter accepted input', async () => {
    const h = setup(); h.state.content.preserve = ['Hello'];
    h.ports.debitQuota = async () => { h.state.content.preserve.length = 0; return true; };
    assert.deepEqual(await h.run(), reject('access-changed', true));
    assert.equal(h.calls.fetch.length, 0);
  });
  await test('A pre-cancelled request performs no policy, member, quota or provider operation', async () => {
    const h = setup(); const controller = new AbortController(); controller.abort(); h.options.signal = controller.signal;
    assert.deepEqual(await h.run(), reject('cancelled'));
    assert.equal(h.calls.policy, 0); assert.equal(h.calls.quota.length, 0); assert.equal(h.calls.fetch.length, 0);
  });
  await test('Cancellation during each pre-dispatch await cannot start a later provider request', async () => {
    for (const name of ['readPolicy', 'authenticate', 'readConsent', 'readAuthorizedContent', 'debitQuota']) {
      const h = setup(); const controller = new AbortController(); h.options.signal = controller.signal;
      const original = h.ports[name];
      h.ports[name] = async (...args) => { const result = await original(...args); controller.abort(); return result; };
      assert.deepEqual(await h.run(), reject('cancelled', name === 'debitQuota'));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Cancellation during a dispatched provider request preserves the attempt and quota facts and never retries', async () => {
    const h = setup(); const controller = new AbortController(); h.options.signal = controller.signal;
    let calls = 0;
    h.options.fetch = async () => { calls++; controller.abort(); return envelope(); };
    assert.deepEqual(await h.run(), reject('cancelled', true, true));
    assert.equal(calls, 1); assert.equal(h.calls.quota.length, 1);
  });
  await test('Auth, consent, read and policy exceptions are sanitized and cannot trigger provider work', async () => {
    for (const name of ['readPolicy', 'authenticate', 'readConsent', 'readAuthorizedContent']) {
      const h = setup(); h.ports[name] = async () => { throw new Error('private-member-text secret-token sql-query'); };
      assert.deepEqual(await h.run(), reject('service-unavailable'));
      assert.equal(h.calls.fetch.length, 0);
    }
  });
  await test('Post-dispatch authorization errors withhold output without claiming the provider request or quota was undone', async () => {
    const h = setup();
    h.options.fetch = async () => { h.ports.authenticate = async () => { throw new Error('sensitive auth detail'); }; return envelope(); };
    assert.deepEqual(await h.run(), reject('service-unavailable', true, true));
    assert.equal(h.calls.quota.length, 1);
  });
  await test('Quota-limited and structurally rejected provider replies retain the existing transport checks and cannot become success', async () => {
    const h = setup();
    h.options.fetch = async () => new Response(JSON.stringify({ errors: [{ code: 3036, message: 'Upgrade secret' }] }),
      { status: 429, headers: { 'content-type': 'application/json' } });
    assert.deepEqual(await h.run(), reject('quota-exhausted', true, true));
    assert.equal(h.calls.quota.length, 1);
    const other = setup(); other.state.content.text = 'Hello 13';
    assert.deepEqual(await other.run(), reject('changed-numbers', true, true));
  });
  await test('Two member contexts remain isolated; the boundary stores no global identity, quota or translated content', async () => {
    const a = setup(); const b = setup();
    b.state.member.id = memberB; b.state.consent.memberId = memberB; b.state.content.forMemberId = memberB;
    b.state.content.text = 'Goodbye'; b.options.fetch = async () => envelope('Ha det');
    const values = await Promise.all([a.run(), b.run()]);
    assert.deepEqual(values, [review(), review('Ha det')]);
    assert.equal(a.calls.quota[0][0], memberA); assert.equal(b.calls.quota[0][0], memberB);
    assert.ok(a.calls.fetch[0][1].body.includes('Hello')); assert.ok(!a.calls.fetch[0][1].body.includes('Goodbye'));
  });
  await test('App activation remains false; this candidate installs no HTTP route, credential loader, consent store or quota fallback', async () => {
    const flag = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE');
    assert.equal(flag.node.kind, ts.SyntaxKind.FalseKeyword);
    const source = fs.readFileSync(sourcePath, 'utf8');
    assert.ok(!/Deno\.serve|process\.env|Deno\.env|localStorage|new Map\(/.test(source));
  });

  const receipt = {
    recordedAt: new Date().toISOString(), taskId: 'B01', boundaryVersion: boundary.MEMBER_TRANSLATION_BOUNDARY_VERSION,
    scope: 'Inactive server orchestration with synthetic auth/access/consent/quota adapters and fake provider HTTP responses',
    sourceSha256: { [sourcePath]: hash(sourcePath), [fieldsPath]: hash(fieldsPath), [transportPath]: hash(transportPath), [contractPath]: hash(contractPath),
      'scripts/member-translation-boundary-check.cjs': hash(__filename) },
    tests, passedGroups: tests.length, externalRequests: 0, realMemberData: false,
    appActivation: false, deployment: false, databaseChanges: false,
    limitations: [
      'No installed auth/RLS/consent/durable atomic per-member or provider-wide quota adapter; live tests remain required.',
      'Dependency operations must use bounded, cancellable database/auth clients; these local tests do not prove their deadlines.',
      'Pre-dispatch and post-response checks cannot recall content already processed or guarantee atomicity with a remote provider.',
      'No legal, privacy or Sorani language acceptance; all structurally valid outputs remain review-required.',
      'The changed pilot contract has not been retested live and the old provider API token cleanup is unverified.',
    ],
  };
  if (process.argv.includes('--write-receipt')) {
    fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-field-boundary-2026-10-17.json', `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(JSON.stringify({ passedGroups: tests.length, externalRequests: 0, appActivation: false }));
}
check().catch((error) => { console.error(error); process.exitCode = 1; });
