const http = require('node:http');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { startReceiver } = require('./revenuecat-signed-replay-receiver.cjs');
const { MAX_LIFETIME_MS } = require('./lib/revenuecat-signed-replay-probe.cjs');

// The setup origin is separate from the public relay and never writes keys to disk.
async function startSession({ receiverFactory = startReceiver, onReport = () => {} } = {}) {
  const startedAt = Date.now();
  let authorization = `Bearer ${randomBytes(32).toString('hex')}`;
  const setupPath = `/configure/${randomBytes(24).toString('hex')}`;
  let configured = false;
  let busy = false;
  let closed = false;
  let deadline;
  let receiver;
  const server = http.createServer(async (request, response) => {
    const address = server.address();
    if (!address) { response.destroy(); return; }
    const origin = `http://127.0.0.1:${address.port}`;
    const reply = (status, text) => { response.writeHead(status); response.end(text); };
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'");
    if (request.headers.host !== origin.slice(7) || request.url !== setupPath) return reply(404, 'Not found');
    if (closed || configured) return reply(410, 'Setup closed');
    if (request.method === 'GET') {
      return reply(200, '<!doctype html><title>H07 local setup</title><form method="post">'
        + `<label>Temporary authorization<textarea readonly id="authorization">${authorization}</textarea></label>`
        + '<label>Authorization confirmation<input name="authorization" type="password" required autocomplete="off"></label>'
        + '<label>Signing secret<input name="signingSecret" type="password" required autocomplete="off"></label>'
        + '<button>Configure isolated receiver</button></form>');
    }
    if (request.method !== 'POST') return reply(405, 'Method not allowed');
    if (request.headers.origin !== origin || request.headers['content-encoding']
      || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
      return reply(403, 'Invalid setup origin or format');
    }
    const length = request.headers['content-length'];
    if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > 4096)) return reply(413, 'Too large');
    if (busy) return reply(409, 'Setup busy');
    busy = true;
    const bodyDeadline = setTimeout(() => request.destroy(), 5000);
    const chunks = [];
    let body;
    try {
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 4096) { reply(413, 'Too large'); request.destroy(); return; }
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
      const fields = new URLSearchParams(new TextDecoder('utf-8', { fatal: true }).decode(body));
      const supplied = fields.get('authorization') ?? '';
      const secret = fields.get('signingSecret') ?? '';
      if (fields.size !== 2 || fields.getAll('authorization').length !== 1 || fields.getAll('signingSecret').length !== 1
        || supplied.length !== authorization.length
        || !timingSafeEqual(Buffer.from(supplied), Buffer.from(authorization))
        || secret.length < 32 || secret.length > 512 || secret.trim() !== secret || /[\r\n]/.test(secret)) {
        return reply(400, 'Invalid key transfer; receiver remains unconfigured');
      }
      receiver.configure({ authorization, signingSecret: secret, expiresAt: startedAt + MAX_LIFETIME_MS - 1000 });
      configured = true;
      authorization = '';
      reply(200, 'Receiver configured. Setup closed.');
      server.close();
      onReport({ configured: true, at: new Date().toISOString() });
    } catch {
      if (!response.headersSent && !response.destroyed) reply(400, 'Setup rejected');
    } finally {
      clearTimeout(bodyDeadline);
      body?.fill(0);
      chunks.forEach(chunk => chunk.fill(0));
      busy = false;
    }
  });
  server.maxConnections = 2;
  server.headersTimeout = 5000;
  server.requestTimeout = 10_000;
  server.keepAliveTimeout = 1000;
  function closeSetup() {
    closed = true;
    authorization = '';
    clearTimeout(deadline);
    server.closeAllConnections();
    server.close();
  }
  try {
    receiver = await receiverFactory({ onReport, onClose: closeSetup });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    deadline = setTimeout(() => { void close(); }, MAX_LIFETIME_MS);
  } catch (error) {
    closeSetup();
    await receiver?.close();
    throw error;
  }
  async function close() { closeSetup(); await receiver.close(); }
  return {
    receiverUrl: receiver.url,
    setupUrl: `http://127.0.0.1:${server.address().port}${setupPath}`,
    expiresAt: startedAt + MAX_LIFETIME_MS,
    close,
    status: () => ({ configured, setupClosed: !server.listening, closed, receiver: receiver.status() }),
  };
}

if (require.main === module) {
  if (process.argv.length !== 3 || process.argv[2] !== '--approved-staging-replay') {
    console.error('Requires approved staging replay scope; no listeners started.');
    process.exitCode = 1;
  } else {
    startSession({ onReport: report => console.log(JSON.stringify(report)) }).then(session => {
      console.log(JSON.stringify({ receiverUrl: session.receiverUrl, setupUrl: session.setupUrl, expiresAt: session.expiresAt }));
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void session.close(); });
    }).catch(() => { console.error('Replay session unavailable.'); process.exitCode = 1; });
  }
}

module.exports = { startSession };
