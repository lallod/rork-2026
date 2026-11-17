const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');

const directory = 'docs/verification/b01-cloudflare-pilot-2026-10-16';
const runnerFile = 'scripts/member-translation-live-pilot.cjs';
const contractFile = 'supabase/candidates/b01-member-translation/pilotContract.ts';
const transportFile = 'supabase/candidates/b01-member-translation/pilotTransport.ts';
const rawFile = `${directory}/api-qwen-results-2026-10-18.json`;
const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file));
const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const live = JSON.parse(read(rawFile));
const fixtures = JSON.parse(read(`${directory}/fixtures.json`));
const contract = loadSource(contractFile);
const input = { ...fixtures.toSorani.items.find((item) => item.id === 'A'), target: 'ckb', preserve: [] };
const runner = ts.createSourceFile(runnerFile, read(runnerFile).toString(), ts.ScriptTarget.Latest, true);
const functions = runner.statements.filter((node) => ts.isFunctionDeclaration(node) && node.name?.text === 'evidenceFetch');
assert.equal(functions.length, 1);

// Load only the actual fetch adapter, never the runner entrypoint or credential commands.
const { evidenceFetch } = evaluate(`export ${functions[0].getText(runner)}`, runnerFile, {
  globals: {
    assert, hash, Buffer, TextDecoder, Response, TransformStream,
    endpoint: live.endpointOverride.to, candidateEndpoint: live.endpointOverride.from,
    approvedRequestHashes: new Set(['8c85009d47be6ab2195c8738deed028f2dfdba0e720666fb7cbb5e363b6fc082',
      '99fe10c99b85aa1de5b4e12048b7c454b9997d1387737b3f475f5f2b3b4f8860']),
    maximumBytes: 65536,
  },
});

const plain = (value) => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(setImmediate);
const response = () => Response.json({ success: true, result: { choices: [{
  finish_reason: 'stop', message: { role: 'assistant', content: '{"translation":"synthetic-parser-output"}' },
}] } });
function setup(fetcher) {
  const timers = new Map();
  const calls = [];
  const observation = {};
  const transport = loadSource(transportFile, {
    imports: { './pilotContract.ts': contract },
    globals: {
      AbortController, TextDecoder,
      setTimeout: (callback, delay) => { const id = Symbol(); timers.set(id, { callback, delay }); return id; },
      clearTimeout: (id) => timers.delete(id),
    },
  });
  const run = () => transport.runTranslationPilot(input, {
    accountId: live.accountId, apiToken: 'synthetic-test-only', timeoutMs: live.timeoutMs,
    fetch: evidenceFetch(async (...args) => { calls.push(args); return fetcher(...args); }, observation),
  }).then(plain);
  return { run, calls, timers, observation, expire: () => {
    for (const timer of [...timers.values()]) { assert.equal(timer.delay, 15000); timer.callback(); }
  } };
}

async function check() {
  const tests = [];
  const test = async (name, action) => { await action(); tests.push({ name, status: 'PASS' }); };
  const rejected = (reason) => ({ status: 'rejected', reason, requestAttempted: true, automaticRetry: false });

  await test('The exact live runner, raw result, contract and transport pins are unchanged', () => {
    assert.equal(hash(read(rawFile)), '7c52071a286e5ed5de74b85ee57a9b6316f16ddbf1ff3947fb28b2c6ef88cba0');
    for (const file of live.files) assert.equal(hash(read(file.file)), file.sha256);
    assert.equal(hash(JSON.stringify(contract.buildTranslationPilotRequest(input))), live.results[0].requestSha256);
  });

  await test('A complete synthetic response reaches inspection without an adapter-induced timeout', async () => {
    const h = setup(() => response());
    const result = await h.run();
    assert.equal(result.status, 'review-required');
    assert.equal(result.semanticAcceptance, false);
    assert.equal(result.translation, 'synthetic-parser-output');
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0][0], live.endpointOverride.to);
    assert.equal(h.calls[0][1].body, JSON.stringify(contract.buildTranslationPilotRequest(input)));
    assert.equal(h.observation.httpStatus, 200);
    assert.equal(h.timers.size, 0);
  });

  await test('Received authorization failures are recorded distinctly from an absent response', async () => {
    for (const [status, reason] of [[401, 'provider-unauthorized'], [403, 'provider-forbidden']]) {
      const h = setup(() => new Response(null, { status }));
      assert.deepEqual(await h.run(), rejected(reason));
      assert.equal(h.observation.httpStatus, status);
      assert.equal(h.calls.length, 1);
      assert.equal(h.timers.size, 0);
    }
  });

  await test('A fetch with no response reproduces the recorded empty-observation timeout and aborts once', async () => {
    let aborts = 0;
    const h = setup((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborts += 1; reject(new Error('synthetic-abort')); }, { once: true });
    }));
    const pending = h.run();
    await flush();
    h.expire();
    assert.deepEqual(await pending, rejected('timeout'));
    await flush();
    assert.equal(aborts, 1);
    assert.deepEqual(h.observation, {});
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });

  await test('A stalled body is distinguishable because its HTTP status was already observed', async () => {
    let cancelled = false;
    const h = setup(() => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('{"success":')); },
      cancel() { cancelled = true; },
    }), { headers: { 'content-type': 'application/json' } }));
    const pending = h.run();
    await flush();
    assert.equal(h.observation.httpStatus, 200);
    h.expire();
    assert.deepEqual(await pending, rejected('timeout'));
    await flush();
    assert.equal(cancelled, true);
    assert.equal(h.observation.finalAssistantContent, undefined);
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });

  await test('A response arriving after the deadline is cancelled and cannot become a translation', async () => {
    let release;
    let cancelled = false;
    const h = setup(() => new Promise((resolve) => { release = resolve; }));
    const pending = h.run();
    await flush();
    h.expire();
    const result = await pending;
    release(new Response(new ReadableStream({ cancel() { cancelled = true; } }), {
      headers: { 'content-type': 'application/json' },
    }));
    await flush();
    assert.deepEqual(result, rejected('timeout'));
    assert.equal(cancelled, true);
    assert.equal(h.observation.finalAssistantContent, undefined);
    assert.equal(h.calls.length, 1);
    assert.equal(h.timers.size, 0);
  });

  const evidence = {
    taskId: 'B01', checkedAt: new Date().toISOString(),
    status: 'LOCAL_CAPTURE_PATH_VERIFIED_REMOTE_CAUSE_UNDETERMINED', tests,
    publicOrPrivateNetworkCalls: 0, inferenceCalls: 0, credentialsRead: 0, credentialCommands: 0,
    sourceChanged: false, appActivated: false, humanLanguageAcceptance: false,
    conclusion: 'The actual Qwen trial adapter records received status before reading a response body. The raw empty observation supports no response reaching this adapter before the deadline. It does not establish whether the provider received, queued or computed the request, or exclude network/cold-start/model effects. Local fake responses are not hosted or Sorani acceptance.',
    files: [rawFile, runnerFile, contractFile, transportFile, 'scripts/member-translation-qwen-diagnostic.cjs']
      .map((file) => ({ file, sha256: hash(read(file)) })),
  };
  if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), `${JSON.stringify(evidence, null, 2)}\n`, { flag: 'wx' });
  console.log(JSON.stringify(evidence, null, 2));
}
check().catch((error) => { console.error(error.message); process.exitCode = 1; });
