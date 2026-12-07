const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isBuiltin } = require('node:module');
const ts = require('../rork-2026-main/expo/node_modules/typescript');

const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'rork-2026-main/expo');
const INPUT = path.join(ROOT, '.local/state/analysis-tools/mobile-20261022/input');
const OUT = path.join(ROOT, 'docs/verification/rea-mobile-2026-10-22');
const snapshot = JSON.parse(fs.readFileSync(path.join(OUT, 'source.json'), 'utf8'));
const included = new Set(snapshot.sources.map(item => item.file));
const manifest = JSON.parse(fs.readFileSync(path.join(INPUT, 'package.json'), 'utf8'));
const dependencies = new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }));
const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'];
const platforms = ['', '.web', '.native', '.ios', '.android'];
const isSource = file => /\.(?:tsx?|jsx?|mjs|cjs)$/.test(file);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function resolveImport(file, specifier) {
  if (!specifier.startsWith('.') && !specifier.startsWith('@/')) {
    const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
    return { kind: isBuiltin(specifier) ? 'node-builtin' : dependencies.has(name) ? 'declared-package' : 'external-review', name, files: [] };
  }
  const base = specifier.startsWith('@/') ? specifier.slice(2) : path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
  if (base.startsWith('../') || path.posix.isAbsolute(base)) return { kind: 'outside-app-review', files: [] };
  const candidates = [...new Set([base, ...[base, `${base}/index`].flatMap(stem =>
    platforms.flatMap(platform => extensions.map(extension => `${stem}${platform}${extension}`)))])];
  const matches = candidates.filter(candidate => included.has(candidate));
  if (matches.length) return { kind: 'internal-candidates', files: matches };
  const existing = candidates.filter(candidate => fs.existsSync(path.join(APP, candidate)) && fs.statSync(path.join(APP, candidate)).isFile());
  return { kind: existing.length ? 'resource-or-excluded-source' : 'unresolved-local', files: existing };
}

function unwrap(node) {
  while (node && (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node) || ts.isNonNullExpression(node)
    || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression;
  return node;
}

function literal(node) {
  node = unwrap(node);
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}

function routeTarget(node) {
  node = unwrap(node);
  const direct = literal(node);
  if (direct !== null) return direct;
  if (!node || !ts.isObjectLiteralExpression(node)) return null;
  const field = node.properties.find(p => ts.isPropertyAssignment(p) && p.name.getText().replace(/['"]/g, '') === 'pathname');
  return field ? literal(field.initializer) : null;
}

function normalizedRoute(value) {
  return value.split(/[?#]/)[0].split('/').filter(part => !/^\(.+\)$/.test(part)).join('/') || '/';
}

function routeExists(target) {
  if (!target.startsWith('/')) return true;
  const normalized = normalizedRoute(target);
  return snapshot.routes.some(route => {
    const pattern = route.route.split('/').map(part => /^\[.+\]$/.test(part) ? '[^/]+' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/');
    return new RegExp(`^${pattern}$`).test(normalized);
  });
}

const files = [];
for (const entry of snapshot.sources.filter(item => isSource(item.file))) {
  const bytes = fs.readFileSync(path.join(INPUT, entry.file));
  if (hash(bytes) !== entry.sha256) throw new Error(`Snapshot changed: ${entry.file}`);
  const source = ts.createSourceFile(entry.file, bytes.toString('utf8'), ts.ScriptTarget.Latest, true,
    /[jt]sx$/.test(entry.file) ? ts.ScriptKind.TSX : /\.ts$/.test(entry.file) ? ts.ScriptKind.TS : ts.ScriptKind.JS);
  const record = { file: entry.file, imports: [], navigation: [], controls: [], backendCalls: [], emptyHandlers: [],
    syntaxErrors: source.parseDiagnostics.map(d => ({ line: source.getLineAndCharacterOfPosition(d.start ?? 0).line + 1, code: d.code })) };
  const line = node => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
  function addImport(node, specifier) {
    if (specifier !== null) record.imports.push({ line: line(node), specifier, ...resolveImport(entry.file, specifier) });
  }
  function addNavigation(node, argument, operation) {
    const target = routeTarget(argument);
    record.navigation.push({ line: line(node), operation, target,
      status: target === null ? 'dynamic-needs-flow-review' : routeExists(target) ? 'static-target-exists' : 'missing-static-route' });
  }
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) addImport(node, literal(node.moduleSpecifier));
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      if (callee === 'require' || node.expression.kind === ts.SyntaxKind.ImportKeyword) addImport(node, literal(node.arguments[0]));
      if (/^(router|navigation)\.(push|replace|navigate)$/.test(callee)) addNavigation(node, node.arguments[0], callee);
      if (/\.(rpc|from|invoke)$/.test(callee)) {
        const target = literal(node.arguments[0]);
        if (target !== null) record.backendCalls.push({ line: line(node), operation: callee, target });
      }
    }
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(source);
      const expression = node.initializer && ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (name === 'href') addNavigation(node, expression, 'href');
      if (/^on(?:Press|LongPress|Submit|Change|ValueChange|Select|Refresh|EndReached)/.test(name)) {
        const handler = expression && ts.isIdentifier(expression) ? expression.text : expression ? ts.SyntaxKind[expression.kind] : 'missing';
        record.controls.push({ line: line(node), event: name, handler });
        if (expression && (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) && ts.isBlock(expression.body) && !expression.body.statements.length) {
          record.emptyHandlers.push({ line: line(node), event: name, status: 'requires-context-not-proven-defect' });
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  files.push(record);
}

const byFile = new Map(files.map(file => [file.file, file]));
function reachable(start) {
  const found = new Set();
  const pending = [start];
  while (pending.length) {
    const current = pending.pop();
    if (found.has(current)) continue;
    found.add(current);
    const record = byFile.get(current);
    if (record) for (const item of record.imports) pending.push(...item.files.filter(file => included.has(file)));
  }
  return [...found].sort();
}

const routes = snapshot.routes.map(route => {
  const reached = reachable(route.file);
  const entry = byFile.get(route.file);
  return { ...route, sourceParsed: Boolean(entry && !entry.syntaxErrors.length),
    directControls: entry?.controls.length ?? 0, directNavigation: entry?.navigation ?? [],
    directImports: entry?.imports ?? [], reachableSourceCount: reached.length,
    reachableApiModules: reached.filter(file => file.startsWith('lib/api/')),
    boundary: 'Static module reachability, not per-button runtime or authorized server acceptance. Layout/provider imports are assessed separately.' };
});
const groups = Object.keys(snapshot.groups).map(id => ({ id, routes: routes.filter(route => route.groups.includes(id)).map(route => route.route),
  status: 'STATIC_SOURCE_MAPPED_RUNTIME_EVIDENCE_RETAINED', physicalAcceptance: false }));
const flatten = key => files.flatMap(file => file[key].map(value => ({ file: file.file, ...value })));
const imports = flatten('imports');
const navigation = flatten('navigation');
const result = { taskIds: ['A01', 'B01', 'B02', 'B03', 'B04'], at: new Date().toISOString(),
  sourceFingerprint: snapshot.sourceFingerprint, files, routes, groups,
  statistics: { parsedFiles: files.length, syntaxErrors: flatten('syntaxErrors').length, imports: imports.length,
    controls: flatten('controls').length, navigationReferences: navigation.length, backendCallLiterals: flatten('backendCalls').length,
    routes: routes.length, groups: groups.length },
  reviewCandidates: { imports: imports.filter(item => ['unresolved-local', 'outside-app-review', 'external-review'].includes(item.kind)),
    navigation: navigation.filter(item => item.status !== 'static-target-exists'), emptyHandlers: flatten('emptyHandlers') },
  limitations: ['AST inventory supplements REA with the actual Expo @/ alias and platform filename candidates.',
    'Platform candidates are not a claim that every file is selected on every platform.',
    'No type checking, code execution, private data or remote calls occurred.',
    'Dynamic navigation, callback indirection and server behavior require focused review, not automatic PASS.',
    'Empty handlers can intentionally swallow modal taps; candidates are not automatically defects.',
    'The api operation list can include unrelated .from/.invoke methods; callers must be reviewed.',
    'The prior S01-S22 gallery and current runtime evidence retain their original versions and test limits.'] };
fs.writeFileSync(path.join(OUT, 'route-map.json'), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ ...result.statistics, importReviewCandidates: result.reviewCandidates.imports.length,
  navigationReviewCandidates: result.reviewCandidates.navigation.length, emptyHandlers: result.reviewCandidates.emptyHandlers.length }));
