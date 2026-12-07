const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const file = 'supabase/candidates/c02-language-drafts/schema.sql';
const source = fs.readFileSync(file, 'utf8');
const auditGuardFile = 'supabase/migrations/202607100017_admin_audit_and_review_guards.sql';
const auditGuards = fs.readFileSync(auditGuardFile, 'utf8');
function existingBlock(start, end) {
  const from = auditGuards.indexOf(start), to = auditGuards.indexOf(end,from + start.length);
  assert.ok(from >= 0 && to > from,'Existing audit boundary must be identifiable');
  return auditGuards.slice(from,to);
}
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const textId = `runtime.${'a'.repeat(64)}`, otherId = `resource.${'b'.repeat(64)}`;
const base = { locale: 'ckb-IQ', catalogHash: 'c'.repeat(64), mappingHash: 'd'.repeat(64) };
const claims = { sub: id(1), role: 'authenticated', aal: 'aal1' };
let sequence = 100;
const make = (changes = [{ id: textId, field: 'translation', value: 'Hello {{name}} revised' }]) => ({
  format: 'kurdlove.language-draft.v1', requestId: id(sequence++), operation: 'create', base, changes });
const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); throw error; }
}
async function main() {
  const db = new PGlite();
  const sql = async (query, args = []) => (await db.query(query, args)).rows;
  const count = async table => Number((await sql(`select count(*)::int as n from ${table}`))[0].n);
  const stats = async () => ({ heads: await count('language_private.drafts'), revisions: await count('language_private.revisions'),
    receipts: await count('language_private.receipts'), audits: await count('admin_actions'), intents: await count('language_private.create_intents') });
  async function execute(payload, overrides = {}, role = 'authenticated', rawPayload) {
    await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ ...claims, ...overrides })]);
    await db.exec(`set role ${role}`);
    try { return (await sql('select public.admin_language_draft_command($1::jsonb) as value', [rawPayload ?? JSON.stringify(payload)]))[0].value; }
    finally { await db.exec('reset role'); }
  }
  const denied = async (payload, code, message, overrides, role) => {
    const before = await stats();
    await assert.rejects(() => execute(payload, overrides, role), error => error.code === code && (!message || error.message === message));
    assert.deepEqual(await stats(), before, 'Rejected request leaves no head, revision, receipt, intent or audit');
  };
  let create, created, edit, edited;
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${id(1)}','super_admin','active',null,false);`);
    await db.exec(existingBlock('create or replace function public.is_active_admin_profile(',
      'create or replace function public.cleanup_admin_audit_dependents_for_unavailable_profile('));
    await db.exec(existingBlock('create or replace function public.guard_admin_action_active_admin()',
      'create or replace function public.guard_moderation_status_event_admin_actor()'));
    await check('Current schema compiles in isolated PostgreSQL with retained disabled installation history', async () => {
      await db.exec(source);
      assert.equal((await sql("select count(*)::int n from pg_tables where schemaname='language_private'"))[0].n, 6);
      assert.ok(!fs.existsSync('supabase/functions/admin-language-drafts/index.ts'));
      assert.ok(fs.existsSync('supabase/migrations/202610050001_c02_language_drafts_disabled.sql'));
    });
    await check('Password-auth migration preserves grants and replaces only the private admin guard', async () => {
      const before = await sql("select proname,proacl from pg_proc where pronamespace='language_private'::regnamespace order by proname");
      await db.exec(fs.readFileSync('supabase/candidates/admin-password-auth/migration.sql','utf8'));
      assert.deepEqual(await sql("select proname,proacl from pg_proc where pronamespace='language_private'::regnamespace order by proname"),before);
      const body=(await sql("select prosrc from pg_proc where oid='language_private.require_admin()'::regprocedure"))[0].prosrc;
      assert.ok(!body.includes('aal2'));
      assert.ok(body.includes("'authenticated'") && body.includes("'super_admin'") && body.includes('for share'));
    });
    await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
      [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify({
        [textId]: { source: 'Hello {{name}}', translation: 'Hello {{name}}', reviewReady: false },
        [otherId]: { source: 'Native text', translation: 'Native text', reviewReady: false } })]);
    await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
    await check('Public and service roles cannot execute the writer; helpers/tables remain private with RLS', async () => {
      for (const role of ['anon','authenticated','service_role']) {
        const row = (await sql("select has_function_privilege($1,'public.admin_language_draft_command(jsonb)','EXECUTE') allowed", [role]))[0];
        assert.equal(row.allowed, role === 'authenticated');
        assert.equal((await sql("select has_schema_privilege($1,'language_private','USAGE') allowed", [role]))[0].allowed, false);
        for (const table of ['catalog_versions','registry','drafts','revisions','receipts','create_intents']) {
          assert.equal((await sql('select has_table_privilege($1,$2,\'SELECT,INSERT,UPDATE,DELETE\') allowed', [role, `language_private.${table}`]))[0].allowed, false);
        }
      }
      assert.equal((await sql("select bool_and(relrowsecurity) yes from pg_class where relnamespace='language_private'::regnamespace and relkind='r'"))[0].yes, true);
      await denied(make(), '42501', null, {}, 'anon'); await denied(make(), '42501', null, {}, 'service_role');
    });
    for (const patch of [{ sub: null }, { role: 'service_role' }, { sub: id(2) }]) {
      await check(`SQL independently denies missing/forged authority ${JSON.stringify(patch)}`, () => denied(make(), patch.sub === null ? 'PT401' : 'PT403', null, patch));
    }
    for (const [column, value] of [['role','member'],['role','admin'],['status','suspended'],['is_synthetic_user',true],['deleted_at','2026-01-01']]) {
      await check(`SQL denies ${column}=${value}`, async () => {
        await sql(`update public.profiles set ${column}=$1 where user_id=$2`, [value, id(1)]);
        try { await denied(make(), 'PT403', 'FORBIDDEN'); }
        finally { await db.exec("update public.profiles set role='super_admin',status='active',deleted_at=null,is_synthetic_user=false"); }
      });
    }
    await check('Creation atomically commits head, revision, receipt, intent and minimal audit', async () => {
      create = make([{ id: otherId, field: 'comment', value: 'Private reviewer note' },
        { id: textId, field: 'translation', value: '\u0626\u06ce\u0645\u06d5 {{name}}\u200c' }]);
      created = await execute(create);
      assert.equal(created.result.revision, 1); assert.equal(created.result.state, 'draft'); assert.equal(created.replayed, false);
      assert.deepEqual(await stats(), { heads: 1, revisions: 1, receipts: 1, audits: 1, intents: 1 });
      const revision = (await sql('select * from language_private.revisions'))[0];
      assert.equal(revision.cells[`${textId}:translation`], create.changes[1].value);
      const audit = (await sql('select * from admin_actions'))[0];
      assert.equal(audit.id, created.result.auditId); assert.equal(audit.action, 'language_draft.create');
      assert.equal(JSON.stringify(audit.metadata).includes('Private reviewer note'), false);
      assert.equal(JSON.stringify(audit.metadata).includes(create.changes[1].value), false);
    });
    await check('Sorted duplicate request returns exact committed receipt with no extra writes', async () => {
      const before = await stats();
      const reply = await execute({ ...create, changes: [...create.changes].reverse() });
      assert.equal(reply.replayed, true); assert.deepEqual(reply.result, created.result); assert.deepEqual(await stats(), before);
    });
    await check('New request ID for identical create proposal aliases the original import', async () => {
      const reply = await execute({ ...create, requestId: id(sequence++) });
      assert.equal(reply.replayed, true); assert.equal(reply.originalRequestId, create.requestId); assert.deepEqual(reply.result, created.result);
      assert.deepEqual(await stats(), { heads: 1, revisions: 1, receipts: 2, audits: 1, intents: 1 });
    });
    await check('Same request key with changed text, locale or operation conflicts', async () => {
      await denied({ ...create, changes: [{ ...create.changes[0], value: 'Changed' }] }, 'PT409', 'IDEMPOTENCY_CONFLICT');
      await denied({ ...create, base: { ...base, locale: 'en-US' } }, 'PT409', 'IDEMPOTENCY_CONFLICT');
      await denied({ format: create.format, requestId: create.requestId, operation: 'archive', draftId: created.result.draftId, expectedRevision: 1, reason: 'Changed' }, 'PT409', 'IDEMPOTENCY_CONFLICT');
    });
    await check('Sparse edit preserves untouched text and increments revision/audit once', async () => {
      edit = { ...make([{ id: otherId, field: 'comment', value: 'Updated note' }]), operation: 'edit', draftId: created.result.draftId, expectedRevision: 1 };
      edited = await execute(edit);
      assert.equal(edited.result.revision, 2);
      const row = (await sql('select cells from language_private.revisions where revision=2'))[0];
      assert.equal(row.cells[`${textId}:translation`], create.changes[1].value); assert.equal(row.cells[`${otherId}:comment`], 'Updated note');
      assert.equal(await count('admin_actions'), 2);
    });
    await check('Old expected revision cannot overwrite newer changes, including a new transport key', () =>
      denied({ ...edit, requestId: id(sequence++), changes: [{ id: otherId, field: 'comment', value: 'Stale' }] }, 'PT409', 'REVISION_CONFLICT'));
    await check('Equivalent integer JSON spellings preserve the same command intent and receipt', async () => {
      const before = await stats();
      for (const number of ['1.0', '1e0', '1.000']) {
        const raw = JSON.stringify(edit).replace('"expectedRevision":1', `"expectedRevision":${number}`);
        const reply = await execute(edit, {}, 'authenticated', raw);
        assert.equal(reply.replayed, true); assert.deepEqual(reply.result, edited.result);
      }
      assert.deepEqual(await stats(), before);
    });
    await check('Retry after later edit returns historical result and clearly separate current head', async () => {
      const before = await stats(); const reply = await execute(create);
      assert.deepEqual(reply.result, created.result); assert.equal(reply.head.revision, 2); assert.deepEqual(await stats(), before);
      assert.deepEqual((await execute(edit)).result, edited.result);
    });
    await check('Revoked role still denies old receipt replay after authenticator removal', async () => {
      await db.exec("update public.profiles set role='member'");
      try { await denied(create, 'PT403', 'FORBIDDEN'); } finally { await db.exec("update public.profiles set role='super_admin'"); }
    });
    await check('Source disable blocks new writes but not historical receipt replay or archive', async () => {
      await db.exec('update language_private.registry set draft_enabled=false');
      try { await denied(make(), 'PT409', 'STALE_CATALOG'); assert.deepEqual((await execute(create)).result, created.result); }
      finally { await db.exec('update language_private.registry set draft_enabled=true'); }
    });
    await check('Wrong source hash/locale and unknown row IDs are denied', async () => {
      for (const patch of [{ catalogHash: 'e'.repeat(64) }, { mappingHash: 'e'.repeat(64) }, { locale: 'sv-SE' }]) {
        await denied({ ...make(), base: { ...base, ...patch } }, 'PT409', 'STALE_CATALOG');
      }
      await denied(make([{ id: `runtime.${'f'.repeat(64)}`, field: 'comment', value: 'Unknown' }]), 'PT422', 'UNKNOWN_TEXT_ID');
    });
    await check('Parameter spelling, braces and occurrence counts are checked on the server', async () => {
      for (const value of ['No name', 'Hello {name}', 'Hello {{Name}}', '{{name}} {{name}}',
        '{{{name}}}', '{{name}} {', '{{name}} }', '{{name}} {user.name}',
        '{{name}} {count, plural, one {item} other {items}}']) {
        await denied(make([{ id: textId, field: 'translation', value }]), 'PT422', 'PARAMETER_MISMATCH');
      }
    });
    await check('Malformed trusted source fails closed instead of treating two invalid templates as equal', async () => {
      const badId = id(19), badSource = 'Broken {{name}';
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [badId, base.locale, 'e'.repeat(64), base.mappingHash, JSON.stringify({
          [textId]: { source: badSource, translation: badSource, reviewReady: false } })]);
      await sql('update language_private.registry set catalog_id=$1 where locale=$2', [badId, base.locale]);
      try {
        await denied({ ...make([{ id: textId, field: 'translation', value: `${badSource} changed` }]),
          base: { ...base, catalogHash: 'e'.repeat(64) } }, 'PT422', 'INVALID_CATALOG');
      } finally { await sql('update language_private.registry set catalog_id=$1 where locale=$2', [id(10), base.locale]); }
    });
    await check('Read-only resources are retained as review proposals, never activated', async () => {
      const reply = await execute(make([{ id: otherId, field: 'translation', value: 'Native draft only' }]));
      assert.equal(reply.result.state, 'draft'); assert.equal(await count('language_private.registry'), 1);
    });
    await check('Submit is blocked for unreviewable source entries; invalid approve/reopen states also fail', async () => {
      const common = { format: create.format, draftId: created.result.draftId, expectedRevision: 2 };
      await denied({ ...common, requestId: id(sequence++), operation: 'submit' }, 'PT422', 'REVIEW_NOT_READY');
      await denied({ ...common, requestId: id(sequence++), operation: 'approve', reviewEvidenceId: id(30) }, 'PT409', 'INVALID_TRANSITION');
      await denied({ ...common, requestId: id(sequence++), operation: 'reopen', reason: 'Review' }, 'PT409', 'INVALID_TRANSITION');
    });
    await check('Nulls, unknown authority fields and duplicate changes fail with no partial writes', async () => {
      for (const payload of [null, [], {}, { ...make(), actorId: id(2) }, { ...make(), changes: null },
        { ...make(), changes: [null] }, { ...make(), base: { ...base, approved: true } },
        { ...make(), changes: [create.changes[0], create.changes[0]] },
        { ...make(), changes: [{ ...create.changes[0], field: null }] }]) await denied(payload, 'PT400', 'INVALID_REQUEST');
    });
    await check('Identifiers, numeric types, UTF-16 lengths and whitespace/control bounds fail closed', async () => {
      for (const payload of [{ ...make(), requestId: id(20) + '\n' },
        { ...make(), base: { ...base, catalogHash: base.catalogHash + '\n' } },
        { ...make(), changes: [{ ...create.changes[0], id: otherId + '\n' }] },
        ...[0, '2', 2.5, null, 9007199254740991].map(expectedRevision => ({ ...edit, requestId: id(sequence++), expectedRevision })),
        ...['\u0001', '\uffff', ' '.repeat(3), '\u00a0', 'a'.repeat(32766) + '\ud83d\udc9a'].map(value => make([{ id: otherId, field: 'translation', value }])),
        make([{ id: otherId, field: 'comment', value: 'a'.repeat(2001) }])]) await denied(payload, 'PT400', 'INVALID_REQUEST');
    });
    await check('Direct RPC has a byte limit independent of the gateway', () =>
      denied(make([{ id: otherId, field: 'comment', value: 'x'.repeat(4194304) }]), 'PT413', 'REQUEST_TOO_LARGE'));
    await check('No-op requests do not create drafts or revisions', async () => {
      await denied(make([{ id: otherId, field: 'comment', value: '' }]), 'PT422', 'NO_CHANGES');
      await denied({ ...edit, requestId: id(sequence++), expectedRevision: 2 }, 'PT422', 'NO_CHANGES');
    });
    await check('Restoring base text and clearing a comment removes overrides without losing history', async () => {
      const reply = await execute({ ...edit, requestId: id(sequence++), expectedRevision: 2, changes: [
        { id: textId, field: 'translation', value: 'Hello {{name}}' }, { id: otherId, field: 'comment', value: '' }] });
      assert.equal(reply.result.revision, 3);
      assert.deepEqual((await sql('select cells from language_private.revisions where draft_id=$1 and revision=3', [created.result.draftId]))[0].cells, {});
      assert.ok(Object.keys((await sql('select cells from language_private.revisions where draft_id=$1 and revision=1', [created.result.draftId]))[0].cells).length);
    });
    for (const target of ['audit', 'receipt']) await check(`${target} failure rolls back create and edit, including the head, and exact requests can retry`, async () => {
      const seed = await execute(make([{ id: otherId, field: 'comment', value: `Existing ${target}` }]));
      const editPayload = { ...make([{ id: otherId, field: 'comment', value: `Updated ${target}` }]),
        operation: 'edit', draftId: seed.result.draftId, expectedRevision: 1 };
      const payload = make([{ id: otherId, field: 'comment', value: `Failure test ${target}` }]);
      const before = await stats();
      await db.exec(`create function public.fail_language_test() returns trigger language plpgsql as $$ begin raise exception 'private failure details'; end $$;
        create trigger fail_language_test before insert on ${target === 'audit' ? 'public.admin_actions' : 'language_private.receipts'} for each row execute function public.fail_language_test();`);
      try {
        await denied(payload, 'PT503', 'DRAFT_UNAVAILABLE');
        await denied(editPayload, 'PT503', 'DRAFT_UNAVAILABLE');
        const head = (await sql('select revision from language_private.drafts where id=$1', [seed.result.draftId]))[0];
        assert.equal(Number(head.revision), 1);
        assert.equal((await sql('select cells from language_private.revisions where draft_id=$1', [seed.result.draftId]))[0].cells[`${otherId}:comment`], `Existing ${target}`);
      }
      finally { await db.exec(`drop trigger fail_language_test on ${target === 'audit' ? 'public.admin_actions' : 'language_private.receipts'}; drop function public.fail_language_test();`); }
      assert.deepEqual(await stats(), before);
      assert.equal((await execute(payload)).replayed, false);
      assert.equal((await execute(editPayload)).result.revision, 2);
    });
    await check('Archiving is terminal and repeated original import never resurrects it', async () => {
      const payload = { format: create.format, requestId: id(sequence++), operation: 'archive', draftId: created.result.draftId, expectedRevision: 3, reason: 'Retained history' };
      await db.exec('update language_private.registry set draft_enabled=false');
      try { assert.equal((await execute(payload)).result.state, 'archived'); }
      finally { await db.exec('update language_private.registry set draft_enabled=true'); }
      await denied({ ...edit, requestId: id(sequence++), expectedRevision: 4 }, 'PT409', 'INVALID_TRANSITION');
      const reply = await execute({ ...create, requestId: id(sequence++) });
      assert.equal(reply.result.revision, 1); assert.equal(reply.head.state, 'archived'); assert.equal(reply.head.revision, 4);
    });
    await check('Source catalog, revisions, receipts and create identities cannot be rewritten or deleted', async () => {
      for (const table of ['catalog_versions','revisions','receipts','create_intents']) {
        const column = { catalog_versions: 'locale', revisions: 'state', receipts: 'intent_hash', create_intents: 'intent_hash' }[table];
        await assert.rejects(() => db.exec(`update language_private.${table} set ${column}=${column}`), { code: 'PT403' });
        await assert.rejects(() => db.exec(`delete from language_private.${table}`), { code: 'PT403' });
      }
    });
    await check('Actual source bundle flows through the gateway into SQL and returns a usable receipt', async () => {
      const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs');
      const real = createDraftCatalogBundle().locales.find(item => item.locale === 'ckb-IQ');
      await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
        [id(11),real.locale,real.catalogHash,real.mappingHash,JSON.stringify(real.entries)]);
      await sql('update language_private.registry set catalog_id=$1 where locale=$2',[id(11),real.locale]);
      await denied(make(), 'PT409', 'STALE_CATALOG');
      const { loadSource } = require('./lib/isolated-source-test.cjs');
      const globals = { Request,Response,TextEncoder,TextDecoder,setTimeout,clearTimeout };
      const contract = loadSource('packages/shared/src/languageDraftContract.ts',{globals});
      const { createLanguageDraftHandler } = loadSource('supabase/candidates/c02-language-drafts/gateway.ts',{
        imports: { '../../../packages/shared/src/languageDraftContract.ts': contract },globals });
      const handler = createLanguageDraftHandler({authorize: async () => ({execute: async command => {
        try { return {data:await execute(command),error:null}; }
        catch(error) { return {data:null,error:{code:error.code,message:error.message}}; }
      }})});
      const proposal = {...make([{id:Object.keys(real.entries)[0],field:'comment',value:'Source-backed candidate check'}]),
        base:{locale:real.locale,catalogHash:real.catalogHash,mappingHash:real.mappingHash}};
      const run = value => handler(new Request('https://fixture.invalid/drafts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}));
      const response = await run(proposal); assert.equal(response.status,200); const saved = await response.json();
      assert.equal(saved.replayed,false); assert.equal(saved.result.state,'draft');
      const retry = await run(proposal); assert.equal(retry.status,200); assert.deepEqual((await retry.json()).result,saved.result);
      const tampered = await run({...proposal,changes:[{...proposal.changes[0],value:'Different retry'}]});
      assert.equal(tampered.status,409); assert.deepEqual(await tampered.json(),{error:'IDEMPOTENCY_CONFLICT'});
      assert.equal(Object.keys((await sql('select entries from language_private.catalog_versions where id=$1',[id(11)]))[0].entries).length,4765);
      assert.equal((await execute(create)).result.revision,1,'Old receipts survive a catalog head change');
    });
    await check('New command receipts are rate-bounded, while an existing receipt can still be recovered', async () => {
      const current = await count('language_private.receipts');
      for (let n = current; n < 60; n += 1) await execute({ ...create, requestId: id(sequence++) });
      await denied({ ...create, requestId: id(sequence++) }, 'PT429', 'RATE_LIMITED');
      assert.deepEqual((await execute(create)).result, created.result);
    });
    await check('No test connects to a database service or creates an Auth/admin account', async () => {
      assert.equal(await count('public.profiles'), 1);
      assert.equal((await sql('select role,status from public.profiles'))[0].role, 'super_admin');
      assert.equal((await sql("select count(*)::int n from information_schema.tables where table_schema='auth'"))[0].n, 0);
    });
  } finally { await db.close(); }
}
main().catch(error => { if (!results.some(row => row.status === 'FAIL')) results.push({ name: 'Test setup', status: 'FAIL', detail: error.message }); })
  .finally(() => {
    const report = { checkedAt: new Date().toISOString(), scope: 'Isolated PGlite PostgreSQL engine with one local role fixture. Not live Supabase/Auth or simultaneous connections.',
      ok: results.every(row => row.status === 'PASS'), checks: results.length, results,
      source: { file, sha256: crypto.createHash('sha256').update(source).digest('hex') },
      existingAuditGuards: { file: auditGuardFile, sha256: crypto.createHash('sha256').update(auditGuards).digest('hex') } };
    const out = process.argv.indexOf('--out');
    if (out !== -1) { const target = process.argv[out + 1]; fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n'); }
    for (const row of results) console.log(`${row.status} ${row.name}${row.detail ? ': ' + row.detail : ''}`);
    console.log(JSON.stringify({ ok: report.ok, checks: report.checks, scope: report.scope })); process.exitCode = report.ok ? 0 : 1;
  });
