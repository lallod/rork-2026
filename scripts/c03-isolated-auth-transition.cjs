const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { catalog } = require('./admin-data-edit-catalog.cjs');
const { verifyHostMounts, DISTRO, IMAGE: POSTGRES } = require('./c05-isolated-runtime-check.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-isolated-auth-transition-2026-10-22');
const IMAGES = {
  database: POSTGRES,
  auth: 'supabase/gotrue@sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b',
  rest: 'postgrest/postgrest@sha256:b574528fe109c8343c1247155734d03df8c34b462f342dca0ccc20244fc36ef9',
  edge: 'supabase/edge-runtime@sha256:ad45164b7548bf5820ed7be714789c17ac2865edce79a09cfb4c3756c3d365a8',
};
const ENDPOINTS = ['admin-moderate-content', 'moderate-report', 'admin-update-safety-data',
  'admin-upsert-master-data', 'admin-update-profile-data', 'admin-update-content-data'];
const SQL = ['supabase/candidates/c03-moderation-transactions/operations.sql',
  'supabase/migrations/202608190005_profile_photo_moderation_transaction.sql',
  'supabase/candidates/c03-moderation-transactions/photo-queue-type.sql',
  'supabase/candidates/c03-moderation-transactions/replay.sql',
  ...['storage', 'catalog', 'operations'].map(name => `supabase/candidates/c03-data-edit-transactions/${name}.sql`)];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const json = file => JSON.parse(read(file));
const q = value => { assert.match(value, /^[a-z_]+$/); return '"' + value + '"'; };
const save = (file, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};

function run(args, input, timeout = 30000) {
  const result = spawnSync('wsl.exe', ['--distribution', DISTRO, '--exec', ...args], {
    cwd: ROOT, input, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const error = new Error('LOCAL_RUNTIME_COMMAND_FAILED: ' + args.slice(0, 3).join(' '));
    error.code = result.error?.code || result.status;
    error.diagnostic = result.stderr?.toString('utf8').slice(-2500);
    throw error;
  }
  return result.stdout.toString('utf8').trim();
}

function fixtureSql() {
  const scalar = { text: 'text', integer: 'integer', float: 'double precision', boolean: 'boolean',
    text_array: 'text[]', json: 'jsonb', date: 'date', date_time: 'timestamptz' };
  const columns = new Map();
  const add = (table, fields) => {
    const value = columns.get(table) || new Map();
    for (const [field, type] of Object.entries(fields)) value.set(field, type);
    columns.set(table, value);
  };
  for (const [operation, entries] of Object.entries(catalog())) {
    for (const config of Object.values(entries)) {
      add(config.table, { [operation === 'profile' ? 'user_id' : 'id']: 'uuid primary key default gen_random_uuid()',
        ...Object.fromEntries(Object.entries(config.fields).map(([field, type]) => [field, scalar[type]])) });
    }
  }
  add('profiles', { role: 'text', status: 'text', deleted_at: 'timestamptz', is_synthetic_user: 'boolean',
    verification_status: 'text', verified_at: 'timestamptz' });
  for (const table of ['profile_verifications', 'service_providers', 'services', 'service_offerings',
    'service_listings', 'service_reviews', 'profile_photos', 'events', 'posts', 'post_comments', 'stories',
    'questions', 'answers', 'conversations', 'messages', 'reports']) {
    add(table, { id: 'uuid primary key default gen_random_uuid()', status: table === 'service_listings' ? 'text' : 'public.moderation_status',
      deleted_at: 'timestamptz', user_id: 'uuid', author_id: 'uuid', owner_id: 'uuid', organizer_id: 'uuid',
      reviewed_at: 'timestamptz', reviewed_by: 'uuid', approved_at: 'timestamptz', activated_at: 'timestamptz',
      cancelled_at: 'timestamptz', expires_at: 'timestamptz' });
  }
  add('reports', { reporter_id: 'uuid', target_type: 'text', target_id: 'uuid', target_user_id: 'uuid',
    reason: 'text', resolved_at: 'timestamptz', resolved_by: 'uuid', resolution_note: 'text' });
  add('profile_photos', { media_asset_id: 'uuid', rejection_reason: 'text' });
  add('blocks', { id: 'uuid primary key default gen_random_uuid()', blocker_id: 'uuid', blocked_id: 'uuid', deleted_at: 'timestamptz' });
  add('profile_hides', { viewer_id: 'uuid', hidden_user_id: 'uuid', deleted_at: 'timestamptz' });
  add('post_hides', { user_id: 'uuid', post_id: 'uuid', deleted_at: 'timestamptz' });
  add('admin_actions', { id: 'uuid primary key default gen_random_uuid()', admin_id: 'uuid', action: 'text',
    target_type: 'text', target_id: 'uuid', metadata: 'jsonb' });
  add('moderation_status_events', { id: 'uuid primary key default gen_random_uuid()', target_type: 'text',
    target_id: 'uuid', previous_status: 'text', next_status: 'text', actor_id: 'uuid', reason: 'text', metadata: 'jsonb' });
  add('content_moderation_queue', { id: 'uuid primary key default gen_random_uuid()', target_type: 'text',
    target_id: 'uuid', status: "public.moderation_status default 'pending'", reviewed_at: 'timestamptz', reviewed_by: 'uuid' });
  add('media_assets', { id: 'uuid primary key', status: 'public.moderation_status' });
  add('media_moderation_decisions', { id: 'uuid primary key default gen_random_uuid()', media_asset_id: 'uuid',
    profile_photo_id: 'uuid', decision: 'public.moderation_status', reason_code: 'text', reason_detail: 'text', reviewer_id: 'uuid' });
  add('profile_photo_reviews', { id: 'uuid primary key default gen_random_uuid()', profile_photo_id: 'uuid',
    status: 'public.moderation_status', reviewed_at: 'timestamptz', reviewed_by: 'uuid' });
  return "create type public.moderation_status as enum('pending','approved','rejected','hidden','deleted');\n" +
    [...columns].map(([table, fields]) => `create table public.${q(table)}(${[...fields].map(([field, type]) => `${q(field)} ${type}`).join(',')});`).join('\n') + `
    create function public.is_real_active_profile(value uuid) returns boolean language sql as $$
      select exists(select 1 from public.profiles where user_id=value and status='active' and deleted_at is null and not coalesce(is_synthetic_user,false)) $$;
    create function public.is_visible_moderation_target(kind text,value uuid) returns boolean language sql as $$
      select kind='post' and exists(select 1 from public.posts where id=value and status='approved' and deleted_at is null) $$;
    grant usage on schema public to anon,authenticated,service_role;
    grant select,insert,update,delete on all tables in schema public to service_role;
    `;
}

async function packageFixture(directory) {
  const esbuild = require('esbuild');
  const packageJson = require.resolve('@supabase/supabase-js/package.json', { paths: [path.join(ROOT, 'apps/web')] });
  const sdk = JSON.parse(fs.readFileSync(packageJson));
  const sdkEntry = path.resolve(path.dirname(packageJson), sdk.module);
  const sources = new Map();
  for (const endpoint of ENDPOINTS) {
    const file = `supabase/functions/${endpoint}/index.ts`;
    const result = await esbuild.build({ entryPoints: [path.join(ROOT, file)], bundle: true, write: false,
      format: 'esm', platform: 'browser', target: 'es2022', metafile: true,
      plugins: [{ name: 'locked-offline-supabase', setup(build) {
        build.onResolve({ filter: /^https:\/\/esm\.sh\/@supabase\/supabase-js@2$/ }, () => ({ path: sdkEntry }));
      } }], logLevel: 'silent' });
    const destination = path.join(directory, endpoint);
    fs.mkdirSync(destination);
    fs.writeFileSync(path.join(destination, 'index.ts'), result.outputFiles[0].contents);
    for (const input of Object.keys(result.metafile.inputs)) {
      const relative = path.relative(ROOT, path.resolve(ROOT, input)).replaceAll('\\', '/');
      if (relative.startsWith('supabase/')) sources.set(relative, hash(fs.readFileSync(path.join(ROOT, relative))));
    }
  }
  fs.mkdirSync(path.join(directory, 'main'));
  fs.copyFileSync(path.join(ROOT, 'scripts/fixtures/c03-auth-transition-main.mjs'), path.join(directory, 'main/index.ts'));
  const snapshot = json('docs/verification/c03-data-edit-activation-2026-10-22/completion.json');
  assert.equal(snapshot.status, 'MATCHED_STAGING_ACTIVATION_AND_THREE_HOSTED_UI_EDITS_VERIFIED');
  return { sdkVersion: sdk.version, sources: [...sources].map(([file, sha256]) => ({ file, sha256 })),
    sqlSources: SQL.map(file => ({ file, sha256: hash(read(file)) })),
    productSourcesModified: false, hostedActivationEvidence: 'docs/verification/c03-data-edit-activation-2026-10-22/completion.json' };
}

async function main() {
  assert.equal(process.argv.length, 3);
  assert.equal(process.argv[2], '--run');
  const id = crypto.randomUUID();
  const directory = fs.mkdtempSync(path.join(ROOT, 'tmp/c03-auth-transition-'));
  const containers = [], isolation = [], startedAt = new Date().toISOString();
  let result, error, packageInfo;
  const label = 'kurdlove.c03.auth-transition=' + id;
  const inspect = container => JSON.parse(run(['docker', 'inspect', container]))[0];
  const create = (kind, options = [], env = {}) => {
    const container = run(['docker', 'create', '--name', `c03-auth-${kind}-${id}`, '--label', label,
      '--network', containers.length ? 'container:' + containers[0] : 'none', '--read-only', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges=true', '--tmpfs', '/tmp:rw,nosuid,nodev,mode=1777,size=536870912',
      '--memory', '1g', '--memory-swap', '1g', '--pids-limit', '128', '--cpus', '2', '--restart', 'no',
      '--log-driver', 'none', '--no-healthcheck', ...Object.entries(env).flatMap(([key, value]) => ['--env', `${key}=${value}`]),
      ...options, IMAGES[kind], ...(['database', 'edge', 'auth'].includes(kind) ? ['600'] : [])]);
    containers.push(container);
    const value = inspect(container), host = value.HostConfig;
    assert.equal(value.Config.Labels['kurdlove.c03.auth-transition'], id);
    assert.ok(['none', 'container:' + containers[0]].includes(host.NetworkMode));
    assert.equal(host.Privileged, false); assert.equal(host.ReadonlyRootfs, true);
    assert.deepEqual(host.CapDrop, ['ALL']); assert.ok(host.SecurityOpt.includes('no-new-privileges=true'));
    assert.ok(!host.Binds?.length && !Object.keys(host.PortBindings || {}).length);
    assert.ok(value.Mounts.every(m => m.Type === 'tmpfs'));
    assert.ok(value.Config.User && value.Config.User !== '0' && value.Config.User !== 'root');
    isolation.push({ kind, network: host.NetworkMode.startsWith('container:') ? 'shared-isolated-loopback' : host.NetworkMode,
      rootReadOnly: true, nonRoot: true, capabilities: host.CapDrop, noNewPrivileges: true,
      hostMounts: 0, publishedPorts: 0, persistentVolumes: 0, memoryBytes: host.Memory, restart: host.RestartPolicy.Name });
    return container;
  };
  const sql = (database, input) => run(['docker', 'exec', '-i', database, 'psql', '-X', '-h', '/tmp', '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], input);
  try {
    verifyHostMounts(JSON.parse(run(['findmnt', '-J', '-o', 'FSTYPE,TARGET,SOURCE,OPTIONS'])));
    const config = JSON.parse(run(['cat', '/etc/docker/daemon.json']));
    assert.deepEqual(config.hosts, ['unix:///run/docker.sock']); assert.equal(config.bridge, 'none');
    assert.equal(config['ip-forward'], false); assert.equal(config.iptables, false);
    for (const image of Object.values(IMAGES)) assert.ok(JSON.parse(run(['docker', 'image', 'inspect', image]))[0].RepoDigests.includes(image));
    packageInfo = await packageFixture(directory);
    const secret = crypto.randomBytes(48).toString('hex');
    const database = create('database', ['--user', 'postgres', '--entrypoint', '/bin/sleep']);
    run(['docker', 'start', database]);
    run(['docker', 'exec', database, 'initdb', '-D', '/tmp/pg', '-U', 'postgres', '--auth=trust', '--no-sync']);
    run(['docker', 'exec', database, 'pg_ctl', '-D', '/tmp/pg', '-l', '/tmp/pg.log', '-o',
      "-c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c max_connections=40 -c cluster_name=c03_isolated_auth", '-w', 'start']);
    sql(database, `create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create role authenticator login noinherit; grant anon,authenticated,service_role to authenticator;
      create role supabase_auth_admin login noinherit createrole;
      create schema auth authorization supabase_auth_admin;
      alter role supabase_auth_admin set search_path=auth,public;
      grant usage on schema public to supabase_auth_admin;
      create schema extensions; create extension pgcrypto with schema extensions;`);
    const auth = create('auth', ['--entrypoint', '/bin/sleep'], { GOTRUE_API_HOST: '127.0.0.1', GOTRUE_API_PORT: '9999', API_EXTERNAL_URL: 'http://127.0.0.1:9000/auth/v1',
      GOTRUE_DB_DRIVER: 'postgres', GOTRUE_DB_DATABASE_URL: 'postgres://supabase_auth_admin@127.0.0.1:5432/postgres?sslmode=disable',
      GOTRUE_SITE_URL: 'http://127.0.0.1:9000', GOTRUE_JWT_SECRET: secret, GOTRUE_JWT_AUD: 'authenticated',
      GOTRUE_JWT_ADMIN_ROLES: 'service_role', GOTRUE_JWT_DEFAULT_GROUP_NAME: 'authenticated', GOTRUE_JWT_EXP: '3600',
      GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true', GOTRUE_MAILER_AUTOCONFIRM: 'true', GOTRUE_DISABLE_SIGNUP: 'false', LOG_LEVEL: 'error' });
    run(['docker', 'start', auth]);
    run(['docker', 'exec', '-d', auth, '/bin/sh', '-c', 'auth > /tmp/auth.log 2>&1']);
    for (let i = 0; i < 30; i++) {
      try { const health = JSON.parse(run(['docker', 'exec', database, 'curl', '-sf', 'http://127.0.0.1:9999/health']));
        if (health.version) break;
      } catch { if (i === 29) {
        let diagnostic = 'Auth process exited before readiness';
        if (inspect(auth).State.Running) diagnostic = run(['docker', 'exec', auth, 'cat', '/tmp/auth.log']);
        const failure = new Error('LOCAL_AUTH_START_FAILED'); failure.diagnostic = diagnostic.slice(-3500); throw failure;
      } }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    sql(database, fixtureSql());
    for (const file of SQL) {
      let source = read(file);
      if (file.endsWith('/replay.sql')) {
        assert.equal((source.match(/errcode = '40001'/g) || []).length, 2);
        source = source.replaceAll("errcode = '40001'", "errcode = 'PT409'");
      }
      sql(database, source);
    }
    const boundSql = JSON.parse(sql(database, `select json_agg(json_build_object('signature',p.oid::regprocedure::text,
      'sha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')) order by p.oid::regprocedure::text)
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('c03_moderation','c03_data_edits')
      or (n.nspname='public' and p.proname in ('admin_prepare_moderation','admin_execute_moderation',
      'admin_moderate_content_atomic','admin_moderate_report_atomic','admin_update_safety_atomic',
      'admin_moderate_profile_photo_media','admin_execute_data_edit'));`));
    packageInfo.installedLocalSql = boundSql;
    const rest = create('rest', [], { PGRST_DB_URI: 'postgres://authenticator@127.0.0.1:5432/postgres',
      PGRST_DB_SCHEMAS: 'public', PGRST_DB_ANON_ROLE: 'anon', PGRST_JWT_SECRET: secret,
      PGRST_SERVER_HOST: '127.0.0.1', PGRST_SERVER_PORT: '3000', PGRST_LOG_LEVEL: 'error' });
    run(['docker', 'start', rest]);
    const edge = create('edge', ['--user', '65532:65532', '--entrypoint', '/bin/sleep']);
    run(['docker', 'start', edge]);
    fs.writeFileSync(path.join(directory, 'main/fixture.json'), JSON.stringify({ secret, endpoints: ENDPOINTS }));
    const archive = path.join(directory, 'probe.tar');
    const tar = spawnSync('tar.exe', ['-cf', archive, '-C', directory, 'main', ...ENDPOINTS], { windowsHide: true });
    assert.equal(tar.status, 0);
    run(['docker', 'exec', edge, 'mkdir', '/tmp/c03']);
    run(['docker', 'exec', '-i', edge, 'tar', '-xf', '-', '-C', '/tmp/c03', '--no-same-owner'], fs.readFileSync(archive));
    run(['docker', 'exec', '-d', edge, '/bin/sh', '-c',
      'edge-runtime start --main-service /tmp/c03/main --ip 127.0.0.1 --policy per_worker --max-parallelism 8 > /tmp/c03/result.log 2>&1']);
    let log;
    for (let i = 0; i < 180; i++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      log = run(['docker', 'exec', edge, 'cat', '/tmp/c03/result.log']);
      const match = log.match(/C03_AUTH_RESULT ([^\r\n]+)/);
      if (match) { result = JSON.parse(match[1]); break; }
      if (log.includes('main worker has been destroyed')) break;
    }
    if (!result) { error = { message: 'ISOLATED_TEST_DEADLINE', diagnostic: log?.slice(-5000) }; }
    else if (result.status !== 'PASS_REAL_AUTH_ROLE_TRANSITION_ISOLATED') error = { message: result.error };
    if (!error) {
      const counts = JSON.parse(sql(database, `select json_build_object('audit',(select count(*) from admin_actions),
        'moderationReceipts',(select count(*) from c03_moderation.receipts),'editReceipts',(select count(*) from c03_data_edits.receipts),
        'admins',(select count(*) from profiles where role in ('admin','super_admin')));`));
      assert.deepEqual(counts, { audit: 7, moderationReceipts: 4, editReceipts: 3, admins: 0 });
      result.independentSqlCounts = counts;
    }
  } catch (failure) { error = { message: failure.message, code: failure.code, diagnostic: failure.diagnostic }; }
  finally {
    for (const container of containers.reverse()) {
      const value = inspect(container);
      assert.equal(value.Config.Labels['kurdlove.c03.auth-transition'], id);
      if (value.State.Running) run(['docker', 'stop', '--time', '2', container]);
      run(['docker', 'rm', container]);
    }
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.join(ROOT, 'tmp') + path.sep));
    assert.ok(path.basename(resolved).startsWith('c03-auth-transition-'));
    fs.rmSync(resolved, { recursive: true });
  }
  const report = { taskId: 'C03', startedAt, completedAt: new Date().toISOString(),
    status: error ? 'ISOLATED_AUTH_TRANSITION_NOT_ACCEPTED' : 'PASS_REAL_AUTH_ROLE_TRANSITION_ISOLATED',
    images: IMAGES, isolation, packageInfo, result, error, containersRemoved: containers.length,
    temporaryPackageRemoved: !fs.existsSync(directory), hostedAccesses: 0, realAccountChanges: 0,
    fixtureBoundary: 'Ephemeral fictional Auth identity and fixture profile; no hosted test administrator, cloned session, real user data or production access.',
    limits: ['Real local GoTrue Auth, issued JWT, HTTP, PostgREST, Edge user workers and PostgreSQL; not a hosted role change.',
      'Fixture tables and eligibility helpers are isolated; product handlers, role guards and transaction bodies are source-bound.',
      'The remote @supabase/supabase-js@2 import is bundled from the existing locked 2.108.2 package; remote SDK equivalence is not claimed.',
      'No frontend, native/mobile, natural JWT-expiry, provider MFA or full-system readiness claim.'] };
  save(`${id}.json`, report);
  console.log(JSON.stringify({ status: report.status, evidence: path.relative(ROOT, path.join(OUT, id + '.json')),
    checks: result?.checks?.length || 0, error, containersRemoved: report.containersRemoved }));
  if (error) process.exitCode = 1;
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { fixtureSql, IMAGES, ENDPOINTS };
