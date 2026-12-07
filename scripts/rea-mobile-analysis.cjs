const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { route, GROUPS } = require('./a01-source-reconciliation.cjs');

const ROOT = path.resolve(__dirname, '..');
const APP_REL = 'rork-2026-main/expo/';
const APP = path.join(ROOT, APP_REL);
const WORK = path.join(ROOT, '.local/state/analysis-tools/mobile-20261022');
const INPUT = path.join(WORK, 'input');
const EVIDENCE = path.join(ROOT, 'docs/verification/rea-mobile-2026-10-22');
const BASELINE = 'docs/verification/b01-profile-deadline-web-2026-10-22/attempt-2/source.json';
const REA = path.join(ROOT, '.local/state/analysis-tools/rea-6.7.0/node_modules/rea-agents/scripts/rea.mjs');
const ROOT_FILES = new Set(['package.json', 'tsconfig.json', 'app.json', 'babel.config.js',
  'metro.config.js', 'metro-transformer.js', 'metro-image-size-guard.cjs']);
const SOURCE_DIRS = new Set(['app', 'components', 'contexts', 'constants', 'lib', 'types', 'mocks', 'modules']);
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

function compactCoverage(coverage) {
  if (!coverage) return coverage;
  return { ...coverage, families: coverage.families?.map(({ unknown_ids, ...family }) =>
    ({ ...family, retainedUnknownCount: unknown_ids?.length ?? family.retainedUnknownCount ?? 0 })) };
}

function includeSource(relative) {
  if (relative.includes('\\') || relative.split('/').some(p => p === '..' || p.startsWith('.'))) return false;
  if (ROOT_FILES.has(relative)) return true;
  if (!SOURCE_DIRS.has(relative.split('/')[0])) return false;
  if (/(^|\/)(node_modules|dist|build|tmp|coverage)(\/|$)/.test(relative)) return false;
  return /\.(?:tsx?|jsx?|mjs|cjs)$/.test(relative);
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}

function prepare() {
  if (fs.existsSync(path.join(EVIDENCE, 'source.json'))) throw new Error('Snapshot already exists; do not overwrite evidence.');
  const candidates = [...new Set(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', APP_REL])
    .split('\0').filter(Boolean))].sort();
  const baseline = json(path.join(ROOT, BASELINE));
  const baselineDelta = { changed: [], missing: [], added: [] };
  for (const [file, expected] of Object.entries(baseline.sources)) {
    const absolute = path.join(APP, file);
    if (!fs.existsSync(absolute)) baselineDelta.missing.push(file);
    else if (digest(fs.readFileSync(absolute)) !== expected) baselineDelta.changed.push(file);
  }
  const sources = [];
  const omitted = [];
  for (const file of candidates) {
    const relative = file.slice(APP_REL.length);
    if (!includeSource(relative)) { omitted.push(relative); continue; }
    const absolute = path.join(ROOT, file);
    if (!fs.existsSync(absolute)) continue;
    const stat = fs.lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink() || !fs.realpathSync(absolute).startsWith(fs.realpathSync(APP) + path.sep)) {
      throw new Error(`Source is not an ordinary in-app file: ${relative}`);
    }
    const bytes = fs.readFileSync(absolute);
    // Refuse obvious credential material before handing a source copy to the analyzer.
    if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b/.test(bytes.toString('utf8'))) {
      throw new Error(`Credential-like material requires local review: ${relative}`);
    }
    const target = path.join(INPUT, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) throw new Error(`Refusing to replace snapshot file: ${relative}`);
    fs.copyFileSync(absolute, target, fs.constants.COPYFILE_EXCL);
    sources.push({ file: relative, bytes: stat.size, sha256: digest(bytes) });
    if (!(relative in baseline.sources)) baselineDelta.added.push(relative);
  }
  const groups = { ...GROUPS, S06: [...GROUPS.S06, '/incoming-likes'] };
  const routes = sources.flatMap(source => {
    const url = route(APP_REL + source.file);
    return url === null ? [] : [{ file: source.file, route: url,
      groups: Object.entries(groups).filter(([, urls]) => urls.includes(url)).map(([id]) => id) }];
  });
  const result = {
    taskIds: ['A01', 'B01', 'B02', 'B03', 'B04'], capturedAt: new Date().toISOString(),
    head: git(['rev-parse', 'HEAD']).trim(), branch: git(['branch', '--show-current']).trim(),
    sourceFingerprint: digest(JSON.stringify(sources)), sourceCount: sources.length,
    baseline: BASELINE, baselineSourceCount: baseline.sourceCount, baselineDelta,
    sources, routes, groups,
    groupMappingNote: 'Retains the existing S01-S22 matrix; /incoming-likes is the delivered 20 October S06 addition, not a new feature.',
    omittedTrackedPaths: omitted,
    excluded: ['All .env files including example values', 'Credentials and sessions', 'Member records and database exports',
      'node_modules', 'Binary media and native sources', 'Build outputs and backups', 'Admin/backend/legacy apps',
      'Git history and unrelated user directories', 'Tooling scripts, docs and lockfiles (later B06 review)'],
    limits: ['Read-only source identity and input preparation, not product acceptance.',
      'Snapshot copy is source only. No source module is executed.',
      'The basic credential guard is not a comprehensive secrets audit.',
      'Ignored new files are not included. Explicit build/source reconciliation remains C04.',
      'Binary/native resources are outside this static JS pass, not proven unused.'],
  };
  writeJson(path.join(EVIDENCE, 'source.json'), result);
  console.log(JSON.stringify({ prepared: true, sourceCount: sources.length, sourceFingerprint: result.sourceFingerprint,
    baselineDelta, routes: routes.length, groups: Object.keys(groups).length,
    unmapped: routes.filter(r => !r.groups.length) }));
}

function verifySnapshot() {
  const source = json(path.join(EVIDENCE, 'source.json'));
  for (const file of source.sources) {
    if (digest(fs.readFileSync(path.join(INPUT, file.file))) !== file.sha256) throw new Error(`Snapshot changed: ${file.file}`);
  }
  return source;
}

async function run() {
  const source = verifySnapshot();
  const output = path.join(WORK, 'rea.json');
  if (fs.existsSync(output)) throw new Error('Analysis output already exists; preserve the prior attempt.');
  const temp = path.join(WORK, 'temp');
  const home = path.join(WORK, 'home');
  fs.mkdirSync(temp, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const env = {};
  for (const name of ['SystemRoot', 'SYSTEMROOT', 'WINDIR', 'ComSpec', 'COMSPEC', 'PATH', 'PATHEXT']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  Object.assign(env, { TEMP: temp, TMP: temp, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home });
  const args = [REA, 'analyze-javascript-application', INPUT, '--format', 'json', '--max-heap-mb', '512',
    '--analysis-timeout-ms', '45000', '--max-semantic-nodes', '100000', '--max-semantic-nodes-per-file', '5000',
    '--max-semantic-unknowns', '10000', '--max-semantic-unknowns-per-file', '500'];
  const stdout = fs.openSync(output, 'wx');
  const stderr = fs.openSync(path.join(WORK, 'rea.stderr.log'), 'wx');
  const startedAt = new Date().toISOString();
  const child = spawn(process.execPath, args, { cwd: WORK, env, windowsHide: true, stdio: ['ignore', stdout, stderr] });
  fs.closeSync(stdout);
  fs.closeSync(stderr);
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', resolve); });
  const result = json(output);
  const normalized = result.normalized_result ?? result.details?.partial_observation?.normalized_result;
  const summary = { taskIds: source.taskIds, startedAt, finishedAt: new Date().toISOString(), exitCode: code,
    sourceFingerprint: source.sourceFingerprint, toolVersion: '6.7.0', output: path.relative(ROOT, output).replace(/\\/g, '/'),
    outputSha256: digest(fs.readFileSync(output)), evidenceId: result.evidence_id ?? null,
    error: result.error ?? null, diagnostics: result.details?.diagnostics ?? null,
    statistics: normalized?.statistics, graphNodes: normalized?.graph?.nodes?.length,
    graphEdges: normalized?.graph?.edges?.length, semanticCoverage: compactCoverage(normalized?.semantic_graph?.coverage),
    limitations: result.limitations ?? result.details?.partial_observation?.limitations,
    targetExecuted: false, applicationModified: false, runtimeAcceptance: false,
  };
  writeJson(path.join(EVIDENCE, 'analysis.json'), summary);
  verifySnapshot();
  console.log(JSON.stringify({ exitCode: code, statistics: summary.statistics, graphNodes: summary.graphNodes,
    graphEdges: summary.graphEdges, semanticStatus: summary.semanticCoverage?.status, error: summary.error }));
  process.exitCode = code;
}

if (require.main === module) {
  const mode = process.argv[2];
  Promise.resolve().then(() => {
    if (mode === '--prepare') return prepare();
    if (mode === '--run') return run();
    throw new Error('Use --prepare or --run. Sources are never executed.');
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { includeSource, compactCoverage };
