const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT_ROOT = path.join(ROOT, 'tmp/c02-language-delivery');
const BASELINE = 'supabase/migrations/202610050001_c02_language_drafts_disabled.sql';
const INSTALLED_GUARD = 'supabase/candidates/admin-password-auth/migration.sql';
const INSTALLED_GUARD_VERSION = '202610050002';
const INSTALLED_GUARD_SHA256 = '1c11f0bce42a7acc649d274898bc2e22db570710bc713e2994145867406ff5e5';
const DRAFT = 'supabase/candidates/c02-language-drafts/';
const RELEASE = 'supabase/candidates/c02-language-release/';
const ADMIN = 'apps/web/app/admin/';
const TARGET = 'jajzwkfwuoxkvisvznet';
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const describe = (file, bytes) => ({ file, bytes: bytes.length, sha256: hash(bytes) });
const bytes = file => fs.readFileSync(path.join(ROOT, file));
const quote = value => "'" + value.replaceAll("'", "''") + "'";
const UPDATED_FUNCTIONS = ['language_private.parameters', 'public.admin_language_draft_command', 'public.admin_language_draft_read'];

// PG18 adds ordinary NOT NULL constraints to pg_constraint. Their column flag is
// already captured; keep exceptional constraints instead of hiding weakened rules.
const FOOTPRINT_SQL = `select jsonb_build_object(
 'schema', (select jsonb_build_object('owner',pg_get_userbyid(nspowner),'acl',nspacl::text)
   from pg_namespace where nspname='language_private'),
 'functions', (select jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname,
   'definition',replace(pg_get_functiondef(p.oid),E'\\r',''),'owner',pg_get_userbyid(p.proowner),
   'acl',p.proacl::text) order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid))
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='language_private'
   or (n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read'))),
 'relations', (select jsonb_agg(jsonb_build_object('name',c.relname,'kind',c.relkind,
   'owner',pg_get_userbyid(c.relowner),'acl',c.relacl::text,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
   'persistence',c.relpersistence,'options',c.reloptions,
   'columns',(select jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
     'notNull',a.attnotnull,'dropped',a.attisdropped,'identity',a.attidentity,'generated',a.attgenerated,
     'acl',a.attacl::text,'default',pg_get_expr(d.adbin,d.adrelid)) order by a.attnum)
     from pg_attribute a left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
     where a.attrelid=c.oid and a.attnum>0),
   'constraints',(select jsonb_agg(jsonb_build_object('name',x.conname,'definition',pg_get_constraintdef(x.oid),
     'validated',x.convalidated,'enforced',coalesce((to_jsonb(x)->>'conenforced')::boolean,true)) order by x.conname)
     from pg_constraint x where x.conrelid=c.oid and not (
       x.contype='n' and x.convalidated and coalesce((to_jsonb(x)->>'conenforced')::boolean,true)
       and x.conislocal and x.coninhcount=0 and not x.connoinherit and x.conparentid=0
       and not x.condeferrable and not x.condeferred and cardinality(x.conkey)=1
       and exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attnum=x.conkey[1] and a.attnotnull and not a.attisdropped))),
   'index',case when c.relkind='i' then pg_get_indexdef(c.oid) else null end,
   'triggers',(select jsonb_agg(jsonb_build_object('name',t.tgname,'enabled',t.tgenabled,
     'definition',pg_get_triggerdef(t.oid)) order by t.tgname) from pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal),
   'policies',(select count(*) from pg_policy p where p.polrelid=c.oid)) order by c.relname)
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='language_private')
) as value`;

const FIXTURE_SQL = `create role anon; create role authenticated; create role service_role; create schema auth;
 create function auth.jwt() returns jsonb language sql stable as $$
   select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
 create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
 create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
 create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
   action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());`;

async function isolatedDatabase(baseline = false, installedGuard = false) {
  assert.ok(!installedGuard || baseline, 'Installed guard requires the original migration');
  const db = new PGlite();
  try {
    await db.exec('set search_path=pg_catalog,public');
    await db.exec(FIXTURE_SQL);
    if (baseline) {
      await db.query("select set_config('kurdlove.c02.target_ref',$1,false)", [TARGET]);
      await db.exec(bytes(BASELINE).toString('utf8'));
      if (installedGuard) {
        assert.equal(hash(bytes(INSTALLED_GUARD)), INSTALLED_GUARD_SHA256, 'Approved installed guard source changed');
        await db.exec(bytes(INSTALLED_GUARD).toString('utf8'));
      }
    } else {
      for (const file of ['schema.sql', 'read.sql']) await db.exec(bytes(DRAFT + file).toString('utf8'));
    }
    return db;
  } catch (error) { await db.close(); throw error; }
}
const footprint = async db => (await db.query(FOOTPRINT_SQL)).rows[0].value;

function transactionBody(source) {
  const normalized = source.replaceAll('\r\n', '\n');
  const body = normalized.match(/^--[^\n]*\nbegin;\n([\s\S]*)\ncommit;\s*$/);
  assert.ok(body, 'Expected the existing storage candidate transaction wrapper');
  assert.doesNotMatch(body[1], /\b(?:commit|rollback|start\s+transaction|prepare\s+transaction)\b/i);
  return body[1];
}

async function upgradeBody() {
  const old = await isolatedDatabase(true, true);
  let current;
  try {
    current = await isolatedDatabase();
    const before = await footprint(old), after = await footprint(current);
    const changed = after.functions.filter(row => before.functions.find(previous => previous.name === row.name)?.definition !== row.definition);
    assert.deepEqual(changed.map(row => row.name).sort(), [...UPDATED_FUNCTIONS].sort(),
      'A changed SQL dependency must be reviewed explicitly');
    for (const name of UPDATED_FUNCTIONS) assert.equal(after.functions.filter(row => row.name === name).length, 1);
    const definitions = UPDATED_FUNCTIONS.map(name => after.functions.find(row => row.name === name).definition + ';').join('\n');
    assert.doesNotMatch(definitions, /create or replace function language_private\.require_admin/i);
    const storage = ['storage.sql', 'deliveryStorage.sql'].map(file => transactionBody(bytes(RELEASE + file).toString('utf8'))).join('\n');
    const body = `-- Inactive C02 upgrade body. Requires a separately approved, explicit staging transaction.
do $$ begin
 if current_database()<>'postgres' or current_user<>'postgres' or current_setting('transaction_read_only')<>'off'
   or current_setting('kurdlove.c02.target_ref',true) is distinct from '${TARGET}' then
   raise exception 'C02_APPROVED_STAGING_TRANSACTION_REQUIRED'; end if;
 if to_regnamespace('language_private') is null then raise exception 'C02_BASELINE_REQUIRED'; end if;
 if to_regnamespace('language_release_private') is not null or exists(select 1 from pg_roles where rolname='language_release_executor') then
   raise exception 'C02_DELIVERY_ALREADY_PRESENT'; end if;
end $$;
set local search_path=pg_catalog,public;
set local lock_timeout='3s';
set local statement_timeout='12s';
lock table language_private.catalog_versions,language_private.registry,language_private.drafts,
 language_private.revisions,language_private.receipts,language_private.create_intents in access exclusive mode;
do $$ declare actual jsonb; begin
 select value into actual from (${FOOTPRINT_SQL}) state;
 if actual is distinct from ${quote(JSON.stringify(before))}::jsonb then raise exception 'C02_BASELINE_DRIFT'; end if;
 if exists(select 1 from language_private.registry where draft_enabled) then raise exception 'C02_DRAFTS_MUST_BE_DISABLED'; end if;
 if exists(select 1 from language_private.revisions where state='approved') then raise exception 'C02_LEGACY_APPROVAL_REQUIRES_REVIEW'; end if;
end $$;
${storage}
${definitions}
-- CREATE OR REPLACE retains existing ownership and grants. No client grant or MFA change is included.
do $$ begin
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')
   and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute')
     or has_function_privilege('service_role',p.oid,'execute'))) then raise exception 'C02_RPC_MUST_REMAIN_DISABLED'; end if;
 if exists(select 1 from language_release_private.scopes) then raise exception 'C02_RELEASE_MUST_REMAIN_DISABLED'; end if;
 if exists (
   select 1 from (
     select a.grantee from pg_class c join pg_namespace n on n.oid=c.relnamespace,
       lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
       where n.nspname='language_release_private' and c.relkind='r'
     union all select a.grantee from pg_proc p join pg_namespace n on n.oid=p.pronamespace,
       lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where n.nspname='language_release_private'
     union all select a.grantee from pg_namespace n,
       lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='language_release_private'
   ) grants where grantee not in (select oid from pg_roles where rolname in ('postgres','language_release_executor'))
 ) then raise exception 'C02_UNEXPECTED_RELEASE_GRANT'; end if;
end $$;
`;
    return { body, baseline: before, updatedFunctions: UPDATED_FUNCTIONS };
  } finally { await old.close(); if (current) await current.close(); }
}

function sourceClosure(roots) {
  const files = new Map(), externals = new Set(), queue = [...roots];
  const addReference = (parent, reference) => {
    if (!reference.startsWith('.')) { externals.add(reference); return; }
    const base = path.resolve(ROOT, path.dirname(parent), reference);
    const resolved = ['', '.ts', '.tsx', '.json', '/index.ts', '/index.tsx'].map(suffix => base + suffix)
      .find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile());
    assert.ok(resolved && resolved.startsWith(ROOT + path.sep), `Missing local package dependency in ${parent}`);
    queue.push(path.relative(ROOT, resolved).replaceAll('\\', '/'));
  };
  while (queue.length) {
    const file = queue.shift(); if (files.has(file)) continue;
    assert.ok(!path.isAbsolute(file) && !file.split('/').includes('..') && !/(^|\/)\.env(?:\.|$)/.test(file));
    const absolute = path.join(ROOT, file);
    assert.equal(fs.realpathSync(absolute).toLowerCase(), absolute.toLowerCase(), 'Linked package sources are forbidden');
    const content = bytes(file); files.set(file, content);
    if (!/\.tsx?$/.test(file)) continue;
    const ast = ts.createSourceFile(file, content.toString('utf8'), ts.ScriptTarget.Latest, true);
    const visit = node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        addReference(file, node.moduleSpecifier.text);
      } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
        assert.ok(node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0]), 'Dynamic package dependency is not identified');
        addReference(file, node.arguments[0].text);
      } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL' &&
        node.arguments?.length === 2 && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text.startsWith('.')) {
        addReference(file, node.arguments[0].text);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  return { files, externals: [...externals].sort() };
}

async function buildBundle() {
  assert.match(bytes(ADMIN + 'languageAdminDeployment.ts').toString('utf8'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT[^=]*= null;/);
  const appPin = 'rork-2026-main/expo/lib/i18n/languagePackRelease.ts';
  assert.match(bytes(appPin).toString('utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null;/);
  const bundle = sourceClosure([RELEASE + 'runtimeEntry.ts', RELEASE + 'edge.ts', RELEASE + 'publicProxy.ts', RELEASE + 'server.ts', RELEASE + 'deliveryServer.ts', ADMIN + 'LanguageCenter.tsx',
    DRAFT + 'writeIndex.ts', DRAFT + 'readIndex.ts', appPin, 'rork-2026-main/expo/lib/i18n/appLanguagePacks.ts',
    'packages/shared/src/profileChoiceReview.ts', 'packages/shared/src/appContentReview.ts',
    'packages/shared/src/databaseTextDraft.ts', DRAFT + 'sourceCatalog.ts',
    ADMIN + 'databaseTextSavedDraft.ts',
    'rork-2026-main/expo/lib/api/content.ts', 'rork-2026-main/expo/lib/api/queryKeys.ts', 'rork-2026-main/expo/app/settings-detail.tsx',
    ADMIN + 'profileChoiceWorkbook.worker.ts', ADMIN + 'appContentWorkbook.worker.ts']);
  for (const file of [BASELINE, INSTALLED_GUARD, DRAFT + 'schema.sql', DRAFT + 'read.sql', DRAFT + 'deno.json', DRAFT + 'deno.lock',
    RELEASE + 'storage.sql', RELEASE + 'deliveryStorage.sql', RELEASE + 'connections-disabled.sql', RELEASE + 'deno.lock',
    'package.json', 'pnpm-lock.yaml', 'apps/web/package.json', 'apps/web/tsconfig.json',
    'scripts/admin-language-delivery-bundle.cjs', 'scripts/admin-language-runtime-package.cjs', 'scripts/admin-language-edge-package.cjs']) bundle.files.set(file, bytes(file));
  const sources = [...bundle.files].map(([file, content]) => describe(file, content)).sort((a,b) => a.file.localeCompare(b.file, 'en'));
  const upgrade = await upgradeBody();
  for (const source of sources) assert.deepEqual(describe(source.file, bytes(source.file)), source, 'Source changed during preparation');
  // Baseline and full-schema sources are reference-only, never migration/deploy entrypoints.
  const files = new Map([...bundle.files].map(([file, content]) => ['sources/' + file, content]));
  files.set('database/upgrade-disabled.body.sql', Buffer.from(upgrade.body));
  files.set('database/baseline-footprint.json', Buffer.from(JSON.stringify(upgrade.baseline, null, 2) + '\n'));
  const artifacts = [...files].map(([file, content]) => describe(file, content)).sort((a,b) => a.file.localeCompare(b.file, 'en'));
  const manifest = {
    format: 'kurdlove.c02-language-delivery.v1', task: 'C02', mode: 'offline source and additive-upgrade candidate',
    targetRef: TARGET, sources, sourceSha256: hash(JSON.stringify(sources)), artifacts, artifactsSha256: hash(JSON.stringify(artifacts)),
    externalImports: bundle.externals,
    identityLimit: 'Checksums identify this candidate; they are not an owner approval or a digital signature.',
    approval: { installation: false, deployment: false, activation: false, realLogin: false, securityGateChange: false },
    defaults: { adminConnection: null, appRelease: null, rpcClientExecution: false, seededCatalogs: 0, seededReleaseScopes: 0 },
    upgrade: { installedBaseline: BASELINE,
      installedGuard: { version: INSTALLED_GUARD_VERSION, source: INSTALLED_GUARD, sha256: INSTALLED_GUARD_SHA256 },
      updatedFunctions: upgrade.updatedFunctions,
      preserved: ['exact already-approved password-only language_private.require_admin definition', 'existing function owners and client-role ACLs', 'drafts and immutable history', 'existing administrator and provider MFA'],
      internalGrants: 'Within the existing language_private schema, the new NOLOGIN executor gets schema usage and EXECUTE on require_admin and digest only; no login or role membership is provisioned. Existing public RPC grants stay unchanged.',
      atomic: 'One explicit transaction by a separately approved executor: verified staging identity, target marker, this body, independent acceptance and ledger receipt, then COMMIT.',
      failClosed: ['schema/source/ACL drift', 'already installed release schema or executor role', 'enabled draft registry', 'legacy approvals without retained proof'],
      retry: 'Never blindly retry an uncertain COMMIT. Independently reconcile exact definitions, package identity and preserved rows first.',
      prerequisite: 'Fresh hosted dependency/default-grant/event-trigger preflight and separate PostgreSQL-session acceptance remain required. The target marker is not identity proof.',
      noReplay: 'Do not rerun the original migration or redeploy the two installed Edge endpoints as part of this package.',
    },
    runtime: { server: RELEASE + 'runtimeEntry.ts', admin: ADMIN + 'languageAdminDeployment.ts',
      hosting: 'Explicit-config loopback runtime and inactive Supabase Edge/public-only Cloudflare adapter included; no running hosted listener, environment secrets, database login, grant or public artifact host is provisioned.',
      isolation: 'Dedicated verified-TLS principals are checked before enabled startup. Separate candidate role SQL creates NOLOGIN/no-password roles only and is never installed automatically. Hosted principal acceptance is still required.',
      security: 'Requires the exact separately approved and already-installed 202610050002 password-only language guard. This package never applies, removes or weakens an authentication guard.',
      app: 'Local delivery/authority candidate is included. Hosted authority, CDN no-store enforcement and physical lifecycle acceptance remain open. No offline immediate-revocation promise.',
    },
  };
  return { files, manifest };
}

function bundleOutput(argv) {
  const out = outputPath(argv);
  assert.ok(out.startsWith(OUTPUT_ROOT + path.sep), 'Output must stay in the dedicated inactive delivery directory');
  return out;
}
function verifyFiles(files, manifest) {
  assert.equal(manifest.format, 'kurdlove.c02-language-delivery.v1');
  assert.equal(manifest.task, 'C02'); assert.equal(manifest.targetRef, TARGET);
  assert.equal(hash(JSON.stringify(manifest.artifacts)), manifest.artifactsSha256);
  assert.equal(hash(JSON.stringify(manifest.sources)), manifest.sourceSha256);
  assert.equal(files.size, manifest.artifacts.length);
  const seen = new Set();
  for (const row of manifest.artifacts) {
    assert.ok(!seen.has(row.file) && !path.isAbsolute(row.file) && !row.file.split(/[\\/]/).includes('..'));
    seen.add(row.file); assert.deepEqual(describe(row.file, files.get(row.file)), row);
  }
  for (const row of manifest.sources) assert.deepEqual(describe(row.file, files.get('sources/' + row.file)), row);
  assert.deepEqual(manifest.approval, { installation: false, deployment: false, activation: false, realLogin: false, securityGateChange: false });
  assert.deepEqual(manifest.defaults, { adminConnection: null, appRelease: null, rpcClientExecution: false, seededCatalogs: 0, seededReleaseScopes: 0 });
  assert.deepEqual(manifest.upgrade.updatedFunctions, UPDATED_FUNCTIONS);
  assert.equal(manifest.upgrade.installedBaseline, BASELINE);
  assert.deepEqual(manifest.upgrade.installedGuard, { version: INSTALLED_GUARD_VERSION, source: INSTALLED_GUARD, sha256: INSTALLED_GUARD_SHA256 });
  assert.equal(hash(files.get('sources/' + INSTALLED_GUARD)), INSTALLED_GUARD_SHA256);
}
async function writeBundle(argv) {
  const out = bundleOutput(argv), bundle = await buildBundle();
  verifyFiles(bundle.files, bundle.manifest); bundleOutput(argv);
  for (const source of bundle.manifest.sources) assert.deepEqual(describe(source.file, bytes(source.file)), source, 'Source changed before writing');
  fs.mkdirSync(path.dirname(out), { recursive: true }); fs.mkdirSync(out);
  for (const [file, content] of bundle.files) {
    const target = path.join(out, file); fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { flag: 'wx' });
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(bundle.manifest, null, 2) + '\n', { flag: 'wx' });
  const readback = new Map([...bundle.files.keys()].map(file => [file, fs.readFileSync(path.join(out, file))]));
  verifyFiles(readback, JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8')));
  return { out, manifest: bundle.manifest };
}
module.exports = { ROOT, BASELINE, INSTALLED_GUARD, INSTALLED_GUARD_VERSION, INSTALLED_GUARD_SHA256, TARGET, UPDATED_FUNCTIONS, FOOTPRINT_SQL, FIXTURE_SQL, isolatedDatabase, footprint, upgradeBody,
  sourceClosure, buildBundle, bundleOutput, verifyFiles, writeBundle, hash };
if (require.main === module) writeBundle(process.argv.slice(2)).then(result => console.log(JSON.stringify({ ok: true,
  mode: result.manifest.mode, artifacts: result.manifest.artifacts.length, sourceSha256: result.manifest.sourceSha256,
  manifestSha256: hash(JSON.stringify(result.manifest, null, 2) + '\n'),
  out: path.relative(ROOT, result.out) }))).catch(() => { console.error('Inactive C02 package preparation failed; no live action was attempted.'); process.exitCode = 1; });
