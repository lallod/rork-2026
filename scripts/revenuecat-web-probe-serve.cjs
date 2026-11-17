const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const fixture = path.join(__dirname, 'fixtures/revenuecat-test-store-web');
const sdk = path.join(root, 'tmp/h07-revenuecat-web-probe/node_modules/@revenuecat/purchases-js');
assert.equal(JSON.parse(fs.readFileSync(path.join(sdk, 'package.json'))).version, '1.71.0');
assert.ok(process.argv.length === 2 || (process.argv.length === 3 && process.argv[2] === '--observe-existing'));
const observe = process.argv[2] === '--observe-existing';
const token = crypto.randomBytes(18).toString('hex');
const control = 'H07_WEB_20261019_' + crypto.randomBytes(12).toString('hex');
const identity = observe
  ? JSON.parse(fs.readFileSync(path.join(root, 'docs/verification/h07-web-sdk-2026-10-19/completion.json'))).provider.identity
  : 'H07_WEB_20261019_' + crypto.randomBytes(12).toString('hex');
assert.match(identity, /^H07_WEB_20261019_[a-f0-9]{24}$/);
assert.notEqual(identity, control);
const assets = new Map([
  ['', ['text/html; charset=utf-8', fs.readFileSync(path.join(fixture, observe ? 'observer.html' : 'index.html'), 'utf8').replace('__IDENTITY__', identity).replace('__CONTROL__', control)]],
  ['client.mjs', ['text/javascript', fs.readFileSync(path.join(fixture, observe ? 'observer.mjs' : 'client.mjs'))]],
  ['guards.mjs', ['text/javascript', fs.readFileSync(path.join(fixture, 'guards.mjs'))]],
  ['sdk.js', ['text/javascript', fs.readFileSync(path.join(sdk, 'dist/Purchases.es.js'))]],
]);
const server = http.createServer((request, response) => {
  const port = server.address().port;
  if (request.headers.host !== `127.0.0.1:${port}` || request.method !== 'GET') {
    response.writeHead(403); response.end(); return;
  }
  const prefix = `/${token}/`;
  const asset = request.url.startsWith(prefix) ? assets.get(request.url.slice(prefix.length)) : null;
  if (!asset) { response.writeHead(404); response.end(); return; }
  response.writeHead(200, {
    'Content-Type': asset[0], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src https://api.revenuecat.com https://e.revenue.cat; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  });
  response.end(asset[1]);
});
server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/${token}/`, identity, control: observe ? control : null, observe, sdk: '1.71.0' })));
process.on('SIGINT', () => { server.close(); server.closeAllConnections(); });
setTimeout(() => { server.close(); server.closeAllConnections(); }, 45 * 60 * 1000).unref();
