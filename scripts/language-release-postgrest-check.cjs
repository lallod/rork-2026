const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const ts = require('typescript');
const { load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { DISTRO, IMAGE: POSTGRES, verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const DIR = 'supabase/candidates/c02-language-release/';
const REST = 'postgrest/postgrest@sha256:b574528fe109c8343c1247155734d03df8c34b462f342dca0ccc20244fc36ef9';
const cache = new Map(), nodeFiles = ['apiServer.ts', 'apiTransport.ts', 'apiAccess.ts', 'apiCommit.ts'];
function nodeLoad(file) {
  file = path.resolve(ROOT, file);
  if (!nodeFiles.some(name => file === path.resolve(ROOT, DIR, name))) return load(file);
  if (cache.has(file)) return cache.get(file);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(name => {
    if (['node:crypto', 'node:util', 'node:async_hooks'].includes(name)) return require(name);
    assert.ok(name.startsWith('.')); return nodeLoad(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  cache.set(file, module.exports); return module.exports;
}
const { createNodeLanguageReleaseApiServer } = nodeLoad(DIR + 'apiServer.ts');
const { createLanguageAdminClient } = load('apps/web/app/admin/languageAdminClient.ts');
const { loadSavedLanguageDraft } = load('apps/web/app/admin/languageSavedDraft.ts');
const { createLanguageDraftHandler } = load('supabase/candidates/c02-language-drafts/gateway.ts');
const { createLanguageDraftReadHandler } = load('supabase/candidates/c02-language-drafts/readGateway.ts');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const quote = value => "'" + String(value).replace(/'/g, "''") + "'";
const jsonSql = value => quote(JSON.stringify(value)) + '::jsonb';
const copy = value => JSON.parse(JSON.stringify(value));

function execute(args, input, allowFailure = false) {
  const result = spawnSync('wsl.exe', ['--distribution', DISTRO, '--exec', ...args], {
    cwd: ROOT, windowsHide: true, input, timeout: 60000, maxBuffer: 64 * 1024 * 1024,
  });
  if (!allowFailure && (result.error || result.status !== 0)) {
    const error = new Error('ISOLATED_COMMAND_FAILED');
    // Never include SQL, payloads, tokens, producer keys or private request data.
    error.code = result.error?.code || String(result.status); throw error;
  }
  return { status: result.status, stdout: result.stdout?.toString('utf8').trim() || '',
    stderr: result.stderr?.toString('utf8') || '' };
}
const run = (args, input) => execute(args, input).stdout;

async function main() {
  assert.deepEqual(process.argv.slice(2, 4), ['--run', '--attempt']);
  assert.equal(process.argv.length, 5); assert.match(process.argv[4], /^[1-9][0-9]?$/);
  const output = path.join(ROOT, `docs/verification/c02-api-postgrest-2026-10-22/attempt-${process.argv[4]}.json`);
  assert.equal(fs.existsSync(output), false, 'Preserve every previous attempt');
  const startedAt = new Date().toISOString(), runId = crypto.randomUUID();
  const containers = [], locks = new Set(), children = new Set(), checks = [], isolation = [], observations = [];
  const key = crypto.randomBytes(32), jwtSecret = crypto.randomBytes(48);
  let database, server, failure, metadata, hook, responseHook, serial = 20000;
  const keyId = id(19000), origin = 'https://fixture.invalid', actor = id(1);
  const publicKey = 'sb_publishable_isolated_postgrest_test_only';
  const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
  const mapping = require('../apps/web/app/admin/language-export.generated.json');
  const row = catalog.rows.find(item => item.source.length > 4 && !item.parameters.length);
  const build = { scope: 'a'.repeat(64), sourceHash: catalog.sourceHash, appVersion: '1.0.0', locale: 'ckb-IQ',
    direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fonts-test', publicOrigin: origin,
    sources: catalog.rows.map(item => item.source) };
  const base = { locale: build.locale, catalogHash: build.sourceHash, mappingHash: mapping.sourceHash };
  const claims = { sub: actor, role: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 7200,
    iss: origin + '/auth/v1', aud: 'authenticated' };
  const jwt = identity => {
    const bytes = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url') + '.' +
      Buffer.from(JSON.stringify(identity)).toString('base64url');
    return bytes + '.' + crypto.createHmac('sha256', jwtSecret.toString('hex')).update(bytes).digest('base64url');
  };
  const token = jwt(claims), ordinaryToken = jwt({ ...claims, sub: id(2) });
  const expiredToken = jwt({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 });
  const rpcNames = ['admin_language_release_read', 'admin_language_release_evidence', 'admin_language_release_commit'];
  const inspect = container => JSON.parse(run(['docker', 'inspect', container]))[0];
  const psql = ['psql', '-X', '-h', '/tmp', '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'];
  const sql = input => run(['docker', 'exec', '-i', database, ...psql], input);
  const scalar = query => JSON.parse(sql(query));
  const check = async (name, action) => {
    const start = Date.now();
    try { await action(); checks.push({ name, status: 'PASS', durationMs: Date.now() - start }); }
    catch (error) { checks.push({ name, status: 'FAIL', code: error.code, detail: error.message }); throw error; }
    console.log(JSON.stringify({ check: checks.length, name, status: 'PASS' }));
  };
  const create = (kind, image, options, env = {}) => {
    const name = `c02-product-${kind}-${runId}`;
    const container = run(['docker', 'create', '--name', name, '--label', `kurdlove.c02.product-api=${runId}`,
      '--network', database ? 'container:' + database : 'none', '--read-only', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges=true', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912',
      '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '128', '--cpus', '2',
      '--restart', 'no', '--log-driver', 'none', '--no-healthcheck',
      ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]), ...options, image,
      ...(kind === 'db' ? ['3600'] : [])]);
    containers.push(container);
    const state = inspect(container), host = state.HostConfig;
    assert.equal(state.Config.Labels['kurdlove.c02.product-api'], runId);
    assert.equal(host.NetworkMode, database ? 'container:' + database : 'none');
    assert.equal(host.Privileged, false); assert.equal(host.ReadonlyRootfs, true);
    assert.deepEqual(host.CapDrop, ['ALL']); assert.ok(host.SecurityOpt.includes('no-new-privileges=true'));
    assert.ok(state.Config.User && !['root', '0'].includes(state.Config.User));
    assert.ok(!host.Binds?.length && !Object.keys(host.PortBindings || {}).length);
    assert.ok(state.Mounts.every(mount => mount.Type === 'tmpfs'));
    isolation.push({ kind, nonRoot: true, externalNetwork: false, hostMounts: 0, publishedPorts: 0,
      persistentVolumes: 0, readOnlyRoot: true, noNewPrivileges: true, memoryBytes: host.Memory });
    run(['docker', 'start', container]); return container;
  };
  const launch = (args, input, signal) => new Promise((resolve, reject) => {
    const child = spawn('wsl.exe', ['--distribution', DISTRO, '--exec', ...args],
      { cwd: ROOT, windowsHide: true, timeout: 60000 });
    children.add(child); let bytes = 0; const chunks = [];
    const abort = () => child.kill(); signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', chunk => { bytes += chunk.length; if (bytes > 64 * 1024 * 1024) child.kill(); else chunks.push(chunk); });
    child.stderr.resume(); child.stdin.on('error', () => {});
    child.on('error', reject); child.on('close', code => {
      children.delete(child); signal?.removeEventListener('abort', abort);
      if (code !== 0) reject(new Error(signal?.aborted ? 'FIXTURE_CANCELLED' : 'ISOLATED_ASYNC_COMMAND_FAILED'));
      else resolve(Buffer.concat(chunks).toString('utf8').trim());
    });
    if (signal?.aborted) abort(); child.stdin.end(input);
  });
  // Each held lock and each HTTP RPC uses its own real database connection.
  const hold = async statement => {
    const child = spawn('wsl.exe', ['--distribution', DISTRO, '--exec', 'docker', 'exec', '-i', database, ...psql],
      { cwd: ROOT, windowsHide: true, timeout: 60000 });
    const ready = deferred(), done = deferred(); let output = '', released = false;
    const timer = setTimeout(() => ready.resolve(false), 15000);
    child.stdout.on('data', bytes => { output += bytes; if (output.includes('C02_LOCK_READY')) ready.resolve(true); });
    child.stderr.resume(); child.stdin.on('error', () => {});
    child.on('error', () => ready.resolve(false));
    child.on('close', code => { ready.resolve(false); done.resolve(code); });
    const lock = { release: async commit => {
      if (!released) { released = true; child.stdin.end(commit === false ? 'rollback;\n' : 'commit;\n'); }
      assert.equal(await done.promise, 0, 'Independent lock holder must finish'); locks.delete(lock);
    }, kill: () => child.kill() };
    locks.add(lock);
    child.stdin.write('begin;\n' + statement + ';\n\\echo C02_LOCK_READY\n');
    const acquired = await ready.promise; clearTimeout(timer); assert.equal(acquired, true, 'Could not hold requested test lock');
    return lock;
  };
  const request = async (name, packet, bearer = token, headers = [], method = 'POST', signal) => {
    // Generated test JWTs only. Payloads use raw stdin, not curl's 10 MiB config-line parser.
    const result = await launch(['docker', 'exec', '-i', database, 'curl', '--disable', '--silent', '--show-error',
      '--max-time', '35', '--url', 'http://127.0.0.1:3000/' + name, '--request', method,
      '--header', 'Content-Type: application/json', ...(bearer ? ['--header', 'Authorization: Bearer ' + bearer] : []),
      ...headers.flatMap(header => ['--header', header]), ...(packet === undefined ? [] : ['--data-binary', '@-']),
      '--write-out', '\n%{http_code}'], packet === undefined ? undefined : JSON.stringify(packet), signal);
    const split = result.lastIndexOf('\n'), status = Number(result.slice(split + 1)), text = result.slice(0, split);
    assert.ok(status >= 100 && status <= 599); return { status, body: text ? JSON.parse(text) : null, text };
  };
  const signed = (purpose, input, ttl = 60) => {
    const now = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify(purpose === 'commit'
      ? { format: 'kurdlove.language-release-commit.v1', keyId, issuedAt: now, expiresAt: now + ttl, preparation: input }
      : { format: `kurdlove.language-release-${purpose}.v1`, keyId, issuedAt: now, expiresAt: now + ttl,
        actorId: actor, actorExpiresAt: claims.exp, request: input });
    return { payload, proof: crypto.createHmac('sha256', key).update(`KurdLove/C02/${purpose}/v1\n`).update(payload).digest('hex') };
  };
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const transport = async (url, init) => {
    const parsed = new URL(url), headers = new Headers(init.headers), bearer = headers.get('Authorization')?.slice(7);
    assert.equal(parsed.origin, origin); assert.equal(init.redirect, 'error'); assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store'); assert.equal(headers.get('apikey'), publicKey);
    if (parsed.pathname === '/auth/v1/user') {
      // Online Auth endpoint is a synthetic fixture; PostgREST independently verifies the signed JWT.
      return [token, ordinaryToken].includes(bearer) ? json({ id: bearer === token ? actor : id(2) }) : json({}, 401);
    }
    const name = parsed.pathname.slice('/rest/v1/rpc/'.length); assert.ok(rpcNames.includes(name));
    const packet = JSON.parse(init.body); if (hook) await hook(name, packet);
    let result;
    try { result = await request('rpc/' + name, packet, bearer, ['Content-Profile: public'], 'POST', init.signal); }
    catch (error) { observations.push({ name, fixtureTransportFailed: true, message: error.message }); throw error; }
    observations.push({ name, requestBytes: Buffer.byteLength(init.body), responseBytes: Buffer.byteLength(result.text), status: result.status });
    if (responseHook) await responseHook(name, result);
    return json(result.body, result.status);
  };
  const draftRpc = name => async payload => {
    const started = Date.now();
    const result = await request('rpc/' + name, { payload });
    observations.push({ name, operation: payload.operation, requestBytes: Buffer.byteLength(JSON.stringify({ payload })),
      durationMs: Date.now() - started, status: result.status,
      code: result.status === 200 ? undefined : result.body?.code,
      fixedMessage: /^[A-Z_]{3,80}$/.test(result.body?.message ?? '') ? result.body.message : undefined });
    return result.status === 200 ? { data: result.body, error: null } : { data: null, error: result.body };
  };
  const authorize = name => async request => request.headers.get('Authorization') === 'Bearer ' + token
    ? { execute: draftRpc(name) } : { status: 401 };
  const write = createLanguageDraftHandler({ authorize: authorize('admin_language_draft_command') });
  const read = createLanguageDraftReadHandler({ authorize: authorize('admin_language_draft_read') });
  const clientConfig = { build, base, writeUrl: origin + '/draft', readUrl: origin + '/read',
    releaseUrl: origin + '/release', draftEnabled: true, releaseEnabled: true };
  const makeClient = () => {
    const memory = new Map();
    return createLanguageAdminClient(clientConfig, { session: async () => ({ actorId: actor, token }),
      journal: { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) },
      fetch: (url, init) => {
        const request = new Request(url, init), pathname = new URL(url).pathname;
        return pathname === '/draft' ? write(request) : pathname === '/read' ? read(request) : server.handle(request);
      } });
  };
  const client = makeClient();
  const loadDraft = draftId => loadSavedLanguageDraft(client, draftId, () => true);
  const submitted = async (label, full = false) => {
    const changes = full ? catalog.rows.map(item => ({ id: item.id, field: 'translation', value: item.source + ' [C02 synthetic]' }))
      : [{ id: row.id, field: 'translation', value: label }];
    const receipt = await client.write({ operation: 'create', base, changes });
    let saved = await loadDraft(receipt.draftId);
    await client.write({ operation: 'submit', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision });
    return loadDraft(saved.draft.draftId);
  };
  const approve = async (saved, body) => {
    await client.upload({ draftId: saved.draft.draftId, reviewedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, sha256: sha(body) }, body);
    await client.write({ operation: 'record-review', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision,
      snapshotHash: saved.draft.snapshotHash, review: { kind: 'self-review', reviewer: 'Synthetic local test only', evidenceHash: sha(body),
        reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } });
    saved = await loadDraft(saved.draft.draftId);
    await client.write({ operation: 'approve', draftId: saved.draft.draftId, expectedRevision: saved.draft.revision,
      reviewEvidenceId: saved.revision.reviewEvidenceId });
    return loadDraft(saved.draft.draftId);
  };
  const cmd = (operation, sequence, patch = {}) => ({ format: 'kurdlove.language-release-command.v1',
    scope: build.scope, requestId: id(serial++), operation, expectedSequence: sequence, reason: 'Isolated real API acceptance', ...patch });
  const call = async (command, bearer = token) => {
    const response = await server.handle(new Request(origin + '/release/command', { method: 'POST',
      headers: { Authorization: 'Bearer ' + bearer, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(command) }));
    return { status: response.status, body: await response.json() };
  };
  const fingerprint = () => scalar(`select json_build_object('head',(select value from language_release_private.heads),
    'artifacts',(select count(*) from language_release_private.artifacts),'audit',(select count(*) from language_release_private.audit),
    'receipts',(select count(*) from language_release_private.receipts),'evidence',(select count(*) from language_release_private.evidence),
    'bindings',(select count(*) from language_release_private.evidence_bindings));`);
  const waitForBlocked = async count => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const rows = scalar(`select coalesce(json_agg(json_build_object('pid',pid,'blockers',pg_blocking_pids(pid))), '[]')
        from pg_stat_activity where usename='authenticator' and state='active' and cardinality(pg_blocking_pids(pid))>0;`);
      if (rows.length >= count) { observations.push({ blockedIndependentConnections: rows }); return rows; }
      await sleep(40);
    }
    throw new Error('EXPECTED_INDEPENDENT_BLOCKED_CONNECTIONS_NOT_OBSERVED');
  };
  try {
    verifyHostMounts(JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS'])));
    const daemon = JSON.parse(run(['cat', '/etc/docker/daemon.json']));
    assert.deepEqual(daemon.hosts, ['unix:///run/docker.sock']); assert.equal(daemon.bridge, 'none');
    assert.equal(daemon['ip-forward'], false); assert.equal(daemon.iptables, false);
    for (const image of [POSTGRES, REST]) assert.ok(JSON.parse(run(['docker', 'image', 'inspect', image]))[0].RepoDigests.includes(image));
    database = create('db', POSTGRES, ['--user', 'postgres', '--entrypoint', '/bin/sleep']);
    run(['docker', 'exec', database, 'initdb', '-D', '/tmp/pg', '-U', 'postgres', '--auth=trust', '--no-sync']);
    run(['docker', 'exec', database, 'pg_ctl', '-D', '/tmp/pg', '-l', '/tmp/pg.log', '-o',
      '-c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c max_connections=24 -c shared_preload_libraries=pg_net -c cluster_name=c02_product_fixture', '-w', 'start']);
    sql(`create role anon; create role authenticated; create role service_role; create role authenticator login noinherit;
      grant anon,authenticated to authenticator; create schema auth; create schema extensions;
      create extension pgcrypto with schema extensions; create extension pg_net with schema extensions;
      grant usage on schema net to public; grant all on all tables in schema net to public;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${actor}','super_admin','active',null,false),('${id(2)}','user','active',null,false);`);
    for (const file of ['supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
      DIR + 'storage.sql', DIR + 'apiCommit.sql', DIR + 'apiAccess.sql']) sql(fs.readFileSync(path.join(ROOT, file)));
    const entries = Object.fromEntries(catalog.rows.map(item => [item.id, { source: item.source, translation: item.source,
      reviewReady: true, reviewOnly: false, reviewClass: 'auth' }]));
    sql(`insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries)
      values('${id(10)}','${base.locale}','${base.catalogHash}','${base.mappingHash}',${jsonSql(entries)});
      insert into language_private.registry(locale,catalog_id,draft_enabled) values('${base.locale}','${id(10)}',true);
      insert into language_release_private.scopes(scope,build,enabled) values('${build.scope}',${jsonSql(build)},true);
      insert into language_release_private.heads(scope,value) values('${build.scope}',${jsonSql({ sequence: 0, release: { scope: build.scope, active: null, fallback: null } })});
      insert into language_release_api_private.producer_keys(scope,key_id,secret,enabled)
      values('${build.scope}','${keyId}',decode('${key.toString('hex')}','hex'),true);`);
    create('rest', REST, [], { PGRST_DB_URI: 'postgres://authenticator@127.0.0.1:5432/postgres',
      PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: jwtSecret.toString('hex'),
      PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: '3000', PGRST_LOG_LEVEL: 'error', PGRST_DB_POOL: '8' });
    // PostgREST treats the configured secret as UTF-8 text, matching this synthetic issuer only.
    jwtSecret.fill(0);
    server = createNodeLanguageReleaseApiServer({ enabled: true, build, adminOrigin: origin, basePath: '/release',
      authOrigin: origin, publicKey, producer: { keyId, key } }, transport);
    for (let attempt = 0; attempt < 40; attempt++) {
      try { const result = await request('', undefined, null, [], 'GET'); if (result.status) break; }
      catch { if (attempt === 39) throw new Error('POSTGREST_START_FAILED'); }
      await sleep(100);
    }
    metadata = scalar(`select json_build_object('postgres',current_setting('server_version'),
      'pgNet',(select extversion from pg_extension where extname='pg_net'),'catalogRows',${catalog.rows.length},
      'catalogBytes',(select octet_length(entries::text) from language_private.catalog_versions),
      'roles',(select json_agg(json_build_object('name',rolname,'login',rolcanlogin,'superuser',rolsuper,'bypassRls',rolbypassrls))
        from pg_roles where rolname in ('language_release_executor','language_release_api_owner','language_release_api_reader','language_release_api_evidence')),
      'netPublicAccessible',has_table_privilege('authenticated','net.http_request_queue','SELECT'));`);
    const configLimit = execute(['docker', 'exec', '-i', database, 'curl', '--disable', '--config', '-'],
      'url = "http://127.0.0.1:1"\nheader = "' + 'x'.repeat(10 * 1024 * 1024) + '"\n', true);
    metadata.fixtureConfigLineProbe = { exitCode: configLimit.status,
      parserRejected: /config|configuration/i.test(configLimit.stderr),
      curlVersion: run(['docker', 'exec', database, 'curl', '--version']).split('\n')[0],
      rawBodyTransportUsed: true };
    await check('Actual candidate SQL installs on PostgreSQL 17 with pg_net and four non-login release roles', async () => {
      assert.match(metadata.postgres, /^17\./); assert.equal(metadata.pgNet, '0.20.4'); assert.equal(metadata.roles.length, 4);
      assert.ok(metadata.roles.every(role => !role.login && !role.superuser && !role.bypassRls)); assert.equal(metadata.netPublicAccessible, true);
    });
    await check('Actual fixed state crosses PostgREST with independently verified JWT and current full source catalogue', async () => {
      assert.deepEqual(await client.state(), { sequence: 0, release: { scope: build.scope, active: null, fallback: null } });
    });
    await check('REST denies anonymous, bad signature, expired token, ordinary member, private schemas and network queue', async () => {
      const packet = signed('read', { operation: 'state', scope: build.scope });
      assert.equal((await request('rpc/' + rpcNames[0], packet, null)).status, 401);
      assert.equal((await request('rpc/' + rpcNames[0], packet, token.slice(0, -2) + 'XX')).status, 401);
      assert.equal((await request('rpc/' + rpcNames[0], packet, expiredToken)).status, 401);
      assert.equal((await request('rpc/' + rpcNames[0], packet, ordinaryToken)).status, 403);
      for (const schema of ['net', 'language_private', 'language_release_private', 'language_release_api_private']) {
        assert.equal((await request('rpc/' + rpcNames[0], packet, token, ['Content-Profile: ' + schema])).status, 406);
      }
      assert.equal((await request('http_request_queue', undefined, token, [], 'GET')).status, 404);
      const direct = execute(['docker', 'exec', database, 'psql', '-h', '127.0.0.1', '-U', 'language_release_api_owner', '-d', 'postgres', '-c', 'select 1'], undefined, true);
      assert.notEqual(direct.status, 0); assert.match(direct.stderr, /not permitted to log in/);
    });
    let first;
    await check('Actual draft create, submit, retained evidence, review and approval use real REST transactions', async () => {
      first = await approve(await submitted('First synthetic translation'), Buffer.from('First synthetic review bytes'));
      assert.equal(first.draft.state, 'approved'); assert.equal(fingerprint().bindings, 1);
    });
    await check('Concurrent identical evidence uploads on independent sessions store one immutable binding and replay once', async () => {
      const saved = await submitted('Concurrent evidence fixture'), body = Buffer.from('Concurrent synthetic evidence');
      const packet = signed('evidence', { scope: build.scope, requestId: id(serial++), draftId: saved.draft.draftId,
        reviewedRevision: saved.draft.revision, snapshotHash: saved.draft.snapshotHash, sha256: sha(body), bodyBase64: body.toString('base64') });
      const before = fingerprint(), held = await hold('select value from language_release_private.heads for update');
      try {
        const pending = [request('rpc/' + rpcNames[1], packet), request('rpc/' + rpcNames[1], packet)];
        await waitForBlocked(2); await held.release(); const results = await Promise.all(pending);
        assert.deepEqual(results.map(result => result.status), [200, 200]);
        assert.deepEqual(results.map(result => result.body.replayed).sort(), [false, true]);
        const after = fingerprint(); assert.equal(after.bindings, before.bindings + 1); assert.equal(after.evidence, before.evidence + 1);
        assert.deepEqual(after.head, before.head); assert.equal(after.audit, before.audit); assert.equal(after.receipts, before.receipts);
      } finally { await held.release(); }
    });
    let activation = cmd('activate', 0, { draftId: first.draft.draftId, revision: first.draft.revision }), firstPin;
    await check('Actual producer activates once; identical HTTP command replays and changed intent is rejected', async () => {
      const result = await call(activation); assert.equal(result.status, 200); firstPin = result.body.result.release.active;
      const before = fingerprint(); const replay = await call(activation);
      assert.equal(replay.status, 200); assert.equal(replay.body.replayed, true); assert.deepEqual(fingerprint(), before);
      assert.equal((await call({ ...activation, reason: 'Different intent' })).status, 409); assert.deepEqual(fingerprint(), before);
    });
    let second = await approve(await submitted('Second synthetic translation'), Buffer.from('Second synthetic review bytes'));
    await check('Two real blocked database sessions compete for one sequence; one commits and one conflicts', async () => {
      const barrier = deferred(); let arrived = 0;
      hook = async name => { if (name === rpcNames[2]) { if (++arrived === 2) barrier.resolve(); await barrier.promise; } };
      const held = await hold('select value from language_release_private.heads for update');
      try {
        const calls = [0, 1].map(() => call(cmd('activate', 1, { draftId: second.draft.draftId, revision: second.draft.revision })));
        const rows = await waitForBlocked(2); assert.notEqual(rows[0].pid, rows[1].pid);
        await held.release(); const results = await Promise.all(calls);
        assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
        assert.equal(fingerprint().head.sequence, 2); assert.equal(fingerprint().audit, 2); assert.equal(fingerprint().receipts, 2);
      } finally { hook = undefined; await held.release(); }
    });
    await check('Rollback and bundled fallback use the actual producer and atomic RPC without draft changes', async () => {
      const rollback = await call(cmd('rollback', 2, { targetSha256: firstPin.sha256 })); assert.equal(rollback.status, 200);
      assert.equal(rollback.body.head.release.active.sha256, firstPin.sha256); assert.equal(rollback.body.head.release.fallback, null);
      const bundled = await call(cmd('bundled', 3)); assert.equal(bundled.status, 200); assert.equal(bundled.body.head.release.active, null);
    });
    await check('Lost real commit response is not retried automatically; explicit replay finds a single receipt', async () => {
      activation = cmd('activate', 4, { draftId: first.draft.draftId, revision: first.draft.revision });
      let lost = true, calls = 0;
      responseHook = async (name, result) => { if (name === rpcNames[2]) { calls++; if (lost && result.status === 200) { lost = false; throw new TypeError('Synthetic response loss'); } } };
      try { assert.equal((await call(activation)).status, 503); assert.equal(calls, 1); assert.equal(fingerprint().head.sequence, 5);
        const replay = await call(activation); assert.equal(replay.status, 200); assert.equal(replay.body.replayed, true);
        assert.equal(calls, 2); assert.equal(fingerprint().head.sequence, 5);
      } finally { responseHook = undefined; }
    });
    for (const target of ['actor', 'scope', 'key']) {
      await check(`Concurrent ${target} revocation commits before waiting activation; RPC refuses without partial writes`, async () => {
        const before = fingerprint(), arrived = deferred(), resume = deferred();
        hook = async name => { if (name === rpcNames[2]) { arrived.resolve(); await resume.promise; } };
        const pending = call(cmd('activate', 5, { draftId: second.draft.draftId, revision: second.draft.revision }));
        await arrived.promise;
        const disable = target === 'actor' ? `update public.profiles set status='suspended' where user_id='${actor}'`
          : target === 'scope' ? 'update language_release_private.scopes set enabled=false' : 'update language_release_api_private.producer_keys set enabled=false';
        const held = await hold(disable);
        try { resume.resolve(); await waitForBlocked(1); await held.release();
          const result = await pending; assert.equal(result.status, target === 'scope' ? 503 : 403);
          observations.push({ revocation: target, status: result.status, projectedCode: result.body.code });
          assert.deepEqual(fingerprint(), before);
        } finally { hook = undefined; resume.resolve(); await held.release();
          sql(target === 'actor' ? `update public.profiles set status='active' where user_id='${actor}'`
            : target === 'scope' ? 'update language_release_private.scopes set enabled=true' : 'update language_release_api_private.producer_keys set enabled=true'); }
      });
    }
    await check('Lock timeout on a separate connection returns a fixed failure and leaves release rows unchanged', async () => {
      const before = fingerprint(), held = await hold('select value from language_release_private.heads for update');
      try { assert.equal((await call(cmd('activate', 5, { draftId: second.draft.draftId, revision: second.draft.revision }))).status, 503);
        assert.deepEqual(fingerprint(), before);
      } finally { await held.release(); }
    });
    await check('Archived draft between preparation and commit is rejected using current database source', async () => {
      const before = fingerprint(); let archived = false;
      hook = async name => { if (name === rpcNames[2] && !archived) { archived = true;
        await client.write({ operation: 'archive', draftId: second.draft.draftId, expectedRevision: second.draft.revision, reason: 'Isolated race' }); } };
      try { assert.equal((await call(cmd('activate', 5, { draftId: second.draft.draftId, revision: second.draft.revision }))).status, 409);
        assert.deepEqual(fingerprint(), before);
      } finally { hook = undefined; }
    });
    let third = await approve(await submitted('Third synthetic translation'), Buffer.from('Third synthetic review bytes'));
    await check('PostgreSQL deferred commit failure rolls back artifact, audit, head and receipt together', async () => {
      const before = fingerprint();
      sql(`create function public.c02_test_deferred_fault() returns trigger language plpgsql as $$ begin raise exception 'synthetic'; end $$;
        create constraint trigger c02_test_deferred_fault after insert on language_release_private.receipts deferrable initially deferred
        for each row execute function public.c02_test_deferred_fault();`);
      try { assert.equal((await call(cmd('activate', 5, { draftId: third.draft.draftId, revision: third.draft.revision }))).status, 503);
        assert.deepEqual(fingerprint(), before);
      } finally { sql('drop trigger c02_test_deferred_fault on language_release_private.receipts; drop function public.c02_test_deferred_fault();'); }
    });
    await check('Short producer proof expires while blocked on another connection and cannot commit', async () => {
      const before = fingerprint(), arrived = deferred(); let expiry;
      hook = async (name, packet) => { if (name === rpcNames[2]) {
        await sleep(1025 - Date.now() % 1000);
        const envelope = JSON.parse(packet.payload); Object.assign(packet, signed('commit', envelope.preparation, 2));
        expiry = JSON.parse(packet.payload).expiresAt * 1000; arrived.resolve();
      } };
      const held = await hold('select value from language_release_private.heads for update');
      try { const pending = call(cmd('activate', 5, { draftId: third.draft.draftId, revision: third.draft.revision }));
        await arrived.promise; await waitForBlocked(1); await sleep(Math.max(0, expiry + 100 - Date.now()));
        await held.release(); assert.equal((await pending).status, 401); assert.deepEqual(fingerprint(), before);
      } finally { hook = undefined; await held.release(); }
    });
    await check('Revocation started after commit authorization waits for that transaction, then denies receipt replay', async () => {
      sql(`create function language_release_api_private.c02_test_gate() returns trigger language plpgsql security definer set search_path=pg_catalog
        as $$ begin perform pg_advisory_xact_lock(52311); return new; end $$;
        create trigger c02_test_gate before insert on language_release_private.audit for each row
        execute function language_release_api_private.c02_test_gate();`);
      const gate = await hold('select pg_advisory_xact_lock(52311)');
      const command = cmd('activate', 5, { draftId: third.draft.draftId, revision: third.draft.revision });
      let revoking;
      try {
        const pending = call(command); await waitForBlocked(1);
        revoking = launch(['docker', 'exec', '-i', database, ...psql],
          `set application_name='c02_revoke_test'; update public.profiles set status='suspended' where user_id='${actor}';`);
        let waiting = false;
        for (let attempt = 0; attempt < 20; attempt++) {
          waiting = scalar("select to_json(exists(select 1 from pg_stat_activity where application_name='c02_revoke_test' and cardinality(pg_blocking_pids(pid))>0));");
          if (waiting) break; await sleep(30);
        }
        assert.equal(waiting, true, 'Revocation must wait for the in-flight authorization row lock');
        await gate.release(); const result = await pending; await revoking;
        assert.equal(result.status, 200); assert.equal(result.body.head.sequence, 6);
        const beforeReplay = fingerprint(); assert.equal((await call(command)).status, 403); assert.deepEqual(fingerprint(), beforeReplay);
      } finally {
        await gate.release(); if (revoking) await revoking;
        sql(`update public.profiles set status='active' where user_id='${actor}';
          drop trigger c02_test_gate on language_release_private.audit; drop function language_release_api_private.c02_test_gate();`);
      }
    });
    await check('One 10 MiB evidence file and all 4478 current catalogue translations traverse the actual complete API chain', async () => {
      const saved = await submitted('Full catalogue', true), body = Buffer.alloc(10 * 1024 * 1024, 71);
      const full = await approve(saved, body); assert.equal(full.items.length, catalog.rows.length);
      const result = await call(cmd('activate', 6, { draftId: full.draft.draftId, revision: full.draft.revision }));
      assert.equal(result.status, 200); assert.equal(result.body.head.sequence, 7);
      const record = scalar(`select artifact from language_release_private.artifacts where sha256='${result.body.head.release.active.sha256}';`);
      assert.equal(JSON.parse(record.body).messages.length, catalog.rows.length);
      assert.ok(observations.some(item => item.name === rpcNames[1] && item.requestBytes > 13 * 1024 * 1024 && item.status === 200));
      assert.ok(observations.some(item => item.name === rpcNames[0] && item.responseBytes > 14 * 1024 * 1024 && item.status === 200));
      body.fill(0);
    });
    await check('Private tables, producer key and arbitrary SQL remain unavailable after actual workflow; network queue stays empty', async () => {
      for (const endpoint of ['producer_keys', 'artifacts', 'evidence', 'heads', 'profiles'])
        assert.ok([401, 403, 404].includes((await request(endpoint, undefined, token, [], 'GET')).status));
      assert.equal((await request('rpc/' + rpcNames[2], { sql: 'select * from net.http_request_queue' })).status, 404);
      assert.equal(sql('select count(*) from net.http_request_queue;'), '0');
    });
  } catch (error) { failure = { name: error.name, code: error.code, message: error.message, stack: error.stack?.split('\n').slice(0, 4) }; }
  finally {
    hook = undefined; responseHook = undefined; server?.close(); key.fill(0); jwtSecret.fill(0);
    for (const held of [...locks]) { try { await held.release(false); } catch { held.kill(); } }
    for (const child of children) child.kill();
    for (const container of containers.reverse()) {
      const state = inspect(container); assert.equal(state.Config.Labels['kurdlove.c02.product-api'], runId);
      if (state.State.Running) run(['docker', 'stop', '--time', '3', container]); run(['docker', 'rm', container]);
    }
  }
  const files = [__filename, 'scripts/admin-language-workflow-fixture.cjs', 'apps/web/app/admin/languageAdminClient.ts',
    'supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
    ...['apiServer.ts', 'apiTransport.ts', 'apiAccess.ts', 'apiAccess.sql', 'apiCommit.ts', 'apiCommit.sql',
      'apiPreparation.ts', 'producer.ts', 'service.ts', 'storage.sql', 'auth.ts', 'gateway.ts'].map(name => DIR + name)];
  const report = { schemaVersion: 1, taskId: 'C02', startedAt, completedAt: new Date().toISOString(),
    status: failure ? 'ACTUAL_POSTGREST_NOT_ACCEPTED' : 'ACTUAL_POSTGREST_ISOLATED_CHECKS_PASS', failure, checks, metadata,
    isolation, observations, images: { postgres: POSTGRES, postgrest: REST },
    sourceBindings: files.map(file => ({ path: path.relative(ROOT, path.resolve(ROOT, file)).replaceAll('\\', '/'), sha256: sha(fs.readFileSync(file)) })),
    containersRemoved: true, ephemeralKeysCleared: true, actualProductCodeUsed: true, actualPostgrestUsed: true,
    separateDatabaseConnections: true, sourceData: 'Current 4478-entry runtime catalogue; synthetic draft/review translations only',
    authEndpointSynthetic: true, httpsNetworkNotTested: true, stagingChanged: false, productionChanged: false,
    realAccountCreated: false, realCredentialsUsed: false, humanReviewAccepted: false, excelRoundtripAccepted: false,
    keyLifecycleAccepted: false, deploymentReadinessAccepted: false, mobileLanguageRetrievalAccepted: false, milestoneAchieved: false };
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, checks: checks.length, failure, evidence: path.relative(ROOT, output) }));
  if (failure) process.exitCode = 1;
}
main().catch(error => { console.error(JSON.stringify({ status: 'NOT_ACCEPTED', message: error.message })); process.exitCode = 1; });
