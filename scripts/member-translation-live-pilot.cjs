const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const directory = 'docs/verification/b01-cloudflare-pilot-2026-10-16';
const profile = 'b01-translation-qwen-20261018';
const account = '2366ab70fd9511d448eebb775fd7997d';
const model = '@cf/qwen/qwen3.8-27b';
const candidateModel = '@cf/google/gemma-4-26b-a4b-it';
const endpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`;
const candidateEndpoint = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${candidateModel}`;
const approvedRequestHashes = new Set([
  '8c85009d47be6ab2195c8738deed028f2dfdba0e720666fb7cbb5e363b6fc082',
  '99fe10c99b85aa1de5b4e12048b7c454b9997d1387737b3f475f5f2b3b4f8860',
]);
const fixtureFile = `${directory}/fixtures.json`;
const expectedFixtureHash = 'ce86a11ebe52c97bd9fded58e3e928506600a7300e010269fd68a03f41e66017';
const outputFile = path.join(root, directory, 'api-qwen-results-2026-10-18.json');
const maximumRequests = 4;
const timeoutMs = 15000;
const candidate = 'supabase/candidates/b01-member-translation';
const contract = loadSource(`${candidate}/pilotContract.ts`);
const transport = loadSource(`${candidate}/pilotTransport.ts`, {
  imports: { './pilotContract.ts': contract },
  globals: { AbortController, TextDecoder, setTimeout, clearTimeout },
});
const maximumBytes = transport.TRANSLATION_PILOT_MAX_RESPONSE_BYTES;
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const now = () => new Date().toISOString();

function fixtures() {
  const bytes = fs.readFileSync(path.join(root, fixtureFile));
  assert.equal(hash(bytes), expectedFixtureHash, 'The approved fixtures changed');
  const source = JSON.parse(bytes);
  assert.equal(source.syntheticOnly, true);
  const items = ['A', 'B', 'A', 'B'].map((id, index) => {
    const item = source.toSorani.items.find((entry) => entry.id === id);
    assert.ok(item);
    return {
      id: `${id}${Math.floor(index / 2) + 1}`, fixtureId: id,
      source: item.source, target: 'ckb', text: item.text,
      preserve: id === 'B' ? ['Dilan', '18:30', '50', 'NOK'] : [],
    };
  });
  assert.deepEqual(items.map((item) => item.id), ['A1', 'B1', 'A2', 'B2']);
  assert.equal(contract.TRANSLATION_PILOT_CONTRACT_VERSION, 'b01-pilot-v3');
  assert.equal(hash(fs.readFileSync(path.join(root, candidate, 'pilotContract.ts'))),
    '9558531ed903c893e9143f09934186c6f79061c0e7b57988984196199ab4f281');
  assert.equal(hash(fs.readFileSync(path.join(root, candidate, 'pilotTransport.ts'))),
    '1fa8ab0e241e6ee3aafe89228fa9f28e2e87531325108bc9f5411bc4467f2d9c');
  for (const item of items) {
    const request = contract.buildTranslationPilotRequest(item);
    assert.ok(request);
    assert.ok(approvedRequestHashes.has(hash(JSON.stringify(request))), 'The approved request changed');
  }
  return items;
}

function wrangler(command) {
  assert.ok(['token', 'delete'].includes(command));
  const suffix = command === 'token'
    ? `auth token --json --profile ${profile}` : `auth delete ${profile}`;
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
  // Never let a different environment credential override this temporary profile.
  for (const key of ['CLOUDFLARE_API_TOKEN', 'CF_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CF_API_KEY',
    'CLOUDFLARE_EMAIL', 'CF_EMAIL', 'WRANGLER_LOG', 'WRANGLER_LOG_PATH']) delete env[key];
  return spawnSync(process.env.ComSpec, ['/d', '/s', '/c', `pnpm dlx wrangler@4.151.1 ${suffix}`], {
    cwd: root, env, windowsHide: true, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024,
  });
}

function evidenceFetch(fetchImpl, observation) {
  return async (url, init) => {
    // Trial-only fixed routing; leave the inactive candidate and request bytes unchanged.
    assert.equal(url, candidateEndpoint);
    assert.equal(init.method, 'POST');
    assert.equal(typeof init.body, 'string');
    assert.ok(approvedRequestHashes.has(hash(init.body)), 'Only the two approved synthetic requests may leave');
    assert.equal(init.redirect, 'error');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    const response = await fetchImpl(endpoint, init);
    observation.httpStatus = response.status;
    if (!response.body) return response;
    const chunks = [];
    let bytes = 0;
    let overflow = false;
    // Observe the same bounded stream the candidate reads, never a detached clone.
    const body = response.body.pipeThrough(new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes <= maximumBytes) chunks.push(Buffer.from(chunk));
        else { overflow = true; chunks.length = 0; }
        controller.enqueue(chunk);
      },
      flush() {
        observation.responseBytes = bytes;
        if (overflow) return;
        const raw = Buffer.concat(chunks);
        observation.responseSha256 = hash(raw);
        try {
          const envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
          const choice = envelope.result?.choices?.[0];
          observation.finishReason = typeof choice?.finish_reason === 'string' ? choice.finish_reason : null;
          const content = choice?.message?.content;
          observation.finalAssistantContent = typeof content === 'string' && content.length <= 10000 ? content : null;
          const usage = envelope.result?.usage;
          observation.usage = Object.fromEntries(['prompt_tokens', 'completion_tokens', 'total_tokens']
            .filter((key) => Number.isSafeInteger(usage?.[key]) && usage[key] >= 0)
            .map((key) => [key, usage[key]]));
        } catch { observation.completeJson = false; }
        // Reasoning, arbitrary diagnostics, headers and credentials are never persisted.
        chunks.length = 0;
      },
    }));
    return new Response(body, { status: response.status, headers: response.headers });
  };
}

async function accountCheck(token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response;
  let reader;
  try {
    response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error', credentials: 'omit', cache: 'no-store', signal: controller.signal,
    });
    if (response.status !== 200) return { httpStatus: response.status, accountMatched: false };
    reader = response.body.getReader();
    const chunks = [];
    let bytes = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maximumBytes) return { httpStatus: response.status, accountMatched: false, reason: 'oversized' };
      chunks.push(Buffer.from(chunk.value));
    }
    const body = JSON.parse(Buffer.concat(chunks));
    return { httpStatus: response.status, accountMatched: body.success === true && body.result?.id === account };
  } catch { return { accountMatched: false, reason: 'read-check-failed' }; }
  finally {
    clearTimeout(timer);
    controller.abort();
    try { if (reader) await reader.cancel(); else await response?.body?.cancel(); } catch { /* Best effort. */ }
    try { reader?.releaseLock(); } catch { /* Already closed. */ }
  }
}

async function selfTest() {
  const items = fixtures();
  let calls = 0;
  const observation = {};
  const envelope = { success: true, result: { choices: [{ finish_reason: 'stop', message: {
    role: 'assistant', content: '{"translation":"I want tea, not coffee."}', reasoning: 'DO_NOT_RECORD',
  } }], usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3, secret: 'DO_NOT_RECORD' } } };
  const result = await transport.runTranslationPilot(items[0], {
    accountId: account, apiToken: 'synthetic-token',
    fetch: evidenceFetch(async (url, init) => {
      calls += 1;
      assert.equal(url, endpoint);
      assert.equal(init.redirect, 'error');
      assert.equal(init.method, 'POST');
      const request = JSON.parse(init.body);
      assert.equal(request.response_format.type, 'json_schema');
      assert.equal(request.response_format.json_schema.strict, true);
      assert.equal(request.response_format.json_schema.schema.additionalProperties, false);
      return Response.json(envelope);
    }, observation),
  });
  assert.equal(calls, 1);
  assert.equal(result.status, 'review-required');
  assert.equal(result.semanticAcceptance, false);
  assert.equal(observation.finishReason, 'stop');
  assert.equal(JSON.stringify(observation).includes('DO_NOT_RECORD'), false);
  assert.equal(JSON.stringify(observation).includes('synthetic-token'), false);
  const largeObservation = {};
  const large = await transport.runTranslationPilot(items[0], {
    accountId: account, apiToken: 'synthetic-token',
    fetch: evidenceFetch(async () => new Response('x'.repeat(maximumBytes + 1), {
      headers: { 'content-type': 'application/json' },
    }), largeObservation),
  });
  assert.equal(large.reason, 'response-too-large');
  assert.equal(largeObservation.finalAssistantContent, undefined);
  const validInit = {
    method: 'POST', body: JSON.stringify(contract.buildTranslationPilotRequest(items[0])),
    redirect: 'error', credentials: 'omit', cache: 'no-store',
  };
  let invalidForwarded = 0;
  const guardedFetch = evidenceFetch(async () => { invalidForwarded += 1; return Response.json(envelope); }, {});
  for (const [url, init] of [
    [endpoint, validInit],
    [candidateEndpoint.replace(account, '0'.repeat(32)), validInit],
    [candidateEndpoint, { ...validInit, method: 'GET' }],
    [candidateEndpoint, { ...validInit, body: '{}' }],
    [candidateEndpoint, { ...validInit, redirect: 'follow' }],
    [candidateEndpoint, { ...validInit, credentials: 'include' }],
  ]) await assert.rejects(guardedFetch(url, init));
  assert.equal(invalidForwarded, 0);
  console.log('PASS: four fixed A/B attempts, unchanged v3 payloads, fixed Qwen-only routing, six invalid routes/requests blocked, strict JSON, bounded capture, no reasoning/credentials. No network.');
}

async function execute() {
  const items = fixtures();
  const evidence = {
    taskId: 'B01', startedAt: now(), syntheticOnly: true,
    contract: contract.TRANSLATION_PILOT_CONTRACT_VERSION,
    transport: transport.TRANSLATION_PILOT_TRANSPORT_VERSION,
    model, accountId: account, temporaryProfile: profile,
    endpointOverride: { from: candidateEndpoint, to: endpoint, requestBytesUnchanged: true, candidateFilesUnchanged: true },
    timeoutMs, approvedMaximumRequests: maximumRequests, reservedAttempts: 0, automaticRetries: 0,
    approval: 'Owner answered Neste to the specific maximum-four Qwen 3.8 27B synthetic A/B test and separate temporary Workers AI access with revocation after use.',
    memberDataSent: false, applicationActivated: false, productionChanged: false,
    paidPlanOrCardUsed: false, humanSoraniApproval: false, status: 'started',
    freePlan: {
      label: 'Free', monthlyPriceUsd: 0, neuronsPerDay: 10000,
      planEvidence: 'Browser Workers plans: Free, $0, Current plan; Workers AI Free 10,000 neurons/day',
      planUrl: `https://dash.cloudflare.com/${account}/workers/plans`,
      checkedAt: '2026-10-18T13:14:03Z',
      currentBrowserUsage: { neuronsUsedToday: 35.95, dailyLimit: 10000 },
      subscriptionPageFreshlyRendered: true,
    },
    files: [fixtureFile, `${candidate}/pilotContract.ts`, `${candidate}/pilotTransport.ts`,
      'scripts/member-translation-live-pilot.cjs'].map((file) => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })),
    results: [], cleanup: { status: 'pending' },
  };
  // Exclusive creation prevents an uncertain or interrupted run from spending the budget twice.
  fs.writeFileSync(outputFile, `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
  const checkpoint = () => fs.writeFileSync(outputFile, `${JSON.stringify(evidence, null, 2)}\n`);
  let token = '';
  try {
    const auth = wrangler('token');
    try {
      assert.equal(auth.status, 0);
      const data = JSON.parse(auth.stdout);
      assert.equal(data.type, 'oauth');
      assert.match(data.token, /^[A-Za-z0-9._-]{1,4096}$/);
      token = data.token;
      data.token = '';
    } finally { auth.stdout = ''; auth.stderr = ''; }
    evidence.accountPreflight = await accountCheck(token);
    checkpoint();
    assert.equal(evidence.accountPreflight.accountMatched, true, 'Account preflight did not match');
    for (const item of items) {
      const row = { id: item.id, fixtureId: item.fixtureId, source: item.source, target: item.target,
        requestSha256: hash(JSON.stringify(contract.buildTranslationPilotRequest(item))), startedAt: now(), status: 'reserved' };
      evidence.reservedAttempts += 1;
      assert.ok(evidence.reservedAttempts <= maximumRequests);
      evidence.results.push(row);
      checkpoint();
      const observation = {};
      const started = Date.now();
      const result = await transport.runTranslationPilot(item, {
        accountId: account, apiToken: token, timeoutMs,
        fetch: evidenceFetch(fetch, observation),
      });
      Object.assign(row, { finishedAt: now(), durationMs: Date.now() - started, status: 'completed', result, observation });
      checkpoint();
      console.log(JSON.stringify({ id: item.id, status: result.status, reason: result.reason, durationMs: row.durationMs }));
      if (result.status === 'rejected' && ['provider-unauthorized', 'provider-forbidden', 'rate-limited',
        'quota-exhausted', 'capacity-limited', 'network-error', 'timeout', 'provider-timeout', 'provider-unavailable', 'provider-http-error']
        .includes(result.reason)) {
        evidence.stopReason = result.reason;
        break;
      }
    }
    evidence.status = evidence.results.length === maximumRequests && !evidence.stopReason ? 'pilot-completed-review-required' : 'stopped';
  } catch {
    evidence.status = 'stopped';
    evidence.stopReason ??= 'preflight-or-runner-failure';
    process.exitCode = 1;
  } finally {
    // The official CLI revokes this profile's refresh token and removes only this profile.
    const cleanup = wrangler('delete');
    evidence.cleanup = {
      checkedAt: now(), command: `wrangler auth delete ${profile}`, exitCode: cleanup.status,
      cliReportedLoggedOut: /Successfully logged out\./.test(cleanup.stdout),
      cliReportedProfileDeleted: cleanup.stdout.includes(`Profile "${profile}" deleted.`),
      defaultProfileNotTargeted: true,
    };
    cleanup.stdout = ''; cleanup.stderr = '';
    if (token) {
      evidence.cleanup.accessAfterDeletion = await accountCheck(token);
      evidence.cleanup.accessRevoked = [401, 403].includes(evidence.cleanup.accessAfterDeletion.httpStatus);
    }
    token = '';
    evidence.finishedAt = now();
    evidence.unusedApprovedAttempts = maximumRequests - evidence.reservedAttempts;
    checkpoint();
    console.log(JSON.stringify({ status: evidence.status, reservedAttempts: evidence.reservedAttempts, cleanup: evidence.cleanup }));
  }
}

const mode = process.argv.slice(2);
if (mode.length !== 1 || !['--self-test', '--execute-qwen-approved-20261018'].includes(mode[0])) {
  console.error('Use --self-test (offline) or the explicitly approved one-time run --execute-qwen-approved-20261018.');
  process.exitCode = 1;
} else {
  (mode[0] === '--self-test' ? selfTest() : execute()).catch(() => {
    console.error('Pilot runner stopped. Inspect the sanitized evidence; do not retry the live run.');
    process.exitCode = 1;
  });
}
