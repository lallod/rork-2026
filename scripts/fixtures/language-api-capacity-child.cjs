// Test-only instrumentation. The API process never loads the SQL fixture or compiler.
const assert = require('node:assert/strict');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { getHeapStatistics } = require('node:v8');
const { startLanguageApiRuntime } = require(process.argv[2]);
const delay = monitorEventLoopDelay({ resolution: 10 });
let runtime, sampler, started, cpu, peaks, rpcCount = 0;
const sample = () => {
  const memory = process.memoryUsage();
  for (const [name, value] of Object.entries(memory)) peaks[name] = Math.max(peaks[name] || 0, value);
};
const reset = () => { peaks = {}; sample(); delay.reset(); cpu = process.cpuUsage(); started = performance.now(); rpcCount = 0; };
const metrics = () => {
  sample();
  return { elapsedMs: performance.now() - started, cpu: process.cpuUsage(cpu), current: process.memoryUsage(), peaks,
    lifetimeMaxRssBytes: process.resourceUsage().maxRSS * 1024, heapLimitBytes: getHeapStatistics().heap_size_limit,
    eventLoopMaxMs: delay.max / 1e6, eventLoopP99Ms: delay.percentile(99) / 1e6, rpcCount };
};
process.on('message', async message => {
  try {
    if (message.type === 'start') {
      assert.equal(runtime, undefined);
      const origin = new URL(message.upstream);
      assert.equal(origin.protocol, 'http:'); assert.equal(origin.hostname, '127.0.0.1');
      assert.equal(origin.pathname, '/');
      const expected = `https://${message.config.projectRef}.supabase.co`;
      const paths = ['/auth/v1/user', ...['read', 'evidence', 'commit'].map(name => '/rest/v1/rpc/admin_language_release_' + name)];
      const transport = (url, init) => {
        const requested = new URL(url);
        assert.equal(requested.origin, expected); assert.ok(paths.includes(requested.pathname));
        assert.equal(requested.search, ''); assert.equal(init.redirect, 'error');
        assert.equal(init.credentials, 'omit'); assert.equal(init.cache, 'no-store');
        rpcCount++; sample();
        return fetch(origin.origin + requested.pathname, init).then(response => {
          // The fixture remaps the destination only; the real stream, length and abort signal remain intact.
          // A response URL is intentionally absent, as with the existing synthetic transport fixtures.
          return new Response(response.body, { status: response.status, headers: response.headers });
        });
      };
      const key = Buffer.from(message.key); message.key.fill(0);
      reset(); delay.enable(); sampler = setInterval(sample, 25);
      try { runtime = await startLanguageApiRuntime(message.config, key, transport); }
      finally { key.fill(0); }
      process.send({ type: 'ready', pid: process.pid, node: process.version, metrics: metrics() });
    } else if (message.type === 'reset') { reset(); process.send({ type: 'reset' }); }
    else if (message.type === 'metrics') process.send({ type: 'metrics', metrics: metrics() });
    else if (message.type === 'stop') {
      await runtime.close(); clearInterval(sampler); delay.disable();
      process.send({ type: 'stopped', metrics: metrics() }, () => process.disconnect());
    } else throw new Error('Unknown capacity control');
  } catch { process.stderr.write('C02_CAPACITY_CHILD_FAILED\n'); process.exit(1); }
});
process.on('disconnect', () => {
  if (sampler) clearInterval(sampler); delay.disable();
  // Losing the harness must not leave a listening test process behind.
  if (runtime) void runtime.close().then(() => process.exit(0), () => process.exit(1));
  else process.exit(1);
});
