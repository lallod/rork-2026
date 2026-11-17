const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { evaluate, ts } = require('./lib/isolated-source-test.cjs');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const functions = new Map();
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name) functions.set(node.name.text, node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
const selected = ['moderateReport', 'buildReportCategoryChoices'];
const code = selected.map(name => functions.get(name)).join('\n');
const normal = value => JSON.parse(JSON.stringify(value));

function fixture(overrides = {}) {
  const calls = [], states = [], version = { current: 1 };
  const globals = {
    selectedReportId: 'report-qa', detailLoadVersionRef: version, adminSupabase: {},
    runModeration: async (...args) => { calls.push(['moderate', ...normal(args)]); return true; },
    loadDashboard: async () => { calls.push(['dashboard']); },
    fetchReportDetail: async (_, id) => { calls.push(['detail', id]); return { report: { id, status: 'rejected' }, relatedActions: ['saved-audit'] }; },
    setActionBusyId: value => states.push(['busy', value]),
    setStatus: value => states.push(['status', value]),
    setReportDetail: value => states.push(['detail', value]),
    setIsLoadingReportDetail: value => states.push(['loading', value]),
    toChoiceLabel: value => value.replaceAll('_', ' '),
    ...overrides,
  };
  const handlers = evaluate(`${code}\nexport {${selected.join(',')}};`, filename, { globals });
  return { ...handlers, calls, states, version };
}

async function tests() {
  const results = [];
  async function check(name, run) {
    try { await run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  await check('cancel leaves current detail and dashboard untouched', async () => {
    const f = fixture({ runModeration: async () => false });
    await f.moderateReport('report-qa', 'rejected');
    assert.deepEqual(f.calls, []); assert.deepEqual(f.states, []);
  });
  await check('confirmed report reloads queue and matching detail with audit', async () => {
    const f = fixture(); await f.moderateReport('report-qa', 'rejected', 'QA resolution');
    assert.equal(f.calls[0][1], 'report');
    assert.deepEqual(f.calls[0][2], { reportId: 'report-qa', status: 'rejected', resolutionNote: 'QA resolution' });
    assert.deepEqual(f.calls.slice(1), [['dashboard'], ['detail', 'report-qa']]);
    assert.equal(f.states.find(([key]) => key === 'detail')[1], null);
    assert.equal(f.states.filter(([key]) => key === 'detail').at(-1)[1].report.status, 'rejected');
    assert.deepEqual(f.states.filter(([key]) => key === 'loading'), [['loading', true], ['loading', false]]);
  });
  for (const selectedReportId of [null, 'other-report']) {
    await check(`list action does not open or replace ${selectedReportId || 'closed'} detail`, async () => {
      const f = fixture({ selectedReportId }); await f.moderateReport('report-qa', 'approved');
      assert.deepEqual(f.calls.slice(1), [['dashboard']]);
      assert.equal(f.states.some(([key]) => ['detail', 'loading'].includes(key)), false);
    });
  }
  await check('detail closed during confirmation is not reopened', async () => {
    const ref = { current: 1 };
    const f = fixture({ detailLoadVersionRef: ref, runModeration: async () => { ref.current++; return true; } });
    await f.moderateReport('report-qa', 'rejected');
    assert.deepEqual(f.calls, [['dashboard']]);
    assert.equal(f.states.some(([key]) => ['detail', 'loading'].includes(key)), false);
  });
  await check('navigation while dashboard refreshes prevents old detail fetch', async () => {
    const ref = { current: 1 };
    const f = fixture({ detailLoadVersionRef: ref, loadDashboard: async () => { ref.current++; } });
    await f.moderateReport('report-qa', 'rejected');
    assert.equal(f.calls.some(([key]) => key === 'detail'), false);
    assert.deepEqual(f.states.filter(([key]) => key === 'detail'), [['detail', null]]);
    assert.deepEqual(f.states.filter(([key]) => key === 'loading'), [['loading', true]]);
  });
  await check('late detail response cannot overwrite a newly opened drawer', async () => {
    const ref = { current: 1 };
    const f = fixture({ detailLoadVersionRef: ref, fetchReportDetail: async () => { ref.current++; return { report: { status: 'rejected' } }; } });
    await f.moderateReport('report-qa', 'rejected');
    assert.deepEqual(f.states.filter(([key]) => key === 'detail'), [['detail', null]]);
    assert.deepEqual(f.states.filter(([key]) => key === 'loading'), [['loading', true]]);
  });
  for (const failing of ['fetchReportDetail', 'loadDashboard']) {
    await check(`${failing} failure clears stale data and keeps a confirmed-action warning`, async () => {
      const f = fixture({ [failing]: async () => { throw Error('offline'); } });
      await f.moderateReport('report-qa', 'rejected');
      assert.deepEqual(f.states.filter(([key]) => key === 'detail'), [['detail', null]]);
      assert.ok(f.states.some(([key, value]) => key === 'status' && /confirmed.*could not be refreshed/.test(value)));
      assert.deepEqual(f.states.filter(([key]) => key === 'loading').at(-1), ['loading', false]);
      assert.equal(f.calls.filter(([key]) => key === 'moderate').length, 1);
    });
  }
  const rows = [{ slug: 'impersonation', label: 'Fake profile', active: true }, { slug: 'spam', label: null, active: true },
    { slug: 'legacy', label: 'Legacy category', active: false }];
  await check('report choices use loaded category slugs and labels, not generic content categories', () => {
    assert.deepEqual(normal(fixture().buildReportCategoryChoices(rows, 'spam')), [
      { value: 'impersonation', label: 'Fake profile' }, { value: 'spam', label: 'spam' },
    ]);
  });
  await check('current inactive category is retained without offering other inactive categories', () => {
    assert.equal(fixture().buildReportCategoryChoices(rows, 'legacy').at(-1).value, 'legacy');
  });
  await check('missing category master data preserves only the stored value', () => {
    assert.deepEqual(normal(fixture().buildReportCategoryChoices([], 'old_category')), [{ value: 'old_category', label: 'old category' }]);
    assert.deepEqual(normal(fixture().buildReportCategoryChoices([], '')), []);
  });
  await check('drawer passes report-specific choices through the shared editor', () => {
    assert.match(functions.get('ReportDetailDrawer'), /choicesByField=\{\{ category: buildReportCategoryChoices\(reportCategories, stringValue\(detail\.report\.category\)\) \}\}/);
    assert.match(functions.get('AdminContentDataEditor'), /choicesByField=\{choicesByField\}/);
    assert.match(functions.get('AdminStructuredDraftEditor'), /choicesByField\[field\] \?\? getStaticEditableChoiceOptions\(field\)/);
  });
  const summary = { taskId: 'C03', scope: 'isolated source checks; no database, browser session or provider calls',
    passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, results };
  const out = path.resolve('docs/verification/c03-report-queue-2026-10-20/local-checks.json');
  fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed) process.exitCode = 1;
}

async function serve() {
  const esbuild = require('esbuild'), http = require('node:http');
  const entry = `import React,{useState,useRef}from'react';import{createRoot}from'react-dom/client';
function toChoiceLabel(v){return v.replaceAll('_',' ')}
${functions.get('buildReportCategoryChoices')}
function App(){const[report,setReportDetail]=useState({report:{status:'pending'},relatedActions:[]}),[loading,setIsLoadingReportDetail]=useState(false),
[busy,setActionBusyId]=useState(null),[status,setStatus]=useState(''),[queue,setQueue]=useState('pending'),[failure,setFailure]=useState(false);
const selectedReportId='report-qa',detailLoadVersionRef=useRef(1),adminSupabase={};
const runModeration=async()=>true;const loadDashboard=async()=>setQueue('rejected');
const fetchReportDetail=async()=>{if(failure)throw Error('offline');return{report:{status:'rejected'},relatedActions:['One saved QA audit']}};
${functions.get('moderateReport')}
const categories=buildReportCategoryChoices([{slug:'impersonation',label:'Fake profile or impersonation',active:true},{slug:'harassment',label:'Harassment or hate',active:true},{slug:'other',label:'Other safety concern',active:true}],'other');
return <main><h1>C03 isolated report review</h1><p>Local source fixture. No staging request or account access.</p><p role='status'>{status}</p><section><h2>Report queue</h2><p>{queue}</p></section><section aria-label='Report detail'><h2>Report detail</h2><p>{loading?'Loading report':report?.report.status||'No report detail loaded'}</p>{report?.relatedActions.map(a=><p key={a}>{a}</p>)}
<label>Category<select defaultValue='other'>{categories.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}</select></label></section>
<label><input type='checkbox' checked={failure} onChange={e=>setFailure(e.target.checked)}/>Simulate detail network failure</label><button disabled={Boolean(busy)} onClick={()=>moderateReport('report-qa','rejected')}>Reject fixture report</button></main>};createRoot(document.getElementById('root')).render(<App/>);`;
  const build = await esbuild.build({ stdin: { contents: entry, resolveDir: path.resolve('apps/web'), loader: 'tsx' },
    bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' } });
  const html = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px/1.5 system-ui;color:#202631;background:#f5f6f8;margin:0}main{max-width:800px;margin:auto;padding:24px}h1{font-size:24px}h2{font-size:18px}section{padding:16px 0;border-top:1px solid #ccd0d8}button,select{min-height:44px;font:inherit;margin:8px;padding:8px}label{display:block}button{background:#225b44;color:white;border:0;border-radius:6px}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>';
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/' || req.url === '/fixture.js' ? 200 : 404, { 'Content-Type': req.url === '/' ? 'text/html' : 'text/javascript',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'" });
    res.end(req.url === '/' ? html : req.url === '/fixture.js' ? build.outputFiles[0].contents : 'Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  console.log(`C03 fixture: http://127.0.0.1:${server.address().port}`);
  setTimeout(() => server.close(() => process.exit(0)), 180000);
}

(process.argv.includes('--serve') ? serve() : tests()).catch(error => { console.error(error.message); process.exitCode = 1; });
