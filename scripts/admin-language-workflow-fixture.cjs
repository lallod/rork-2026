const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const root = path.resolve(__dirname, '..'), loaded = new Map();
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function load(file) {
  file = path.resolve(root, file); if (!path.extname(file)) file += '.ts';
  assert.ok(file.startsWith(root + path.sep) && file.endsWith('.ts'));
  if (loaded.has(file)) return loaded.get(file);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name));
  }, module, module.exports);
  loaded.set(file, module.exports); return module.exports;
}
async function fixture(options = {}) {
  const db = options.db ?? new PGlite(), actor = id(1), token = 'isolated-fixture-not-a-real-token';
  const catalog = require('../apps/web/app/admin/language-catalog.generated.json');
  const mapping = require('../apps/web/app/admin/language-export.generated.json');
  const row = options.row ?? catalog.rows.find(row => !row.source.includes('{{') && row.source.length > 4);
  const build = { scope: 'a'.repeat(64), sourceHash: options.catalogHash ?? catalog.sourceHash, appVersion: '1.0.0', locale: 'ckb-IQ',
    direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fonts-test', publicOrigin: 'https://fixture.invalid', sources: [row.source] };
  const base = { locale: build.locale, catalogHash: build.sourceHash, mappingHash: options.mappingHash ?? mapping.sourceHash };
  const config = { build, base, writeUrl: 'https://fixture.invalid/draft', readUrl: 'https://fixture.invalid/read',
    releaseUrl: 'https://fixture.invalid/release', draftEnabled: true, releaseEnabled: true };
  const proposal = { locale: 'ckb', valid: true, changes: [{ sheet: 'Translations', row: 2, id: row.id,
    source: row.source, field: 'Translation', before: row.ckb || '', after: 'Isolated translation fixture', reviewOnly: false }],
    issues: [], issueCount: 0, fingerprint: 'd'.repeat(64) };
  const sql = async (text, values = []) => (await db.query(text, values)).rows;
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
    create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
      action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
    insert into public.profiles values('${actor}','super_admin','active',null,false);`);
  for (const file of ['supabase/candidates/c02-language-drafts/schema.sql', 'supabase/candidates/c02-language-drafts/read.sql',
    'supabase/candidates/c02-language-release/storage.sql']) await db.exec(fs.readFileSync(path.join(root, file), 'utf8'));
  await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
    [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify({ [row.id]: { source: row.source,
      translation: row.source, reviewReady: true, reviewOnly: false, reviewClass: 'auth' } })]);
  await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
  await sql('insert into language_release_private.scopes(scope,build,enabled) values($1,$2::jsonb,true)', [build.scope, JSON.stringify(build)]);
  await sql('insert into language_release_private.heads(scope,value) values($1,$2::jsonb)', [build.scope,
    JSON.stringify({ sequence: 0, release: { scope: build.scope, active: null, fallback: null } })]);
  const claims = { sub: actor, role: 'authenticated', aal: 'aal1' };
  const verified = { subject: actor, role: 'authenticated', aal: 'aal1', expiresAt: Date.now() / 1000 + 3600 };
  const pool = { acquire: async () => {
    await db.exec('set role language_release_executor');
    return { query: (text, values) => db.query(text, values), release: async discard => {
      if (discard) await db.exec('rollback'); await db.exec('reset role');
    } };
  } };
  const { createPostgresLanguageRepository } = load('supabase/candidates/c02-language-release/repository.ts');
  const { createLanguageReleaseCandidate } = load('supabase/candidates/c02-language-release/service.ts');
  const adapter = createPostgresLanguageRepository(build, { pool, authenticate: async () => verified, sha256: async bytes => sha(bytes) });
  const candidate = createLanguageReleaseCandidate(build, adapter.repository);
  const allowed = request => request.headers.get('Authorization') === `Bearer ${token}`;
  const rpc = name => async payload => {
    try {
      await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify(claims)]);
      await db.exec('set role authenticated');
      return { data: (await sql(`select public.${name}($1::jsonb) value`, [JSON.stringify(payload)]))[0].value, error: null };
    } catch (error) { return { data: null, error: { code: error.code, message: error.message } }; }
    finally { await db.exec('reset role'); }
  };
  const write = load('supabase/candidates/c02-language-drafts/gateway.ts').createLanguageDraftHandler({
    authorize: async request => allowed(request) ? { execute: rpc('admin_language_draft_command') } : { status: 401 } });
  const read = load('supabase/candidates/c02-language-drafts/readGateway.ts').createLanguageDraftReadHandler({
    authorize: async request => allowed(request) ? { execute: rpc('admin_language_draft_read') } : { status: 401 } });
  const release = load('supabase/candidates/c02-language-release/gateway.ts').createLanguageReleaseGateway(build,
    { enabled: true, adminOrigin: 'https://fixture.invalid', basePath: '/release' }, {
      verify: async request => { if (!allowed(request)) throw new Error('Fixture access denied'); return verified; },
      connect: () => ({ execute: candidate, retainEvidence: adapter.retainEvidence,
        readState: () => adapter.repository.transact(build.scope, async tx => { await tx.authorize(); return tx.readRelease(); }) }), sha256: async bytes => sha(bytes),
    });
  const requests = []; let queue = Promise.resolve();
  const dispatch = async (url, init) => {
    assert.equal(new URL(url).origin, 'https://fixture.invalid');
    const request = new Request(url, init); requests.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : null });
    const work = queue.then(() => new URL(url).pathname === '/draft' ? write(request) : new URL(url).pathname === '/read' ? read(request) : release(request));
    queue = work.catch(() => {}); return work;
  };
  const memory = new Map();
  const journal = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value), removeItem: key => memory.delete(key) };
  const create = (overrides = {}) => load('apps/web/app/admin/languageAdminClient.ts').createLanguageAdminClient(config,
    { session: async () => ({ actorId: actor, token }), journal, fetch: dispatch, ...overrides });
  return { config, proposal, actor, token, db, sql, dispatch, requests, memory, journal, create, close: () => db.close() };
}
module.exports = { fixture, load, sha, id };
