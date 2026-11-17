const http = require('node:http');
const { randomBytes } = require('node:crypto');
const { createReplayProbe, MAX_BODY_BYTES, MAX_LIFETIME_MS } = require('./lib/revenuecat-signed-replay-probe.cjs');

async function startReceiver({ fetch, onReport = () => {}, onClose = () => {} } = {}) {
  const startedAt = Date.now();
  const path = `/h07-test/${randomBytes(24).toString('hex')}`;
  let probe;
  let busy = false;
  let closed = false;
  let replayTimer;
  let closePromise;
  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json');
    const reply = status => { response.writeHead(status); response.end(JSON.stringify({ status })); };
    if (request.headers.host !== `127.0.0.1:${server.address().port}` || request.url !== path) return reply(404);
    if (request.method !== 'POST') return reply(405);
    if (!probe || closed) return reply(503);
    if (busy) return reply(409);
    const length = request.headers['content-length'];
    if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > MAX_BODY_BYTES)) return reply(413);
    busy = true;
    const bodyDeadline = setTimeout(() => request.destroy(), 5000);
    try {
      let bytes = 0;
      const chunks = [];
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > MAX_BODY_BYTES) { reply(413); request.destroy(); return; }
        chunks.push(chunk);
      }
      clearTimeout(bodyDeadline);
      const rawBody = Buffer.concat(chunks);
      let result;
      try { result = await probe.capture({ method: request.method, headers: request.headers, body: rawBody }); }
      finally { rawBody.fill(0); chunks.forEach(chunk => chunk.fill(0)); }
      reply(result.status);
      const report = probe.status();
      onReport(report);
      if (report.state === 'WAITING_FOR_EXPIRY' && !replayTimer) {
        replayTimer = setTimeout(async () => {
          try { await probe.replay(); onReport(probe.status()); }
          finally { await close(); }
        }, Math.max(0, report.capture.replayNotBefore - Date.now()));
      } else if (['FAILED', 'EXPIRED', 'CLOSED'].includes(report.state)) {
        await close();
      }
    } catch {
      if (!response.headersSent && !response.destroyed) reply(400);
    } finally {
      clearTimeout(bodyDeadline);
      busy = false;
    }
  });
  server.maxConnections = 4;
  server.headersTimeout = 5000;
  server.requestTimeout = 10_000;
  server.keepAliveTimeout = 1000;
  const expiryTimer = setTimeout(() => { void close(); }, MAX_LIFETIME_MS);
  expiryTimer.unref();
  function close() {
    if (closePromise) return closePromise;
    closed = true;
    clearTimeout(expiryTimer);
    clearTimeout(replayTimer);
    probe?.close();
    closePromise = new Promise(resolve => {
      server.close(() => { onClose(); resolve(); });
      server.closeAllConnections();
    });
    return closePromise;
  }
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}${path}`,
    configure(config) {
      if (closed || probe || config.expiresAt > startedAt + MAX_LIFETIME_MS) throw new Error('Invalid configuration window');
      probe = createReplayProbe(config, { ...(fetch ? { fetch } : {}) });
    },
    status: () => probe?.status() ?? { state: closed ? 'CLOSED' : 'UNCONFIGURED' },
    close,
  };
}

if (require.main === module) {
  if (process.argv.length !== 3 || process.argv[2] !== '--approved-staging-replay') {
    console.error('Requires an approved staging replay scope; no listener started.');
    process.exitCode = 1;
  } else {
    let input;
    startReceiver({ onReport: report => console.log(JSON.stringify(report)), onClose: () => input?.close() }).then(receiver => {
      console.log(JSON.stringify({ url: receiver.url, configured: false, maxLifetimeMinutes: 20 }));
      input = require('node:readline').createInterface({ input: process.stdin, terminal: false });
      input.once('line', async line => {
        try { receiver.configure(JSON.parse(line)); console.log(JSON.stringify({ configured: true })); }
        catch { console.error('Configuration rejected; receiver closed.'); await receiver.close(); }
        finally { input.close(); }
      });
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
        input.close(); await receiver.close();
      });
    }).catch(() => { console.error('Receiver unavailable.'); process.exitCode = 1; });
  }
}

module.exports = { startReceiver };
