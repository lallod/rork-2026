const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const tls = require('node:tls');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const HOSTS = [
  'kurdlove-language-staging.lalo-peshawa.workers.dev',
  'jajzwkfwuoxkvisvznet.supabase.co',
];
const unsafeEnvironment = Object.keys(process.env).some(key =>
  /^(NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|NODE_USE_ENV_PROXY|NODE_USE_SYSTEM_CA|SSL_CERT_FILE|SSL_CERT_DIR|HTTPS_PROXY|HTTP_PROXY|ALL_PROXY)$/i.test(key) && process.env[key]);

function certificate(socket, host) {
  const peer = socket.getPeerCertificate();
  if (!socket.authorized || tls.checkServerIdentity(host, peer)) throw new Error('TLS_NOT_VERIFIED');
  if (!tls.checkServerIdentity('c02-unrelated-host.invalid', peer)) throw new Error('HOSTNAME_CHECK_FAILED');
  return {
    chainVerified: socket.authorized,
    exactHostnameVerified: true,
    unrelatedHostnameRejected: true,
    protocol: socket.getProtocol(),
    fingerprint256: peer.fingerprint256,
    validFrom: peer.valid_from,
    validTo: peer.valid_to,
    issuer: { commonName: peer.issuer?.CN, organization: peer.issuer?.O },
  };
}

function handshake(host) {
  return new Promise((resolve, reject) => {
    let result;
    const socket = tls.connect({ host, port: 443, servername: host,
      rejectUnauthorized: true, minVersion: 'TLSv1.2' });
    const timer = setTimeout(() => socket.destroy(new Error('TLS_TIMEOUT')), 15000);
    socket.once('secureConnect', () => {
      try { result = certificate(socket, host); socket.destroy(); }
      catch (error) { socket.destroy(error); }
    });
    socket.once('error', reject);
    socket.once('close', () => {
      clearTimeout(timer);
      if (result) resolve(result);
      else reject(new Error('TLS_CLOSED_BEFORE_VERIFICATION'));
    });
  });
}

function disabledEndpoint() {
  return new Promise((resolve, reject) => {
    let bytes = 0, peer;
    const chunks = [];
    const request = https.get({ hostname: HOSTS[0], path: '/', port: 443, method: 'GET',
      agent: false, rejectUnauthorized: true, minVersion: 'TLSv1.2',
      headers: { Accept: 'application/json', 'Accept-Encoding': 'identity' } }, response => {
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > 4096) request.destroy(new Error('RESPONSE_TOO_LARGE'));
        else chunks.push(chunk);
      });
      response.once('error', reject);
      response.once('aborted', () => reject(new Error('RESPONSE_ABORTED')));
      response.once('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const selected = {};
        for (const name of ['content-type', 'cache-control', 'cdn-cache-control', 'surrogate-control',
          'x-content-type-options', 'cf-cache-status', 'age']) selected[name] = response.headers[name] ?? null;
        const disabled = response.statusCode === 404 && body === '{"error":"NOT_AVAILABLE"}';
        resolve({ status: response.statusCode, responseBytes: bytes,
          bodySha256: crypto.createHash('sha256').update(body).digest('hex'),
          disabled, noStore: /no-store/.test(selected['cache-control'] || '') &&
            /no-store/.test(selected['cdn-cache-control'] || ''),
          redirectsFollowed: false, headers: selected, tls: peer });
      });
    });
    const timer = setTimeout(() => request.destroy(new Error('HTTP_TIMEOUT')), 15000);
    request.once('socket', socket => socket.once('secureConnect', () => {
      try { peer = certificate(socket, HOSTS[0]); }
      catch (error) { request.destroy(error); }
    }));
    request.once('error', reject);
    request.once('close', () => clearTimeout(timer));
  });
}

async function main() {
  const attempt = process.argv[2];
  if (process.argv.length !== 3 || !/^[1-9][0-9]?$/.test(attempt || '') || unsafeEnvironment) {
    throw new Error('INSPECTION_PREFLIGHT_FAILED');
  }
  const directory = path.join(ROOT, 'docs/verification/c02-host-inspection-2026-10-22');
  const output = path.join(directory, `tls-attempt-${attempt}.json`);
  if (fs.existsSync(output)) throw new Error('EVIDENCE_ALREADY_EXISTS');
  const result = { taskId: 'C02', date: '2026-10-22', attempt: Number(attempt),
    startedAt: new Date().toISOString(), passed: false, handshakes: [],
    boundary: 'Read-only public TLS metadata and one unauthenticated GET of the existing disabled Worker. No new runtime, key, Auth session, RPC, private data, provider configuration or staging deployment.',
    policy: { exactHosts: HOSTS, port: 443, minimumTls: 'TLSv1.2',
      certificateVerification: true, customCa: false, proxy: false, retries: 0,
      timeoutMsPerOperation: 15000, maxResponseBytes: 4096, credentialsSent: false },
    sources: [{ file: path.relative(ROOT, __filename).replaceAll('\\', '/'),
      sha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex') }] };
  try {
    for (const host of HOSTS) result.handshakes.push({ host, ...await handshake(host) });
    result.endpoint = await disabledEndpoint();
    result.passed = result.endpoint.disabled && result.endpoint.noStore && !!result.endpoint.tls;
  } catch (error) {
    result.error = /^[A-Z][A-Z0-9_]{1,60}$/.test(error.code || '') ? error.code :
      /^[A-Z][A-Z0-9_]{1,60}$/.test(error.message || '') ? error.message : 'INSPECTION_FAILED';
  }
  result.completedAt = new Date().toISOString();
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ output: path.relative(ROOT, output), passed: result.passed,
    error: result.error, handshakes: result.handshakes.length, disabled: result.endpoint?.disabled }));
  if (!result.passed) process.exitCode = 1;
}
main().catch(() => { console.error('Host inspection not completed.'); process.exitCode = 1; });
