// C01 evidence helper: explicit staging-only credential custody and two GET probes.
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { Entry } = require('@napi-rs/keyring');

const PROJECT = 'jajzwkfwuoxkvisvznet';
const SERVICE = 'kurdlove-c01-staging-read-test';
const SYNTHETIC = 'C01-NONSECRET-TRANSFER-CHECK';
const API = 'https://api.supabase.com';
const MAX_BODY = 2048;
const safeError = (code) => Object.assign(new Error(code), { safeCode: code });
const print = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

function entry(service = SERVICE, account = PROJECT) {
  return new Entry(service, account);
}

function storeCredential(value, preflight) {
  const target = preflight ? entry('kurdlove-c01-transfer-preflight', crypto.randomUUID()) : entry();
  let wrote = false;
  try {
    if (target.getPassword()) throw safeError('DESTINATION_ALREADY_EXISTS');
    target.setPassword(value);
    wrote = true;
    if (target.getPassword() !== value) throw safeError('KEYRING_READBACK_MISMATCH');
    return { stored: true, readbackMatched: true, preflight };
  } catch (error) {
    throw safeError(error.safeCode || 'KEYRING_OPERATION_FAILED');
  } finally {
    if (preflight && wrote) {
      target.deleteCredential();
      if (target.getPassword()) throw safeError('PREFLIGHT_CLEANUP_FAILED');
    }
  }
}

async function startIntake({ preflight, save = storeCredential, timeoutMs = 600000 }) {
  const route = `/${crypto.randomBytes(24).toString('hex')}`;
  let origin;
  let accepted = false;
  let busy = false;
  let complete;
  const done = new Promise((resolve) => { complete = resolve; });
  const server = http.createServer(async (req, res) => {
    const reply = (status, text) => {
      res.writeHead(status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        'Referrer-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Connection': 'close',
      });
      res.end(text);
    };
    if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== origin.slice(7)) {
      reply(403, 'Wrong local destination'); return;
    }
    if (req.url !== route) { reply(404, 'Not found'); return; }
    if (req.method === 'GET') {
      if (accepted) { reply(410, 'Transfer complete'); return; }
      reply(200, `<!doctype html><html lang="en"><meta charset="utf-8"><title>C01 local transfer</title><main><h1>C01 ${preflight ? 'non-secret preflight' : 'staging credential transfer'}</h1><p>Destination: Windows Credential Manager. No external resources.</p><form method="post" action="${route}" autocomplete="off"><label>Credential <input type="password" name="credential" aria-label="Credential" autocomplete="off" spellcheck="false" required maxlength="1024"></label><button type="submit">Store locally</button></form></main></html>`);
      return;
    }
    if (req.method !== 'POST') { reply(405, 'Method not allowed'); return; }
    if (req.headers.origin !== origin || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      reply(403, 'Cross-origin transfer refused'); return;
    }
    if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') {
      reply(415, 'Unsupported form encoding'); return;
    }
    if (accepted || busy) { reply(409, 'One transfer only'); return; }
    busy = true;
    let length = 0;
    const chunks = [];
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length > MAX_BODY) { reply(413, 'Form too large'); return; }
        chunks.push(chunk);
      }
      const body = Buffer.concat(chunks);
      const params = new URLSearchParams(body.toString('utf8'));
      body.fill(0);
      if ([...params.keys()].length !== 1 || params.getAll('credential').length !== 1) {
        reply(400, 'Invalid form'); return;
      }
      let value = params.get('credential');
      params.delete('credential');
      const valid = preflight ? value === SYNTHETIC : /^sbp_[A-Za-z0-9_-]{20,1020}$/.test(value);
      if (!valid) { value = null; reply(400, 'Unexpected credential format'); return; }
      const result = save(value, preflight);
      value = null;
      accepted = true;
      reply(200, '<!doctype html><title>C01 transfer complete</title><h1>Stored locally</h1><p>Protected storage readback passed. No credential is displayed.</p>');
      print({ kind: 'transfer', ...result, syntheticEntryRemoved: preflight });
      res.once('finish', () => { clearTimeout(timer); server.close(); server.closeIdleConnections(); complete(result); });
    } catch (error) {
      reply(500, 'Protected storage unavailable; stop before creating a token.');
      complete({ stored: false, code: error.safeCode || 'INTAKE_FAILED' });
      clearTimeout(timer); server.close(); server.closeIdleConnections();
    } finally {
      for (const chunk of chunks) chunk.fill(0);
      busy = false;
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  const timer = setTimeout(() => {
    server.close(); server.closeAllConnections(); complete({ stored: false, code: 'INTAKE_EXPIRED' });
  }, timeoutMs);
  return { url: `${origin}${route}`, origin, done, stop: () => { clearTimeout(timer); server.close(); server.closeAllConnections(); complete({ stored: false, code: 'STOPPED' }); } };
}

async function probe() {
  let token = entry().getPassword();
  if (!token || !/^sbp_[A-Za-z0-9_-]{20,1020}$/.test(token)) throw safeError('NAMED_TEST_CREDENTIAL_MISSING');
  const results = [];
  // Fixed GET-only destinations; never try production or broaden scopes on rejection.
  for (const spec of [
    { kind: 'functions-read', path: `/v1/projects/${PROJECT}/functions`, expected: 200 },
    { kind: 'project-admin-read-denied', path: `/v1/projects/${PROJECT}`, expected: 403 },
  ]) {
    const response = await fetch(`${API}${spec.path}`, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
    });
    const result = { kind: spec.kind, status: response.status, expected: spec.expected, passed: response.status === spec.expected };
    if (spec.kind === 'functions-read' && result.passed) {
      const body = await response.json();
      if (!Array.isArray(body)) throw safeError('UNEXPECTED_FUNCTION_LIST_SHAPE');
      result.functionCount = body.length;
    } else {
      await response.body?.cancel();
    }
    results.push(result);
    if (!result.passed) break;
  }
  token = null;
  const receipt = { kind: 'live-probe', project: PROJECT, credentialService: SERVICE, results, passed: results.length === 2 && results.every((item) => item.passed), writes: 0, productionRequests: 0, rawBodiesLogged: false };
  print(receipt);
  if (!receipt.passed) process.exitCode = 2;
}

async function selftest() {
  let saved = 0;
  const intake = await startIntake({ preflight: true, save: (value, preflight) => { assert.equal(value, SYNTHETIC); assert.equal(preflight, true); saved += 1; return { stored: true, readbackMatched: true, preflight }; } });
  const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { origin: intake.origin, 'content-type': 'application/x-www-form-urlencoded', ...headers }, body });
  let checks = 0;
  try {
    let r = await fetch(intake.url); assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store'); assert.equal(r.headers.get('referrer-policy'), 'same-origin'); assert.ok((await r.text()).includes('type="password"')); checks += 4;
    r = await fetch(`${intake.origin}/wrong`); assert.equal(r.status, 404); checks++;
    r = await post(intake.url, 'credential=x', { origin: 'https://example.invalid' }); assert.equal(r.status, 403); checks++;
    r = await post(intake.url, 'credential=x', { origin: 'null' }); assert.equal(r.status, 403); checks++;
    const wrongHostStatus = await new Promise((resolve, reject) => {
      const request = http.request(intake.url, { method: 'POST', headers: { host: 'example.invalid', origin: intake.origin, 'content-type': 'application/x-www-form-urlencoded' } }, (response) => {
        response.resume(); response.once('end', () => resolve(response.statusCode));
      });
      request.once('error', reject); request.end('credential=x');
    });
    assert.equal(wrongHostStatus, 403); checks++;
    r = await post(intake.url, 'credential=x', { 'content-type': 'application/json' }); assert.equal(r.status, 415); checks++;
    r = await post(intake.url, 'credential=x&credential=y'); assert.equal(r.status, 400); checks++;
    r = await post(intake.url, 'credential=x&extra=y'); assert.equal(r.status, 400); checks++;
    r = await post(intake.url, 'credential=x'); assert.equal(r.status, 400); checks++;
    r = await post(intake.url, `credential=${'x'.repeat(MAX_BODY + 1)}`); assert.equal(r.status, 413); checks++;
    r = await post(intake.url, new URLSearchParams({ credential: SYNTHETIC }).toString()); assert.equal(r.status, 200); assert.ok(!(await r.text()).includes(SYNTHETIC)); checks += 2;
    assert.equal(saved, 1); assert.equal((await intake.done).stored, true); checks += 2;
    print({ kind: 'selftest', checks, passed: true, realCredentialsUsed: false, providerRequests: 0 });
  } catch (error) {
    print({ kind: 'synthetic-test-failure', checksCompleted: checks, actual: error.actual, expected: error.expected });
    throw error;
  } finally { intake.stop(); }
}

async function main() {
  const command = process.argv[2];
  if (command === '--selftest') return selftest();
  if (command === '--probe') return probe();
  if (!['--preflight', '--intake'].includes(command)) throw safeError('INVALID_COMMAND');
  if (command === '--intake' && entry().getPassword()) throw safeError('DESTINATION_ALREADY_EXISTS');
  const intake = await startIntake({ preflight: command === '--preflight' });
  print({ kind: 'intake-ready', url: intake.url, preflight: command === '--preflight', target: PROJECT, service: command === '--preflight' ? 'synthetic-only' : SERVICE });
  const result = await intake.done;
  if (!result.stored) { print({ kind: 'intake-stopped', code: result.code }); process.exitCode = 2; }
}

main().catch((error) => {
  print({ kind: 'stopped', code: error.safeCode || 'BOUNDED_PROBE_FAILED', ...(process.argv[2] === '--selftest' ? { syntheticTestError: error.message, cause: error.cause?.code } : {}) });
  process.exitCode = 1;
});
