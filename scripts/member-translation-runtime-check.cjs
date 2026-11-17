const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const http = require('node:http');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');
const base = 'rork-2026-main/expo/lib/translation/';
const serverBase = 'supabase/candidates/b01-member-translation/';
const globals = { AbortController, URL, URLSearchParams, Request, Response, Headers, TextEncoder, TextDecoder,
  setTimeout, clearTimeout, crypto: crypto.webcrypto };
const sessionModule = loadSource(base + 'memberTranslationSession.ts', { globals });
const textModule = loadSource(base + 'memberTranslationText.ts', { globals, imports: { './memberTranslationSession': sessionModule } });
const transportModule = loadSource(base + 'memberTranslationTransport.ts', { globals, imports: { './memberTranslationSession': sessionModule } });
const runtimeModule = loadSource(base + 'memberTranslationRuntime.ts', { globals, imports: {
  './memberTranslationSession': sessionModule, './memberTranslationText': textModule, './memberTranslationTransport': transportModule } });
const contract = loadSource(serverBase + 'pilotContract.ts');
const fields = loadSource(serverBase + 'contentFields.ts');
const pilot = loadSource(serverBase + 'pilotTransport.ts', { globals, imports: { './pilotContract.ts': contract } });
const boundary = loadSource(serverBase + 'memberBoundary.ts', { globals, imports: {
  './pilotContract.ts': contract, './pilotTransport.ts': pilot, './contentFields.ts': fields } });
const access = loadSource(serverBase + 'supabaseAccess.ts', { globals, imports: {
  './pilotContract.ts': contract, './memberBoundary.ts': boundary, './contentFields.ts': fields } });
const gatewayModule = loadSource(serverBase + 'gateway.ts', { globals, imports: { './supabaseAccess.ts': access } });
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const project = 'https://abcdefghijklmnopqrst.supabase.co';
const anonKey = 'synthetic-public-key-not-a-credential';
const serviceKey = 'synthetic-service-key-not-a-credential';
const actor = n => ({ memberId: uid(n), accessToken: `synthetic${n}.member.signature`, expiresAt: Math.floor(Date.now() / 1000) + 3600 });
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...headers } });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { resolve, promise }; };
const plain = value => JSON.parse(JSON.stringify(value));
const results = [], cleanups = [];
let loopbackRequests = 0;
async function test(name, run) {
  try { await run(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.stack }); }
  finally { for (const cleanup of cleanups.splice(0)) await cleanup(); }
}
function fixture(overrides = {}) {
  let auth = actor(1), verified = uid(1), environment = true, listener = null, reads = 0, stops = 0;
  let decision = null, pendingFetch = null, transportMode = 'normal', serverMode = 'normal', providerCalls = 0, debitCalls = 0;
  const requests = [], serverRequests = [];
  const policy = { version: 'synthetic-v1', provider: sessionModule.TRANSLATION_PROVIDER, model: sessionModule.TRANSLATION_MODEL,
    enabled: true, memberProcessingApproved: true, languageQualityApproved: true };
  const content = { kind: 'post', id: uid(10), field: 'body', target: 'ckb',
    original: 'This entirely invented community text is only a local integration fixture.', accessKey: 'fixture-revision-1' };
  const status = memberId => ({ policy, member: { id: memberId, status: 'active', adultVerified: true },
    consent: decision?.memberId === memberId ? decision : null });
  const providerReply = () => ({ success: true, result: { choices: [{ finish_reason: 'stop', message: { role: 'assistant',
    content: JSON.stringify({ translation: 'دەقێکی تاقیکردنەوەی ناوخۆیی بۆ پشکنینی پەیوەندییەکان.' }) } }] } });
  const backend = async (rawUrl, init) => {
    const url = new URL(rawUrl), headers = new Headers(init.headers);
    const authorization = headers.get('authorization');
    serverRequests.push({ path: url.pathname, authorization, apikey: headers.get('apikey'), body: init.body, signal: init.signal });
    if (url.hostname === 'api.cloudflare.com') { providerCalls++; return json(providerReply()); }
    assert.equal(url.origin, project);
    if (url.pathname.endsWith('/debit_member_translation_budget')) {
      assert.equal(authorization, `Bearer ${serviceKey}`); debitCalls++; return json(serverMode !== 'quota');
    }
    assert.notEqual(authorization, `Bearer ${serviceKey}`);
    const memberId = authorization === `Bearer ${actor(2).accessToken}` ? uid(2) : uid(1);
    if (url.pathname === '/auth/v1/user') return serverMode === 'auth' ? json({}, 401)
      : json({ id: memberId, role: 'authenticated', is_anonymous: false });
    if (url.pathname.endsWith('/member_translation_status')) return json(status(memberId));
    if (url.pathname === '/rest/v1/posts') return json(serverMode === 'hidden' ? [] : [{ id: content.id, body: content.original, deleted_at: null, status: 'approved', author_id: uid(3) }]);
    if (url.pathname === '/rest/v1/profiles') return json([{ user_id: uid(3), display_name: 'Synthetic member', status: 'active', deleted_at: null }]);
    throw new Error('Unexpected local backend path: ' + url.pathname);
  };
  const gatewayConfig = { enabled: true, allowedOrigins: ['https://synthetic-app.example'],
    supabase: { url: project, anonKey, serviceRoleKey: serviceKey, fetch: backend,
      resolveLocalSource: () => ({ source: 'en', preserve: [] }) },
    provider: { accountId: 'a'.repeat(32), apiToken: 'synthetic-provider-key', fetch: backend } };
  const gateway = gatewayModule.createMemberTranslationGateway(gatewayConfig);
  const network = async (url, init) => {
    const request = { url, body: JSON.parse(init.body), headers: new Headers(init.headers), signal: init.signal, init };
    requests.push(request);
    if (pendingFetch) await pendingFetch.promise;
    if (transportMode === 'redirect') return { status: 200, redirected: true, headers: new Headers(), text: async () => '{}' };
    if (transportMode === 'html') return new Response('<html>private diagnostic</html>', { headers: { 'content-type': 'text/html' } });
    if (transportMode === 'large-header') return json({}, 200, { 'content-length': '999999' });
    if (transportMode === 'large-body') return json('x'.repeat(32769));
    if (transportMode === 'bad-json') return new Response('{bad', { headers: { 'content-type': 'application/json' } });
    if (transportMode === 'error') return json({ error: 'private diagnostic' }, 500);
    if (transportMode === 'foreign-url') return { status: 200, redirected: false, url: 'https://wrong.example', headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{}' };
    const memberId = request.headers.get('authorization') === `Bearer ${actor(2).accessToken}` ? uid(2) : uid(1);
    if (url.endsWith('/member_translation_status')) return json(status(memberId));
    if (url.endsWith('/set_member_translation_consent')) {
      const { policy_version_value: version, granted_value: granted } = request.body;
      if (!granted && transportMode === 'withdrawal-failed') throw new Error('offline');
      decision = { id: uid(25), memberId, policyVersion: version, provider: policy.provider, granted,
        decidedAt: '2026-10-18T11:00:00.000Z', revokedAt: granted ? null : '2026-10-18T11:00:01.000Z' };
      return json(decision);
    }
    return gateway(new Request(url, init));
  };
  const runtime = runtimeModule.createMemberTranslationRuntime({ enabled: true, project, anonKey, fetch: network,
    isEnvironmentCurrent: () => environment, isMemberCurrent: memberId => memberId === verified,
    readSession: async () => { reads++; return auth; }, subscribeAuth: callback => { listener = callback; return () => { stops++; listener = null; }; }, ...overrides });
  cleanups.push(() => runtime.dispose());
  const boot = async () => { runtime.start(); runtime.setActive(true); await tick(); };
  const grant = async () => {
    assert.equal(await runtime.session.refresh(), true);
    assert.equal(runtime.session.beginReview({ version: policy.version, provider: policy.provider, locale: 'en', paragraphs: ['Synthetic test disclosure only.'] }, 'en'), true);
    assert.equal(await runtime.session.grant(), true);
  };
  const text = () => runtime.createText(content, () => true);
  return { runtime, boot, grant, text, content, policy, requests, serverRequests, status, gateway, gatewayConfig, network,
    emit(event, value) { auth = value; listener?.(event, value); },
    get reads() { return reads; }, get stops() { return stops; }, get providerCalls() { return providerCalls; }, get debitCalls() { return debitCalls; },
    get auth() { return auth; }, set auth(value) { auth = value; }, set verified(value) { verified = value; }, set environment(value) { environment = value; },
    set pendingFetch(value) { pendingFetch = value; }, set transportMode(value) { transportMode = value; }, set serverMode(value) { serverMode = value; },
  };
}
async function main() {
  await test('Shipping provider is mounted but default off, with no auth subscription, session read or network', async () => {
    assert.equal(variableInitializer('rork-2026-main/expo/contexts/MemberTranslationContext.tsx', 'MEMBER_TRANSLATION_RUNTIME_ENABLED').node.getText(), 'false');
    assert.match(fs.readFileSync('rork-2026-main/expo/app/_layout.tsx', 'utf8'), /<MemberTranslationProvider><AccessReadyGate \/><\/MemberTranslationProvider>/);
    const f = fixture({ enabled: false }); await f.boot(); await f.runtime.session.refresh();
    assert.equal(f.reads, 0); assert.equal(f.requests.length, 0); f.runtime.dispose(); assert.equal(f.stops, 0);
  });
  await test('Session restore cannot send consent or inference before explicit review', async () => {
    const f = fixture(); await f.boot(); assert.equal(f.requests.length, 0); await f.runtime.session.refresh();
    assert.equal(f.requests.length, 1); assert.equal(await f.text().request(), false); assert.equal(f.providerCalls, 0);
    assert.doesNotMatch(JSON.stringify(f.runtime.session.getScope()), /signature/);
  });
  await test('Full client/RPC/gateway/Auth/content/quota/provider path remains review-only', async () => {
    const f = fixture(); await f.boot(); await f.grant(); const view = f.text();
    assert.equal(await view.request(), false); assert.equal(view.getSnapshot().text, f.content.original);
    assert.equal(view.getSnapshot().phase, 'error'); assert.equal(f.debitCalls, 1); assert.equal(f.providerCalls, 1);
    assert.equal(f.serverRequests.filter(r => r.path === '/auth/v1/user').length, 3);
    const request = f.requests.at(-1);
    assert.deepEqual(request.body, { kind: 'post', id: f.content.id, field: 'body', target: 'ckb' });
    assert.equal(request.headers.get('authorization'), `Bearer ${actor(1).accessToken}`);
    assert.equal(request.init.redirect, 'error'); assert.equal(request.init.credentials, 'omit'); assert.equal(request.init.cache, 'no-store');
  });
  for (const change of ['account', 'sign-out', 'recovery', 'background', 'environment', 'verified-access', 'content', 'dispose', 'refresh-token']) {
    await test(`Pending request is discarded after ${change}`, async () => {
      const f = fixture(); await f.boot(); await f.grant(); const field = f.text(), gate = deferred(); f.pendingFetch = gate;
      const task = field.request(); await tick(); const signal = f.requests.at(-1).signal;
      if (change === 'account') { f.verified = uid(2); f.emit('SIGNED_IN', actor(2)); }
      if (change === 'sign-out') f.emit('SIGNED_OUT', null); if (change === 'recovery') f.emit('PASSWORD_RECOVERY', actor(1));
      if (change === 'background') f.runtime.setActive(false); if (change === 'environment') f.environment = false;
      if (change === 'verified-access') f.verified = null;
      if (['environment','verified-access'].includes(change)) f.runtime.syncAccess();
      if (change === 'content') f.runtime.invalidateContent(); if (change === 'dispose') f.runtime.dispose();
      if (change === 'refresh-token') f.emit('TOKEN_REFRESHED', { ...actor(1), accessToken: 'rotated.member.signature' });
      assert.equal(signal.aborted, true); gate.resolve(); assert.equal(await task, false); assert.equal(field.getSnapshot().phase, 'unavailable');
      assert.equal(await field.request(), false);
    });
  }
  await test('Failed withdrawal stays latched through token rotation, background and temporary access failure', async () => {
    const f = fixture(); await f.boot(); await f.grant(); f.transportMode = 'withdrawal-failed';
    assert.equal(await f.runtime.session.revoke(), false); const scope = plain(f.runtime.session.getScope());
    f.emit('TOKEN_REFRESHED', { ...actor(1), accessToken: 'rotated.member.signature' });
    assert.deepEqual(plain(f.runtime.session.getScope()), scope); await f.runtime.session.refresh();
    assert.equal(f.runtime.session.getSnapshot().revocationUnconfirmed, true);
    f.runtime.setActive(false); f.runtime.setActive(true); await tick();
    f.verified = null; f.runtime.syncAccess(); f.verified = uid(1); f.runtime.syncAccess(); await f.runtime.session.refresh();
    assert.equal(f.runtime.session.getSnapshot().granted, false); assert.equal(f.runtime.session.getSnapshot().revocationUnconfirmed, true);
    f.transportMode = 'normal'; assert.equal(await f.runtime.session.revoke(), true);
  });
  await test('Same-account SIGNED_IN notification does not erase an uncertain withdrawal', async () => {
    const f = fixture(); await f.boot(); await f.grant(); f.transportMode = 'withdrawal-failed'; await f.runtime.session.revoke();
    f.emit('SIGNED_IN', { ...actor(1), accessToken: 'new.member.signature' }); await f.runtime.session.refresh();
    assert.equal(f.runtime.session.getSnapshot().revocationUnconfirmed, true); assert.equal(f.runtime.session.getSnapshot().granted, false);
  });
  await test('A stale bootstrap result cannot replace a newer auth event', async () => {
    const gate = deferred(), f = fixture({ readSession: () => gate.promise }); await f.boot();
    f.verified = uid(2); f.emit('SIGNED_IN', actor(2)); gate.resolve(actor(1)); await tick();
    assert.equal(f.runtime.session.getScope().memberId, uid(2));
  });
  await test('An unresolved or failed foreground session read cannot reuse the previous token', async () => {
    let value = actor(1); const gate = deferred();
    const f = fixture({ readSession: () => value ? Promise.resolve(value) : gate.promise }); await f.boot(); await f.grant();
    value = null; f.runtime.setActive(false); f.runtime.setActive(true);
    const count = f.requests.length; assert.equal(await f.runtime.session.refresh(), false); assert.equal(f.requests.length, count);
    gate.resolve(null); await tick(); assert.equal(f.runtime.session.getScope(), null);
  });
  await test('Temporary expired credential cannot erase an uncertain withdrawal for the same member', async () => {
    const f = fixture(); await f.boot(); await f.grant(); f.transportMode = 'withdrawal-failed'; await f.runtime.session.revoke();
    f.emit('TOKEN_REFRESHED', { ...actor(1), expiresAt: 1 }); assert.equal(await f.runtime.session.refresh(), false);
    f.emit('TOKEN_REFRESHED', { ...actor(1), accessToken: 'new.member.signature' }); await f.runtime.session.refresh();
    assert.equal(f.runtime.session.getSnapshot().revocationUnconfirmed, true); assert.equal(f.runtime.session.getSnapshot().granted, false);
  });
  await test('Observed project/environment change stays invalid even if settings change back', async () => {
    const f = fixture(); await f.boot(); await f.grant(); const count = f.requests.length;
    f.environment = false; f.runtime.syncAccess(); f.environment = true; f.runtime.syncAccess();
    assert.equal(await f.runtime.session.refresh(), false); assert.equal(f.requests.length, count);
  });
  for (const change of ['missing', 'expired', 'malformed', 'wrong-member', 'wrong-project']) {
    await test(`Invalid ${change} identity cannot perform a request`, async () => {
      const f = fixture(change === 'wrong-project' ? { project: 'https://evil.example' } : {});
      if (change === 'missing') f.auth = null; if (change === 'expired') f.auth = { ...actor(1), expiresAt: 1 };
      if (change === 'malformed') f.auth = { ...actor(1), accessToken: 'not a token' }; if (change === 'wrong-member') f.verified = uid(2);
      await f.boot(); assert.equal(await f.runtime.session.refresh(), false); assert.equal(f.requests.length, 0);
    });
  }
  await test('Content invalidation revokes old field leases; re-bound fields use the current original', async () => {
    const f = fixture(); await f.boot(); await f.grant(); const first = f.text(), before = f.runtime.getViewKey();
    f.runtime.invalidateContent(); assert.notEqual(f.runtime.getViewKey(), before); assert.equal(first.getSnapshot().text, '');
    f.content.original = 'The selected field now contains an edited synthetic text.';
    const second = f.text(); assert.equal(second.getSnapshot().text, f.content.original); assert.equal(await first.request(), false);
  });
  await test('Dispose removes subscriptions once and a later auth event cannot revive the runtime', async () => {
    const f = fixture(); await f.boot(); f.runtime.dispose(); f.runtime.dispose(); f.emit('SIGNED_IN', actor(2));
    assert.equal(f.stops, 1); assert.equal(f.runtime.session.getScope(), null); assert.equal(f.runtime.getViewKey(), 'unavailable');
  });
  for (const defect of ['redirect','html','large-header','large-body','bad-json','error','foreign-url']) {
    await test(`Transport rejects ${defect} responses without exposing diagnostics or retrying`, async () => {
      const f = fixture(); await f.boot(); f.transportMode = defect; assert.equal(await f.runtime.session.refresh(), false);
      assert.equal(f.requests.length, 1); assert.equal(f.runtime.session.getSnapshot().phase, 'error');
      assert.doesNotMatch(JSON.stringify(f.runtime.session.getSnapshot()), /private diagnostic/);
    });
  }
  const request = (f, changes = {}) => new Request(project + '/functions/v1/member-translation', { method: 'POST',
    headers: { authorization: `Bearer ${actor(1).accessToken}`, apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'post', id: f.content.id, field: 'body', target: 'ckb' }), ...changes });
  await test('Default-off gateway does not call Auth, database or provider', async () => {
    const f = fixture(), gateway = gatewayModule.createMemberTranslationGateway({ ...f.gatewayConfig, enabled: false });
    const response = await gateway(request(f)); assert.equal(response.status, 503); assert.equal(f.serverRequests.length, 0);
  });
  for (const defect of ['method','origin','null-origin','token','key','mime','encoding','oversized-header','oversized-body','extra-fields','private-field']) {
    await test(`Gateway rejects ${defect} without a provider request`, async () => {
      const f = fixture(); await f.boot(); await f.grant(); const original = request(f), headers = new Headers(original.headers);
      const changes = { headers }; let expected = 200;
      if (defect === 'method') { changes.method = 'DELETE'; expected = 405; }
      if (defect === 'origin') { headers.set('origin', 'https://evil.example'); expected = 403; }
      if (defect === 'null-origin') { headers.set('origin', 'null'); expected = 403; }
      if (defect === 'token') { headers.delete('authorization'); expected = 401; }
      if (defect === 'key') { headers.set('apikey', 'wrong'); expected = 401; }
      if (defect === 'mime') { headers.set('content-type', 'text/plain'); expected = 400; }
      if (defect === 'encoding') { headers.set('content-encoding', 'gzip'); expected = 400; }
      if (defect === 'oversized-header') { headers.set('content-length', '1025'); expected = 400; }
      if (defect === 'oversized-body') { changes.body = JSON.stringify('a'.repeat(1025)); expected = 400; }
      if (defect === 'extra-fields') changes.body = JSON.stringify({ kind: 'post', id: f.content.id, field: 'body', target: 'ckb', original: 'injected' });
      if (defect === 'private-field') changes.body = JSON.stringify({ kind: 'profile', id: f.content.id, field: 'email', target: 'ckb' });
      const response = await f.gateway(request(f, changes)); assert.equal(response.status, expected);
      assert.equal(f.providerCalls, 0); assert.equal(f.debitCalls, 0); assert.equal(f.serverRequests.length, 0);
    });
  }
  await test('Only exact approved web origin and POST preflight are accepted; native bearer calls need no Origin', async () => {
    const f = fixture(); const headers = { origin: 'https://synthetic-app.example', 'access-control-request-method': 'POST',
      'access-control-request-headers': 'authorization, apikey, content-type' };
    const response = await f.gateway(request(f, { method: 'OPTIONS', body: undefined, headers }));
    assert.equal(response.status, 204); assert.equal(response.headers.get('access-control-allow-origin'), headers.origin);
    assert.equal(response.headers.get('access-control-allow-credentials'), null);
    headers['access-control-request-headers'] += ', x-admin'; assert.equal((await f.gateway(request(f, { method: 'OPTIONS', body: undefined, headers }))).status, 403);
    assert.equal(f.serverRequests.length, 0);
  });
  for (const suffix of ['?redirect=https://evil.example', '/extra']) await test(`Gateway rejects an altered endpoint: ${suffix}`, async () => {
    const f = fixture(); const original = request(f);
    const response = await f.gateway(new Request(original.url + suffix, { method: 'POST', headers: original.headers, body: await original.text() }));
    assert.equal(response.status, 404); assert.equal(f.serverRequests.length, 0);
  });
  await test('Invalid UTF-8 and JSON bodies do not reach Auth or the provider', async () => {
    const f = fixture();
    for (const body of ['{not-json', new Uint8Array([0xff, 0xfe])]) {
      assert.equal((await f.gateway(request(f, { body }))).status, 503);
    }
    assert.equal(f.serverRequests.length, 0);
  });
  await test('Configured wildcard or insecure origins fail closed', async () => {
    const f = fixture();
    for (const origin of ['*', 'null', 'http://synthetic-app.example', 'https://synthetic-app.example/path']) {
      const gateway = gatewayModule.createMemberTranslationGateway({ ...f.gatewayConfig, allowedOrigins: [origin] });
      assert.equal((await gateway(request(f))).status, 503);
    }
    assert.equal(f.serverRequests.length, 0);
  });
  for (const mode of ['auth','hidden','quota']) await test(`Server ${mode} rejection is generic, uncacheable and non-retrying`, async () => {
    const f = fixture(); await f.boot(); await f.grant(); f.serverMode = mode;
    const response = await f.gateway(request(f)); assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/);
    assert.deepEqual(await response.json(), { status: 'unavailable', memberDisplayApproved: false }); assert.equal(f.providerCalls, 0);
  });
  await test('Review-required payload never contains original text, translation, token or provider diagnostics', async () => {
    const f = fixture(); await f.boot(); await f.grant(); const response = await f.gateway(request(f));
    assert.deepEqual(await response.json(), { status: 'review-required', memberDisplayApproved: false }); assert.equal(f.providerCalls, 1);
  });
  await test('Cancellation of a stalled incoming body finishes without auth/database/provider activity', async () => {
    const f = fixture(), controller = new AbortController();
    const body = new ReadableStream({ start() {} });
    const task = f.gateway(request(f, { body, signal: controller.signal, duplex: 'half' }));
    controller.abort(); assert.equal((await task).status, 503); assert.equal(f.serverRequests.length, 0);
  });
  await test('Gateway total deadline also bounds an abort-ignoring stalled request body', async () => {
    const f = fixture(); let deadline;
    const timed = loadSource(serverBase + 'gateway.ts', { globals: { ...globals,
      setTimeout(callback, milliseconds) { assert.equal(milliseconds, 18000); deadline = callback; return 1; }, clearTimeout() {} },
      imports: { './supabaseAccess.ts': access } });
    const gateway = timed.createMemberTranslationGateway(f.gatewayConfig);
    const task = gateway(request(f, { body: new ReadableStream({ start() {} }), duplex: 'half' }));
    deadline(); assert.equal((await task).status, 503); assert.equal(f.serverRequests.length, 0);
  });
  await test('Real loopback HTTP connects mobile status, consent and reference to the actual closed gateway', async () => {
    const f = fixture(); const server = http.createServer(async (incoming, outgoing) => {
      try {
        loopbackRequests++; let body = ''; for await (const chunk of incoming) body += chunk;
        const result = await f.network(project + incoming.url, { method: incoming.method, headers: incoming.headers, body, signal: new AbortController().signal });
        outgoing.writeHead(result.status, Object.fromEntries(result.headers)); outgoing.end(await result.text());
      } catch { outgoing.writeHead(500); outgoing.end('{}'); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    cleanups.push(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    const f2 = fixture({ fetch: (url, init) => fetch(`http://127.0.0.1:${server.address().port}${new URL(url).pathname}`, init)
      .then(async response => new Response(await response.text(), { status: response.status, headers: response.headers })) });
    await f2.boot(); await f2.grant(); const field = f2.text(); assert.equal(await field.request(), false);
    assert.equal(field.getSnapshot().text, f2.content.original); assert.equal(f.providerCalls, 1); assert.equal(loopbackRequests, 4);
    assert.equal(await f2.runtime.session.revoke(), true); assert.equal(loopbackRequests, 6);
  });
  const sources = ['memberTranslationSession.ts','memberTranslationText.ts','memberTranslationTransport.ts','memberTranslationRuntime.ts'].map(file => base + file)
    .concat(['rork-2026-main/expo/contexts/MemberTranslationContext.tsx','rork-2026-main/expo/app/_layout.tsx'],
      ['gateway.ts','supabaseAccess.ts','memberBoundary.ts','pilotTransport.ts','pilotContract.ts','persistence.sql'].map(file => serverBase + file));
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'LOCAL_APP_GATEWAY_PASS' : 'FAIL',
    passedGroups: results.filter(r => r.status === 'PASS').length, totalGroups: results.length, results, loopbackRequests,
    sources: sources.map(path => ({ path, sha256: crypto.createHash('sha256').update(fs.readFileSync(path)).digest('hex') })),
    testSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'), liveRequests: 0, realMemberData: false, activation: false, deployment: false,
    limits: ['Synthetic Auth/REST/quota/provider fixtures; previous SQL/RLS evidence is not replaced by these tests.',
      'Provider is mounted default-off. Content consumers and final localized disclosure are not mounted; no automatic translations.',
      'Gateway is an undeployed candidate and intentionally returns no review-required text. Member-display approval remains unimplemented.',
      'Native transport checks size after response.text when streaming is unavailable; physical memory/timeout behavior requires device acceptance.',
      'Hosted Auth/revocation, independent DB concurrency, resource hosting and human language/privacy acceptance remain open.'] };
  if (process.argv.includes('--write-receipt')) fs.writeFileSync('docs/verification/b01-cloudflare-pilot-2026-10-16/local-app-gateway-2026-10-18.json', JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt, null, 2)); if (receipt.status === 'FAIL') process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
