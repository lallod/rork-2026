const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { parseEnv } = require('node:util');
const { connection } = require('./integration-assurance-stage.cjs');
const { verifyExport } = require('./admin-pages-export.cjs');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-report-queue-2026-10-20/hosted');
const BUILD = path.join(ROOT, 'apps/web/.next-admin-pages');
const REPORT = '5871312a-ca5c-49b9-b138-d068259aac13';
const PROJECT = 'jajzwkfwuoxkvisvznet';
const ORIGIN = 'https://kurdlove-admin-staging.pages.dev';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = name => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));
const save = (name, value) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

async function packageBuild() {
  const prior = JSON.parse(fs.readFileSync(path.join(OUT, '../completion.json'), 'utf8'));
  const source = prior.sources.find(row => row.path === 'apps/web/app/admin/page.tsx');
  assert.equal(sha(fs.readFileSync(path.join(ROOT, source.path))), source.sha256);
  const env = parseEnv(fs.readFileSync(path.join(ROOT, 'apps/web/.env.local'), 'utf8'));
  assert.equal(env.NEXT_PUBLIC_SUPABASE_URL, `https://${PROJECT}.supabase.co`);
  const verification = verifyExport(BUILD, env);
  const JSZip = require(require.resolve('jszip', { paths: [path.dirname(require.resolve('../apps/web/node_modules/exceljs'))] }));
  const zip = new JSZip(), files = [];
  for (const item of fs.readdirSync(BUILD, { recursive: true, withFileTypes: true })) {
    assert.equal(item.isSymbolicLink(), false);
    if (!item.isFile()) continue;
    const absolute = path.join(item.parentPath || item.path, item.name);
    const file = path.relative(BUILD, absolute).replaceAll('\\', '/'), bytes = fs.readFileSync(absolute);
    assert.ok(!file.startsWith('../'));
    files.push({ file, bytes: bytes.length, sha256: sha(bytes) });
    zip.file(file, bytes);
  }
  files.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  const folder = path.join(ROOT, 'tmp/c03-report-hosted-20261020');
  assert.equal(fs.existsSync(folder), false, 'Do not replace an existing deployment candidate');
  fs.mkdirSync(folder);
  const archive = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const archivePath = path.join(folder, 'admin-staging-report-review.zip');
  fs.writeFileSync(archivePath, archive, { flag: 'wx' });
  const result = { taskId: 'C03', at: new Date().toISOString(), source, verification, files,
    archivePath: path.relative(ROOT, archivePath).replaceAll('\\', '/'), archiveBytes: archive.length,
    archiveSha256: sha(archive), manifestSha256: sha(JSON.stringify(files)), deployed: false };
  save('package.json', result);
  console.log(JSON.stringify({ files: files.length, bytes: archive.length, archivePath, verification }));
}

async function state() {
  const db = connection();
  await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const names = (await db.query("select format('%I.%I',n.nspname,c.relname) name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','c03_moderation') and c.relkind='r' order by 1")).rows.map(row => row.name);
    names.push('auth.users', 'auth.mfa_factors');
    async function fingerprint(table, where = '', values = []) {
      return (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${table} t ${where}`, values)).rows[0];
    }
    const tables = {};
    for (const name of names) tables[name] = await fingerprint(name);
    const report = (await db.query('select * from public.reports where id=$1', [REPORT])).rows[0];
    assert.equal(report.reason, 'C03 QA 2026-10-20 - controlled report queue test');
    const target = (await db.query('select user_id,role,status,profile_visibility,is_internal_test_account from public.profiles where user_id=$1', [report.target_user_id])).rows[0];
    assert.equal(target.is_internal_test_account, true); assert.equal(target.profile_visibility, 'none');
    assert.equal(target.role, 'member'); assert.equal(target.status, 'active');
    const admins = (await db.query("select user_id from public.profiles where role in ('admin','super_admin') order by user_id")).rows;
    assert.equal(admins.length, 1);
    const audit = (await db.query("select * from public.admin_actions where target_type='report' and target_id=$1 order by created_at", [REPORT])).rows;
    const events = (await db.query("select * from public.moderation_status_events where target_type='report' and target_id=$1 order by created_at", [REPORT])).rows;
    const receipts = (await db.query("select actor_id,request_id,encode(request_hash,'hex') request_hash,receipt,created_at from c03_moderation.receipts order by created_at")).rows;
    const otherReports = await fingerprint('public.reports', 'where id<>$1', [REPORT]);
    const otherAudit = await fingerprint('public.admin_actions', "where coalesce(target_id::text,'')<>$1", [REPORT]);
    const otherEvents = await fingerprint('public.moderation_status_events', "where coalesce(target_id::text,'')<>$1", [REPORT]);
    return JSON.parse(JSON.stringify({ taskId: 'C03', at: new Date().toISOString(), readOnly: true,
      tables, report, target, admins, audit, events, receipts, otherReports, otherAudit, otherEvents }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

async function check(mode) {
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false);
  const current = await state();
  if (mode === 'before') {
    const previous = JSON.parse(fs.readFileSync(path.join(OUT, '../after-resolution.json'), 'utf8'));
    for (const [name, value] of Object.entries(previous.data)) assert.deepEqual(current.tables[name], value, name);
    assert.equal(current.report.status, 'rejected'); assert.equal(current.tables['public.admin_actions'].count, 19);
  } else {
    const before = json(mode === 'after-reject' ? 'after-resolve.json' : 'before.json');
    const allowed = mode === 'after-cancel' ? [] : ['public.reports', 'public.admin_actions', 'public.moderation_status_events', 'c03_moderation.receipts'];
    assert.deepEqual(Object.keys(before.tables), Object.keys(current.tables));
    for (const [name, value] of Object.entries(before.tables)) if (!allowed.includes(name)) assert.deepEqual(current.tables[name], value, name);
    for (const key of ['admins', 'target', 'otherReports', 'otherAudit', 'otherEvents']) assert.deepEqual(current[key], before[key], key);
    for (const key of ['audit', 'events', 'receipts']) assert.deepEqual(current[key].slice(0, before[key].length), before[key], key);
    if (mode === 'after-cancel') assert.deepEqual(current.report, before.report);
    else {
      const next = mode === 'after-resolve' ? 'approved' : 'rejected';
      assert.equal(current.report.status, next); assert.equal(current.report.resolved_by, current.admins[0].user_id);
      for (const key of Object.keys(before.report)) if (!['status', 'resolved_at', 'resolved_by', 'resolution_note'].includes(key)) assert.deepEqual(current.report[key], before.report[key], key);
      assert.equal(current.tables['public.reports'].count, before.tables['public.reports'].count);
      for (const name of allowed.slice(1)) assert.equal(current.tables[name].count, before.tables[name].count + 1, name);
      assert.equal(current.audit.length, before.audit.length + 1); assert.equal(current.events.length, before.events.length + 1);
      assert.equal(current.receipts.length, before.receipts.length + 1);
      const audit = current.audit.at(-1), event = current.events.at(-1), receipt = current.receipts.at(-1);
      assert.equal(audit.action, 'moderate_report'); assert.equal(audit.admin_id, current.admins[0].user_id);
      assert.equal(audit.metadata.status, next); assert.equal(audit.metadata.moderatedTarget, null);
      assert.equal(event.previous_status, before.report.status); assert.equal(event.next_status, next);
      assert.equal(receipt.actor_id, current.admins[0].user_id); assert.equal(receipt.receipt.operation, 'report');
      assert.deepEqual(receipt.receipt.result, { moderated: true, moderatedTarget: null });
    }
  }
  save(`${mode}.json`, { status: 'PASS', ...current });
  console.log(JSON.stringify({ mode, status: 'PASS', report: current.report.status, audit: current.tables['public.admin_actions'].count }));
}

async function delivery() {
  const pkg = json('package.json');
  const html = await fetch(ORIGIN + '/admin/', { redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(html.status, 200);
  const bytes = Buffer.from(await html.arrayBuffer());
  assert.equal(sha(bytes), pkg.files.find(row => row.file === 'admin/index.html').sha256);
  const { parse } = require('../apps/web/node_modules/next/dist/compiled/node-html-parser');
  const doc = parse(bytes.toString());
  const urls = [...new Set([...doc.querySelectorAll('script[src]'), ...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map(el => el.getAttribute('src') || el.getAttribute('href')))];
  const assets = [];
  for (const url of urls) {
    assert.ok(url.startsWith('/_next/static/'));
    const response = await fetch(ORIGIN + url, { redirect: 'error', signal: AbortSignal.timeout(20000) });
    assert.equal(response.status, 200);
    const hash = sha(Buffer.from(await response.arrayBuffer()));
    assert.equal(hash, pkg.files.find(row => row.file === url.slice(1)).sha256, url);
    assets.push({ url, status: response.status, sha256: hash, matchesLocal: true });
  }
  const headers = Object.fromEntries(['content-security-policy', 'x-frame-options', 'x-content-type-options', 'cache-control', 'referrer-policy'].map(name => [name, html.headers.get(name)]));
  assert.match(headers['content-security-policy'], /frame-ancestors 'none'/); assert.equal(headers['x-frame-options'], 'DENY');
  save('delivery.json', { taskId: 'C03', at: new Date().toISOString(), status: 'PASS', origin: ORIGIN, htmlSha256: sha(bytes), headers, assets });
  console.log(JSON.stringify({ status: 'PASS', matchingHtml: true, matchingAssets: assets.length }));
}

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['package', 'before', 'after-cancel', 'after-resolve', 'after-reject', 'delivery'].includes(mode));
  fs.mkdirSync(OUT, { recursive: true });
  if (mode === 'package') await packageBuild(); else if (mode === 'delivery') await delivery(); else await check(mode);
}
main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : error.message); process.exitCode = 1; });
