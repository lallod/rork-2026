'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { transformSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const sourcePath = 'scripts/fixtures/c02-render-host-probe.cjs';
const source = fs.readFileSync(path.join(root, sourcePath), 'utf8');
const compact = transformSync(source, {
  minify: true, platform: 'node', target: 'node22', supported: { 'template-literal': false },
}).code.trim();
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const shellQuote = (value) => `'${value.replace(/'/g, `'"'"'`)}'`;
const inner = `ulimit -c 0 && exec node --max-old-space-size=64 --disable-sigusr1 --report-exclude-env -e ${shellQuote(compact)}`;
// Render documents an explicit shell prefix without quoting the whole command tail.
const command = `/bin/sh -c ${inner}`;
assert.ok(!/[\r\n]/.test(command));

function observe(code, options = {}) {
  const files = {
    '/proc/self/cgroup': '0::/\n',
    '/sys/fs/cgroup/memory.max': '536870912\n',
    '/sys/fs/cgroup/memory.swap.max': '0\n',
    '/proc/self/limits': 'Max core file size        0        0        bytes\n',
    '/proc/self/status': 'CapEff:\t0000000000000000\nNoNewPrivs:\t1\nSeccomp:\t2\n',
    '/proc/swaps': 'Filename Type Size Used Priority\n',
    ...options.files,
  };
  const result = { output: '', errors: '', exits: [], timers: [], reads: [], events: {} };
  let uid = options.uid ?? 0;
  let gid = uid;
  let groups = [uid];
  const fakeProcess = {
    version: 'v22.22.0', platform: 'linux', arch: 'x64', env: options.env ?? {},
    getuid: () => uid, getgid: () => gid, getgroups: () => groups,
    setgroups: (value) => { groups = value; },
    setgid: (value) => { gid = value; },
    setuid: (value) => { if (options.dropFails) throw new Error('PRIVATE_ERROR_SENTINEL'); uid = value; },
    stdout: { write: (value) => { result.output += value; } },
    stderr: { write: (value) => { result.errors += value; } },
    exit: (value) => { result.exits.push(value); },
    once: (event, callback) => { result.events[event] = callback; },
  };
  const server = {
    on: (event, callback) => { result.events[event] = callback; },
    setTimeout: (delay, callback) => { result.socketTimeout = { delay, callback }; },
    listen: (port, host, callback) => { result.listen = { port, host }; callback(); },
    close: (callback) => { result.closed = true; callback(); },
  };
  const modules = {
    'node:fs': {
      openSync: (file) => { result.reads.push(file); if (!(file in files) || files[file] === null) throw new Error('missing'); return file; },
      readSync: (file, bytes) => { const value = Buffer.from(files[file]); return value.copy(bytes); },
      closeSync: () => {},
    },
    'node:http': { createServer: (settings, handler) => { result.settings = settings; result.handler = handler; return server; } },
  };
  vm.runInNewContext(code, {
    require: (name) => { assert.ok(name in modules); return modules[name]; },
    Buffer, process: fakeProcess,
    setTimeout: (callback, delay) => { result.timers.push({ callback, delay }); return { unref() {} }; },
  }, { timeout: 1000 });
  result.server = server;
  result.report = result.output.startsWith('{') ? JSON.parse(result.output.split('\n')[0]) : null;
  return result;
}

const tests = [];
function check(name, fn) { fn(); tests.push({ name, status: 'PASS' }); }
for (const [variant, code] of [['source', source], ['command', compact]]) {
  check(`${variant}: root drop and observed controls`, () => {
    const r = observe(code);
    assert.equal(r.report.currentUid, 1000);
    assert.equal(r.report.currentGid, 1000);
    assert.equal(r.report.supplementaryGroupCount, 0);
    assert.equal(r.report.effectiveMemoryBound, '536870912');
    assert.equal(r.report.swapForbiddenByObservedCgroup, true);
    assert.equal(r.report.coreHard, '0');
    assert.equal(r.report.credentialledDeploymentAccepted, false);
  });
  check(`${variant}: missing or non-root cgroup remains unknown`, () => {
    const r = observe(code, { uid: 1000, files: { '/proc/self/cgroup': '0::/unmapped\n' } });
    assert.equal(r.report.effectiveMemoryBound, null);
    assert.equal(r.report.swapForbiddenByObservedCgroup, null);
    const missing = observe(code, { files: { '/proc/self/cgroup': null, '/proc/self/limits': null, '/proc/swaps': null } });
    assert.equal(missing.report.coreHard, null);
    assert.equal(missing.report.visibleHostSwapEntries, null);
  });
  check(`${variant}: environment values and errors never escape`, () => {
    const r = observe(code, { env: { C02_PRIVATE: 'PRIVATE_VALUE_SENTINEL', PORT: '10000' } });
    assert.equal(r.report.forbiddenEnvPresent, true);
    assert.ok(!JSON.stringify(r.report).includes('PRIVATE_VALUE_SENTINEL'));
    const failed = observe(code, { dropFails: true });
    assert.equal(failed.errors, 'C02_HOST_PROBE_FAILED\n');
    assert.equal(failed.output, '');
    assert.deepEqual(failed.exits, [1]);
  });
  check(`${variant}: public responses are fixed and uncached`, () => {
    const r = observe(code);
    for (const [method, url, expected] of [['GET', '/healthz', 200], ['GET', '/healthz?secret=SENTINEL', 404], ['POST', '/healthz', 404]]) {
      let response;
      r.handler({ method, url }, {
        writeHead: (status, headers) => { response = { status, headers }; },
        end: (body) => { response.body = body; },
      });
      assert.equal(response.status, expected);
      assert.equal(response.headers['Cache-Control'], 'no-store');
      assert.equal(response.body, expected === 200 ? 'C02_HOST_PROBE\n' : 'NOT_AVAILABLE\n');
    }
  });
  check(`${variant}: bounded server and shutdown`, () => {
    const r = observe(code);
    assert.deepEqual(r.listen, { port: 10000, host: '0.0.0.0' });
    assert.equal(r.settings.maxHeaderSize, 4096);
    assert.equal(r.server.maxConnections, 4);
    assert.equal(r.server.requestTimeout, 5000);
    assert.equal(r.socketTimeout.delay, 5000);
    assert.equal(r.timers[0].delay, 600000);
    r.events.SIGTERM();
    assert.equal(r.closed, true);
    assert.deepEqual(r.exits, [0]);
  });
}

const output = path.join(root, 'docs/verification/c02-render-host-probe-2026-10-22');
const attempt = process.argv[2] ?? '1';
assert.match(attempt, /^[1-9][0-9]?$/);
fs.mkdirSync(output, { recursive: true });
const result = {
  kind: 'C02_RENDER_HOST_PROBE_LOCAL_CHECK', generatedAt: new Date().toISOString(),
  source: { file: sourcePath, sha256: hash(source) },
  check: { file: 'scripts/language-release-host-probe-check.cjs', sha256: hash(fs.readFileSync(__filename)) },
  commandSha256: hash(command), tests,
  boundaries: { vmOnly: true, realServerStarted: false, credentialsRead: false, providerAcceptance: false },
};
fs.writeFileSync(path.join(output, `local-check-${attempt}.json`), `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
fs.writeFileSync(path.join(output, `diagnostic-command-${attempt}.txt`), `${command}\n`, { flag: 'wx' });
console.log(JSON.stringify({ passed: tests.length, commandBytes: Buffer.byteLength(command), output: path.relative(root, output) }));
