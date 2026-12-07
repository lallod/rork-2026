const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { loadSource, variableInitializer } = require('./lib/isolated-source-test.cjs');

const sourcePath = 'supabase/candidates/b01-member-translation/pilotTransport.ts';
const contractPath = 'supabase/candidates/b01-member-translation/pilotContract.ts';
const evidenceDir = 'docs/verification/b01-cloudflare-pilot-2026-10-16';
const contract = loadSource(contractPath);
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const plain = (value) => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(setImmediate);
const accountId = 'a'.repeat(32);
const token = 'synthetic-only-not-a-provider-key';
const item = () => ({ source: 'en', target: 'nb', text: 'Hello', preserve: [] });
const envelope = (text = 'Hei') => ({ success: true, result: { choices: [{
  finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ translation: text }) },
}] } });
const jsonResponse = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', ...headers },
});

function setup(fetcher) {
  let nextId = 0;
  const timers = new Map();
  const calls = [];
  class Clock extends Date { static now() { return Date.parse('2026-10-17T12:00:00Z'); } }
  const api = loadSource(sourcePath, {
    imports: { './pilotContract.ts': contract },
    globals: { AbortController, TextDecoder, Date: Clock,
      setTimeout: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, delay }); return id; },
      clearTimeout: (id) => timers.delete(id),
    },
  });
  const options = { accountId, apiToken: token, fetch: async (...args) => {
    calls.push(args);
    return fetcher(...args);
  } };
  const run = async (input = item(), extra = {}) => plain(await api.runTranslationPilot(input, { ...options, ...extra }));
  return { api, calls, timers, options, run, expire: () => {
    for (const { callback } of [...timers.values()]) callback();
  } };
}

async function check() {
  const tests = [];
  const test = async (name, run) => { await run(); tests.push({ name, status: 'PASS' }); };
  const rejected = (reason, requestAttempted = true, extra = {}) => ({
    status: 'rejected', reason, requestAttempted, automaticRetry: false, ...extra,
  });
  const review = (translation) => ({
    status: 'review-required', translation, semanticAcceptance: false, requestAttempted: true, automaticRetry: false,
  });

  await test('Exactly one POST uses the fixed account/model endpoint without redirects, credentials or alternate provider', async () => {
    const h = setup(() => jsonResponse(envelope()));
    assert.deepEqual(await h.run({ ...item(), endpoint: 'https://example.invalid', apiToken: 'source-token', store: true }), review('Hei'));
    assert.equal(h.calls.length, 1);
    const [url, request] = h.calls[0];
    assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'error');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.cache, 'no-store');
    assert.equal(request.headers.Authorization, `Bearer ${token}`);
    assert.deepEqual(JSON.parse(request.body), plain(contract.buildTranslationPilotRequest(item())));
    assert.ok(!request.body.includes(token));
    assert.ok(!url.includes(token));
    assert.equal(h.timers.size, 0);
  });
  await test('Invalid configuration cannot trigger a request or timer', async () => {
    const h = setup(() => { throw new Error('Unexpected call'); });
    for (const extra of [
      { accountId: 'a/../../other' }, { accountId: 'a'.repeat(31) }, { accountId: null },
      { apiToken: '' }, { apiToken: 'bad\r\nHeader:value' }, { apiToken: 'has spaces' }, { apiToken: 'x'.repeat(4097) },
      { fetch: null }, { timeoutMs: 0 }, { timeoutMs: 999 }, { timeoutMs: 30001 }, { timeoutMs: Infinity }, { timeoutMs: 1000.5 },
    ]) assert.deepEqual(await h.run(item(), extra), rejected('invalid-configuration', false));
    assert.deepEqual(plain(await h.api.runTranslationPilot(item(), null)), rejected('invalid-configuration', false));
    assert.equal(h.calls.length, 0);
    assert.equal(h.timers.size, 0);
  });
  await test('Contract validation rejects invalid text and directions before dispatch', async () => {
    const h = setup(() => { throw new Error('Unexpected call'); });
    for (const input of [null, [], {}, { ...item(), text: '' }, { ...item(), target: 'ku' },
      { ...item(), text: 'x'.repeat(2001) }, { ...item(), preserve: ['absent'] }]) {
      assert.deepEqual(await h.run(input), rejected('invalid-input', false));
    }
    assert.equal(h.calls.length, 0);
    assert.equal(h.timers.size, 0);
  });
  await test('Pre-cancelled work performs no provider request', async () => {
    const controller = new AbortController();
    controller.abort();
    const h = setup(() => jsonResponse(envelope()));
    assert.deepEqual(await h.run(item(), { signal: controller.signal }), rejected('cancelled', false));
    assert.equal(h.calls.length, 0);
    assert.equal(h.timers.size, 0);
  });
  await test('Unauthorized and forbidden responses expose no body, key or paid-upgrade suggestion', async () => {
    for (const [status, reason] of [[401, 'provider-unauthorized'], [403, 'provider-forbidden']]) {
      let cancelled = false;
      const body = new ReadableStream({ cancel() { cancelled = true; } });
      const h = setup(() => new Response(body, { status }));
      assert.deepEqual(await h.run(), rejected(reason));
      assert.equal(h.calls.length, 1);
      assert.equal(cancelled, true);
      assert.equal(h.timers.size, 0);
    }
  });
  await test('HTTP timeouts, unavailable service, redirect and other failures have bounded codes only', async () => {
    for (const [status, reason] of [[408, 'provider-timeout'], [504, 'provider-timeout'], [500, 'provider-unavailable'],
      [503, 'provider-unavailable'], [302, 'provider-http-error'], [400, 'provider-http-error'], [413, 'provider-http-error']]) {
      const h = setup(() => jsonResponse({ private: token }, status));
      assert.deepEqual(await h.run(), rejected(reason));
      assert.equal(h.calls.length, 1);
    }
  });
  await test('Documented 3036 daily allocation exhaustion is distinct and never upgrades or retries', async () => {
    const h = setup(() => jsonResponse({ errors: [{ code: 3036, message: `Upgrade now ${token}` }] }, 429));
    assert.deepEqual(await h.run(), rejected('quota-exhausted'));
    assert.equal(h.calls.length, 1);
  });
  await test('Documented 3040 capacity and unknown throttling remain distinct without parsing diagnostic text', async () => {
    for (const [errors, reason] of [
      [[{ code: 3040 }], 'capacity-limited'], [[{ code: 9999, message: '3036 quota exhausted' }], 'rate-limited'],
      [[{ code: '3036' }], 'rate-limited'], [[{ code: 3040 }, { code: 3036 }], 'quota-exhausted'],
      [[], 'rate-limited'], ['3036', 'rate-limited'],
    ]) {
      const h = setup(() => jsonResponse({ errors }, 429));
      assert.deepEqual(await h.run(), rejected(reason));
      assert.equal(h.calls.length, 1);
    }
  });
  await test('Retry-After is sanitized scheduling metadata, never an automatic retry', async () => {
    for (const [value, seconds] of [['30', 30], ['0', 0], ['999999', 999999],
      ['Sat, 17 Oct 2026 12:00:30 GMT', 30], ['Sat, 17 Oct 2026 11:00:00 GMT', 0],
      ['-1', undefined], ['1.5', undefined], ['9007199254740992', undefined], ['private diagnostic', undefined], ['1'.repeat(129), undefined]]) {
      const h = setup(() => jsonResponse({}, 429, { 'retry-after': value }));
      assert.deepEqual(await h.run(), rejected('rate-limited', true, seconds === undefined ? {} : { retryAfterSeconds: seconds }));
      assert.equal(h.calls.length, 1);
      assert.equal(h.timers.size, 0);
    }
    const h = setup(() => jsonResponse({}, 503, { 'retry-after': '60' }));
    assert.deepEqual(await h.run(), rejected('provider-unavailable', true, { retryAfterSeconds: 60 }));
  });
  await test('Malformed, HTML, oversized and absent quota bodies preserve generic throttling', async () => {
    for (const make of [
      () => new Response('not JSON', { status: 429, headers: { 'content-type': 'application/json' } }),
      () => new Response('<html>Upgrade now</html>', { status: 429 }),
      () => new Response('x'.repeat(65537), { status: 429, headers: { 'content-type': 'application/json' } }),
      () => new Response(null, { status: 429, headers: { 'content-type': 'application/json' } }),
    ]) {
      const h = setup(make);
      assert.deepEqual(await h.run(), rejected('rate-limited'));
      assert.equal(h.calls.length, 1);
    }
  });
  await test('Oversized declared content is rejected and unread response is cancelled', async () => {
    let cancelled = false;
    const stream = new ReadableStream({ cancel() { cancelled = true; } });
    const h = setup(() => new Response(stream, { headers: { 'content-type': 'application/json', 'content-length': '65537' } }));
    assert.deepEqual(await h.run(), rejected('response-too-large'));
    assert.equal(cancelled, true);
  });
  await test('Stream byte limit catches absent or understated lengths including multibyte text', async () => {
    for (const headers of [{}, { 'content-length': '1' }]) {
      const h = setup(() => new Response('\u0626'.repeat(32769), { headers: { 'content-type': 'application/json', ...headers } }));
      assert.deepEqual(await h.run(), rejected('response-too-large'));
    }
  });
  await test('An exactly bounded valid JSON response is review-required, not display-approved', async () => {
    const body = JSON.stringify(envelope());
    const h = setup(() => new Response(body.padEnd(65536, ' '), { headers: { 'content-type': 'application/json; charset=utf-8' } }));
    assert.deepEqual(await h.run(), review('Hei'));
  });
  await test('UTF-8 characters split across stream chunks are decoded intact', async () => {
    const text = '\u0626\u06ce\u0645\u06d5';
    const bytes = new TextEncoder().encode(JSON.stringify(envelope(text)));
    const stream = new ReadableStream({ start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    } });
    const h = setup(() => new Response(stream, { headers: { 'content-type': 'application/json' } }));
    assert.deepEqual(await h.run(), review(text));
  });
  await test('Missing body, non-JSON types, invalid JSON and invalid UTF-8 cannot become translation text', async () => {
    for (const [make, reason] of [
      [() => new Response(null, { headers: { 'content-type': 'application/json' } }), 'invalid-response-body'],
      [() => new Response('data: private', { headers: { 'content-type': 'text/event-stream' } }), 'invalid-response-type'],
      [() => new Response('bad JSON', { headers: { 'content-type': 'application/json' } }), 'invalid-response-json'],
      [() => new Response(new Uint8Array([0xff]), { headers: { 'content-type': 'application/json' } }), 'invalid-response-encoding'],
    ]) {
      const h = setup(make);
      assert.deepEqual(await h.run(), rejected(reason));
    }
  });
  await test('HTTP 200 provider errors and incomplete content retain the contract rejection', async () => {
    const unfinished = envelope();
    unfinished.result.choices[0].finish_reason = 'length';
    for (const [body, reason] of [[{ success: false, errors: [{ message: token }] }, 'provider-error'],
      [unfinished, 'unfinished-output'], [envelope('Call 1234'), 'changed-numbers']]) {
      const h = setup(() => jsonResponse(body));
      assert.deepEqual(await h.run(), rejected(reason));
    }
  });
  await test('Success returns no reasoning, raw envelope, account metadata or provider diagnostics', async () => {
    const body = envelope();
    body.result.choices[0].message.reasoning_content = token;
    body.result.private_metadata = 'private provider content';
    const h = setup(() => jsonResponse(body));
    assert.deepEqual(await h.run(), review('Hei'));
  });
  await test('Thrown network errors are sanitized and never retried', async () => {
    const h = setup(() => { throw new Error(`Authorization Bearer ${token} source Hello`); });
    assert.deepEqual(await h.run(), rejected('network-error'));
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });
  await test('Deadline resolves even when fetch ignores abort; late response is discarded and cancelled', async () => {
    let finish;
    let cancelled = false;
    const h = setup(() => new Promise((resolve) => { finish = resolve; }));
    const pending = h.run();
    assert.equal([...h.timers.values()][0].delay, 15000);
    h.expire();
    assert.deepEqual(await pending, rejected('timeout'));
    assert.equal(h.calls[0][1].signal.aborted, true);
    finish(new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: { 'content-type': 'application/json' } }));
    await flush();
    assert.equal(cancelled, true);
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });
  await test('Caller cancellation removes its listener and ignores late network rejection', async () => {
    const controller = new AbortController();
    let listenerCount = 0;
    const add = controller.signal.addEventListener.bind(controller.signal);
    const remove = controller.signal.removeEventListener.bind(controller.signal);
    controller.signal.addEventListener = (...args) => { listenerCount++; return add(...args); };
    controller.signal.removeEventListener = (...args) => { listenerCount--; return remove(...args); };
    let fail;
    const h = setup(() => new Promise((_, reject) => { fail = reject; }));
    const pending = h.run(item(), { signal: controller.signal });
    assert.equal(listenerCount, 1);
    controller.abort();
    assert.deepEqual(await pending, rejected('cancelled'));
    fail(new Error(token));
    await flush();
    assert.equal(listenerCount, 0);
    assert.equal(h.timers.size, 0);
  });
  await test('Deadline covers response-body reads, including quota diagnostics', async () => {
    for (const status of [200, 429]) {
      let cancelled = false;
      const h = setup(() => new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
        status, headers: { 'content-type': 'application/json' },
      }));
      const pending = h.run();
      await flush();
      h.expire();
      assert.deepEqual(await pending, rejected('timeout'));
      assert.equal(cancelled, true);
      assert.equal(h.calls.length, 1);
      assert.equal(h.timers.size, 0);
    }
  });
  await test('Cancellation during a partial body discards partial output and cancels the stream', async () => {
    const controller = new AbortController();
    let cancelled = false;
    const h = setup(() => new Response(new ReadableStream({
      start(stream) { stream.enqueue(new TextEncoder().encode('{"success":true')); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'application/json' } }));
    const pending = h.run(item(), { signal: controller.signal });
    await flush();
    controller.abort();
    assert.deepEqual(await pending, rejected('cancelled'));
    assert.equal(cancelled, true);
    assert.equal(h.timers.size, 0);
  });
  await test('Interrupted response-body reads return no partial result or thrown diagnostic', async () => {
    const h = setup(() => new Response(new ReadableStream({ start(stream) { stream.error(new Error(token)); } }), {
      headers: { 'content-type': 'application/json' },
    }));
    assert.deepEqual(await h.run(), rejected('network-error'));
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });
  await test('Caller edits after dispatch cannot change the submitted input or protected-literal checks', async () => {
    const input = { ...item(), text: 'Dilan pays 50 NOK', preserve: ['Dilan', '50', 'NOK'] };
    const h = setup(() => {
      input.text = 'Different 99';
      input.preserve.splice(0, input.preserve.length, 'Different', '99');
      return jsonResponse(envelope('Dilan betaler 50 NOK'));
    });
    assert.deepEqual(await h.run(input), review('Dilan betaler 50 NOK'));
    assert.equal(JSON.parse(JSON.parse(h.calls[0][1].body).messages[1].content).text, 'Dilan pays 50 NOK');
  });
  await test('Overlapping invocations have independent cancellation and results', async () => {
    const controller = new AbortController();
    let firstReject;
    let calls = 0;
    const h = setup(() => ++calls === 1 ? new Promise((_, reject) => { firstReject = reject; }) : jsonResponse(envelope()));
    const first = h.run(item(), { signal: controller.signal });
    const second = h.run();
    controller.abort();
    assert.deepEqual(await first, rejected('cancelled'));
    assert.deepEqual(await second, review('Hei'));
    firstReject(new Error('late first request'));
    await flush();
    assert.equal(h.calls.length, 2);
    assert.equal(h.timers.size, 0);
  });
  await test('Caller configuration mutation cannot detach cleanup from the original abort signal', async () => {
    const controller = new AbortController();
    let removed = 0;
    const remove = controller.signal.removeEventListener.bind(controller.signal);
    controller.signal.removeEventListener = (...args) => { removed++; return remove(...args); };
    let finish;
    const h = setup(() => new Promise((resolve) => { finish = resolve; }));
    const options = { ...h.options, signal: controller.signal };
    const pending = h.api.runTranslationPilot(item(), options);
    options.signal = new AbortController().signal;
    finish(jsonResponse(envelope()));
    assert.deepEqual(plain(await pending), review('Hei'));
    assert.equal(removed, 1);
    assert.equal(controller.signal.aborted, false);
  });
  await test('Recorded semantic error remains review-required after transport, never accepted', async () => {
    const recorded = JSON.parse(fs.readFileSync(`${evidenceDir}/api-results-2026-10-17.json`, 'utf8'));
    const incorrect = JSON.parse(recorded.attempts.find((row) => row.id === 'A-no-thinking').output);
    const fixtures = JSON.parse(fs.readFileSync(`${evidenceDir}/fixtures.json`, 'utf8'));
    const input = { ...fixtures.toSorani.items[0], target: 'ckb', preserve: [] };
    const h = setup(() => jsonResponse(envelope(incorrect)));
    assert.deepEqual(await h.run(input), review(incorrect));
  });
  await test('No secrets, environment loading, runtime endpoint or member feature activation are introduced', async () => {
    const source = fs.readFileSync(sourcePath, 'utf8');
    assert.doesNotMatch(source, /Deno\.serve|Deno\.env|process\.env|console\.|(?<!\.)\bfetch\s*\(/);
    assert.equal(hash(contractPath), '9558531ed903c893e9143f09934186c6f79061c0e7b57988984196199ab4f281');
    assert.equal(hash(`${evidenceDir}/api-results-2026-10-17.json`), '4aea0ca6b136d8b78c592a56e7a4cee3009335387f2389a251f79c874c647a40');
    const { node, source: app } = variableInitializer('rork-2026-main/expo/app/settings-detail.tsx', 'COMMUNITY_LANGUAGE_TOOLS_AVAILABLE');
    assert.equal(node.getText(app), 'false');
  });

  const loopbackRequests = [];
  const requestsClosed = new Set();
  const closures = new Map();
  const arrival = new Map();
  const server = http.createServer((request, response) => {
    loopbackRequests.push(request.url);
    assert.equal(request.headers.authorization, `Bearer ${token}`);
    closures.set(request.url, new Promise((resolve) => response.once('close', () => {
      requestsClosed.add(request.url);
      resolve();
    })));
    const send = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    if (request.url === '/ok') send(200, envelope());
    else if (request.url === '/quota') send(429, { errors: [{ code: 3036, message: 'Synthetic quota exhausted' }] });
    else if (request.url === '/redirect') {
      response.writeHead(302, { location: '/must-not-follow' });
      response.end();
    } else if (request.url === '/stall-body' || request.url === '/cancel') {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('{"success":true,');
    } else if (request.url !== '/stall-headers') send(500, { unexpected: true });
    arrival.get(request.url)?.();
  });
  const actual = loadSource(sourcePath, {
    imports: { './pilotContract.ts': contract }, globals: { AbortController, TextDecoder, setTimeout, clearTimeout },
  });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const run = async (route, signal) => plain(await actual.runTranslationPilot(item(), {
      accountId, apiToken: token, timeoutMs: 1000, signal,
      fetch: (url, init) => {
        assert.equal(url, `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/google/gemma-4-26b-a4b-it`);
        return fetch(`${origin}${route}`, init);
      },
    }));
    const closed = async (route) => {
      assert.ok(closures.has(route), `Expected local request ${route}`);
      let timer;
      try {
        await Promise.race([closures.get(route), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`Local response did not close: ${route}`)), 3000);
        })]);
      } finally { clearTimeout(timer); }
    };
    await test('Actual fetch to loopback delivers a structured review-only response', async () => {
      assert.deepEqual(await run('/ok'), review('Hei'));
    });
    await test('Actual HTTP 429 quota response is classified without retry', async () => {
      assert.deepEqual(await run('/quota'), rejected('quota-exhausted'));
    });
    await test('Actual redirect:error blocks a second HTTP destination', async () => {
      assert.deepEqual(await run('/redirect'), rejected('network-error'));
      assert.ok(!loopbackRequests.includes('/must-not-follow'));
    });
    await test('Actual fetch with stalled headers hits the bounded deadline', async () => {
      assert.deepEqual(await run('/stall-headers'), rejected('timeout'));
      await closed('/stall-headers');
    });
    await test('Actual fetch with a partial stalled body hits the same deadline', async () => {
      assert.deepEqual(await run('/stall-body'), rejected('timeout'));
      await closed('/stall-body');
    });
    await test('Actual caller abort closes a partial HTTP response with no second attempt', async () => {
      const controller = new AbortController();
      const started = new Promise((resolve) => arrival.set('/cancel', resolve));
      const pending = run('/cancel', controller.signal);
      await started;
      controller.abort();
      assert.deepEqual(await pending, rejected('cancelled'));
      await closed('/cancel');
    });
    await test('All real HTTP probes stay on loopback, once each, with no redirected request', async () => {
      assert.deepEqual(loopbackRequests, ['/ok', '/quota', '/redirect', '/stall-headers', '/stall-body', '/cancel']);
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  await flush();
  assert.equal(server.listening, false);
  for (const route of ['/stall-headers', '/stall-body', '/cancel']) assert.ok(requestsClosed.has(route), `Closed ${route}`);

  return {
    taskId: 'B01', checkedAt: new Date().toISOString(), status: 'LOCAL_TRANSPORT_CANDIDATE_ONLY',
    sourcePath, sourceSha256: hash(sourcePath), testSha256: hash(__filename), contractSha256: hash(contractPath),
    tests, externalProviderCalls: 0, localHttpRequests: loopbackRequests.length,
    loopbackServerClosed: true, usesOnlyInjectedFakeFetchOrLoopback: true, providerCredentialsRead: false,
    memberDataTransferred: false, runtimeWired: false, featureActivated: false,
    liveQuotaBehaviorVerified: false, revisedPromptProviderTested: true,
    structuredOutputProviderTested: false, semanticAcceptance: false,
    boundaries: [
      'One invocation makes at most one request. A separate approved batch budget/ledger is still required for live tests.',
      'Timeout/cancellation does not prove server cancellation or restore consumed quota.',
      'Authentication, content authorization, consent, durable member quotas and server deployment are not supplied by this pilot module.',
      'No cache/retention/region claim follows from HTTP cache:no-store or model store:false.',
      'Live revised-contract trial, competent Sorani review and member-processing acceptance remain open.',
    ],
    sources: ['https://developers.cloudflare.com/workers-ai/get-started/rest-api/',
      'https://developers.cloudflare.com/workers-ai/platform/errors/',
      'https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/'],
  };
}

if (require.main === module) {
  check().then((result) => {
    if (process.argv[2]) {
      const out = path.resolve(process.argv[2]);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    }
    console.log(JSON.stringify(result, null, 2));
  }).catch((error) => { console.error(error); process.exitCode = 1; });
}
module.exports = { check };
