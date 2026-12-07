const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const ts = require('typescript');
const { scanArtifact } = require('./lib/artifact-secret-policy.cjs');

const root = path.resolve(__dirname, '..');
const work = path.join(root, '.local/state/analysis-tools/admin-20261022');
const input = path.join(work, 'input');
const out = path.join(root, 'docs/verification/rea-admin-2026-10-22');
const rea = path.join(root, '.local/state/analysis-tools/rea-6.7.0/node_modules/rea-agents/scripts/rea.mjs');
const prefixes = ['apps/web/', 'packages/shared/', 'supabase/functions/', 'supabase/candidates/c02-language-drafts/', 'supabase/candidates/c02-language-release/'];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const save = (name, value) => {
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};
const files = (...roots) => [...new Set(execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots],
  { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\0').filter(Boolean))].sort();
function ordinary(file) {
  const absolute = path.join(root, file);
  assert.ok(!file.split('/').some(part => part.startsWith('.')) && !file.includes('\\'));
  assert.ok(fs.lstatSync(absolute).isFile() && !fs.lstatSync(absolute).isSymbolicLink());
  assert.ok(fs.realpathSync(absolute).startsWith(fs.realpathSync(root) + path.sep));
  return absolute;
}
function include(file) {
  return prefixes.some(prefix => file.startsWith(prefix)) && !file.split('/').some(part => part.startsWith('.'))
    && !/(?:^|\/)(?:node_modules|public|dist|out|coverage|build|tmp)\//.test(file)
    && !/\.generated\.json$|\.d\.ts$|(?:^|\/)(?:pnpm-lock|package-lock)/.test(file)
    && /\.(?:tsx?|jsx?|mjs|cjs|css|json)$/.test(file);
}
function treeFor(file, source) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
function verify() {
  const report = JSON.parse(fs.readFileSync(path.join(out, 'source.json'), 'utf8'));
  for (const row of report.sources) assert.equal(hash(fs.readFileSync(path.join(input, row.file))), row.sha256, row.file);
  return report;
}
function prepare() {
  assert.ok(!fs.existsSync(path.join(out, 'source.json')));
  const sources = [], omitted = [], calls = [], unresolvedCalls = [], parseFailures = [], findings = [], handlerFiles = [];
  const indirectNames = new Map();
  for (const file of files(...prefixes)) {
    if (!fs.existsSync(path.join(root, file))) continue;
    if (!include(file)) { omitted.push(file); continue; }
    const absolute = ordinary(file), bytes = fs.readFileSync(absolute), source = bytes.toString('utf8');
    const checks = new Set(scanArtifact(source, '.txt').findings);
    let tree;
    if (/\.(?:tsx?|jsx?|mjs|cjs)$/.test(file)) {
      tree = treeFor(file, source);
      if (tree.parseDiagnostics.length) parseFailures.push({ file, codes: tree.parseDiagnostics.map(d => d.code) });
      let handlers = 0;
      const visit = node => {
        if (ts.isStringLiteralLike(node)) {
          for (const finding of scanArtifact(node.text, '.txt').findings) checks.add(finding);
          if (/^(?:admin_|moderate_|safety_)[a-z_]+$/.test(node.text)) {
            const occurrences = indirectNames.get(node.text) ?? new Set(); occurrences.add(file); indirectNames.set(node.text, occurrences);
          }
        }
        if (ts.isJsxAttribute(node) && /^on[A-Z]/.test(node.name.getText(tree))) handlers++;
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
          const method = node.expression.name.text, owner = node.expression.expression.getText(tree);
          if (['rpc', 'invoke', 'from'].includes(method) && !['Array', 'Buffer', 'Object'].includes(owner)) {
            const first = node.arguments[0], position = tree.getLineAndCharacterOfPosition(node.getStart(tree));
            const row = { file, line: position.line + 1, method, owner: owner.slice(0, 120) };
            if (first && ts.isStringLiteralLike(first)) calls.push({ ...row, target: first.text });
            else unresolvedCalls.push({ ...row, argument: first?.getText(tree).slice(0, 120) ?? null });
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(tree); if (handlers) handlerFiles.push({ file, handlers });
    }
    for (const kind of checks) findings.push({ file, kind });
    const target = path.join(input, file); fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(absolute, target, fs.constants.COPYFILE_EXCL);
    sources.push({ file, bytes: bytes.length, sha256: hash(bytes), parsedCode: Boolean(tree) });
  }
  assert.equal(findings.length, 0, 'Review credential-pattern findings before analyzer use: ' + JSON.stringify(findings));
  const sqlSources = files('supabase/migrations/', 'supabase/candidates/').filter(file => file.endsWith('.sql') && fs.existsSync(path.join(root, file)))
    .map(file => ({ file, sha256: hash(fs.readFileSync(ordinary(file))) }));
  const report = { taskIds: ['A06', 'C01', 'C02', 'C03'], capturedAt: new Date().toISOString(), sources,
    sourceFingerprint: hash(JSON.stringify(sources)), sqlSources, omitted, parseFailures, handlerFiles,
    calls, unresolvedCalls, indirectNames: [...indirectNames].map(([name, locations]) => ({ name, files: [...locations] })),
    secretPatternFindings: findings,
    limits: ['Only allowlisted source copies reach REA. No environment files, sessions, member data or keys.',
      'SQL files are fingerprinted for manual contract matching, not analyzed by REA.',
      'Candidate source presence does not mean deployed or enabled. Dynamic calls remain unresolved until reviewed.',
      'Generated catalog/exports, binary assets and native code are excluded. No source code is executed.'],
  };
  save('source', report);
  console.log(JSON.stringify({ sources: sources.length, parsedCode: sources.filter(s => s.parsedCode).length,
    sqlSources: sqlSources.length, parseFailures, staticCalls: calls.length, dynamicCalls: unresolvedCalls.length,
    handlerAttributes: handlerFiles.reduce((n, f) => n + f.handlers, 0), secretPatternFindings: findings.length }));
}
async function run() {
  const report = verify(), output = path.join(work, 'rea.json');
  assert.ok(!fs.existsSync(output), 'Keep the prior analyzer output');
  const env = {};
  for (const name of ['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec', 'COMSPEC', 'PATH', 'PATHEXT']) if (process.env[name]) env[name] = process.env[name];
  for (const dir of ['temp', 'home']) fs.mkdirSync(path.join(work, dir), { recursive: true });
  Object.assign(env, { TEMP: path.join(work, 'temp'), TMP: path.join(work, 'temp'), HOME: path.join(work, 'home'),
    USERPROFILE: path.join(work, 'home'), APPDATA: path.join(work, 'home'), LOCALAPPDATA: path.join(work, 'home') });
  const stdout = fs.openSync(output, 'wx'), stderr = fs.openSync(path.join(work, 'rea.stderr.log'), 'wx');
  const startedAt = new Date().toISOString();
  const child = spawn(process.execPath, [rea, 'analyze-javascript-application', input, '--format', 'json', '--max-heap-mb', '512',
    '--analysis-timeout-ms', '45000', '--max-semantic-nodes', '100000', '--max-semantic-nodes-per-file', '5000',
    '--max-semantic-unknowns', '10000', '--max-semantic-unknowns-per-file', '500'],
  { cwd: work, env, windowsHide: true, stdio: ['ignore', stdout, stderr] });
  fs.closeSync(stdout); fs.closeSync(stderr);
  const exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  const raw = JSON.parse(fs.readFileSync(output, 'utf8'));
  const normalized = raw.normalized_result ?? raw.details?.partial_observation?.normalized_result;
  const coverage = normalized?.semantic_graph?.coverage;
  const result = { taskIds: report.taskIds, startedAt, completedAt: new Date().toISOString(), exitCode,
    version: '6.7.0', sourceFingerprint: report.sourceFingerprint, output: path.relative(root, output).replaceAll('\\', '/'),
    outputSha256: hash(fs.readFileSync(output)), error: raw.error ?? null, statistics: normalized?.statistics,
    diagnostics: raw.details?.diagnostics, semanticCoverage: coverage ? { ...coverage, families: coverage.families?.map(({ unknown_ids, ...item }) =>
      ({ ...item, retainedUnknownCount: unknown_ids?.length ?? 0 })) } : null,
    limits: raw.limitations ?? raw.details?.partial_observation?.limitations, targetExecuted: false, deployed: false };
  save('analysis', result); verify(); console.log(JSON.stringify({ exitCode, statistics: result.statistics, semanticStatus: coverage?.status, error: result.error }));
  process.exitCode = exitCode;
}
if (require.main === module) Promise.resolve().then(() => {
  if (process.argv[2] === '--prepare') return prepare();
  if (process.argv[2] === '--run') return run();
  throw new Error('Use --prepare or --run');
}).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { include };
