'use strict';

// Credential-free platform observation, not the language API or an installer.
const fs = require('node:fs');
const http = require('node:http');

function readSmall(path) {
  let fd;
  try {
    fd = fs.openSync(path, 'r');
    const bytes = Buffer.alloc(65537);
    const size = fs.readSync(fd, bytes, 0, bytes.length, 0);
    return size <= 65536 ? bytes.subarray(0, size).toString('utf8') : null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function scalar(path) {
  const value = readSmall(path)?.trim();
  return value === 'max' || /^\d{1,20}$/.test(value || '') ? value : null;
}

function field(text, name) {
  const value = text?.split('\n').find((line) => line.startsWith(`${name}:`))?.split(':')[1]?.trim();
  return value && /^[0-9a-f]+$/i.test(value) ? value : null;
}

try {
  const initialUid = process.getuid();
  let dropResult = 'already-unprivileged';
  if (initialUid === 0) {
    process.setgroups([]);
    process.setgid(1000);
    process.setuid(1000);
    dropResult = 'dropped-to-test-user';
  }

  const cgroup = readSmall('/proc/self/cgroup');
  const v2Root = cgroup?.split('\n').includes('0::/') === true;
  const memoryMax = scalar('/sys/fs/cgroup/memory.max');
  const swapMax = scalar('/sys/fs/cgroup/memory.swap.max');
  const legacyMemory = scalar('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  const legacyMemsw = scalar('/sys/fs/cgroup/memory/memory.memsw.limit_in_bytes');
  const limits = readSmall('/proc/self/limits');
  const core = limits?.match(/^Max core file size\s+(\S+)\s+(\S+)\s+bytes\s*$/m);
  const status = readSmall('/proc/self/status');
  const swaps = readSmall('/proc/swaps');
  const forbiddenEnvPresent = Object.keys(process.env).some((name) => /^(NODE_OPTIONS|NODE_DEBUG|NODE_DEBUG_NATIVE|NODE_V8_COVERAGE|NODE_TLS_REJECT_UNAUTHORIZED|NODE_EXTRA_CA_CERTS|NODE_USE_ENV_PROXY|NODE_USE_SYSTEM_CA|SSLKEYLOGFILE|SSL_CERT_FILE|SSL_CERT_DIR|OPENSSL_CONF|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_.*|OTEL_.*|SENTRY_.*|DATABASE_URL|SUPABASE_SERVICE_ROLE_KEY|C02_.*)$/i.test(name) && process.env[name]);
  const report = {
    kind: 'C02_RENDER_NO_SECRET_HOST_PROBE_V1',
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    initialUid,
    currentUid: process.getuid(),
    currentGid: process.getgid(),
    supplementaryGroupCount: process.getgroups().length,
    dropResult,
    forbiddenEnvPresent,
    cgroupV2NamespaceRoot: v2Root,
    observedMemoryMax: memoryMax,
    observedSwapMax: swapMax,
    observedLegacyMemory: legacyMemory,
    observedLegacyMemsw: legacyMemsw,
    effectiveMemoryBound: v2Root ? memoryMax : null,
    swapForbiddenByObservedCgroup: v2Root && swapMax !== null ? swapMax === '0' : null,
    coreSoft: core?.[1] ?? null,
    coreHard: core?.[2] ?? null,
    visibleHostSwapEntries: swaps === null ? null : Math.max(0, swaps.trim().split('\n').length - 1),
    effectiveCapabilities: field(status, 'CapEff'),
    noNewPrivileges: field(status, 'NoNewPrivs'),
    seccomp: field(status, 'Seccomp'),
    immutablePackage: 'not-tested',
    secretStorage: 'not-tested-no-secrets',
    egressRestriction: 'not-tested-no-outbound-requests',
    internalTransport: 'not-tested',
    providerLogging: 'synthetic-fixed-output-only',
    credentialledDeploymentAccepted: false,
  };
  process.stdout.write(`${JSON.stringify(report)}\n`);

  const port = Number(process.env.PORT || 10000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('port');
  const sockets = new Set();
  const server = http.createServer({ maxHeaderSize: 4096 }, (request, response) => {
    const healthy = request.method === 'GET' && request.url === '/healthz';
    response.writeHead(healthy ? 200 : 404, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      Connection: 'close',
    });
    response.end(healthy ? 'C02_HOST_PROBE\n' : 'NOT_AVAILABLE\n');
  });
  server.maxConnections = 4;
  server.maxRequestsPerSocket = 2;
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 500;
  server.setTimeout(5000, (socket) => socket.destroy());
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.on('clientError', (_error, socket) => socket.destroy());
  const stop = () => {
    process.stdout.write('C02_HOST_PROBE_STOP\n');
    for (const socket of sockets) socket.destroy();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  server.on('error', () => {
    process.stderr.write('C02_HOST_PROBE_FAILED\n');
    process.exit(1);
  });
  server.listen(port, '0.0.0.0', () => process.stdout.write('C02_HOST_PROBE_READY\n'));
  setTimeout(stop, 10 * 60 * 1000).unref();
} catch {
  process.stderr.write('C02_HOST_PROBE_FAILED\n');
  process.exit(1);
}
