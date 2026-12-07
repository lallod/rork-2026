const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');

function sourceFile(relativePath) {
  const filename = path.join(root, relativePath);
  return ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
}

function variableInitializer(relativePath, name) {
  const source = sourceFile(relativePath);
  const matches = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      matches.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (matches.length !== 1) throw new Error(`Expected one initializer for ${name} in ${relativePath}`);
  return { node: matches[0], source };
}

function evaluate(source, filename, { imports = {}, globals = {} } = {}) {
  const compiled = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const context = {
    module, exports: module.exports,
    fetch() { throw new Error('Network access is forbidden in an isolated source test'); },
    ...globals,
    require(name) {
      if (name === '@/lib/feed/postAudience' && !Object.hasOwn(imports, name)) {
        return loadSource('rork-2026-main/expo/lib/feed/postAudience.ts');
      }
      // Existing store tests isolate their logic from the native filesystem.
      // Native cover integration tests explicitly supply the native adapter.
      if (name === '@/lib/events/localEventCoverStorage' && !Object.hasOwn(imports, name)) {
        return loadSource('rork-2026-main/expo/lib/events/localEventCoverStorage.ts');
      }
      if (!Object.hasOwn(imports, name)) throw new Error(`Unmocked import in ${filename}: ${name}`);
      return imports[name];
    },
  };
  vm.runInNewContext(compiled.outputText, context, { filename, timeout: 2000 });
  return module.exports;
}

function loadSource(relativePath, options) {
  const source = sourceFile(relativePath);
  return evaluate(source.text, source.fileName, options);
}

module.exports = { evaluate, loadSource, variableInitializer, ts };
