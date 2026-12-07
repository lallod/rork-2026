const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '../../..');
const evidence = 'docs/verification/c04-candidate146-github-2026-11-17/';
const output = path.join(root, 'tmp/c04-local-candidate-20261117');
const source = path.join(output, 'source');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const slash = value => value.replaceAll('\\', '/');
const json = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
function relative(absolute) {
  const result = slash(path.relative(root, absolute));
  assert.ok(result && !result.startsWith('../') && !path.isAbsolute(result));
  return result;
}
function safe(file) {
  assert.ok(file && !file.includes('\\') && !path.posix.isAbsolute(file));
  assert.ok(!file.split('/').some(part => part === '.' || part === '..'));
  return file;
}
function excluded(file) {
  if (/(^|\/)(?:\.next[^/]*|\.wrangler|node_modules|\.expo|\.temp|dist|build|coverage|artifacts|tmp|\.git)(\/|$)/.test(file)) return 'generated-or-installed';
  if (file === 'docs/beta-launch-package' || file.startsWith('docs/beta-launch-package/') ||
      /^docs\/beta-(?:launch-tracker(?:-refreshed)?\.csv|invite-messages\.md|tracker-report\.md|testers-from-tracker\.csv)$/.test(file) ||
      /^(?:beta-send-list\.csv|beta-launch-status\.csv|testers\.csv)$/.test(file)) return 'private-operational-data';
  if ((/(^|\/)\.env(?:\.|$)/.test(file) && !file.endsWith('.example')) ||
      /(?:^|\/)(?:credentials\.json|\.npmrc|\.pypirc)$/i.test(file) ||
      /\.(?:jks|keystore|p12|pfx|pem|sqlite(?:-shm|-wal)?|log|tsbuildinfo)$/i.test(file)) return 'private-or-machine-file';
  return null;
}
assert.ok(!fs.existsSync(output), 'Candidate directory must be new');
const gitNames = [...new Set(fs.readFileSync(0, 'utf8').trimEnd().split('\0').filter(Boolean).map(safe))];
assert.ok(gitNames.length > 1000 && gitNames.length < 10000, 'Unexpected bounded Git inventory');
const chosen = new Map();
const omitted = [];
function add(file, reason) {
  safe(file);
  const why = excluded(file);
  if (why) { omitted.push({ file, reason: why, contentRead: false }); return; }
  const target = path.join(root, file);
  if (!fs.existsSync(target)) { omitted.push({ file, reason: 'absent-preserved', contentRead: false }); return; }
  if (!fs.statSync(target).isFile()) return;
  const real = fs.realpathSync(target);
  assert.equal(relative(real), file, 'Linked source inputs are not copied');
  const entry = chosen.get(file) || { file, reasons: [] };
  if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  chosen.set(file, entry);
}
for (const file of gitNames) add(file, 'declared-workspace-or-support-root');
const previous = json(evidence + 'selected-build-inputs.json');
const graph = json(evidence + 'ci-inputs-reviewed.json');
for (const row of [...previous.files, ...graph.files]) add(row.file, 'previously-selected-named-input');

const planData = fs.readFileSync(path.join(root, 'PLAN.md'));
const planFiles = new Set();
for (const match of planData.toString('utf8').matchAll(/!?\[[^\]\r\n]*\]\((<[^>]+>|[^)\r\n]+)\)/g)) {
  const value = match[1].replace(/^<|>$/g, '');
  if (/^(?:https?:|mailto:|data:|codex:|#)/i.test(value)) continue;
  const file = relative(path.resolve(root, value.split('#')[0]));
  assert.ok(fs.existsSync(path.join(root, file)), 'Existing PLAN evidence must remain present');
  planFiles.add(file);
  add(file, 'private-local-plan-evidence');
}

// Resolve only static path syntax. No inspected project module or expression is executed.
const staticDocReferences = [];
for (const entry of graph.files.filter(row => row.parsedForLocalImports)) {
  const text = fs.readFileSync(path.join(root, entry.file), 'utf8');
  const ast = ts.createSourceFile(entry.file, text, ts.ScriptTarget.Latest, true);
  const declarations = new Map();
  function index(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const name = node.name.text;
      declarations.set(name, declarations.has(name) ? null : node.initializer);
    }
    ts.forEachChild(node, index);
  }
  index(ast);
  function value(node, stack = new Set()) {
    if (!node || stack.size > 12) return undefined;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) {
      if (node.text === '__dirname') return path.dirname(path.join(root, entry.file));
      if (stack.has(node.text)) return undefined;
      return value(declarations.get(node.text), new Set([...stack, node.text]));
    }
    if (ts.isParenthesizedExpression(node)) return value(node.expression, stack);
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = value(node.left, stack), right = value(node.right, stack);
      return typeof left === 'string' && typeof right === 'string' ? left + right : undefined;
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(ast);
      if (name === 'process.cwd' && node.arguments.length === 0) return root;
      const args = node.arguments.map(arg => value(arg, stack));
      if (!args.every(arg => typeof arg === 'string')) return undefined;
      if (name === 'path.join') return path.join(...args);
      if (name === 'path.resolve') return path.resolve(root, ...args);
      if (name === 'path.dirname' && args.length === 1) return path.dirname(args[0]);
    }
    return undefined;
  }
  function visit(node) {
    if (ts.isStringLiteralLike(node) || ts.isCallExpression(node)) {
      const raw = value(node);
      if (typeof raw === 'string' && raw.length < 1000) {
        const full = path.resolve(root, raw);
        if (full.startsWith(path.join(root, 'docs') + path.sep) && fs.existsSync(full) && fs.statSync(full).isFile()) {
          const file = relative(full);
          add(file, 'bounded-ci-static-document-reference');
          staticDocReferences.push({ file, referencedBy: entry.file });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
}

const expectedApp = json('docs/verification/b01-feed-startup146-build-2026-11-17/source-lock.json').sourceControls;
const deferredBuildOutput = 'apps/api/dist/index.js';
const deferredEntry = graph.directScriptFiles.find(row => row.file === deferredBuildOutput);
assert.ok(deferredEntry && deferredEntry.executesInCi === false);
assert.deepEqual(deferredEntry.reasons, ['apps/api/package.json:start']);
const required = new Set([...previous.files, ...graph.files].map(row => row.file).filter(file => file !== deferredBuildOutput));
for (const file of required) assert.ok(chosen.has(file), 'Named required input was excluded or absent: ' + file);
for (const file of planFiles) assert.ok(chosen.has(file), 'PLAN evidence cannot be silently omitted');
fs.mkdirSync(source, { recursive: true });
assert.equal(fs.realpathSync(output), output, 'Candidate output may not be linked');
const manifest = [];
for (const entry of [...chosen.values()].sort((a, b) => a.file.localeCompare(b.file, 'en'))) {
  const original = path.join(root, entry.file), target = path.join(source, entry.file);
  assert.ok(target.startsWith(source + path.sep));
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const originalHash = sha(fs.readFileSync(original));
  fs.copyFileSync(original, target, fs.constants.COPYFILE_EXCL);
  const copy = fs.readFileSync(target);
  assert.equal(sha(copy), originalHash, 'Copy integrity mismatch');
  if (entry.file.startsWith('rork-2026-main/expo/')) {
    const appFile = entry.file.slice('rork-2026-main/expo/'.length);
    if (expectedApp[appFile]) assert.equal(originalHash, expectedApp[appFile], 'Android146 source changed');
  }
  manifest.push({ ...entry, bytes: copy.length, sha256: originalHash,
    privacy: planFiles.has(entry.file) || entry.file.startsWith('docs/') ? 'local-only-review-required' : 'source-not-cleared-for-upload' });
}
assert.equal(Object.keys(expectedApp).filter(file => chosen.has('rork-2026-main/expo/' + file)).length, 517);
const report = {
  format: 'kurdlove.c04-local-candidate-package.v1', taskIds: ['C04'], recordedAt: new Date().toISOString(),
  result: 'LOCAL_PACKAGE_COPIED_BYTE_VERIFIED_NOT_SUBMISSION_READY',
  packageDirectory: relative(output), sourceDirectory: relative(source),
  analyzedPlanSha256: sha(planData), sourceFiles: manifest.length,
  totalBytes: manifest.reduce((n, row) => n + row.bytes, 0),
  namedInputsSatisfied: required.size, android146SourcesPreserved: 517,
  priorInputCorrection: { file: deferredBuildOutput, reason: 'Generated API start output, not reached by current CI; excluded rather than packaging compiled runtime data. Previous 1120-name metadata union includes this one non-source item.' },
  planEvidenceFiles: planFiles.size,
  staticDocumentReferences: [...new Map(staticDocReferences.map(row => [row.file + '\0' + row.referencedBy, row])).values()],
  files: manifest,
  omitted: [...new Map(omitted.map(row => [row.file, row])).values()],
  privacyBoundary: {
    delivery: 'Existing workspace only; inherited workspace access; no new sharing or permissions',
    uploadsAllowed: false, privacyReviewPassed: false, credentialStoreRead: false,
    actualEnvironmentFilesCopied: false, installedDependenciesCopied: false,
    note: 'Historical test records and media remain private local inputs. The Android146-pinned Google native client configuration is source configuration, not a newly obtained server credential. No archive is attached or uploaded.',
  },
  executionBoundary: {
    appCodeChanged: false, sourceFilesDeleted: false, testsExecutedDuringCopy: false,
    dependenciesInstalled: false, buildsRun: false, gitWrites: false, networkRequests: 0,
    backendWrites: false, environmentFlagsChanged: false, productionChanged: false,
    publish: false, candidateAccepted: false,
    note: 'This source directory has no independent Git metadata. Never run Git-writing or full CI commands here as if it were a checkout; only the explicitly selected path/plan checks are allowed.',
  },
};
fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ result: report.result, sourceDirectory: report.sourceDirectory,
  files: report.sourceFiles, totalBytes: report.totalBytes, namedInputs: required.size,
  planEvidenceFiles: planFiles.size, android146Sources: 517,
  staticDocumentFiles: new Set(staticDocReferences.map(row => row.file)).size,
  omittedGenerated: report.omitted.filter(row => row.reason === 'generated-or-installed').length,
  preservedAbsent: report.omitted.filter(row => row.reason === 'absent-preserved').map(row => row.file) }));
