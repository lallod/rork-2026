const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const output = process.argv[2] && path.resolve(root, process.argv[2]);
if (!output || path.relative(root, output).startsWith('..') || path.isAbsolute(path.relative(root, output))) {
  throw new Error('Pass an evidence output path inside this workspace.');
}
const hash = value => createHash('sha256').update(value).digest('hex');
const files = ['package.json', 'pnpm-lock.yaml', 'apps/web/package.json', 'sites/synthetic-photo-pool-host/package.json',
  'rork-2026-main/expo/package.json', 'rork-2026-main/expo/package-lock.json'];
const fileHashes = () => Object.fromEntries(files.map(file => [file, hash(fs.readFileSync(path.join(root, file)))]));
const before = fileHashes();

function audit(manager, cwd) {
  // Fixed read-only commands; never apply the package manager's automatic fix.
  const result = spawnSync(process.platform === 'win32' ? `${manager}.cmd` : manager,
    ['audit', '--json'], { cwd, encoding: 'utf8', shell: process.platform === 'win32',
      windowsHide: true, timeout: 120000, maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (![0, 1].includes(result.status)) throw new Error(`${manager} audit failed: ${result.stderr}`);
  const data = JSON.parse(result.stdout);
  if (data.error || !data.metadata) throw new Error(`${manager} returned no valid audit: ${JSON.stringify(data.error)}`);
  const advisories = manager === 'pnpm'
    ? Object.values(data.advisories || {}).map(item => ({ id: item.github_advisory_id,
      name: item.module_name, title: item.title, severity: item.severity,
      vulnerable: item.vulnerable_versions, patched: item.patched_versions, url: item.url,
      findings: item.findings.map(f => ({ version: f.version, pathCount: f.paths.length, paths: f.paths.slice(0, 3) })) }))
    : Object.values(data.vulnerabilities || {}).flatMap(item => item.via.filter(v => typeof v !== 'string')
      .map(v => ({ id: v.url.split('/').pop(), name: v.name, title: v.title,
        severity: v.severity, vulnerable: v.range, url: v.url, nodes: item.nodes })));
  return { exitCode: result.status, rawSha256: hash(result.stdout), metadata: data.metadata,
    advisories, distinctAdvisoryCount: new Set(advisories.map(a => a.id)).size,
    affectedPackages: manager === 'npm' ? Object.keys(data.vulnerabilities || {}) : undefined };
}

const report = { checkedAt: new Date().toISOString(), scope: 'B06: root workspace and active Expo lock; no deployment or risk waiver',
  before, root: audit('pnpm', root), expo: audit('npm', path.join(root, 'rork-2026-main/expo')) };
const lock = JSON.parse(fs.readFileSync(path.join(root, 'rork-2026-main/expo/package-lock.json'), 'utf8'));
report.expoSelectedPackages = Object.entries(lock.packages).filter(([name]) =>
  /node_modules\/(brace-expansion|compression|http-cache-semantics|node-forge|braces|shell-quote|source-map-js)$/.test(name))
  .map(([name, item]) => ({ path: name, version: item.version, license: item.license, integrity: item.integrity }));
report.after = fileHashes();
if (JSON.stringify(before) !== JSON.stringify(report.after)) throw new Error('Package inputs changed during audit.');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ output: path.relative(root, output),
  root: report.root.metadata.vulnerabilities, rootDistinct: report.root.distinctAdvisoryCount,
  expo: report.expo.metadata.vulnerabilities, expoDistinct: report.expo.distinctAdvisoryCount }, null, 2));
