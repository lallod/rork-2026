const assert = require('node:assert/strict');
const http = require('node:http');
const { startSession } = require('./revenuecat-signed-replay-session.cjs');

async function main() {
  const reports = [];
  const configured = [];
  let receiverClosed = false;
  let receiverOnClose;
  const session = await startSession({
    onReport: report => reports.push(report),
    receiverFactory: async ({ onClose }) => {
      receiverOnClose = onClose;
      return {
        url: 'http://127.0.0.1:1/h07-test/local-fixture',
        configure: config => configured.push(config),
        status: () => ({ state: receiverClosed ? 'CLOSED' : 'UNCONFIGURED' }),
        close: async () => { receiverClosed = true; onClose(); },
      };
    },
  });
  let assertions = 0;
  const check = (actual, expected) => { assert.equal(actual, expected); assertions += 1; };
  const origin = new URL(session.setupUrl).origin;
  const post = (body, headers = {}) => fetch(session.setupUrl, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body,
  });
  try {
    const page = await fetch(session.setupUrl);
    const html = await page.text();
    check(page.status, 200);
    check(page.headers.get('cache-control'), 'no-store');
    check(page.headers.get('access-control-allow-origin'), null);
    check(page.headers.get('content-security-policy'), "default-src 'none'; form-action 'self'; frame-ancestors 'none'");
    const authorization = /<textarea readonly id="authorization">(Bearer [a-f0-9]{64})<\/textarea>/.exec(html)?.[1];
    check(authorization?.length, 71);
    check(html.includes('type="password" required autocomplete="off"'), true);
    check((await fetch(`${origin}/`)).status, 404);
    check((await fetch(`${session.setupUrl}?extra=1`)).status, 404);
    check((await fetch(session.setupUrl, { method: 'OPTIONS' })).status, 405);
    const wrongHost = await new Promise((resolve, reject) => {
      const request = http.get(session.setupUrl, { headers: { Host: 'unexpected.invalid' } }, response => {
        response.resume(); response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject);
    });
    check(wrongHost, 404);
    const fields = new URLSearchParams({ authorization, signingSecret: 'fixture-signing-secret-that-is-never-a-live-key' });
    check((await post(fields, { Origin: 'https://external.invalid' })).status, 403);
    check((await post(fields, { 'Content-Type': 'application/json' })).status, 403);
    check((await post(fields, { 'Content-Encoding': 'gzip' })).status, 403);
    check((await post('x'.repeat(4097))).status, 413);
    for (const value of ['', 'Bearer ', 'X'.repeat(71)]) {
      const invalid = new URLSearchParams(fields); invalid.set('authorization', value);
      check((await post(invalid)).status, 400);
    }
    const duplicate = new URLSearchParams(fields); duplicate.append('authorization', authorization);
    check((await post(duplicate)).status, 400);
    for (const value of ['', 'short', ' ' + 'a'.repeat(32), 'a'.repeat(32) + '\n', 'a'.repeat(513)]) {
      const invalid = new URLSearchParams(fields); invalid.set('signingSecret', value);
      check((await post(invalid)).status, 400);
    }
    check(configured.length, 0);
    check(reports.length, 0);
    check(session.status().configured, false);
    const response = await post(fields);
    check(response.status, 200);
    check((await response.text()).includes(authorization), false);
    check(configured.length, 1);
    check(configured[0].authorization, authorization);
    check(configured[0].signingSecret, fields.get('signingSecret'));
    check(configured[0].expiresAt < session.expiresAt, true);
    check(session.status().configured, true);
    check(session.status().setupClosed, true);
    check(JSON.stringify(reports).includes(authorization), false);
    check(JSON.stringify(reports).includes(fields.get('signingSecret')), false);
    check(JSON.stringify(session.status()).includes(authorization), false);
    receiverOnClose();
    check(session.status().closed, true);
    await session.close();
    check(receiverClosed, true);
    console.log(JSON.stringify({ status: 'PASS', assertions, loopbackOnly: true, externalRequests: 0, receiverMocked: true }));
  } finally { await session.close(); }
}

main().catch(() => { console.error('Replay session check failed; no secret values logged.'); process.exitCode = 1; });
