const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { ts } = require('./lib/isolated-source-test.cjs');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve('rork-2026-main/expo')] }));

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'docs/verification/c03-account-dialogs-2026-10-20');
const filename = 'apps/web/app/admin/page.tsx';
const source = ts.createSourceFile(filename, fs.readFileSync(path.join(root, filename), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['describeUserActionTarget', 'updateUserStatus', 'sendPasswordReset'];
const handlers = new Map();
function visit(node) {
  if (ts.isFunctionDeclaration(node) && names.includes(node.name?.text)) handlers.set(node.name.text, node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(handlers.size, names.length);
const binding = source.text.match(/const \{ request: confirmAccountAction, dialog: accountActionDialog \} = useModerationConfirmation\([\s\S]*?\n  \);/);
assert.ok(binding, 'Actual account confirmation hook binding is required');
const hook = path.join(root, 'apps/web/app/admin/ModerationConfirmation').replaceAll('\\', '/');
const entry = `
import React,{useState} from 'react';import{createRoot}from'react-dom/client';
import{useModerationConfirmation}from'${hook}';
window.fixture={calls:[],states:[],nativeDialogs:0};
window.confirm=()=>{window.fixture.nativeDialogs++;throw Error('Native confirm is forbidden in this fixture')};
function App(){const[mounted,setMounted]=useState(true);window.fixture.setMounted=setMounted;
 return <main><h1>Isolated account confirmation</h1>{mounted?<Panel/>:<p>Signed out</p>}</main>;
}
function Panel(){
 const[isAdmin,setAdmin]=useState(true),[activeSection,setSection]=useState('users'),[selectedUserId,setSelected]=useState(null),[profile,setProfile]=useState({user_id:'admin-fixture',role:'super_admin'});
 window.fixture.setAdmin=setAdmin;window.fixture.setSection=setSection;window.fixture.setSelected=setSelected;window.fixture.setProfile=setProfile;
 const data={users:[{user_id:'member-id',display_name:'Test member'},{user_id:'other-id',display_name:'Other member'}]},userSearchRows=[],userDetail=null;
 const[busy,setBusy]=useState(null),[authBusy,setAuthBusy]=useState(null),[status,setStatusText]=useState('');
 const setStatus=value=>{window.fixture.states.push(['status',value]);setStatusText(value||'')};
 const setActionBusyId=value=>{window.fixture.states.push(['busy',value]);setBusy(value)};
 const setAuthActionBusyId=value=>{window.fixture.states.push(['authBusy',value]);setAuthBusy(value)};
 const loadDashboard=async()=>{window.fixture.calls.push({name:'refresh'})};
 const setUserDetail=()=>{},fetchUserDetail=async()=>({profile:{user_id:'member-id'}});
 const adminSupabase={functions:{invoke:async(name,body)=>{window.fixture.calls.push({name,...body});return{error:null}}}};
 ${binding[0]}
 ${names.map(name => handlers.get(name)).join('\n')}
 return <><p>{status}</p><div>{['active','hidden','suspended','deleted'].map(value=><button key={value} disabled={Boolean(busy)} onClick={()=>updateUserStatus('member-id',value)}>Review {value}</button>)}
 <button disabled={Boolean(authBusy)} onClick={()=>sendPasswordReset('member-id','member@example.invalid')}>Review email</button>
 <button onClick={()=>{updateUserStatus('member-id','hidden');updateUserStatus('other-id','suspended')}}>Two requests</button></div>{accountActionDialog}</>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode><App/></React.StrictMode>);`;

async function main() {
  const build = await esbuild.build({ stdin: { contents: entry, resolveDir: path.join(root, 'apps/web'), loader: 'tsx' }, bundle: true, write: false,
    outdir: 'out', format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, loader: { '.css': 'local-css' } });
  const files = new Map(build.outputFiles.map(file => ['/' + path.basename(file.path), file.contents]));
  const html = '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/stdin.css"><style>body{margin:0;font:14px/1.5 system-ui;background:#f3f5f7;color:#19212b}main{padding:16px;max-width:1000px;margin:auto}h1{font-size:22px}button{min-height:44px;margin:4px;font:inherit}html[data-admin-appearance=dark] body{background:#151920;color:#f2f4f8}</style></head><body><div id="root"></div><script src="/stdin.js"></script></body></html>';
  const server = http.createServer((req, res) => {
    const body = req.url === '/' ? html : files.get(req.url);
    res.writeHead(body ? 200 : 404, { 'Content-Type': req.url === '/' ? 'text/html' : req.url.endsWith('.css') ? 'text/css' : 'text/javascript',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'" });
    res.end(body || 'Not found');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const results = [], screenshots = [], errors = [];
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const calls = () => page.evaluate(() => window.fixture.calls);
    const test = async (name, run) => {
      await page.goto(origin); await page.getByRole('button', { name: 'Review active', exact: true }).waitFor();
      try { await run(); results.push({ name, status: 'PASS' }); }
      catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
      console.log(results.at(-1).status + ' ' + name);
    };
    const open = kind => page.getByRole('button', { name: 'Review ' + kind, exact: true }).click();
    const cancel = () => page.getByRole('button', { name: 'Cancel', exact: true }).click();
    const labels = { active: 'Activate profile', hidden: 'Hide profile', suspended: 'Suspend account', deleted: 'Soft delete profile', email: 'Send password reset email' };
    for (const kind of Object.keys(labels)) {
      await test(`${kind}: visible target, Cancel and Escape prevent all requests`, async () => {
        await open(kind); await page.getByRole('dialog').waitFor();
        const text = await page.getByRole('dialog').innerText();
        assert.match(text, /Test member/); assert.match(text, /member-id/);
        if (kind === 'email') assert.match(text, /member@example\.invalid/);
        assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancel');
        assert.deepEqual(await calls(), []); await cancel();
        assert.equal(await page.getByRole('dialog').count(), 0); assert.deepEqual(await calls(), []);
        assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Review ' + kind);
        await open(kind); await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('dialog').count(), 0); assert.deepEqual(await calls(), []);
        assert.equal(await page.evaluate(() => window.fixture.nativeDialogs), 0);
      });
      await test(`${kind}: explicit confirmation sends the unchanged request once`, async () => {
        await open(kind); await page.getByRole('button', { name: labels[kind], exact: true }).click();
        const requests = await calls();
        const expected = kind === 'email'
          ? [{ name: 'admin-auth-user-action', body: { action: 'send_password_reset', userId: 'member-id', email: 'member@example.invalid' } }]
          : [{ name: 'admin-update-user-status', body: { userId: 'member-id', status: kind } }, { name: 'refresh' }];
        assert.deepEqual(requests, expected);
      });
    }
    await test('Enter defaults to Cancel and keyboard focus stays inside the dialog', async () => {
      await open('hidden'); await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Hide profile');
      await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancel');
      await page.keyboard.press('Enter'); assert.equal(await page.getByRole('dialog').count(), 0); assert.deepEqual(await calls(), []);
    });
    for (const change of ['role', 'account', 'section', 'target', 'unmount']) {
      await test(`${change} change discards pending confirmation without a request`, async () => {
        await open('email'); await page.getByRole('dialog').waitFor();
        await page.evaluate(kind => {
          if (kind === 'role') window.fixture.setAdmin(false);
          if (kind === 'account') window.fixture.setProfile({ user_id: 'other-admin-fixture', role: 'super_admin' });
          if (kind === 'section') window.fixture.setSection('reports');
          if (kind === 'target') window.fixture.setSelected('other-id');
          if (kind === 'unmount') window.fixture.setMounted(false);
        }, change);
        await page.getByRole('dialog').waitFor({ state: 'detached' }); assert.deepEqual(await calls(), []);
      });
    }
    await test('overlapping requests cannot replace the reviewed account', async () => {
      await page.getByRole('button', { name: 'Two requests', exact: true }).click();
      await page.getByRole('dialog').waitFor();
      assert.doesNotMatch(await page.getByRole('dialog').innerText(), /Other member|other-id/);
      await cancel(); assert.deepEqual(await calls(), []);
    });
    fs.mkdirSync(output, { recursive: true });
    for (const [width, height, appearance] of [[320,780,'light'],[390,844,'dark'],[1440,1000,'light']]) {
      await test(`${width} ${appearance}: dialog fits with 44px controls`, async () => {
        await page.setViewportSize({ width, height });
        await page.evaluate(value => document.documentElement.dataset.adminAppearance = value, appearance);
        await open('email'); await page.getByRole('dialog').waitFor();
        const fit = await page.getByRole('dialog').evaluate(node => ({ width: node.getBoundingClientRect().width, scroll: node.scrollWidth, client: node.clientWidth,
          buttons: [...node.querySelectorAll('button')].map(button => button.getBoundingClientRect().height) }));
        assert.ok(fit.width <= width && fit.scroll <= fit.client + 1 && fit.buttons.every(value => value >= 44));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        const image = `${width}-${appearance}-account-email.png`;
        await page.screenshot({ path: path.join(output, image), fullPage: true }); screenshots.push(image);
      });
    }
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  const sources = [filename, 'apps/web/app/admin/ModerationConfirmation.tsx', 'apps/web/app/admin/ModerationConfirmation.module.css'];
  const result = { recordedAt: new Date().toISOString(), scope: 'Actual page handlers and account hook binding with existing React dialog. Isolated browser, stubbed transport, no real accounts, network requests or emails. Not hosted acceptance.',
    passed: results.filter(row => row.status === 'PASS').length, failed: results.filter(row => row.status === 'FAIL').length, results, screenshots,
    sources: sources.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') })) };
  if (process.argv.includes('--record')) fs.writeFileSync(path.join(output, 'browser.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result)); if (result.failed) process.exitCode = 1;
}
main().catch(error => { console.error(error); process.exitCode = 1; });
