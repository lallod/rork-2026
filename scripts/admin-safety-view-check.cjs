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
const names = ['stringValue', 'buildSafetyRows', 'getStatusFilterOptions', 'formatFilterLabel', 'rowTypeText',
  'rowStatusText', 'rowSearchText', 'getFilteredSectionRows', 'AdminRowView', 'RowActions', 'statusTone'];
const code = names.map(name => {
  assert.ok(functions.has(name), name);
  return functions.get(name);
}).join('\n');
const React = require('../apps/web/node_modules/react');
const compiled = ts.transpileModule(`${code}\nexport {${names.join(',')}};`, {
  fileName: filename, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
}).outputText;
const api = evaluate(compiled, filename, { globals: { React, getSectionIcon: () => 'Safety', formatDate: value => value || 'No date' } });
const normal = value => JSON.parse(JSON.stringify(value));
const deletedAt = '2026-10-20T00:00:00.000Z';
function rows(deleted_at) {
  return api.buildSafetyRows(
    [{ id: 'block-qa', blocker_id: 'member-a', blocked_id: 'member-b', deleted_at }],
    [{ viewer_id: 'member-a', hidden_user_id: 'member-b', deleted_at }],
    [{ user_id: 'member-a', post_id: 'post-qa', deleted_at }],
  );
}
function elements(tree) {
  if (tree == null || typeof tree === 'boolean') return [];
  if (Array.isArray(tree)) return tree.flatMap(elements);
  if (typeof tree !== 'object') return [tree];
  if (typeof tree.type === 'function') return elements(tree.type(tree.props));
  return [tree, ...elements(tree.props?.children)];
}
function propsFor(row) {
  const calls = [];
  return { section: 'safety', row, id: row.id, actionBusyId: null, calls,
    updateSafetyRow: value => calls.push(normal(value)), openUserDetail: id => calls.push(id), openPostDetail: id => calls.push(id) };
}
function tests() {
  const results = [];
  function check(name, run) {
    try { run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  check('safety filter offers only actual row states', () => assert.deepEqual(normal(api.getStatusFilterOptions('safety')), ['active', 'deactivated']));
  check('report and account filters remain unchanged', () => {
    assert.deepEqual(normal(api.getStatusFilterOptions('reports')), ['pending', 'approved', 'rejected', 'hidden', 'deleted']);
    assert.deepEqual(normal(api.getStatusFilterOptions('users')), ['incomplete', 'active', 'hidden', 'suspended', 'deleted']);
  });
  for (const deleted_at of [null, deletedAt]) {
    const state = deleted_at ? 'deactivated' : 'active';
    for (const row of rows(deleted_at)) {
      check(`${row.safety_type} preserves ${state} timestamp and status`, () => {
        assert.equal(row.deleted_at, deleted_at); assert.equal(row.status, state);
      });
      check(`${row.safety_type} ${state} selects correct command and target`, () => {
        const p = propsFor(row), buttons = elements(api.RowActions(p)).filter(x => x?.type === 'button');
        const action = buttons.at(-1), prefix = deleted_at ? 'Restore' : 'Deactivate';
        assert.equal(action.props.children, `${prefix} ${row.safety_type.replaceAll('_', ' ')}`);
        action.props.onClick();
        const command = `${deleted_at ? 'restore' : 'deactivate'}_${row.safety_type}`;
        const expected = row.safety_type === 'block' ? { blockId: row.id, action: command }
          : row.safety_type === 'profile_hide' ? { viewerId: 'member-a', hiddenUserId: 'member-b', action: command }
          : { userId: 'member-a', postId: 'post-qa', action: command };
        assert.deepEqual(p.calls, [expected]);
      });
    }
    check(`${state} filters combine with type and search`, () => {
      const all = [...rows(null), ...rows(deletedAt)];
      assert.equal(api.getFilteredSectionRows('safety', all, '', state, 'all').length, 3);
      assert.equal(api.getFilteredSectionRows('safety', all, 'post-qa', state, 'post_hide').length, 1);
      assert.equal(api.getFilteredSectionRows('safety', all, 'missing', state, 'all').length, 0);
    });
  }
  for (const row of rows(deletedAt)) {
    check(`${row.safety_type} row identifies actor and target instead of status as title`, () => {
      const p = propsFor({ ...row, primary_display_name: 'QA Sender', secondary_display_name: 'QA Recipient' });
      const tree = elements(api.AdminRowView(p));
      const title = tree.find(x => x?.type === 'strong').props.children;
      assert.equal(title, `${api.formatFilterLabel(row.safety_type)}: QA Sender`);
      const text = tree.filter(x => typeof x === 'string').join(' ');
      assert.ok(text.includes(row.safety_type === 'post_hide' ? 'Post: post-qa' : 'Member: QA Recipient'));
    });
    check(`${row.safety_type} row retains identity fallback and disables busy actions`, () => {
      const p = { ...propsFor(row), actionBusyId: row.id };
      const tree = elements(api.AdminRowView(p));
      assert.equal(tree.find(x => x?.type === 'strong').props.children, `${api.formatFilterLabel(row.safety_type)}: member-a`);
      assert.ok(tree.filter(x => x?.type === 'button').every(x => x.props.disabled));
    });
  }
  check('mapping leaves raw server rows untouched', () => {
    const input = [{ user_id: 'member-a', post_id: 'post-qa', deleted_at: deletedAt }], before = JSON.stringify(input);
    api.buildSafetyRows([], [], input); assert.equal(JSON.stringify(input), before);
  });
  const summary = { taskId: 'C03', scope: 'Actual source in isolated fixtures, no provider or database access',
    passed: results.filter(r => r.status === 'PASS').length, failed: results.filter(r => r.status === 'FAIL').length, results };
  const label = process.argv.includes('--baseline') ? 'local-before-fix' : 'local-checks';
  fs.writeFileSync(path.resolve(`docs/verification/c03-safety-queue-2026-10-20/${label}.json`), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed) process.exitCode = 1;
}
async function serve() {
  const esbuild = require('esbuild'), http = require('node:http');
  const entry = `import React,{useState}from'react';import{createRoot}from'react-dom/client';
const getSectionIcon=()=>null;const formatDate=v=>v||'No date';${code}
const fixtures=buildSafetyRows([{id:'qa-block',blocker_id:'member-a',blocked_id:'member-b'}],[{viewer_id:'member-a',hidden_user_id:'member-b',deleted_at:'2026-10-20'}],[{user_id:'member-a',post_id:'post-qa',deleted_at:'2026-10-20'}]).map(r=>({...r,primary_display_name:'QA Sender',secondary_display_name:'QA Recipient'}));
function App(){const[status,setStatus]=useState('all'),[type,setType]=useState('all'),[search,setSearch]=useState(''),[command,setCommand]=useState('');
const rows=getFilteredSectionRows('safety',fixtures,search,status,type);
return <main><h1>C03 isolated safety queue</h1><p>Local fixtures only. No staging actions.</p><label>Status<select value={status} onChange={e=>setStatus(e.target.value)}><option value='all'>All statuses</option>{getStatusFilterOptions('safety').map(s=><option key={s} value={s}>{formatFilterLabel(s)}</option>)}</select></label><label>Type<select value={type} onChange={e=>setType(e.target.value)}><option value='all'>All types</option>{['block','profile_hide','post_hide'].map(t=><option key={t} value={t}>{formatFilterLabel(t)}</option>)}</select></label><label>Search<input value={search} onChange={e=>setSearch(e.target.value)}/></label><p role='status'>{command}</p><p>{rows.length} rows</p>{rows.map(row=><AdminRowView key={row.id} section='safety' row={row} actionBusyId={null} updateSafetyRow={p=>setCommand(JSON.stringify(p))} openUserDetail={id=>setCommand(id)} openPostDetail={id=>setCommand(id)}/>)}</main>};createRoot(document.getElementById('root')).render(<App/>);`;
  const build = await esbuild.build({ stdin: { contents: entry, resolveDir: path.resolve('apps/web'), loader: 'tsx' }, bundle: true, write: false, format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' } });
  const html = '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px/1.5 system-ui;color:#202631;background:#f5f6f8;margin:0}main{max-width:900px;margin:auto;padding:24px}h1{font-size:24px}label{display:block}button,select,input{min-height:44px;font:inherit;margin:4px;padding:8px;max-width:100%}.admin-v2-row-shell{padding:20px 0;border-top:1px solid #ccd0d8}.admin-v2-row strong,.admin-v2-row span,.admin-v2-row small{display:block;overflow-wrap:anywhere}.admin-v2-row-pills{margin:10px 0}button{background:#225b44;color:white;border:0;border-radius:6px}p[role=status]{overflow-wrap:anywhere}</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>';
  const server = http.createServer((req, res) => {
    res.writeHead(req.url === '/' || req.url === '/fixture.js' ? 200 : 404, { 'Content-Type': req.url === '/' ? 'text/html' : 'text/javascript',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'" });
    res.end(req.url === '/' ? html : req.url === '/fixture.js' ? build.outputFiles[0].contents : 'Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  console.log(`C03 safety fixture: http://127.0.0.1:${server.address().port}`);
  setTimeout(() => server.close(() => process.exit(0)), 180000);
}
(process.argv.includes('--serve') ? serve() : Promise.resolve().then(tests)).catch(error => { console.error(error.message); process.exitCode = 1; });
