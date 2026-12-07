const check = (value, label) => { if (!value) throw new Error(label); };
const results = [];
const routes = new Map();
const limits = { memoryLimitMb: 256, workerTimeoutMs: 150000,
  cpuTimeSoftLimitMs: 1000, cpuTimeHardLimitMs: 2000 };
const permissions = { allow_all: false, deny_env: [], deny_net: [], deny_ffi: [],
  deny_read: [], deny_run: [], deny_sys: [], deny_write: [] };

async function create(service, extra = {}) {
  return await EdgeRuntime.userWorkers.create({ servicePath: '/tmp/b01/' + service,
    ...limits, noModuleCache: true, noNpm: true, allowRemoteModules: false,
    envVars: [], forceCreate: true, permissions, ...extra });
}

async function request(worker, label) {
  routes.set('/' + label, worker);
  const response = await fetch('http://127.0.0.1:9000/' + label);
  check(response.status === 200, label + '_HTTP_' + response.status);
  return await response.json();
}

async function run() {
  const startedAt = new Date().toISOString();
  const source = await create('source');
  const cold = await request(source, 'cold');
  check(cold.before === 'idle' && cold.invocations === 1, 'SOURCE_COLD');
  results.push({ name: 'Source package cold start in a restricted Edge user worker', status: 'PASS', data: cold });
  const warm = await request(source, 'warm');
  check(warm.before === 'ready' && warm.invocations === 2 && warm.memories === 1, 'SOURCE_WARM_REUSE');
  results.push({ name: 'Same Edge worker reuses one initialized detector', status: 'PASS', data: warm });
  const memoryStats = await EdgeRuntime.userWorkers.memStats();

  for (const mode of ['cpu', 'memory', 'wall']) {
    const worker = await create('limit-' + mode, { poolKey: 'b01-' + mode,
      envVars: [['B01_PROBE_MODE', mode]],
      permissions: { ...permissions, deny_env: null, allow_env: ['B01_PROBE_MODE'] },
      ...(mode === 'wall' ? { workerTimeoutMs: 1500 } : {}) });
    const start = performance.now();
    routes.set('/' + mode, worker);
    const response = await fetch('http://127.0.0.1:9000/' + mode);
    const responseStatus = response.status, errorName = (await response.json()).workerErrorName;
    const elapsedMs = performance.now() - start;
    check(responseStatus === 503 && errorName && elapsedMs < (mode === 'cpu' ? 4500 : 3000),
      mode + '_NOT_INTERRUPTED');
    results.push({ name: mode + ' worker supervisor interruption', status: 'PASS',
      data: { mode, errorName, responseStatus, elapsedMs,
        configuredWallMs: mode === 'wall' ? 1500 : limits.workerTimeoutMs } });
  }

  const after = await request(await create('source'), 'after-limits');
  check(after.invocations === 1 && after.state === 'ready', 'SOURCE_AFTER_INTERRUPTION');
  results.push({ name: 'Fresh source worker remains usable after resource-limit interruptions', status: 'PASS', data: after });
  await new Promise(resolve => setTimeout(resolve, 300));
  console.log('B01_EDGE_RESULT ' + JSON.stringify({ status: 'LOCAL_EDGE_SOURCE_PASS', startedAt,
    completedAt: new Date().toISOString(), results, limits, memoryStats,
    mainDeno: Deno.version, metrics: await EdgeRuntime.getRuntimeMetrics() }));
}

Deno.serve(async request => {
  const worker = routes.get(new URL(request.url).pathname);
  if (!worker) return new Response('Local synthetic probe only', { status: 404 });
  try { return await worker.fetch(request); }
  catch (error) { return Response.json({ workerErrorName: error.name }, { status: 503 }); }
});
run().catch(error => console.log('B01_EDGE_RESULT ' + JSON.stringify({ status: 'LOCAL_EDGE_SOURCE_FAILED',
  results, error: { name: error.name, message: error.message } })));
