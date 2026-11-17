const http = require('node:http');
const path = require('node:path');
const esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
const port = Number(process.argv[2] || 61725);

async function main() {
  const result = await esbuild.build({ absWorkingDir: root, entryPoints: ['scripts/fixtures/operator-profile-preview.tsx'], bundle: true,
    jsx: 'automatic', write: false, outfile: 'preview.js', nodePaths: [path.join(root, 'apps/web/node_modules')], define: { 'process.env.NODE_ENV': '"development"' } });
  const assets = new Map(result.outputFiles.map(file => ['/' + path.basename(file.path), file.contents]));
  const form = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Operator details preview</title>
    <link rel="stylesheet" href="/preview.css"><style>body{margin:0;background:#f4f6f5;font-family:Arial,sans-serif;color:#24332e}main{box-sizing:border-box;max-width:960px;margin:auto;padding:24px}h1{font-size:24px;margin:8px 0}header p{font-size:12px;color:#596761}header{border-bottom:1px solid #dce4df;margin-bottom:20px;padding-bottom:12px}aside{border-top:1px solid #dce4df;margin-top:28px;padding-top:16px;display:flex;flex-wrap:wrap;gap:10px;font-size:12px}aside h2,aside p,aside output{width:100%}aside h2{font-size:14px}aside select,aside button{min-height:44px;padding:8px;border:1px solid #c7d2cc;border-radius:6px;background:white;color:#24332e}aside label{display:flex;gap:8px;align-items:center}@media(max-width:600px){main{padding:16px}}</style><div id="root"></div><script src="/preview.js"></script></html>`;
  const host = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KurdLove operator editor preview</title><style>body{margin:0;background:#e4eae6;font-family:Arial,sans-serif}nav{padding:12px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;font-size:13px}nav button{padding:10px;border:1px solid #bccbc2;background:white;border-radius:6px;min-height:44px}iframe{display:block;width:min(100%,960px);height:calc(100vh - 76px);margin:auto;border:0;background:#f4f6f5}</style><nav><strong>KurdLove / local operator editor</strong><button id="desktop">Desktop</button><button id="mobile">390px layout</button><button id="small">320px layout</button><span>Preview only. No live data.</span></nav><iframe id="operator-preview" title="Operator details preview" src="/form"></iframe><script>const f=document.querySelector('iframe');document.querySelector('#desktop').onclick=()=>f.style.width='min(100%,960px)';document.querySelector('#mobile').onclick=()=>f.style.width='min(100%,390px)';document.querySelector('#small').onclick=()=>f.style.width='min(100%,320px)';</script></html>`;
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'none'; frame-ancestors 'self'");
    const url = req.url.split('?')[0];
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    if (assets.has(url)) { res.setHeader('Content-Type', url.endsWith('.css') ? 'text/css' : 'application/javascript'); return res.end(assets.get(url)); }
    if (url === '/' || url === '/form') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(url === '/' ? host : form); }
    res.writeHead(404); res.end();
  });
  server.listen(port, '127.0.0.1', () => console.log(`Operator-only isolated preview: http://127.0.0.1:${port}`));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
