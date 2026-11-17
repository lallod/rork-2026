const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const app = 'rork-2026-main/expo/';
const out = path.join(root, 'docs/verification/rea-cleanup-2026-10-22');
const roots = [app, 'apps/web/', 'apps/mobile/', 'apps/api/', 'packages/shared/', 'services/',
  'supabase/functions/', 'supabase/migrations/', 'supabase/candidates/', 'scripts/', 'patches/', '.github/workflows/'];
const rootFiles = ['package.json', 'pnpm-workspace.yaml', 'turbo.json', 'tsconfig.base.json', 'app.json'];
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const codePattern = /\.(?:[cm]?[jt]sx?)$/;
const assetPattern = /\.(?:png|jpe?g|webp|avif|gif|svg|ttf|otf|woff2?|mp[34]|wav)$/i;
const textPattern = /\.(?:[cm]?[jt]sx?|css|json|ya?ml|sql|md|txt)$/;

function included(file) {
  if (!(rootFiles.includes(file) || roots.some(prefix => file.startsWith(prefix)))) return false;
  if (file.split('/').some(part => part.startsWith('.') && part !== '.github')) return false;
  if (/(?:^|\/)(?:node_modules|out|coverage|build|dist[^/]*|artifacts|data|tmp|logs)\//.test(file)) return false;
  if (/\.env|(?:^|\/)(?:google-services\.json|package-lock\.json|pnpm-lock\.yaml)|(?:credential|session|secret).*(?:\.json|\.dat|\.bin)$/i.test(file)) return false;
  return textPattern.test(file) || assetPattern.test(file) || file.endsWith('.patch');
}

function classification(file) {
  if (file.startsWith('scripts/')) return 'verification-or-operational-procedure';
  if (file.startsWith('supabase/migrations/')) return 'migration-history-retain';
  if (file.startsWith('supabase/candidates/')) return 'candidate-or-rollback-retain';
  if (file.startsWith('apps/mobile/') || file.startsWith('apps/api/')) return 'separate-legacy-workspace-retain';
  if (file.startsWith('services/')) return 'service-source-retain';
  if (file.endsWith('.patch') || file.includes('/build-support/')) return 'build-or-security-support-retain';
  if (file.includes('/assets/') || file.includes('/public/')) return 'resource-or-license';
  if (/\.generated\.json$/.test(file)) return 'generated-product-input-retain';
  if (file.startsWith(app)) return 'active-mobile-source';
  if (file.startsWith('apps/web/')) return 'active-admin-source';
  if (file.startsWith('packages/shared/')) return 'shared-contract';
  return 'build-configuration';
}

function main() {
  assert.equal(fs.existsSync(path.join(out, 'inventory.json')), false, 'Preserve prior evidence');
  const listed = [...new Set(execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...roots, ...rootFiles],
    { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\0').filter(Boolean))].sort();
  const contents = new Map(), files = [], omitted = [];
  for (const file of listed) {
    if (!included(file) || !fs.existsSync(path.join(root, file))) { omitted.push(file); continue; }
    const absolute = path.join(root, file), stat = fs.lstatSync(absolute);
    assert.ok(stat.isFile() && !stat.isSymbolicLink(), file);
    assert.ok(fs.realpathSync(absolute).startsWith(fs.realpathSync(root) + path.sep), file);
    const bytes = fs.readFileSync(absolute);
    files.push({ file, bytes: bytes.length, sha256: digest(bytes), classification: classification(file) });
    if (textPattern.test(file) && !file.endsWith('.generated.json')) contents.set(file, bytes.toString('utf8'));
  }
  const known = new Set(files.map(row => row.file));
  const moduleFiles = files.filter(row => codePattern.test(row.file) && row.file.startsWith(app)
    && !row.file.endsWith('.d.ts') && !row.file.includes('/scripts/') && !row.file.includes('/build-support/') && !row.file.includes('/plugins/'));
  const imports = [], dynamicImports = [], syntaxErrors = [], resources = [];
  const platformSuffixes = ['', '.web', '.native', '.ios', '.android'];
  const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'];
  function resolve(file, specifier) {
    if (!specifier.startsWith('.') && !specifier.startsWith('@/')) return [];
    const stem = specifier.startsWith('@/') ? app + specifier.slice(2)
      : path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier));
    const candidates = [stem, ...[stem, stem + '/index'].flatMap(base =>
      platformSuffixes.flatMap(platform => extensions.map(ext => base + platform + ext)))];
    return [...new Set(candidates)].filter(candidate => known.has(candidate));
  }
  for (const row of moduleFiles) {
    const source = ts.createSourceFile(row.file, contents.get(row.file), ts.ScriptTarget.Latest, true,
      row.file.endsWith('.tsx') ? ts.ScriptKind.TSX : row.file.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TS);
    for (const error of source.parseDiagnostics) syntaxErrors.push({ file: row.file, code: error.code });
    const record = (node, argument, operation) => {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      if (!argument || !ts.isStringLiteralLike(argument)) {
        dynamicImports.push({ file: row.file, line, operation }); return;
      }
      const specifier = argument.text, matches = resolve(row.file, specifier);
      imports.push({ file: row.file, line, operation, specifier, matches });
      if (matches.some(file => assetPattern.test(file))) resources.push({ file: row.file, line, specifier, matches });
    };
    const visit = node => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) record(node, node.moduleSpecifier, 'import-or-export');
      if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) record(node, node.arguments[0], 'import-or-require');
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  const entries = moduleFiles.filter(row => row.file.startsWith(app + 'app/')
    || path.posix.dirname(row.file) === app.slice(0, -1)).map(row => row.file);
  const edges = new Map();
  for (const row of imports) edges.set(row.file, [...(edges.get(row.file) || []), ...row.matches]);
  const reachable = new Set(), pending = [...entries];
  while (pending.length) {
    const file = pending.pop(); if (reachable.has(file)) continue;
    reachable.add(file); pending.push(...(edges.get(file) || []));
  }
  const referencedByName = file => {
    const basename = path.posix.basename(file), stem = basename.replace(/\.[^.]+$/, '');
    const relative = file.startsWith(app) ? file.slice(app.length) : file;
    const needles = [...new Set([basename, relative, file, stem])].filter(value => value.length > 3);
    return [...contents].filter(([other, text]) => other !== file && needles.some(value => text.includes(value)))
      .map(([other]) => other);
  };
  const candidates = moduleFiles.filter(row => !reachable.has(row.file)).map(row => ({ ...row,
    references: referencedByName(row.file), disposition: 'review-not-delete-authorization' }));
  const assetRows = files.filter(row => row.file.startsWith(app + 'assets/')).map(row => ({ ...row,
    directCodeReferences: resources.filter(ref => ref.matches.includes(row.file)).map(ref => ({ file: ref.file, line: ref.line })),
    otherTextReferences: referencedByName(row.file), disposition: 'review-config-native-build-and-license-before-removal' }));
  const groups = new Map();
  for (const row of files) {
    if (!row.bytes || row.file.startsWith('scripts/')) continue;
    const same = groups.get(row.sha256) || []; same.push(row); groups.set(row.sha256, same);
  }
  const duplicates = [...groups].filter(([, rows]) => rows.length > 1)
    .map(([sha256, rows]) => ({ sha256, bytesEach: rows[0].bytes, copies: rows.length,
      files: rows.map(row => ({ file: row.file, classification: row.classification })),
      disposition: 'equal-bytes-do-not-prove-interchangeable-build-role' }))
    .sort((a, b) => b.bytesEach * b.copies - a.bytesEach * a.copies);
  const manifest = JSON.parse(contents.get(app + 'package.json'));
  const appTexts = [...contents].filter(([file]) => file.startsWith(app) && !file.endsWith('package.json'));
  const dependencies = Object.entries(manifest.dependencies).map(([name, range]) => ({ name, range,
    references: appTexts.filter(([, text]) => text.includes(name)).map(([file]) => file),
    disposition: 'text-reference-only-not-safe-to-remove-native-or-transitive-dependency' }));
  const summary = { selectedFiles: files.length, selectedBytes: files.reduce((sum, row) => sum + row.bytes, 0),
    parsedMobileModules: moduleFiles.length, syntaxErrors: syntaxErrors.length, entryModules: entries.length,
    reachedFiles: reachable.size, unreachableCandidates: candidates.length, dynamicImports: dynamicImports.length,
    duplicateGroups: duplicates.length, mobileResources: assetRows.length,
    dependenciesWithoutTextReference: dependencies.filter(row => !row.references.length).length };
  const report = { schemaVersion: 1, taskIds: ['A01', 'A04', 'A05', 'B06'], capturedAt: new Date().toISOString(),
    sourceFingerprint: digest(JSON.stringify(files)), summary, files, omitted, syntaxErrors, imports, dynamicImports,
    entryModules: entries, reachableFiles: [...reachable].sort(), candidates, assets: assetRows, duplicates, dependencies,
    largestFiles: [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 25),
    limits: ['Only allowlisted repository source/resource roots are read. No private stores, accounts, membership data, environment or backups.',
      'No source executed, dependency changed, deletion or database operation. No new REA run; the prior bounded analyzer output is retained.',
      'Static reachability includes every Expo route/layout and platform candidate, not a runtime bundle or per-platform measurement.',
      'Reference substrings are conservative leads, not proof of liveness or dead code. Dependencies may be native, config plugins or implicit toolchain inputs.',
      'Old applications, migrations, generated catalogs, fixtures, rollback and historical evidence are retained unless separately proven removable.'],
  };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'inventory.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ ...summary, unreachable: candidates.map(row => ({ file: row.file, references: row.references.length })),
    largest: report.largestFiles.slice(0, 8), duplicates: duplicates.slice(0, 8),
    noDependencyText: dependencies.filter(row => !row.references.length).map(row => row.name) }, null, 2));
}
main();
