const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const { outputPath } = require('./admin-language-draft-package.cjs');
const root = path.resolve(__dirname, '..'), loaded = new Map();
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const textId = `runtime.${'1'.repeat(64)}`;
function load(file) {
  file = path.resolve(root, file); if (!path.extname(file)) file += '.ts';
  assert.ok(file.startsWith(root + path.sep) && file.endsWith('.ts'));
  if (loaded.has(file)) return loaded.get(file);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => { assert.ok(name.startsWith('.')); return load(path.resolve(path.dirname(file), name)); }, module, module.exports);
  loaded.set(file, module.exports); return module.exports;
}
const { createPostgresLanguageRepository } = load('supabase/candidates/c02-language-release/repository.ts');
const { createLanguageReleaseCandidate } = load('supabase/candidates/c02-language-release/service.ts');
const { createLanguageReleaseGateway } = load('supabase/candidates/c02-language-release/gateway.ts');
const { createLanguageSessionVerifier } = load('supabase/candidates/c02-language-release/auth.ts');
const build = { scope: 'a'.repeat(64), sourceHash: 'b'.repeat(64), appVersion: '1.0.0', locale: 'ckb-IQ',
  direction: 'rtl', fallbackLocale: 'en-US', fontId: 'fonts-test', publicOrigin: 'https://fixture.invalid', sources: ['Hello {{name}}'] };
const base = { locale: build.locale, catalogHash: build.sourceHash, mappingHash: 'c'.repeat(64) };
const body = new TextEncoder().encode('PRIVATE DOCUMENT FIXTURE'), documentHash = sha(body);
const checks = []; let serial = 100;
async function main() {
  const out = process.argv.length > 2 ? outputPath(process.argv.slice(2)) : null;
  const dataDir = path.join(root, 'tmp', `c02-release-storage-${crypto.randomUUID()}`);
  let db = new PGlite(dataDir), queue = Promise.resolve(), role = 'language_release_executor';
  let fault = null, lostCommit = false, expired = false, rejectedAuth = false, emptyActor = false, aal = 'aal1', failRollback = false, corruptAudit = false;
  const discarded = [], statements = [];
  const sql = async (text, values = []) => (await db.query(text, values)).rows;
  const pool = { acquire: async () => {
    const previous = queue; let unlock; queue = new Promise(resolve => { unlock = resolve; }); await previous;
    await db.exec(`set role ${role}`);
    return {
      query: async (text, values) => {
        statements.push(text);
        if (corruptAudit && text.startsWith('insert into language_release_private.audit(')) {
          values = [...values]; const event = JSON.parse(values[4]); event.next.active = null; values[4] = JSON.stringify(event);
        }
        const result = await db.query(text, values);
        if (fault && text.startsWith(fault) || failRollback && text === 'rollback') throw new Error('Injected SQL connection failure: private fixture detail');
        if (lostCommit && text === 'commit') { lostCommit = false; throw new Error('Simulated reply loss'); }
        return result;
      },
      release: async discard => {
        discarded.push(discard); if (discard) await db.exec('rollback');
        await db.exec('reset role'); unlock();
      },
    };
  } };
  const adapter = createPostgresLanguageRepository(build, { pool,
    authenticate: async () => { if (rejectedAuth) throw new Error('Session rejected'); if (emptyActor) return null; return {
      subject: id(1), role: 'authenticated', aal, expiresAt: Date.now() / 1000 + (expired ? -1 : 3600) }; },
    sha256: async value => sha(value),
  });
  const candidate = createLanguageReleaseCandidate(build, adapter.repository);
  const releaseCommand = (operation, extra = {}) => ({ format: 'kurdlove.language-release-command.v1',
    requestId: id(serial++), scope: build.scope, expectedSequence: 0, reason: 'Fixture test', operation, ...extra });
  const send = command => candidate(JSON.stringify(command));
  const tables = ['scopes','evidence','evidence_bindings','artifacts','audit','receipts','heads'];
  const snapshot = async () => {
    const result = {};
    for (const table of tables) result[table] = sha(JSON.stringify(await sql(`select to_jsonb(t) value from language_release_private.${table} t order by to_jsonb(t)::text collate "C"`)));
    return result;
  };
  const denied = async (run, message) => {
    const before = await snapshot(); await assert.rejects(run, error => !message || error.message === message);
    assert.deepEqual(await snapshot(), before);
  };
  const check = async (name, run) => {
    try { await run(); checks.push({ name, status: 'PASS' }); }
    catch (error) { checks.push({ name, status: 'FAIL', detail: error.message }); throw error; }
  };
  const draftCommand = async command => {
    await sql("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id(1), role: 'authenticated' })]);
    return (await sql('select public.admin_language_draft_command($1::jsonb) value', [JSON.stringify(command)]))[0].value.result;
  };
  const draftOperation = (draft, operation, extra = {}) => ({ format: 'kurdlove.language-draft.v1', requestId: id(serial++),
    operation, draftId: draft.draftId, expectedRevision: draft.revision, ...extra });
  const submit = async value => {
    const draft = await draftCommand({ format: 'kurdlove.language-draft.v1', requestId: id(serial++), operation: 'create', base,
      changes: [{ id: textId, field: 'translation', value }] });
    return draftCommand(draftOperation(draft, 'submit'));
  };
  const upload = draft => ({ requestId: id(serial++), draftId: draft.draftId, reviewedRevision: draft.revision,
    snapshotHash: draft.snapshotHash, body });
  const approve = async draft => {
    const recorded = await draftCommand(draftOperation(draft, 'record-review', { snapshotHash: draft.snapshotHash,
      review: { kind: 'external-review', reviewer: 'PRIVATE REVIEWER FIXTURE', evidenceHash: documentHash,
        reviewedAt: new Date().toISOString(), confirmations: { linguistic: true, context: true, critical: true } } }));
    return draftCommand(draftOperation(recorded, 'approve', { reviewEvidenceId: recorded.reviewEvidenceId }));
  };
  const protectedFunctions = async () => (await sql(`select n.nspname,p.proname,md5(pg_get_functiondef(p.oid)) hash
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='language_private' or (n.nspname='public' and p.proname like 'admin_language_draft_%') order by 1,2`));
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
      create table public.profiles(user_id uuid primary key,role text,status text,deleted_at timestamptz,is_synthetic_user boolean);
      create table public.admin_actions(id uuid primary key default gen_random_uuid(),admin_id uuid references public.profiles(user_id),
        action text not null,target_type text,target_id uuid,metadata jsonb not null default '{}',created_at timestamptz not null default now());
      insert into public.profiles values('${id(1)}','super_admin','active',null,false);`);
    await db.exec(fs.readFileSync('supabase/candidates/c02-language-drafts/schema.sql', 'utf8'));
    const beforeFunctions = await protectedFunctions();
    // Emulate the installed pre-review column shape without altering any function body.
    await db.exec('alter table language_private.revisions drop column review_evidence cascade');
    const storageSql = fs.readFileSync('supabase/candidates/c02-language-release/storage.sql', 'utf8');
    await check('Interrupted additive installation rolls back its role, schema, tables and review column together', async () => {
      assert.match(storageSql, /\ncommit;\s*$/);
      await assert.rejects(() => db.exec(storageSql.replace(/\ncommit;\s*$/, '\nselect 1/0;\ncommit;')));
      await db.exec('rollback');
      assert.equal((await sql("select to_regnamespace('language_release_private') ns"))[0].ns, null);
      assert.equal((await sql("select count(*)::int n from pg_roles where rolname='language_release_executor'"))[0].n, 0);
      assert.equal((await sql("select count(*)::int n from pg_attribute where attrelid='language_private.revisions'::regclass and attname='review_evidence' and not attisdropped"))[0].n, 0);
      assert.deepEqual(await protectedFunctions(), beforeFunctions);
    });
    await check('Additive schema restores only the missing review column and creates an entirely disabled private store', async () => {
      await db.exec(storageSql);
      assert.deepEqual(await protectedFunctions(), beforeFunctions);
      assert.equal((await sql("select count(*)::int n from pg_tables where schemaname='language_release_private'"))[0].n, 7);
      assert.equal((await sql('select count(*)::int n from language_release_private.scopes'))[0].n, 0);
      const executor = (await sql("select rolcanlogin,rolsuper,rolbypassrls from pg_roles where rolname='language_release_executor'"))[0];
      assert.deepEqual(executor, { rolcanlogin: false, rolsuper: false, rolbypassrls: false });
      assert.equal((await sql("select count(*)::int n from pg_auth_members where roleid=(select oid from pg_roles where rolname='language_release_executor')"))[0].n, 0);
    });
    await sql('insert into language_release_private.scopes(scope,build) values($1,$2::jsonb)', [build.scope, JSON.stringify(build)]);
    await sql('insert into language_release_private.heads(scope,value) values($1,$2::jsonb)', [build.scope,
      JSON.stringify({ sequence: 0, release: { scope: build.scope, active: null, fallback: null } })]);
    await sql('insert into language_private.catalog_versions(id,locale,catalog_hash,mapping_hash,entries) values($1,$2,$3,$4,$5::jsonb)',
      [id(10), base.locale, base.catalogHash, base.mappingHash, JSON.stringify({ [textId]: { source: build.sources[0], translation: build.sources[0],
        reviewReady: true, reviewOnly: false, reviewClass: 'auth' } })]);
    await sql('insert into language_private.registry(locale,catalog_id,draft_enabled) values($1,$2,true)', [base.locale, id(10)]);
    const first = await submit('First {{name}}'), firstUpload = upload(first);
    await check('Default-off store blocks even a verified existing administrator', async () => {
      await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE');
    });
    await check('Anon, authenticated and service_role have no private table, function or role access', async () => {
      for (const clientRole of ['anon','authenticated','service_role']) {
        await db.exec(`set role ${clientRole}`);
        try {
          for (const query of ["select * from language_release_private.evidence", "select language_release_private.lock_scope('x')",
            'insert into language_release_private.scopes values(null,null,true)', 'set role language_release_executor']) {
            if (query === 'set role language_release_executor') continue; // A superuser SET ROLE fixture can switch again; membership is checked independently.
            await assert.rejects(() => db.query(query), error => error.code === '42501');
          }
        } finally { await db.exec('reset role'); }
      }
      assert.ok((await sql("select relrowsecurity from pg_class where relnamespace='language_release_private'::regnamespace and relkind='r'")).every(row => row.relrowsecurity));
    });
    await db.exec('update language_release_private.scopes set enabled=true');
    await check('An owner/superuser connection is rejected instead of bypassing private execution privileges', async () => {
      role = 'postgres'; await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE'); role = 'language_release_executor';
    });
    await check('Expired or rejected verified sessions cannot acquire or write through the store', async () => {
      const before = statements.length; expired = true; await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE'); expired = false;
      rejectedAuth = true; await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE'); rejectedAuth = false;
      emptyActor = true; await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE'); emptyActor = false;
      assert.equal(statements.length, before);
    });
    await check('Current role/status, synthetic and deleted-profile checks remain enforced by the unchanged admin guard', async () => {
      for (const assignment of ["role='user'", "status='suspended'", 'is_synthetic_user=true', 'deleted_at=now()']) {
        await db.exec(`update public.profiles set ${assignment}`); await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE');
        await db.exec("update public.profiles set role='super_admin',status='active',is_synthetic_user=false,deleted_at=null");
      }
    });
    await check('A separate AAL2 requirement in the existing guard is respected, never replaced by the new repository', async () => {
      const original = (await sql("select pg_get_functiondef('language_private.require_admin()'::regprocedure) definition"))[0].definition;
      const strict = original.replace('begin', "begin\n  if auth.jwt()->>'aal' is distinct from 'aal2' then raise exception 'AAL2_REQUIRED_FIXTURE'; end if;");
      assert.notEqual(strict, original); await db.exec(strict);
      try {
        await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE');
        aal = 'aal2';
        await adapter.repository.transact(build.scope, async tx => { assert.equal((await tx.authorize()).actorId, id(1)); });
      } finally { aal = 'aal1'; await db.exec(original); }
      assert.deepEqual(await protectedFunctions(), beforeFunctions);
    });
    await check('Evidence upload rejects empty/oversized bytes and binds the exact submitted revision/hash', async () => {
      for (const patch of [{ body: new Uint8Array() }, { body: new Uint8Array(10 * 1024 * 1024 + 1) }, { requestId: 'bad' },
        { reviewedRevision: 0 }, { snapshotHash: 'f'.repeat(64) }, { reviewedRevision: 1 }]) {
        await denied(() => adapter.retainEvidence({ ...firstUpload, ...patch }));
      }
    });
    await check('Failure after file insertion rolls back both blob and revision binding', async () => {
      fault = 'insert into language_release_private.evidence('; await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE'); fault = null;
    });
    await check('Rollback acknowledgement failure discards the connection and never retries the operation', async () => {
      fault = 'insert into language_release_private.evidence('; failRollback = true;
      await denied(() => adapter.retainEvidence(firstUpload), 'RELEASE_UNAVAILABLE');
      assert.equal(discarded.at(-1), true); fault = null; failRollback = false;
    });
    await check('Retained evidence is byte-identical, private, idempotent and cannot be rebound under the same request', async () => {
      const receipt = await adapter.retainEvidence(firstUpload); assert.deepEqual(receipt, { sha256: documentHash, bytes: body.length, replayed: false });
      const before = await snapshot(); assert.equal((await adapter.retainEvidence(firstUpload)).replayed, true); assert.deepEqual(await snapshot(), before);
      await denied(() => adapter.retainEvidence({ ...firstUpload, body: new TextEncoder().encode('different') }), 'IDEMPOTENCY_CONFLICT');
      assert.deepEqual(new Uint8Array((await sql('select body from language_release_private.evidence'))[0].body), body);
    });
    await check('Row policies isolate another build scope even from the trusted executor connection', async () => {
      const foreign = { ...build, scope: 'e'.repeat(64) };
      await sql('insert into language_release_private.scopes(scope,build,enabled) values($1,$2::jsonb,true)', [foreign.scope, JSON.stringify(foreign)]);
      await sql('insert into language_release_private.evidence(scope,sha256,body,created_by) values($1,$2,$3,$4)', [foreign.scope, documentHash, body, id(1)]);
      await adapter.repository.transact(build.scope, async tx => {
        await tx.authorize(); const rows = await sql('select scope from language_release_private.evidence');
        assert.deepEqual(rows, [{ scope: build.scope }]);
      });
      const before = await snapshot();
      await assert.rejects(() => adapter.repository.transact(build.scope, async tx => {
        await tx.authorize();
        await sql('insert into language_release_private.evidence(scope,sha256,body,created_by) values($1,$2,$3,$4)',
          [foreign.scope, sha(new Uint8Array([1])), new Uint8Array([1]), id(1)]);
      }), { message: 'RELEASE_UNAVAILABLE' });
      assert.deepEqual(await snapshot(), before);
    });
    const firstApproved = await approve(first);
    const activation = releaseCommand('activate', { draftId: first.draftId, revision: firstApproved.revision });
    await check('File retained for one revision does not satisfy another draft using the same proof hash', async () => {
      const other = await submit('Other {{name}}'), approved = await approve(other);
      await denied(() => send(releaseCommand('activate', { draftId: other.draftId, revision: approved.revision })), 'EVIDENCE_UNAVAILABLE');
    });
    await check('Expired source registry and mismatched pinned build prevent persistence', async () => {
      await db.exec('update language_private.registry set draft_enabled=false');
      try { await denied(() => send(activation), 'STALE_SOURCE'); }
      finally { await db.exec('update language_private.registry set draft_enabled=true'); }
      const mismatch = createPostgresLanguageRepository({ ...build, fontId: 'different-font' }, { pool,
        authenticate: async () => ({ subject: id(1), role: 'authenticated', expiresAt: Date.now()/1000+3600 }), sha256: async value => sha(value) });
      await denied(() => mismatch.repository.transact(build.scope, tx => tx.authorize()), 'STALE_SOURCE');
    });
    await check('Artifact, audit, head and receipt failures all roll back the actual repository transaction', async () => {
      for (const statement of ['insert into language_release_private.artifacts(', 'insert into language_release_private.audit(',
        'update language_release_private.heads set', 'insert into language_release_private.receipts(']) {
        fault = statement; await denied(() => send(activation), 'RELEASE_UNAVAILABLE');
      } fault = null;
    });
    await check('A mismatched audit/receipt/head is rejected at commit and rolls back every write', async () => {
      corruptAudit = true; await denied(() => send(activation), 'RELEASE_UNAVAILABLE');
      assert.equal(discarded.at(-1), true); corruptAudit = false;
    });
    let active;
    await check('Actual SQL adapter commits reviewed artifact, audit, head and receipt atomically', async () => {
      active = await send(activation); assert.equal(active.result.sequence, 1);
      for (const table of ['artifacts','audit','receipts']) assert.equal((await sql(`select count(*)::int n from language_release_private.${table}`))[0].n, 1);
      assert.ok(!(await sql('select artifact from language_release_private.artifacts'))[0].artifact.body.includes('PRIVATE'));
    });
    await check('Committed packages, private evidence and exact request replay survive closing and reopening the disk database', async () => {
      const before = await snapshot(); await db.close(); db = new PGlite(dataDir);
      assert.deepEqual(await snapshot(), before);
      const replay = await send(activation); assert.equal(replay.replayed, true); assert.deepEqual(replay.result, active.result);
      assert.deepEqual(await snapshot(), before);
    });
    await check('Database constraints deny orphan head advances and audit entries without receipts', async () => {
      const before = await snapshot();
      await assert.rejects(() => db.query("update language_release_private.heads set value=jsonb_set(value,'{sequence}','2'::jsonb)"));
      await assert.rejects(() => db.query(`insert into language_release_private.audit(scope,sequence,actor_id,request_id,event)
        select scope,2,actor_id,'${id(900)}',jsonb_set(jsonb_set(event,'{sequence}','2'),'{requestId}',to_jsonb('${id(900)}'::text)) from language_release_private.audit`));
      assert.deepEqual(await snapshot(), before);
    });
    await check('Immutable history and build identity reject owner-side accidental edits', async () => {
      const before = await snapshot();
      for (const table of ['evidence','evidence_bindings','artifacts','audit','receipts']) {
        await assert.rejects(() => db.query(`delete from language_release_private.${table}`), { message: 'IMMUTABLE_HISTORY' });
      }
      await assert.rejects(() => db.query("update language_release_private.scopes set build=jsonb_set(build,'{appVersion}','\"2.0.0\"')"), { message: 'IMMUTABLE_BUILD' });
      assert.deepEqual(await snapshot(), before);
    });
    await check('Malformed/null-metadata artifacts and incorrect content-addressed evidence are refused by SQL', async () => {
      const before = await snapshot();
      await assert.rejects(() => sql('insert into language_release_private.artifacts(scope,sha256,artifact) values($1,$2,$3::jsonb)',
        [build.scope, 'f'.repeat(64), JSON.stringify({ scope: build.scope })]));
      await assert.rejects(() => sql('insert into language_release_private.evidence(scope,sha256,body,created_by) values($1,$2,$3,$4)',
        [build.scope, 'f'.repeat(64), body, id(1)]));
      assert.deepEqual(await snapshot(), before);
    });
    const second = await submit('Second {{name}}'); await adapter.retainEvidence(upload(second)); const secondApproved = await approve(second);
    const activateSecond = releaseCommand('activate', { expectedSequence: 1, draftId: second.draftId, revision: secondApproved.revision });
    await check('Same-sequence concurrent requests commit one winner through a serialized connection fixture', async () => {
      const results = await Promise.allSettled([send(activateSecond), send({ ...activateSecond, requestId: id(serial++) })]);
      assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
      assert.equal(results.find(row => row.status === 'rejected').reason.message, 'RELEASE_CONFLICT');
    });
    await check('Rollback rechecks bound evidence through SQL and clears the rejected version as fallback', async () => {
      const result = await send(releaseCommand('rollback', { expectedSequence: 2, targetSha256: active.result.release.active.sha256 }));
      assert.equal(result.result.sequence, 3); assert.equal(result.result.release.active.version, 1); assert.equal(result.result.release.fallback, null);
    });
    await check('Lost commit acknowledgement discards the connection and exact replay proves only one committed transition', async () => {
      const cmd = releaseCommand('bundled', { expectedSequence: 3 }); lostCommit = true;
      await assert.rejects(() => send(cmd), { message: 'RELEASE_UNAVAILABLE' }); assert.equal(discarded.at(-1), true);
      const before = await snapshot(), replay = await send(cmd); assert.equal(replay.replayed, true);
      assert.equal(replay.head.sequence, 4); assert.deepEqual(await snapshot(), before);
    });
    await check('HTTP evidence, current state, activation and replay connect to the real SQL repository with verified fixture Auth', async () => {
      const authOrigin = 'https://auth.fixture.invalid', adminOrigin = 'https://admin.fixture.invalid';
      const claims = { sub: id(1), role: 'authenticated', iss: `${authOrigin}/auth/v1`, aud: 'authenticated', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3600 };
      const token = `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.fixture`;
      const verify = createLanguageSessionVerifier({ authOrigin, publicKey: 'fixture-public-key' }, async () =>
        new Response(JSON.stringify({ id: id(1) }), { headers: { 'Content-Type': 'application/json' } }));
      const http = createLanguageReleaseGateway(build, { enabled: true, adminOrigin, basePath: '/release' }, {
        verify, sha256: async value => sha(value), connect: actor => {
          const stored = createPostgresLanguageRepository(build, { pool, sha256: async value => sha(value), authenticate: async () => actor });
          return { execute: createLanguageReleaseCandidate(build, stored.repository), retainEvidence: stored.retainEvidence,
            readState: () => stored.repository.transact(build.scope, async tx => { await tx.authorize(); return tx.readRelease(); }) };
        },
      });
      const call = (endpoint, payload, headers = {}) => http(new Request(`https://server.fixture.invalid/release/${endpoint}`, {
        method: 'POST', body: payload, headers: { Authorization: `Bearer ${token}`, Origin: adminOrigin, 'Content-Type': 'application/json', ...headers },
      }));
      const pending = await submit('HTTP {{name}}'), meta = { ...upload(pending), scope: build.scope, sha256: documentHash }; delete meta.body;
      const retained = await call('evidence', body, { 'Content-Type': 'application/octet-stream', 'X-Language-Evidence': JSON.stringify(meta) });
      assert.equal(retained.status, 200); assert.deepEqual(await retained.json(), { ...meta, bytes: body.byteLength, replayed: false });
      const approved = await approve(pending);
      const current = await call('state', JSON.stringify({ format: 'kurdlove.language-release-state.v1', scope: build.scope }));
      assert.equal(current.status, 200); assert.equal((await current.json()).head.sequence, 4);
      const cmd = releaseCommand('activate', { expectedSequence: 4, draftId: pending.draftId, revision: approved.revision });
      const response = await call('command', JSON.stringify(cmd)); assert.equal(response.status, 200);
      const receipt = await response.json(); assert.equal(receipt.head.sequence, 5); assert.equal(receipt.replayed, false);
      const before = await snapshot(), replay = await call('command', JSON.stringify(cmd));
      assert.equal((await replay.json()).replayed, true); assert.deepEqual(await snapshot(), before);
      assert.ok(!JSON.stringify(receipt).includes('PRIVATE')); assert.ok(!Object.hasOwn(receipt, 'intent'));
    });
    await check('A disabled scope blocks receipt replay without changing stored history', async () => {
      await db.exec('update language_release_private.scopes set enabled=false'); await denied(() => send(activation), 'RELEASE_UNAVAILABLE');
    });
    await check('Connection-start failure and unauthorised direct port calls discard or roll back without data change', async () => {
      fault = 'begin isolation'; await denied(() => send(activation), 'RELEASE_UNAVAILABLE'); fault = null;
      assert.equal(discarded.at(-1), true);
      await denied(() => adapter.repository.transact(build.scope, tx => tx.readRelease()), 'RELEASE_UNAVAILABLE');
    });
    await check('Repeating the additive installation stops without replacing existing storage or security functions', async () => {
      const before = await snapshot(); await assert.rejects(() => db.exec(storageSql)); await db.exec('rollback');
      assert.deepEqual(await snapshot(), before); assert.deepEqual(await protectedFunctions(), beforeFunctions);
    });
    await check('Transaction uses bounded waits, parameterized claims and the existing guard; no public endpoint is registered', () => {
      assert.ok(statements.includes("set local lock_timeout='3s'")); assert.ok(statements.includes("set local statement_timeout='10s'"));
      assert.ok(statements.includes("select set_config('request.jwt.claims',$1,true)"));
      assert.ok(!statements.some(text => text.includes(id(1))));
      assert.ok(!fs.existsSync('supabase/functions/admin-language-release/index.ts'));
      const stage = require('./master-scan-runner.cjs').stages.find(row => row.id === 'language_release_storage');
      assert.equal(stage.risk, 'local');
    });
  } finally {
    await db.close();
    const report = { generatedAt: new Date().toISOString(), status: checks.some(row => row.status === 'FAIL') ? 'FAIL' : 'PASS',
      scope: 'Local disk-backed PGlite, synthetic rows, serialized connection fixture. No Auth account, staging connection or production concurrency claim.',
      checks, sourceHashes: Object.fromEntries([...loaded.keys(), __filename, path.join(root, 'supabase/candidates/c02-language-release/storage.sql'),
        path.join(root, 'supabase/candidates/c02-language-drafts/schema.sql'), path.join(root, 'scripts/master-scan-runner.cjs')]
        .map(file => [path.relative(root, file).replaceAll('\\','/'), sha(fs.readFileSync(file))])) };
    if (out) { fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, 'storage-results.json'), JSON.stringify(report, null, 2) + '\n'); }
    console.log(JSON.stringify({ passed: checks.filter(row => row.status === 'PASS').length, failed: checks.filter(row => row.status === 'FAIL').length, report: out }));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
