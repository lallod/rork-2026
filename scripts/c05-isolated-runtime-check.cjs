const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DISTRO = 'KurdLove-C05-Recovery';
const IMAGE = 'supabase/postgres@sha256:c282d393ae56fd165b7ada2ddbac55e582a601b86f3840aa2bbc112e43d3a570';
const REQUIRED = { pg_cron: '1.6.4', pg_net: '0.20.4', pg_stat_statements: '1.11', pgcrypto: '1.3',
  plpgsql: '1.0', postgis: '3.3.7', supabase_vault: '0.3.1', 'uuid-ossp': '1.1' };

function run(args, input) {
  const result = spawnSync('wsl.exe', ['--distribution', DISTRO, '--exec', ...args], {
    cwd: ROOT, input, windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const error = new Error('Isolated runtime command failed');
    error.code = result.error?.code || 'RUNTIME_COMMAND_FAILED';
    error.exitCode = result.status;
    // This preflight never receives private data, so native diagnostics are safe.
    error.diagnostic = (result.stderr?.toString('utf8') || '').slice(-2500);
    throw error;
  }
  return result.stdout.toString('utf8').trim();
}

function verifyHostMounts(tree) {
  const systemShares = new Map([['/init', 'tools[/init]'], ['/usr/lib/wsl/drivers', 'drivers'],
    ['/usr/lib/wsl/lib', 'lib']]);
  function visit(mount) {
    assert.notEqual(mount.fstype, 'drvfs', 'No Windows drive mounted');
    assert.ok(!/^\/mnt\/[a-z](?:\/|$)/i.test(mount.target), 'No Windows drive mount target');
    if (mount.fstype === '9p') {
      assert.equal(systemShares.get(mount.target), mount.source, 'Only known WSL system shares allowed');
      assert.ok(mount.options.split(',').includes('ro'), 'WSL system shares must be read-only');
    }
    for (const child of mount.children || []) visit(child);
  }
  assert.ok(Array.isArray(tree.filesystems) && tree.filesystems.length > 0);
  for (const mount of tree.filesystems) visit(mount);
}

function main(args) {
  assert.deepEqual(args, ['--check'], 'Explicit local runtime check required');
  const startedAt = new Date().toISOString();
  const id = crypto.randomUUID();
  const name = `c05-runtime-${id}`;
  const scriptPath = path.join(__dirname, 'lib/c05-recovery-runtime-probe.sh');
  const script = fs.readFileSync(scriptPath);
  assert.equal(script.includes(Buffer.from('\r')), false, 'Linux probe must use LF');
  const images = JSON.parse(run(['docker', 'image', 'inspect', IMAGE]));
  assert.equal(images.length, 1);
  assert.ok(images[0].RepoDigests.includes(IMAGE));
  assert.equal(images[0].Architecture, 'amd64');
  assert.equal(images[0].Os, 'linux');
  assert.ok(!images[0].Config.Volumes || Object.keys(images[0].Config.Volumes).length === 0);
  const hostMounts = JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS']));
  verifyHostMounts(hostMounts);
  const wslConfig = run(['cat', '/etc/wsl.conf']).replace(/\r/g, '');
  assert.equal(wslConfig, '[automount]\nenabled=false\nmountFsTab=false\n\n[interop]\nenabled=false\nappendWindowsPath=false');
  const daemonConfig = JSON.parse(run(['cat', '/etc/docker/daemon.json']));
  assert.deepEqual(daemonConfig.hosts, ['unix:///run/docker.sock']);
  assert.equal(daemonConfig.bridge, 'none');
  assert.equal(daemonConfig.iptables, false);
  assert.equal(daemonConfig.ip6tables, false);
  assert.equal(daemonConfig['ip-forward'], false);
  assert.equal(daemonConfig['ip-masq'], false);
  assert.equal(daemonConfig['log-driver'], 'none');
  const kernelVersion = run(['uname', '-r']);
  let containerId, cleaned = false;
  let probe, isolation;
  try {
    containerId = run(['docker', 'create', '-i', '--name', name, '--label', `kurdlove.c05.probe=${id}`,
      '--network', 'none', '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges=true',
      '--user', 'postgres', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912',
      '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '256', '--cpus', '2',
      '--cgroupns', 'private', '--shm-size', '128m', '--restart', 'no', '--log-driver', 'none',
      '--no-healthcheck', '--entrypoint', '/bin/bash', IMAGE, '-s']);
    assert.match(containerId, /^[a-f0-9]{64}$/);
    const [state] = JSON.parse(run(['docker', 'inspect', containerId]));
    const host = state.HostConfig;
    assert.equal(state.Config.Labels['kurdlove.c05.probe'], id);
    assert.equal(host.NetworkMode, 'none');
    assert.equal(host.Privileged, false);
    assert.equal(host.ReadonlyRootfs, true);
    assert.deepEqual(host.CapDrop, ['ALL']);
    assert.ok(host.SecurityOpt.includes('no-new-privileges=true'));
    assert.equal(host.RestartPolicy.Name, 'no');
    assert.equal(host.LogConfig.Type, 'none');
    assert.equal(host.Memory, 1073741824);
    assert.equal(host.MemorySwap, host.Memory);
    assert.equal(host.PidsLimit, 256);
    assert.equal(host.NanoCpus, 2000000000);
    assert.equal(host.CgroupnsMode, 'private');
    assert.equal(state.Config.User, 'postgres');
    assert.ok(!host.Binds || host.Binds.length === 0);
    assert.ok(!host.PortBindings || Object.keys(host.PortBindings).length === 0);
    assert.deepEqual(Object.keys(host.Tmpfs), ['/tmp']);
    assert.ok(state.Mounts.every(mount => mount.Type === 'tmpfs'));
    isolation = { network: host.NetworkMode, privileged: host.Privileged, rootReadOnly: host.ReadonlyRootfs,
      droppedCapabilities: host.CapDrop, securityOptions: host.SecurityOpt, logDriver: host.LogConfig.Type,
      restartPolicy: host.RestartPolicy.Name, memoryLimit: host.Memory, memorySwapLimit: host.MemorySwap,
      processLimit: host.PidsLimit, cpuLimit: 2, cgroupNamespace: host.CgroupnsMode,
      hostBindMounts: 0, publishedPorts: 0, persistentDataVolumes: 0 };
    const stdout = run(['docker', 'start', '-a', '-i', containerId], script);
    const [completed] = JSON.parse(run(['docker', 'inspect', containerId]));
    assert.equal(completed.State.ExitCode, 0, 'Native isolation/database probe must pass');
    assert.equal(completed.State.Running, false);
    probe = JSON.parse(stdout);
    assert.ok(probe.serverVersionNumber >= 170000 && probe.serverVersionNumber < 180000);
    assert.equal(probe.listenAddresses, '');
    assert.equal(probe.cronLaunchActiveJobs, 'off');
    assert.equal(probe.syntheticArchiveRoundTrip, true);
    for (const [name, version] of Object.entries(REQUIRED)) {
      assert.ok(probe.installedExtensions.some(extension => extension.name === name && extension.version === version),
        `Required extension must actually be installed: ${name} ${version}`);
    }
  } finally {
    if (containerId && /^[a-f0-9]{64}$/.test(containerId)) {
      const [state] = JSON.parse(run(['docker', 'inspect', containerId]));
      assert.equal(state.Name, `/${name}`);
      assert.equal(state.Config.Labels['kurdlove.c05.probe'], id);
      if (state.State.Running) run(['docker', 'stop', '--time', '5', containerId]);
      run(['docker', 'rm', containerId]);
      cleaned = true;
    }
  }
  const missingVersions = Object.entries(REQUIRED).filter(([name, version]) =>
    !probe.availableExtensions.some(extension => extension.name === name && extension.version === version))
    .map(([name, version]) => ({ name, version }));
  const report = { taskIds: ['C05', 'H08'], startedAt, completedAt: new Date().toISOString(),
    status: missingVersions.length ? 'ISOLATION_PASSED_EXTENSION_COMPATIBILITY_PENDING' : 'ISOLATED_RUNTIME_PREFLIGHT_PASSED',
    distribution: DISTRO, image: IMAGE, imageTag: 'supabase/postgres:17.6.1.178', imageBytes: images[0].Size,
    hostPreparation: { kernelVersion, windowsDriveAutomountDisabled: true, windowsInteropDisabled: true,
      containerEngineUnixSocketOnly: true, containerEngineBridgeDisabled: true,
      containerEngineForwardingDisabled: true, readOnlyWslSystemSharesAllowed: true },
    sourceExtensions: REQUIRED, missingExactExtensionVersions: missingVersions,
    isolation, probe, probeContainerRemoved: cleaned, realBackupDataLoaded: false,
    restorePerformed: false, syntheticFixtureRestorePerformed: true, recoveryAcceptance: false, productionAccessed: false,
    scriptSha256: crypto.createHash('sha256').update(script).digest('hex') };
  const directory = path.join(ROOT, 'docs/verification/c05-recovery-runtime-2026-10-10');
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, `${id}.json`), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(report));
  if (missingVersions.length) process.exitCode = 2;
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(JSON.stringify({ status: 'NOT_ACCEPTED', code: error.code || error.name,
    exitCode: error.exitCode, diagnostic: error.diagnostic })); process.exitCode = 1; }
}
module.exports = { main, verifyHostMounts, DISTRO, IMAGE, REQUIRED };
