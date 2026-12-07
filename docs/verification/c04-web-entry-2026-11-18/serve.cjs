'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {createHash} = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const manifestFile = 'docs/verification/c04-consolidated-package-2026-11-18/web/artifact-manifest.json';
const manifest = JSON.parse(fs.readFileSync(path.join(root, manifestFile)));
const candidate = '66a8fe67e5dec480d6da10bdccef09c9888d6e6f';
assert.equal(manifest.candidate, candidate);
const base = path.resolve(root, manifest.packaged);
const files = new Map(manifest.packagedFiles.map(item => [item.file, item.sha256]));
const output = path.join(__dirname, 'server-receipt.json');
assert(!fs.existsSync(output), 'Do not overwrite an earlier run');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png',
  '.ico':'image/x-icon','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
const entryRoutes = new Set(['/', '/welcome', '/auth', '/profile']);
const receipt = {taskIds:['C04'], candidate, startedAt:new Date().toISOString(), manifestFile,
  manifestSha256:hash(fs.readFileSync(path.join(root, manifestFile))),
  result:'LOCAL_SERVER_ONLY_NOT_UI_ACCEPTANCE', host:'127.0.0.1', requests:[],
  noBuild:true, noApplicationEdits:true, noRequestBodiesOrCookiesRecorded:true,
  limits:['Local static serving, not a Cloudflare deployment or hosted routing proof.',
    'Only current package entry/asset behavior; no member sessions, native or physical-device acceptance.']};
const headers = {'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
  'Referrer-Policy':'strict-origin-when-cross-origin',
  'Permissions-Policy':'camera=(self), microphone=(self), geolocation=(self)'};
const server = http.createServer((req,res) => {
  if (req.headers.host !== `127.0.0.1:${server.address().port}` || !['GET','HEAD'].includes(req.method)) {
    res.writeHead(403); res.end(); return;
  }
  let pathname;
  try {pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);} catch {res.writeHead(400);res.end();return;}
  const name = entryRoutes.has(pathname) ? 'index.html' : pathname.slice(1);
  if (!files.has(name) || name === '_headers' || name === '_redirects') {
    receipt.requests.push({path:pathname,status:404});res.writeHead(404,headers);res.end();return;
  }
  try {
    const bytes = fs.readFileSync(path.join(base,name));
    assert.equal(hash(bytes),files.get(name),'Served artifact differs from accepted manifest');
    receipt.requests.push({path:pathname,file:name,status:200,sha256:files.get(name),bytes:bytes.length});
    res.writeHead(200,{...headers,'Content-Type':mime[path.extname(name)] || 'application/octet-stream',
      'Content-Length':bytes.length,'Cache-Control':'no-store'});
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    receipt.requests.push({path:pathname,status:500});res.writeHead(500,headers);res.end();
  }
});
let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  clearTimeout(deadline);
  server.closeAllConnections();
  server.close(() => {
    receipt.finishedAt = new Date().toISOString();
    fs.writeFileSync(output,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
    console.log(JSON.stringify({stopped:true,requests:receipt.requests.length}));
    process.exit(0);
  });
}
const deadline = setTimeout(stop,10*60*1000);
process.stdin.setEncoding('utf8');
process.stdin.on('data',text=>{if(text.trim()==='stop') stop();});
process.on('SIGINT',stop);
server.listen(0,'127.0.0.1',()=>{
  receipt.port=server.address().port;
  console.log(JSON.stringify({url:`http://127.0.0.1:${receipt.port}`,candidate,readOnly:true}));
});
