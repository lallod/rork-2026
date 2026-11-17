const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { DISTRO, IMAGE: POSTGRES, verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const REST = 'postgrest/postgrest@sha256:b574528fe109c8343c1247155734d03df8c34b462f342dca0ccc20244fc36ef9';
const FIXTURE = 'scripts/fixtures/c02-api-isolation-probe.sql';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function execute(args, input, allowFailure = false) {
  const result = spawnSync('wsl.exe', ['--distribution', DISTRO, '--exec', ...args], {
    cwd: ROOT, windowsHide: true, input, timeout: 45000, maxBuffer: 4 * 1024 * 1024,
  });
  if (!allowFailure && (result.error || result.status !== 0)) {
    const error = new Error('ISOLATED_PROBE_COMMAND_FAILED');
    error.diagnostic = result.stderr?.toString('utf8').slice(-1600);
    throw error;
  }
  return { status: result.status, stdout: result.stdout?.toString('utf8').trim() || '',
    stderr: result.stderr?.toString('utf8').trim() || '' };
}
const run = (args, input) => execute(args, input).stdout;

async function main() {
  assert.equal(process.argv.length, 5);
  assert.deepEqual(process.argv.slice(2, 4), ['--run', '--attempt']);
  assert.match(process.argv[4], /^[1-9][0-9]?$/);
  const OUT = path.join(ROOT, `docs/verification/c02-api-isolation-2026-10-22/attempt-${process.argv[4]}.json`);
  assert.equal(fs.existsSync(OUT), false, 'Keep every prior attempt; do not overwrite evidence');
  const startedAt = new Date().toISOString(), id = crypto.randomUUID();
  const containers = [], checks = [], isolation = [];
  let failure, database, metadata;
  const inspect = name => JSON.parse(run(['docker', 'inspect', name]))[0];
  const check = (name, action) => { action(); checks.push({ name, passed: true }); };
  const sql = input => run(['docker', 'exec', '-i', database, 'psql', '-X', '-h', '/tmp',
    '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], input);
  const create = (kind, image, options, env = {}) => {
    const name = `c02-api-${kind}-${id}`;
    const container = run(['docker', 'create', '--name', name, '--label', `kurdlove.c02.api-probe=${id}`,
      '--network', database ? 'container:' + database : 'none', '--read-only', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges=true', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912',
      '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '128', '--cpus', '2',
      '--restart', 'no', '--log-driver', 'none', '--no-healthcheck',
      ...Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]), ...options, image,
      ...(kind === 'db' ? ['600'] : [])]);
    containers.push(container);
    const state = inspect(container), host = state.HostConfig;
    assert.equal(state.Name, '/' + name);
    assert.equal(state.Config.Labels['kurdlove.c02.api-probe'], id);
    assert.ok(['none', 'container:' + database].includes(host.NetworkMode));
    assert.equal(host.Privileged, false); assert.equal(host.ReadonlyRootfs, true);
    assert.deepEqual(host.CapDrop, ['ALL']); assert.ok(host.SecurityOpt.includes('no-new-privileges=true'));
    assert.ok(state.Config.User && !['0', 'root'].includes(state.Config.User));
    assert.ok(!host.Binds?.length && !Object.keys(host.PortBindings || {}).length);
    assert.ok(state.Mounts.every(m => m.Type === 'tmpfs'));
    isolation.push({ kind, nonRoot: true, externalNetwork: false, hostMounts: 0, publishedPorts: 0,
      rootReadOnly: true, noNewPrivileges: true, memoryBytes: host.Memory });
    run(['docker', 'start', container]);
    return container;
  };
  try {
    verifyHostMounts(JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS'])));
    const daemon = JSON.parse(run(['cat', '/etc/docker/daemon.json']));
    assert.deepEqual(daemon.hosts, ['unix:///run/docker.sock']);
    assert.equal(daemon.bridge, 'none'); assert.equal(daemon['ip-forward'], false); assert.equal(daemon.iptables, false);
    for (const image of [POSTGRES, REST]) assert.ok(JSON.parse(run(['docker', 'image', 'inspect', image]))[0].RepoDigests.includes(image));
    database = create('db', POSTGRES, ['--user', 'postgres', '--entrypoint', '/bin/sleep']);
    run(['docker', 'exec', database, 'initdb', '-D', '/tmp/pg', '-U', 'postgres', '--auth=trust', '--no-sync']);
    run(['docker', 'exec', database, 'pg_ctl', '-D', '/tmp/pg', '-l', '/tmp/pg.log', '-o',
      '-c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c max_connections=20 -c shared_preload_libraries=pg_net -c cluster_name=c02_api_fixture', '-w', 'start']);
    sql(fs.readFileSync(path.join(ROOT, FIXTURE)));
    metadata = JSON.parse(sql(`select json_build_object('postgres',current_setting('server_version'),
      'pgNet',(select extversion from pg_extension where extname='pg_net'),
      'apiRoleCanLogin',(select rolcanlogin from pg_roles where rolname='c02_api_actor'),
      'apiRoleNetUsage',has_schema_privilege('c02_api_actor','net','USAGE'),
      'apiRoleNetSelect',has_table_privilege('c02_api_actor','net.http_request_queue','SELECT'),
      'apiRoleNetInsert',has_table_privilege('c02_api_actor','net.http_request_queue','INSERT'),
      'workerPreloaded',position('pg_net' in current_setting('shared_preload_libraries'))>0);`));
    check('real_pg_net_public_grants_present_within_network_isolation', () => {
      assert.equal(metadata.apiRoleCanLogin, false);
      assert.equal(metadata.apiRoleNetUsage, true); assert.equal(metadata.apiRoleNetSelect, true);
      assert.equal(metadata.apiRoleNetInsert, true); assert.equal(metadata.workerPreloaded, true);
    });
    const direct = execute(['docker', 'exec', database, 'psql', '-X', '-h', '127.0.0.1',
      '-U', 'c02_api_actor', '-d', 'postgres', '-c', 'select 1'], undefined, true);
    check('no_login_role_cannot_open_direct_database_connection', () => {
      assert.notEqual(direct.status, 0); assert.match(direct.stderr, /not permitted to log in/);
    });
    const secret = crypto.randomBytes(48).toString('hex');
    const jwt = (subject, expired = false) => {
      const now = Math.floor(Date.now() / 1000);
      const body = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
        Buffer.from(JSON.stringify({ role: 'c02_api_actor', sub: subject, iat: now - 120,
          exp: expired ? now - 60 : now + 600 })).toString('base64url')].join('.');
      return body + '.' + crypto.createHmac('sha256', secret).update(body).digest('base64url');
    };
    const actor = '00000000-0000-4000-8000-000000000001';
    const token = jwt(actor);
    create('rest', REST, [], { PGRST_DB_URI: 'postgres://authenticator@127.0.0.1:5432/postgres',
      PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret,
      PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: '3000', PGRST_LOG_LEVEL: 'error' });
    const config = (route, body, auth = token, headers = [], method = body === undefined ? 'GET' : 'POST') => [
      'silent', 'show-error', 'max-time = 12', 'url = ' + JSON.stringify('http://127.0.0.1:3000' + route),
      'request = ' + JSON.stringify(method), 'header = "Content-Type: application/json"',
      ...(auth ? ['header = ' + JSON.stringify('Authorization: Bearer ' + auth)] : []),
      ...headers.map(header => 'header = ' + JSON.stringify(header)),
      ...(body === undefined ? [] : ['data = ' + JSON.stringify(JSON.stringify(body))]),
      'write-out = "\\n%{http_code}"', '',
    ].join('\n');
    const parse = result => {
      const split = result.lastIndexOf('\n'), status = Number(result.slice(split + 1));
      return { status, body: JSON.parse(result.slice(0, split)) };
    };
    const request = (...args) => parse(run(['docker', 'exec', '-i', database, 'curl', '--config', '-'], config(...args)));
    for (let i = 0; i < 30; i++) {
      try { if (request('/rpc/c02_probe_read', {}).status === 200) break; }
      catch { if (i === 29) throw new Error('POSTGREST_NOT_READY'); }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    const first = request('/rpc/c02_probe_read', {});
    check('authenticated_fixed_read_returns_only_fixture_head', () => assert.deepEqual(first,
      { status: 200, body: { sequence: 0, value: 'synthetic baseline' } }));
    check('anonymous_read_denied', () => assert.equal(request('/rpc/c02_probe_read', {}, null).status, 401));
    check('wrong_actor_denied', () => assert.equal(request('/rpc/c02_probe_read', {}, jwt('00000000-0000-4000-8000-000000000002')).status, 403));
    check('expired_token_denied', () => assert.equal(request('/rpc/c02_probe_read', {}, jwt(actor, true)).status, 401));
    const parts = token.split('.'); parts[2] = (parts[2][0] === 'a' ? 'b' : 'a') + parts[2].slice(1);
    check('invalid_signature_denied', () => assert.equal(request('/rpc/c02_probe_read', {}, parts.join('.')).status, 401));
    check('network_schema_read_not_exposed', () => assert.equal(request('/http_request_queue', undefined, token, ['Accept-Profile: net']).status, 406));
    check('network_schema_function_not_exposed', () => assert.equal(request('/rpc/http_post', {}, token, ['Content-Profile: net']).status, 406));
    check('network_table_not_present_in_public_schema', () => assert.equal(request('/http_request_queue').status, 404));
    check('private_head_not_exposed', () => assert.equal(request('/head', undefined, token, ['Accept-Profile: c02_probe_private']).status, 406));
    check('no_generic_sql_parameter', () => assert.equal(request('/rpc/c02_probe_commit', { sql: 'select * from net.http_request_queue' }).status, 404));
    const initial = { request_id: crypto.randomUUID(), expected_sequence: 0, value: 'synthetic revision one' };
    const committed = request('/rpc/c02_probe_commit', initial);
    check('single_request_commits_head_audit_and_receipt', () => {
      assert.equal(committed.status, 200); assert.equal(committed.body.sequence, 1);
      assert.equal(sql('select (select count(*) from c02_probe_private.audit)||\',\'||(select count(*) from c02_probe_private.receipts);'), '1,1');
    });
    check('identical_request_replays_without_duplicate_writes', () => {
      assert.deepEqual(request('/rpc/c02_probe_commit', initial), committed);
      assert.equal(sql('select (select count(*) from c02_probe_private.audit)||\',\'||(select count(*) from c02_probe_private.receipts);'), '1,1');
    });
    check('same_request_id_different_payload_rejected', () => assert.equal(request('/rpc/c02_probe_commit', { ...initial, value: 'different' }).status, 409));
    check('stale_sequence_rejected', () => assert.equal(request('/rpc/c02_probe_commit', { ...initial, request_id: crypto.randomUUID() }).status, 409));
    const aborted = request('/rpc/c02_probe_commit', { request_id: crypto.randomUUID(), expected_sequence: 1, value: 'C02_FORCE_ABORT' });
    check('constraint_failure_rolls_back_head_audit_and_receipt_together', () => {
      assert.equal(aborted.status, 400); assert.equal(aborted.body.code, '23514');
      assert.deepEqual(request('/rpc/c02_probe_read', {}).body, committed.body);
      assert.equal(sql('select (select count(*) from c02_probe_private.audit)||\',\'||(select count(*) from c02_probe_private.receipts);'), '1,1');
    });
    const concurrent = body => new Promise((resolve, reject) => {
      const child = spawn('wsl.exe', ['--distribution', DISTRO, '--exec', 'docker', 'exec', '-i', database, 'curl', '--config', '-'],
        { cwd: ROOT, windowsHide: true, timeout: 20000 });
      let output = '';
      child.stdout.on('data', bytes => { output += bytes; }); child.stderr.resume();
      child.on('error', reject); child.on('close', code => {
        if (code !== 0) return reject(new Error('CONCURRENT_FIXTURE_REQUEST_FAILED'));
        try { resolve(parse(output.trim())); } catch (error) { reject(error); }
      });
      child.stdin.end(config('/rpc/c02_probe_commit', body));
    });
    const raced = await Promise.all(['left', 'right'].map(value => concurrent({ request_id: crypto.randomUUID(), expected_sequence: 1, value })));
    check('competing_http_requests_allow_only_one_next_revision', () => {
      assert.deepEqual(raced.map(row => row.status).sort(), [200, 409]);
      assert.equal(sql('select sequence from c02_probe_private.head;'), '2');
      assert.equal(sql('select (select count(*) from c02_probe_private.audit)||\',\'||(select count(*) from c02_probe_private.receipts);'), '2,2');
    });
    const literal = "'); select net.http_get('https://example.invalid'); --";
    check('sql_looking_content_roundtrips_literally_and_queue_is_empty', () => {
      const response = request('/rpc/c02_probe_commit', { request_id: crypto.randomUUID(), expected_sequence: 2, value: literal });
      assert.equal(response.status, 200); assert.equal(response.body.value, literal);
      assert.equal(sql('select count(*) from net.http_request_queue;'), '0');
    });
    sql('update c02_probe_private.policy set enabled=false where id;');
    check('authorization_revocation_denies_read_and_previous_receipt_replay', () => {
      assert.equal(request('/rpc/c02_probe_read', {}).status, 403);
      assert.equal(request('/rpc/c02_probe_commit', initial).status, 403);
      assert.equal(sql('select sequence from c02_probe_private.head;'), '3');
    });
  } catch (error) { failure = { message: error.message, diagnostic: error.diagnostic }; }
  finally {
    for (const container of containers.reverse()) {
      const state = inspect(container);
      assert.equal(state.Config.Labels['kurdlove.c02.api-probe'], id);
      if (state.State.Running) run(['docker', 'stop', '--time', '3', container]);
      run(['docker', 'rm', container]);
    }
  }
  const result = { schemaVersion: 1, taskId: 'C02', startedAt, completedAt: new Date().toISOString(),
    status: failure ? 'LOCAL_TRANSPORT_HYPOTHESIS_NOT_ACCEPTED' : 'LOCAL_NOLOGIN_RPC_TRANSPORT_HYPOTHESIS_VERIFIED',
    failure, images: { postgres: POSTGRES, postgrest: REST }, metadata, isolation, checks,
    fixtureSha256: sha(fs.readFileSync(path.join(ROOT, FIXTURE))), runnerSha256: sha(fs.readFileSync(__filename)),
    syntheticOnly: true, actualProductRepositoryUsed: false, hostedAccess: false, productCodeChanged: false,
    providerPrivilegesChanged: false, realCredentialsRead: false, newAccountOrAdmin: false,
    containersRemoved: true, languageActivation: false, connectionReadinessAccepted: false,
    excelRoundtripAccepted: false, milestoneAchieved: false,
    boundary: 'Tests only a possible API isolation/atomic-command boundary, not the existing C02 release implementation, hosted Auth, real source/evidence validation, runtime delivery, or language acceptance.' };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: result.status, checks: checks.length, evidence: path.relative(ROOT, OUT), failure }));
  if (failure) process.exitCode = 1;
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
