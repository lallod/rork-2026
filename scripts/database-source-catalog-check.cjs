const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const ts = require('typescript');
const { load, sha, id } = require('./admin-language-workflow-fixture.cjs');
const { isolatedDatabase, footprint } = require('./admin-language-delivery-bundle.cjs');
const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
const { outputPath } = require('./admin-language-draft-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const FILE = 'supabase/candidates/c02-language-drafts/sourceCatalog.ts';
const copy = value => JSON.parse(JSON.stringify(value));
const scope = { environment: 'local-fixture', project: 'isolated-source-catalog', sourceLocale: 'en-US' };
const word = '\u0626\u06d5\u0645\u200c\u200d';
const textId = 'runtime.' + 'a'.repeat(64);
const seeds = ['en-US', 'ckb-IQ'].map(locale => ({ locale, catalogHash: 'b'.repeat(64), mappingHash: 'c'.repeat(64), draftEnabled: false,
  entries: { [textId]: { source: 'Welcome', sourceHash: sha('Welcome'), translation: locale === 'ckb-IQ' ? word : 'Welcome', reviewOnly: false, reviewReady: true } } }));
const tables = ['language_private.catalog_versions', 'language_private.registry', 'language_private.drafts', 'language_private.revisions',
  'language_private.receipts', 'language_private.create_intents', 'public.profiles', 'public.admin_actions',
  'public.profile_option_groups', 'public.profile_options', 'public.app_content_blocks'];
async function setup(db) {
  await db.exec(`create table public.profile_option_groups(id uuid primary key,slug text unique,label text,description text,active boolean,sort_order int,metadata jsonb);
    create table public.profile_options(id uuid primary key,group_slug text references public.profile_option_groups(slug),value text,label text,keywords text[],active boolean,sort_order int,metadata jsonb);
    create table public.app_content_blocks(id uuid primary key,slug text unique,area text,title text,body text,cta_label text,cta_target text,image_key text,locale text,active boolean,sort_order int,metadata jsonb);`);
  await db.query(`insert into public.profile_option_groups values($1,'occupation','Occupation','Work and study',true,1,'{"private":"DO_NOT_EXPORT"}'),
    ($2,'interests','Interests',null,false,2,'{}')`, [id(1), id(2)]);
  await db.query(`insert into public.profile_options values($1,'occupation','engineer','Engineer',array['Engineering','Design'],true,2,'{}'),
    ($2,'interests','music','Music',array[]::text[],false,1,'{}')`, [id(3), id(4)]);
  await db.query(`insert into public.app_content_blocks values($1,'settings-help','settings-help','Help','Ask {name}.','Contact support','/settings-detail?section=help',null,'en',true,1,'{}'),
    ($2,'empty','welcome','Hidden','','',null,'hero','en-US',false,2,'{}'),
    ($3,'translated','settings-help',$4,$4,null,null,null,'ckb-IQ',true,3,'{}')`, [id(5), id(6), id(7), word]);
}
async function main() {
  const out = outputPath(process.argv.length > 2 ? process.argv.slice(2) : ['--out', `tmp/database-source-catalog-${Date.now()}`]);
  fs.mkdirSync(out, { recursive: true });
  const report = { task: 'C02', mode: 'isolated database source intake and rollback-only catalog rehearsal', liveDatabase: false,
    realAuth: false, installation: false, activation: false, checks: [], sources: [{ file: FILE, sha256: sha(fs.readFileSync(path.join(ROOT, FILE))) }] };
  const check = async (name, fn) => {
    try { await fn(); report.checks.push({ name, status: 'PASS' }); }
    catch (error) { report.checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  const db = await isolatedDatabase(), statements = [];
  const query = async (sql, args = []) => { statements.push(sql); return db.query(sql, args); };
  const snapshot = async () => {
    const data = {};
    for (const table of tables) data[table] = (await db.query(`select to_jsonb(t) value from ${table} t order by to_jsonb(t)::text collate "C"`)).rows;
    return data;
  };
  const api = load(FILE).createDatabaseSourcePreparation;
  const candidate = api(query, scope);
  let prepared, baseline, schema, fatal;
  try {
    await setup(db);
    await check('Strict TypeScript and imported source contracts', () => {
      const program = ts.createProgram([FILE], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, noEmit: true, skipLibCheck: true });
      assert.deepEqual(ts.getPreEmitDiagnostics(program).filter(row => row.category === ts.DiagnosticCategory.Error)
        .map(row => ts.flattenDiagnosticMessageText(row.messageText, '\n')), []);
    });
    await check('No live connector, HTTP route, commit or activation operation', () => {
      const code = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
      assert.doesNotMatch(code, /query\(["'`]\s*(commit|end\b|create\b|alter\b|delete\b|drop\b)/i);
      assert.doesNotMatch(code, /\b(fetch|Deno\.serve|process\.env)\s*\(/);
      assert.match(code, /activation: "not-requested"/);
    });
    await check('Read-only coherent database snapshot includes both active and inactive source rows', async () => {
      baseline = await snapshot(); schema = await footprint(db);
      prepared = await candidate.prepare(seeds);
      assert.deepEqual(await snapshot(), baseline);
      assert.equal(prepared.sources.profileChoices.groups.length, 2);
      assert.equal(prepared.sources.profileChoices.options.length, 2);
      assert.equal(prepared.sources.appContent.blocks.length, 2);
      assert.equal(prepared.sources.profileChoices.capturedAt, prepared.sources.appContent.capturedAt);
      assert.equal(prepared.sources.profileChoices.groups[1].active, false);
      assert.equal(prepared.sources.appContent.blocks[1].active, false);
      assert.ok(statements.includes('begin isolation level repeatable read read only'));
      assert.ok(statements.includes('set local row_security=off'));
      assert.equal(statements.at(-1), 'rollback');
    });
    await check('Only registered fields and English source content are exported; null/blank and behavior values preserved', () => {
      assert.doesNotMatch(JSON.stringify(prepared.sources), /DO_NOT_EXPORT|metadata|translated/);
      assert.equal(prepared.sources.profileChoices.groups[1].description, null);
      assert.equal(prepared.sources.appContent.blocks[1].body, '');
      assert.equal(prepared.sources.appContent.blocks[1].cta_label, '');
      assert.equal(prepared.sources.appContent.blocks[0].cta_target, '/settings-detail?section=help');
      assert.equal(prepared.sources.appContent.blocks[1].image_key, 'hero');
      assert.ok(statements.filter(sql => /select /i.test(sql)).every(sql => !/public\.(profiles|admin_actions)/.test(sql)));
    });
    await check('Both locale catalogs preserve all existing text and review flags; new fields stay review-only/off', () => {
      assert.equal(prepared.catalogs.length, 2);
      for (const catalog of prepared.catalogs) {
        assert.equal(catalog.draftEnabled, false);
        assert.deepEqual(catalog.entries[textId], seeds.find(seed => seed.locale === catalog.locale).entries[textId]);
        const dynamic = Object.entries(catalog.entries).filter(([key]) => key !== textId);
        assert.equal(dynamic.length, 11);
        assert.ok(dynamic.every(([, value]) => value.reviewOnly && !value.reviewReady && value.translation === ''));
      }
      assert.deepEqual(Object.keys(prepared.catalogs[0].entries).sort(), Object.keys(prepared.catalogs[1].entries).sort());
    });
    await check('Empty registry rehearsal registers both locales, verifies them, then fully rolls back', async () => {
      const start = statements.length, result = await candidate.rehearse(prepared);
      assert.equal(result.registration, 'rolled-back'); assert.equal(result.locales.length, 2);
      assert.equal(result.activation, 'not-requested'); assert.deepEqual(await snapshot(), baseline);
      assert.deepEqual(await footprint(db), schema);
      const trial = statements.slice(start);
      const firstSelect = trial.findIndex(sql => /^select /i.test(sql));
      assert.ok(trial.findIndex(sql => /^lock table public/.test(sql)) < firstSelect);
      assert.ok(trial.findIndex(sql => /^lock table language_private/.test(sql)) < firstSelect);
      assert.equal(trial.at(-1), 'rollback');
    });
    await check('Repeated rehearsal has no persistent duplicate catalogs, registry or audit rows', async () => {
      await candidate.rehearse(prepared); await candidate.rehearse(prepared);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Public preparation mutation cannot alter private checked rehearsal data', async () => {
      const clone = copy(prepared);
      prepared.catalogs[0].entries[textId].translation = 'tampered';
      prepared.sources.profileChoices.options[0].value = 'tampered';
      await candidate.rehearse(prepared); assert.deepEqual(await snapshot(), baseline);
      Object.assign(prepared, clone);
    });
    await check('Uploaded/copied/cross-connection preparation is not registration authority', async () => {
      await assert.rejects(candidate.rehearse(copy(prepared)), /missing or expired/);
      await assert.rejects(api(query, scope).rehearse(prepared), /missing or expired/);
    });
    await check('Unknown/production/cross-project scopes and active/duplicate/incomplete seeds fail before querying', async () => {
      const count = statements.length;
      for (const input of [{ ...scope, environment: 'production' }, { ...scope, environment: 'staging' }, { ...scope, project: 'bad;sql' }]) {
        assert.throws(() => api(query, input), /Unsupported/);
      }
      await assert.rejects(candidate.prepare([seeds[0]]), /Two disabled/);
      await assert.rejects(candidate.prepare([seeds[0], seeds[0]]), /Two disabled/);
      await assert.rejects(candidate.prepare(seeds.map(row => ({ ...row, draftEnabled: true }))), /Two disabled/);
      assert.equal(statements.length, count);
    });
    await check('Group label, option value/keywords/active and source action drift all block registration', async () => {
      for (const [table, column, value, original, record] of [
        ['profile_option_groups', 'label', 'Changed', 'Occupation', id(1)],
        ['profile_options', 'value', 'changed', 'engineer', id(3)],
        ['profile_options', 'keywords', ['Changed'], ['Engineering', 'Design'], id(3)],
        ['profile_options', 'active', false, true, id(3)],
        ['app_content_blocks', 'cta_target', '/changed', '/settings-detail?section=help', id(5)],
      ]) {
        await db.query(`update public.${table} set ${column}=$1 where id=$2`, [value, record]);
        const before = await snapshot(); await assert.rejects(candidate.rehearse(prepared), /changed/);
        assert.deepEqual(await snapshot(), before);
        await db.query(`update public.${table} set ${column}=$1 where id=$2`, [original, record]);
      }
    });
    await check('New or deleted source row blocks stale registration', async () => {
      await db.query("insert into public.app_content_blocks values($1,'added','welcome','New','',null,null,null,'en',true,0,'{}')", [id(8)]);
      await assert.rejects(candidate.rehearse(prepared), /changed/);
      await db.query('delete from public.app_content_blocks where id=$1', [id(8)]);
      await db.query('delete from public.profile_options where id=$1', [id(4)]);
      await assert.rejects(candidate.rehearse(prepared), /changed/);
      await db.query("insert into public.profile_options values($1,'interests','music','Music',array[]::text[],false,1,'{}')", [id(4)]);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Excluded metadata/non-English changes neither leak nor stale the English source identity', async () => {
      await db.query("update public.app_content_blocks set title='Updated non-English',metadata='{\"hidden\":true}' where id=$1", [id(7)]);
      const before = await snapshot(); await candidate.rehearse(prepared); assert.deepEqual(await snapshot(), before);
      await db.query("update public.app_content_blocks set title=$1,metadata='{}' where id=$2", [word, id(7)]);
    });
    await check('Existing disabled registry, translations, drafts, receipts and audit history are preserved', async () => {
      await db.exec('begin');
      for (const [index, seed] of seeds.entries()) {
        const entries = copy(seed.entries); entries[textId].translation = 'Previously reviewed ' + word;
        await db.query('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5)',
          [id(20 + index), seed.locale, seed.catalogHash, seed.mappingHash, entries]);
        await db.query('insert into language_private.registry values($1,$2,false)', [seed.locale, id(20 + index)]);
      }
      await db.query('insert into language_private.drafts(id,catalog_id,created_by,revision) values($1,$2,$3,1)', [id(30), id(20), id(40)]);
      await db.query("insert into language_private.revisions(draft_id,revision,state,cells,snapshot_hash,actor_id) values($1,1,'draft',$2,$3,$4)",
        [id(30), { [textId]: { translation: word, comment: 'Retain me' } }, 'd'.repeat(64), id(40)]);
      await db.query('insert into language_private.receipts(actor_id,request_id,intent_hash,original_request_id,result) values($1,$2,$3,$2,$4)',
        [id(40), id(41), 'e'.repeat(64), { keep: true }]);
      await db.query('insert into language_private.create_intents values($1,$2,$3)', [id(40), 'e'.repeat(64), id(41)]);
      await db.query("insert into public.profiles(user_id,role,status,is_synthetic_user) values($1,'member','active',false)", [id(40)]);
      await db.query("insert into public.admin_actions(admin_id,action) values($1,'fixture-history')", [id(40)]);
      await db.exec('commit');
      baseline = await snapshot();
      prepared = await candidate.prepare(seeds);
      assert.ok(prepared.catalogs.every(catalog => catalog.entries[textId].translation === 'Previously reviewed ' + word));
      await candidate.rehearse(prepared); assert.deepEqual(await snapshot(), baseline);
      assert.deepEqual(await footprint(db), schema);
    });
    await check('Active registry and registry drift are rejected without toggling flags', async () => {
      await db.query("update language_private.registry set draft_enabled=true where locale='en-US'");
      const before = await snapshot();
      await assert.rejects(candidate.prepare(seeds), /active/);
      await assert.rejects(candidate.rehearse(prepared), /active/);
      assert.deepEqual(await snapshot(), before);
      await db.query("update language_private.registry set draft_enabled=false where locale='en-US'");
      await db.query("delete from language_private.registry where locale='en-US'");
      await assert.rejects(candidate.prepare(seeds), /Both locale/);
      await assert.rejects(candidate.rehearse(prepared), /Both locale/);
      await db.query("insert into language_private.registry values('en-US',$1,false)", [id(20)]);
    });
    await check('Exact unreferenced immutable catalog versions are reused without duplicates', async () => {
      for (const [index, catalog] of prepared.catalogs.entries()) {
        await db.query('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5)',
          [id(50 + index), catalog.locale, catalog.catalogHash, catalog.mappingHash, catalog.entries]);
      }
      baseline = await snapshot();
      const result = await candidate.rehearse(prepared);
      assert.deepEqual(result.locales.map(row => row.catalogId), [id(50), id(51)]);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Already extended registry cannot be reimported by dropping existing database translations', async () => {
      await db.query("update language_private.registry set catalog_id=$1 where locale='en-US'", [id(50)]);
      await db.query("update language_private.registry set catalog_id=$1 where locale='ckb-IQ'", [id(51)]);
      const before = await snapshot();
      await assert.rejects(candidate.prepare(seeds), /Invalid or stale/);
      assert.deepEqual(await snapshot(), before);
      await db.query("update language_private.registry set catalog_id=$1 where locale='en-US'", [id(20)]);
      await db.query("update language_private.registry set catalog_id=$1 where locale='ckb-IQ'", [id(21)]);
    });
    await check('Same immutable identity with different content cannot be reused or overwritten', async () => {
      const value = await candidate.prepare(seeds), catalog = value.catalogs[0];
      assert.notEqual(catalog.mappingHash, prepared.catalogs[0].mappingHash);
      await db.query('insert into language_private.catalog_versions(locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4)',
        [catalog.locale, catalog.catalogHash, catalog.mappingHash, {}]);
      baseline = await snapshot();
      await assert.rejects(candidate.rehearse(value), /identity collision/);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Database failure after first catalog insert rolls back all partial work', async () => {
      let fail = false;
      const faulty = api(async (sql, args) => {
        if (fail && /^insert into language_private.registry/.test(sql)) throw Error('Injected registry failure');
        return query(sql, args);
      }, scope);
      const value = await faulty.prepare(seeds); fail = true;
      await assert.rejects(faulty.rehearse(value), /Injected registry failure/);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Readback mismatch after both locale writes rolls back instead of reporting success', async () => {
      let writes = 0;
      const faulty = api(async (sql, args) => {
        const result = await query(sql, args);
        if (/^insert into language_private.registry/.test(sql)) writes++;
        if (writes === 2 && /^select r.locale/.test(sql)) result.rows[0].mapping_hash = 'f'.repeat(64);
        return result;
      }, scope);
      const value = await faulty.prepare(seeds);
      await assert.rejects(faulty.rehearse(value), /readback failed/);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Lost rollback acknowledgment reports uncertainty and permanently quarantines that connection wrapper', async () => {
      let lose = false;
      const faulty = api(async (sql, args) => { const result = await query(sql, args); if (lose && sql === 'rollback') throw Error('lost'); return result; }, scope);
      const value = await faulty.prepare(seeds); lose = true;
      await assert.rejects(faulty.rehearse(value), /Rollback unconfirmed/);
      const count = statements.length;
      await assert.rejects(faulty.prepare(seeds), /discarded/);
      assert.equal(statements.length, count); assert.deepEqual(await snapshot(), baseline);
    });
    await check('Aged preparations are rejected before starting a transaction', async () => {
      const now = Date.now, current = now(); Date.now = () => current + 31 * 60 * 1000;
      try { await assert.rejects(candidate.rehearse(prepared), /expired/); } finally { Date.now = now; }
    });
    await check('Wrong owner/read-only/isolation state and source read denial fail closed and roll back', async () => {
      for (const patch of [{ actor: 'authenticated' }, { isolation: 'read committed' }, { readonly: 'off' }]) {
        const faulty = api(async (sql, args) => { const result = await query(sql, args);
          if (/^select current_user/.test(sql)) Object.assign(result.rows[0], patch); return result; }, scope);
        await assert.rejects(faulty.prepare(seeds), /owner transaction/); assert.equal(statements.at(-1), 'rollback');
      }
      const faulty = api(async (sql, args) => { if (/from public.profile_options/.test(sql)) throw Error('permission denied'); return query(sql, args); }, scope);
      await assert.rejects(faulty.prepare(seeds), /permission denied/); assert.equal(statements.at(-1), 'rollback');
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Concurrent operations on one connection cannot share transactions or rollback each other', async () => {
      let release, reached; const started = new Promise(resolve => { reached = resolve; });
      const held = api(async (sql, args) => { if (/^select to_char/.test(sql)) { reached(); await new Promise(resolve => { release = resolve; }); } return query(sql, args); }, scope);
      const first = held.prepare(seeds); await started;
      await assert.rejects(held.prepare(seeds), /already running/);
      release(); await first; assert.deepEqual(await snapshot(), baseline);
    });
    await check('Oversized row counts/bytes stop before source materialization', async () => {
      for (const bounds of [{ count: 201, bytes: '0' }, { count: 2, bytes: String(8 * 1024 * 1024 + 1) }, { count: 2, bytes: 'invalid' }]) {
        let materialized = false;
        const faulty = api(async (sql, args) => {
          if (/^select count/.test(sql)) return { rows: [bounds] };
          if (/^select id,slug,label/.test(sql)) materialized = true;
          return query(sql, args);
        }, scope);
        await assert.rejects(faulty.prepare(seeds), /bounds/); assert.equal(materialized, false);
      }
    });
    await check('Actual source overflow is rejected rather than truncating the export', async () => {
      await db.exec("insert into public.profile_option_groups select gen_random_uuid(),'overflow_'||n,'Extra',null,true,0,'{}'::jsonb from generate_series(1,199) n");
      await assert.rejects(candidate.prepare(seeds), /bounds/);
      await db.exec("delete from public.profile_option_groups where slug like 'overflow_%'");
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Invalid template and orphan profile choice fail domain validation without writes', async () => {
      await db.query("update public.app_content_blocks set body='Broken {template' where id=$1", [id(5)]);
      await assert.rejects(candidate.prepare(seeds), /Invalid app-content text/);
      await db.query("update public.app_content_blocks set body='Ask {name}.' where id=$1", [id(5)]);
      const faulty = api(async (sql, args) => {
        const result = await query(sql, args);
        if (/^select id,group_slug/.test(sql)) result.rows[0].group_slug = 'missing';
        return result;
      }, scope);
      await assert.rejects(faulty.prepare(seeds), /group reference/);
      assert.deepEqual(await snapshot(), baseline);
    });
    await check('Full generated repository catalogs compose without missing dictionary entries', async () => {
      const clean = await isolatedDatabase();
      try {
        await setup(clean);
        const fullSeeds = createDraftCatalogBundle().locales;
        const full = api((sql, args = []) => clean.query(sql, args), scope);
        const value = await full.prepare(fullSeeds);
        for (const original of fullSeeds) {
          const actual = value.catalogs.find(row => row.locale === original.locale);
          for (const [key, entry] of Object.entries(original.entries)) assert.deepEqual(actual.entries[key], entry);
          assert.equal(Object.keys(actual.entries).length, Object.keys(original.entries).length + 11);
        }
        await full.rehearse(value);
        assert.equal((await clean.query('select count(*)::int n from language_private.registry')).rows[0].n, 0);
        report.fullCatalogCounts = value.catalogs.map(c => ({ locale: c.locale, entries: Object.keys(c.entries).length }));
      } finally { await clean.close(); }
    });
    await check('Final source/private data and SQL/Auth definitions remain unchanged', async () => {
      assert.deepEqual(await snapshot(), baseline); assert.deepEqual(await footprint(db), schema);
      assert.match(fs.readFileSync(path.join(ROOT, 'apps/web/app/admin/languageAdminDeployment.ts'), 'utf8'), /APPROVED_LANGUAGE_ADMIN_DEPLOYMENT[^=]*= null;/);
      assert.match(fs.readFileSync(path.join(ROOT, 'rork-2026-main/expo/lib/i18n/languagePackRelease.ts'), 'utf8'), /PINNED_LANGUAGE_RELEASE[^=]*= null;/);
    });
  } catch (error) { fatal = error; report.error = error.message; }
  finally {
    await db.close(); report.passed = !fatal;
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, groups: report.checks.length, out, error: report.error }));
  }
  if (fatal) process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { setup, seeds };
