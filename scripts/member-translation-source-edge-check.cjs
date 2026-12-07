const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');
const { buildSourcePackage } = require('./member-translation-source-package.cjs');
const { verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const DISTRO = 'KurdLove-C05-Recovery';
const IMAGE = 'supabase/edge-runtime@sha256:ad45164b7548bf5820ed7be714789c17ac2865edce79a09cfb4c3756c3d365a8';
const SOURCE_EVIDENCE = 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-known-names-2026-10-18.json';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const wslArgs = args => ['--distribution', DISTRO, '--exec', ...args];

function run(args, input) {
  const result = spawnSync('wsl.exe', wslArgs(args), { cwd: ROOT, input, windowsHide: true,
    timeout: 20000, maxBuffer: 4 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error('EDGE_LOCAL_COMMAND_FAILED (' + args.slice(0, 3).join(' ') + '): ' +
    (result.error?.code || result.stderr?.toString('utf8').slice(-2000)));
  return result.stdout.toString('utf8').trim();
}

function runRuntime(containerId) {
  return new Promise((resolve, reject) => {
    const child = spawn('wsl.exe', wslArgs(['docker', 'exec', '--env', 'DENO_DIR=/tmp/deno', containerId,
      'edge-runtime', 'start', '--main-service', '/tmp/b01/main', '--event-worker', '/tmp/b01/events',
      '--ip', '127.0.0.1', '--policy', 'per_worker', '--max-parallelism', '4',
      '--graceful-exit-timeout', '0']), { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', complete = false;
    const timer = setTimeout(() => finish(new Error('EDGE_LOCAL_PROBE_DEADLINE')), 60000);
    function finish(error) {
      if (complete) return;
      complete = true;
      clearTimeout(timer);
      try { run(['docker', 'stop', '--time', '2', containerId]); }
      catch (stopError) { error ||= stopError; }
      child.once('close', () => error ? reject(Object.assign(error, { diagnostic: output.slice(-8000) })) : resolve(output));
      if (child.exitCode !== null) error ? reject(error) : resolve(output);
    }
    const read = chunk => {
      output += chunk.toString('utf8');
      if (output.length > 4 * 1024 * 1024) finish(new Error('EDGE_LOCAL_OUTPUT_LIMIT'));
      else if (/B01_EDGE_RESULT [^\r\n]*[\r\n]/.test(output)) finish();
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('error', finish);
    child.on('close', code => { if (!complete) finish(new Error('EDGE_LOCAL_EXIT_' + code)); });
  });
}

async function main(args) {
  assert.deepEqual(args, ['--check'], 'Explicit isolated local check required');
  const id = crypto.randomUUID(), directory = fs.mkdtempSync(path.join(ROOT, 'tmp/b01-source-edge-'));
  const old = JSON.parse(fs.readFileSync(path.join(ROOT, SOURCE_EVIDENCE), 'utf8'));
  const sourceChecks = old.regressions.find(item => item.name === 'local-source').output;
  const cases = Object.fromEntries(sourceChecks.samples.map(item => [item.language, item.text]));
  assert.deepEqual(Object.keys(cases), ['en', 'nb', 'ckb']);
  const packaged = await buildSourcePackage(path.join(directory, 'package'));
  assert.equal(packaged.manifest.files[0].sha256, old.artifact.manifest.files[0].sha256,
    'This check must use exactly the already-tested source package');
  fs.writeFileSync(path.join(directory, 'cases.json'), JSON.stringify(cases), { flag: 'wx' });
  const fixtures = { main: 'main', source: 'source', 'limit-cpu': 'limit',
    'limit-memory': 'limit', 'limit-wall': 'limit', events: 'events' };
  for (const [folder, fixture] of Object.entries(fixtures)) {
    fs.mkdirSync(path.join(directory, folder));
    fs.copyFileSync(path.join(ROOT, 'scripts/fixtures/member-translation-edge-' + fixture + '.mjs'),
      path.join(directory, folder, 'index.ts'), fs.constants.COPYFILE_EXCL);
  }
  const tar = spawnSync('tar.exe', ['-cf', path.join(directory, 'probe.tar'), '-C', directory,
    'package', 'cases.json', ...Object.keys(fixtures)], { windowsHide: true, timeout: 15000 });
  assert.equal(tar.status, 0, 'Finite local fixture archive must be created');
  const [image] = JSON.parse(run(['docker', 'image', 'inspect', IMAGE]));
  assert.ok(image.RepoDigests.includes(IMAGE));
  assert.equal(image.Architecture, 'amd64');
  verifyHostMounts(JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS'])));
  const name = 'b01-source-edge-' + id;
  let containerId, removed = false, result, events, isolation, error, oomKilled = null, runtimeVersion, supervisorEvidence;
  try {
    containerId = run(['docker', 'create', '--name', name, '--label', 'kurdlove.b01.edge=' + id,
      '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges=true',
      '--user', '65532:65532', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=268435456',
      '--memory', '512m', '--memory-swap', '512m', '--pids-limit', '128', '--cpus', '2',
      '--cgroupns', 'private', '--restart', 'no', '--log-driver', 'none', '--no-healthcheck',
      '--entrypoint', '/bin/sleep', IMAGE, '120']);
    const [created] = JSON.parse(run(['docker', 'inspect', containerId]));
    const host = created.HostConfig;
    assert.equal(host.NetworkMode, 'none');
    assert.equal(host.Privileged, false);
    assert.equal(host.ReadonlyRootfs, true);
    assert.deepEqual(host.CapDrop, ['ALL']);
    assert.ok(host.SecurityOpt.includes('no-new-privileges=true'));
    assert.equal(host.Memory, 536870912);
    assert.equal(host.MemorySwap, host.Memory);
    assert.equal(created.Config.User, '65532:65532');
    assert.ok(!host.Binds?.length && !Object.keys(host.PortBindings || {}).length);
    assert.ok(created.Mounts.every(mount => mount.Type === 'tmpfs'));
    isolation = { network: host.NetworkMode, nonRoot: true, rootReadOnly: true, capabilities: host.CapDrop,
      noNewPrivileges: true, containerMemoryBytes: host.Memory, additionalSwapBytes: 0,
      hostBindMounts: 0, publishedPorts: 0, privateBackupData: false, runtimeCredentials: false };
    run(['docker', 'start', containerId]);
    run(['docker', 'exec', containerId, 'mkdir', '/tmp/b01']);
    run(['docker', 'exec', '-i', containerId, '/bin/sh', '-c',
      'base64 -d | tar -xf - -C /tmp/b01 --no-same-owner'],
    fs.readFileSync(path.join(directory, 'probe.tar')).toString('base64'));
    runtimeVersion = run(['docker', 'exec', containerId, 'edge-runtime', '--version']);
    const output = await runRuntime(containerId);
    fs.writeFileSync(path.join(directory, 'runtime.log'), output, { flag: 'wx' });
    const record = output.match(/B01_EDGE_RESULT ([^\r\n]*)/);
    assert.ok(record, 'Actual Edge result required');
    result = JSON.parse(record[1]);
    events = [...output.matchAll(/B01_EDGE_EVENT ([^\r\n]*)/g)].map(match => JSON.parse(match[1]));
    assert.equal(result.status, 'LOCAL_EDGE_SOURCE_PASS');
    for (const reason of ['Memory', 'WallClockTime']) {
      assert.ok(events.some(event => event.event_type === 'Shutdown' && event.event.reason === reason),
        'Actual supervisor shutdown evidence required: ' + reason);
    }
    const cpuEvent = events.find(event => event.metadata?.service_path === '/tmp/b01/limit-cpu' &&
      event.event_type === 'Shutdown' && event.event.reason === 'CPUTime');
    assert.ok(cpuEvent && cpuEvent.event.cpu_time_used >= 1900 && cpuEvent.event.cpu_time_used < 4500,
      'Actual synchronous CPU termination required');
    supervisorEvidence = { cpu: cpuEvent, memory: events.find(event => event.event.reason === 'Memory'),
      wall: events.find(event => event.event.reason === 'WallClockTime') };
    const [stopped] = JSON.parse(run(['docker', 'inspect', containerId]));
    oomKilled = stopped.State.OOMKilled;
    assert.equal(oomKilled, false, 'Container OOM must not substitute for worker memory enforcement');
  } catch (failure) { error = { name: failure.name, message: failure.message, diagnostic: failure.diagnostic }; }
  finally {
    if (containerId) {
      const [state] = JSON.parse(run(['docker', 'inspect', containerId]));
      assert.equal(state.Name, '/' + name);
      assert.equal(state.Config.Labels['kurdlove.b01.edge'], id);
      oomKilled = state.State.OOMKilled;
      if (state.State.Running) run(['docker', 'stop', '--time', '2', containerId]);
      run(['docker', 'rm', containerId]);
      removed = true;
    }
  }
  const files = [__filename, ...new Set(Object.values(fixtures).map(name =>
    path.join(ROOT, 'scripts/fixtures/member-translation-edge-' + name + '.mjs')))];
  const report = { taskId: 'B01', recordedAt: new Date().toISOString(),
    status: error ? 'LOCAL_EDGE_SOURCE_NOT_ACCEPTED' : 'LOCAL_EDGE_SOURCE_PASS',
    image: IMAGE, imageTag: 'v1.77.4', runtimeVersion, imageBytes: image.Size,
    sourcePackageSha256: packaged.manifest.files[0].sha256, sourceEvidence: SOURCE_EVIDENCE,
    isolation, result, events, supervisorEvidence, workerPolicy: 'per_worker',
    containerOomKilled: oomKilled, containerRemoved: removed, error,
    sourceFiles: files.map(file => ({ path: path.relative(ROOT, file).replaceAll('\\', '/'),
      sha256: sha256(fs.readFileSync(file)) })),
    limits: ['Local official Edge Runtime container, not a deployed Supabase project or hosted SLA.',
      'Synthetic source-language identification only; no translation provider calls or member data.',
      'Wall-clock interruption uses a shortened 1500 ms fixture budget, not a 150-second soak test.',
      'The tested per_worker supervisor policy is explicit; hosted policy and request deadlines require hosted acceptance.',
      'Per-worker synchronous CPU interruption includes the soft-timer interval; configured hard=2000 does not prove a 2000 ms wall/CPU cutoff.',
      'Worker heap/external-memory statistics do not measure whole-process RSS or deployed-host memory.',
      'Source package unchanged; both app translation switches remain off. No SQL, endpoint or app deployment.'],
    hostedSupabaseAcceptance: false, deployment: false, activation: false, providerInferenceCalls: 0 };
  fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ reportPath: path.relative(ROOT, path.join(directory, 'report.json')),
    status: report.status, groups: result?.results?.length, error }));
  if (error) process.exitCode = 1;
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(JSON.stringify({ status: 'LOCAL_EDGE_SOURCE_NOT_ACCEPTED', error: error.message }));
  process.exitCode = 1;
});
