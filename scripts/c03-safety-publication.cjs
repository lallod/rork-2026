const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { verifyExport } = require('./admin-pages-export.cjs');
const { snapshot } = require('./c03-safety-hosted-acceptance.cjs');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-safety-queue-2026-10-20/hosted');
const BUILD = path.join(ROOT, 'apps/web/.next-admin-pages');
const ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = file => JSON.parse(fs.readFileSync(path.join(OUT, file), 'utf8'));
const save = (file, value) => fs.writeFileSync(path.join(OUT, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function packageBuild() {
  const source = json('../completion.json').source;
  assert.equal(sha(fs.readFileSync(path.join(ROOT, source.path))), source.sha256);
  const env = parseEnv(fs.readFileSync(path.join(ROOT, 'apps/web/.env.local'), 'utf8'));
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, 'https://jajzwkfwuoxkvisvznet.supabase.co');
  const verification = verifyExport(BUILD, env);
  const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
  const zip = new JSZip(), files = [];
  for (const item of fs.readdirSync(BUILD, { recursive: true, withFileTypes: true })) {
    assert.equal(item.isSymbolicLink(), false);
    if (!item.isFile()) continue;
    const absolute = path.join(item.parentPath || item.path, item.name), file = path.relative(BUILD, absolute).replaceAll('\\', '/');
    assert.ok(!file.startsWith('../'));
    const bytes = fs.readFileSync(absolute);
    files.push({ file, bytes: bytes.length, sha256: sha(bytes) }); zip.file(file, bytes);
  }
  files.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  const folder = path.join(ROOT, 'tmp/c03-safety-hosted-20261020');
  assert.equal(fs.existsSync(folder), false, 'Preserve previous deployment candidates');
  fs.mkdirSync(folder);
  const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const archivePath = path.join(folder, 'admin-staging-safety-review.zip');
  fs.writeFileSync(archivePath, archive, { flag: 'wx' });
  save('package.json', { taskId: 'C03', at: new Date().toISOString(), source, verification, files,
    archivePath: path.relative(ROOT, archivePath).replaceAll('\\', '/'), archiveBytes: archive.length,
    archiveSha256: sha(archive), manifestSha256: sha(JSON.stringify(files)), deployed: false });
  console.log(JSON.stringify({ status: 'PASS', files: files.length, archiveBytes: archive.length, archivePath }));
}

async function checkState(mode) {
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'Preserve evidence');
  const current = await snapshot(), previous = json(mode === 'before' ? '../after-deactivate.json' : 'before.json');
  for (const key of ['tables', 'block', 'members', 'admins', 'audit', 'receipts', 'otherBlocks', 'otherAudit', 'triggers']) {
    assert.deepEqual(current[key], previous[key], key);
  }
  assert.equal(current.tables['public.admin_actions'].count, 23);
  assert.equal(current.tables['c03_moderation.receipts'].count, 6);
  assert.ok(current.block.deleted_at);
  save(`${mode}.json`, { status: 'PASS', ...current });
  console.log(JSON.stringify({ status: 'PASS', mode, unchangedTables: Object.keys(current.tables).length, audit: 23, receipts: 6, adminCount: current.admins.length }));
}

async function delivery() {
  const pkg = json('package.json');
  const response = await fetch(ORIGIN + '/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(sha(bytes), pkg.files.find(f => f.file === 'admin/index.html').sha256);
  const { parse } = require('../apps/web/node_modules/next/dist/compiled/node-html-parser');
  const doc = parse(bytes.toString());
  const urls = [...new Set([...doc.querySelectorAll('script[src]'), ...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(el => el.getAttribute('src') || el.getAttribute('href')))];
  const assets = [];
  for (const url of urls) {
    assert.ok(url.startsWith('/_next/static/'));
    const result = await fetch(ORIGIN + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(result.status, 200);
    const hash = sha(Buffer.from(await result.arrayBuffer()));
    assert.equal(hash, pkg.files.find(f => f.file === url.slice(1)).sha256, url);
    assets.push({ url, status: result.status, sha256: hash, matchesLocal: true });
  }
  const headers = Object.fromEntries(['content-security-policy', 'x-frame-options', 'x-content-type-options', 'cache-control', 'referrer-policy'].map(name => [name, response.headers.get(name)]));
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(headers['x-frame-options'], 'DENY'); assert.equal(headers['x-content-type-options'], 'nosniff');
  save('delivery.json', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS', origin: ORIGIN, htmlSha256: sha(bytes), headers, assets });
  console.log(JSON.stringify({ status: 'PASS', matchingHtml: true, matchingAssets: assets.length }));
}

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['package', 'before', 'after-view', 'delivery'].includes(mode));
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === 'package') await packageBuild(); else if (mode === 'delivery') await delivery(); else await checkState(mode);
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_SAFETY_PUBLICATION_CHECK_FAILED'); process.exitCode = 1; });
