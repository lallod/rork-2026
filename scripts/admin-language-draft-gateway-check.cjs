const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = 'supabase/candidates/c02-language-drafts/';
const contractPath = 'packages/shared/src/languageDraftContract.ts';
const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); } }
function load(file, imports = {}, globals = {}) {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
  const value = { exports: {} };
  new Function('module','exports','require',...Object.keys(globals),compiled.outputText)(value,value.exports,
    key => { assert.ok(Object.hasOwn(imports,key), `Unmocked import ${key}`); return imports[key]; },...Object.values(globals));
  return value.exports;
}
const contract = load(contractPath);
const factory = load(root + 'gateway.ts', { '../../../packages/shared/src/languageDraftContract.ts': contract });
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const payload = { format: contract.LANGUAGE_DRAFT_FORMAT, requestId: id(1), operation: 'create',
  base: { locale: 'ckb-IQ', catalogHash: 'a'.repeat(64), mappingHash: 'b'.repeat(64) },
  changes: [{ id: `runtime.${'c'.repeat(64)}`, field: 'comment', value: '\u0626\u06ce\u0645\u06d5\u200c' }] };
const receipt = () => ({ requestId: id(1), originalRequestId: id(1), replayed: false,
  result: { draftId: id(2), revision: 1, state: 'draft', snapshotHash: 'd'.repeat(64), committedAt: '2026-10-04T21:00:00+00:00',
    auditId: id(3), operation: 'create', intentHash: 'e'.repeat(64) }, head: { revision: 1, state: 'draft' } });
const request = (body = JSON.stringify(payload), init = {}) => new Request('https://fixture.invalid/language-drafts',
  { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, ...init });
function setup(overrides = {}, selectedFactory = factory) {
  const calls = [];
  const handle = selectedFactory.createLanguageDraftHandler({ authorize: async req => {
    calls.push({ type: 'authorize', method: req.method });
    if (overrides.denied) return { status: overrides.denied };
    return { execute: async command => { calls.push({ type: 'execute', command });
      if (overrides.throw) throw new Error('private internal exception');
      return { data: overrides.data ? overrides.data() : receipt(), error: overrides.error || null }; } };
  } });
  return { handle, calls };
}
async function expectStatus(instance, req, status, code) {
  const response = await instance.handle(req); assert.equal(response.status,status);
  assert.equal(response.headers.get('cache-control'),'no-store');
  if (code) assert.deepEqual(await response.json(), { error: code });
  return response;
}

async function main() {
  await check('Gateway and shared contract pass strict TypeScript without emission', () => {
    const program = ts.createProgram([root + 'gateway.ts'], { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler, allowImportingTsExtensions: true, strict: true, noEmit: true, skipLibCheck: true });
    const errors = ts.getPreEmitDiagnostics(program).filter(item => item.category === ts.DiagnosticCategory.Error);
    assert.deepEqual(errors.map(item => ts.flattenDiagnosticMessageText(item.messageText,'\n')), []);
  });
  await check('Successful JSON passes only decoded fields and returns a private no-store receipt', async () => {
    const state = setup(); const response = await expectStatus(state,request(),200);
    assert.deepEqual(await response.json(),receipt()); assert.deepEqual(state.calls[1].command,payload);
  });
  await check('OPTIONS and unsupported methods cannot reach authorization or SQL', async () => {
    const state = setup();
    assert.equal((await state.handle(new Request('https://fixture.invalid/', { method: 'OPTIONS' }))).status,204);
    await expectStatus(state,new Request('https://fixture.invalid/'),405,'METHOD_NOT_ALLOWED'); assert.equal(state.calls.length,0);
  });
  for (const status of [401,403]) await check(`Denied identity ${status} does not read a body or execute SQL`, async () => {
    const state = setup({ denied: status });
    await expectStatus(state,request('not-json'),status,status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN');
    assert.equal(state.calls.length,1);
  });
  await check('Unsupported content types and malformed/forged JSON cannot reach SQL', async () => {
    for (const req of [request('text',{ headers: { 'Content-Type': 'text/plain' } }),
      request('{broken'),request(JSON.stringify({ ...payload, actorId: id(8) }))]) {
      const state = setup(); const response = await state.handle(req); assert.ok([400,415].includes(response.status));
      assert.equal(state.calls.length,1);
    }
  });
  await check('Oversized Content-Length is rejected before body parsing', async () => {
    const state = setup(); await expectStatus(state,request(undefined,{ headers: { 'Content-Type': 'application/json', 'Content-Length': '4194305' } }),413,'REQUEST_TOO_LARGE');
    assert.equal(state.calls.length,1);
  });
  await check('Streamed bytes enforce size even when the client lies about Content-Length', async () => {
    const state = setup(); let cancelled = false;
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(4194305)); }, cancel() { cancelled = true; } });
    await expectStatus(state,request(stream,{ duplex: 'half', headers: { 'Content-Type': 'application/json', 'Content-Length': '1' } }),413,'REQUEST_TOO_LARGE');
    assert.equal(cancelled,true); assert.equal(state.calls.length,1);
  });
  await check('Split multibyte Sorani characters survive streamed UTF-8 decoding', async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(payload)); let index = 0;
    const stream = new ReadableStream({ pull(controller) { if (index === bytes.length) controller.close(); else controller.enqueue(bytes.slice(index,index += 1)); } });
    const state = setup(); await expectStatus(state,request(stream,{ duplex: 'half' }),200);
    assert.equal(state.calls[1].command.changes[0].value,payload.changes[0].value);
  });
  await check('Invalid UTF-8 is rejected rather than replaced in translation text', async () => {
    const state = setup(); await expectStatus(state,request(new Uint8Array([0xff,0xfe])),400,'INVALID_REQUEST'); assert.equal(state.calls.length,1);
  });
  await check('Already-aborted and mid-stream cancelled requests never execute SQL', async () => {
    for (const early of [true,false]) {
      const controller = new AbortController(); const state = setup();
      const stream = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{')); } });
      if (early) controller.abort();
      const running = expectStatus(state,request(stream,{ duplex: 'half', signal: controller.signal }),499,'REQUEST_CANCELLED');
      if (!early) setTimeout(() => controller.abort(),5);
      await running; assert.equal(state.calls.length,1);
    }
  });
  await check('Slow body times out at the configured boundary and cancels the stream', async () => {
    const timedFactory = load(root + 'gateway.ts', { '../../../packages/shared/src/languageDraftContract.ts': contract }, {
      setTimeout: (fn, delay) => { assert.equal(delay,15000); return setTimeout(fn,5); }, clearTimeout,
    });
    const state = setup({},timedFactory); let cancelled = false;
    const stream = new ReadableStream({ cancel() { cancelled = true; } });
    await expectStatus(state,request(stream,{ duplex: 'half' }),408,'REQUEST_TIMEOUT');
    assert.equal(cancelled,true); assert.equal(state.calls.length,1);
  });
  for (const [status,message] of [[409,'REVISION_CONFLICT'],[409,'IDEMPOTENCY_CONFLICT'],[409,'REVIEW_SNAPSHOT_CONFLICT'],[422,'REVIEW_NOT_READY'],[422,'REVIEW_EVIDENCE_INVALID'],[429,'RATE_LIMITED'],[503,'DRAFT_UNAVAILABLE']]) {
    await check(`Controlled SQL error ${message} is mapped without raw details`, async () => {
      await expectStatus(setup({ error: { code: `PT${status}`, message, details: 'private details' } }),request(),status,message);
    });
  }
  await check('Unexpected SQL, transport and malformed receipt errors never expose internal details', async () => {
    for (const config of [{ error: { code: '23505', message: 'private details' } }, { error: { code: '42501', message: 'FORBIDDEN' } },
      { throw: true }, { data: () => ({ privateText: 'secret' }) }, { data: () => ({ ...receipt(), requestId: id(99) }) },
      { data: () => ({ ...receipt(), result: { ...receipt().result, operation: 'archive' } }) }]) {
      await expectStatus(setup(config),request(),503,'DRAFT_UNAVAILABLE');
    }
  });
  await check('Receipt projection drops extra server fields and separates historical result/current head', async () => {
    const data = () => ({ ...receipt(), replayed: true, head: { revision: 3, state: 'archived', private: 'not returned' },
      private: 'not returned', result: { ...receipt().result, private: 'not returned' } });
    const response = await expectStatus(setup({ data }),request(),200);
    const body = await response.json(); assert.equal(JSON.stringify(body).includes('not returned'),false);
    assert.equal(body.result.revision,1); assert.equal(body.head.revision,3);
  });
  await check('Edit and archive receipts must refer to the requested draft, not another valid ID', async () => {
    for (const operation of ['edit', 'archive']) {
      const command = operation === 'edit' ? { ...payload, operation, draftId: id(2), expectedRevision: 1 } :
        { format: payload.format, requestId: payload.requestId, operation, draftId: id(2), expectedRevision: 1, reason: 'Retain history' };
      const state = operation === 'archive' ? 'archived' : 'draft';
      const data = draftId => ({ ...receipt(), result: { ...receipt().result, operation, draftId, revision: 2, state }, head: { revision: 2, state } });
      await expectStatus(setup({ data: () => data(id(2)) }), request(JSON.stringify(command)), 200);
      await expectStatus(setup({ data: () => data(id(9)) }), request(JSON.stringify(command)), 503, 'DRAFT_UNAVAILABLE');
    }
  });
  await check('Candidate composition accepts password sessions while binding verified user, role, subject and expiry', async () => {
    let verified = true, userId = id(50); const calls = [];
    const candidate = load(root + 'handler.ts', {
      './gateway.ts': factory,
      '../../functions/_shared/supabase.ts': {
        requireActiveAdmin: async (_req,options) => { calls.push('verify'); assert.equal(options.superAdminOnly,true);
          return verified ? { user: { id: userId }, error: null } : { user: null, error: { status: 401 } }; },
        createAuthenticatedClient: req => { calls.push('user-client'); assert.ok(req.headers.get('authorization'));
          return { rpc: async (name,args) => { calls.push('rpc'); assert.equal(name,'admin_language_draft_command'); assert.deepEqual(args,{ payload }); return { data: receipt(),error: null }; } }; },
      },
    });
    const token = patch => ['invalid-test-header',Buffer.from(JSON.stringify({ sub: userId,aal: 'aal2',role: 'authenticated',exp: Math.floor(Date.now()/1000)+60,...patch })).toString('base64url'),'invalid-signature'].join('.');
    const run = patch => candidate.handleLanguageDraft(request(undefined,{ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token(patch)}` } }));
    for (const patch of [{ role: 'service_role' },{ sub: id(51) },{ exp: 0 },{ exp: '999999999999' }]) {
      calls.length = 0; assert.equal((await run(patch)).status,403); assert.deepEqual(calls,['verify']);
    }
    verified = false; calls.length = 0; assert.equal((await run({})).status,401); assert.deepEqual(calls,['verify']);
    verified = true;
    for (const patch of [{ aal: 'aal1' }, { aal: 'aal2' }, { aal: null }]) {
      calls.length = 0; assert.equal((await run(patch)).status,200); assert.deepEqual(calls,['verify','user-client','rpc']);
    }
  });
  await check('Trusted source bundle preserves both locales and every existing ID without enabling drafts', () => {
    const { createDraftCatalogBundle } = require('./admin-language-draft-catalog.cjs'); const bundle = createDraftCatalogBundle();
    assert.equal(bundle.localCandidateOnly,true); assert.deepEqual(bundle.locales.map(row => row.locale),['en-US','ckb-IQ']);
    for (const locale of bundle.locales) {
      assert.equal(locale.draftEnabled,false); assert.equal(Object.keys(locale.entries).length,4765);
      assert.ok(Object.values(locale.entries).every(row => row.reviewReady === false));
      assert.equal(Object.values(locale.entries).filter(row => row.reviewOnly).length,425);
    }
  });
  await check('Candidate is outside deploy roots and has no server listener or automatic installer', () => {
    assert.equal(fs.existsSync('supabase/functions/admin-language-drafts'),false);
    assert.ok(!fs.readFileSync(root+'handler.ts','utf8').includes('Deno.serve('));
    assert.ok(!fs.readFileSync('scripts/admin-language-draft-catalog.cjs','utf8').includes('createClient'));
  });
}
main().catch(error => results.push({ name: 'Suite execution',status: 'FAIL',detail: error.message })).finally(() => {
  const files = [contractPath,root+'gateway.ts',root+'handler.ts','scripts/admin-language-draft-catalog.cjs','scripts/admin-language-draft-gateway-check.cjs'];
  const report = { checkedAt: new Date().toISOString(), ok: results.every(row=>row.status==='PASS'), checks: results.length,
    scope: 'Real Request/Response and streamed body with injected authorization/RPC. No real JWT verification, network or Supabase writes.', results,
    sources: files.map(file => ({ file,sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') })) };
  const out = process.argv.indexOf('--out');
  if (out !== -1) { const target=process.argv[out+1];fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(report,null,2)+'\n'); }
  for(const row of results)console.log(`${row.status} ${row.name}${row.detail?': '+row.detail:''}`);
  console.log(JSON.stringify({ok:report.ok,checks:report.checks,scope:report.scope})); process.exitCode=report.ok?0:1;
});
