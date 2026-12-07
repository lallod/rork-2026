const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = path.join(__dirname, '../rork-2026-main/expo/app/(tabs)/messages/chat.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const fn = nodes.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'calculateDisplayedServiceRating');
assert(fn);
const code = ts.transpileModule(fn.getText(ast), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const calculate = vm.runInNewContext(code + '\ncalculateDisplayedServiceRating;');
const cases = [
  ['Live rows already counted in provider aggregate', 4.5, 2, [{ rating: 4 }, { rating: 5 }], true, { rating: 4.5, reviews: 2 }],
  ['Loaded live rows give current rating without duplicate count', 4.5, 2, [{ rating: 4 }, { rating: 5 }, { rating: 3 }], true, { rating: 4, reviews: 3 }],
  ['Live pending query preserves provider aggregate', 4.5, 2, [], true, { rating: 4.5, reviews: 2 }],
  ['Live partial rows do not shrink provider total', 4.5, 10, [{ rating: 4 }, { rating: 5 }], true, { rating: 4.5, reviews: 10 }],
  ['Empty live provider remains unrated', 0, 0, [], true, { rating: 0, reviews: 0 }],
  ['Local extra reviews still augment fixture aggregate', 4.5, 2, [{ rating: 3 }], false, { rating: 4, reviews: 3 }],
  ['Local no-feedback fallback is preserved', 4.5, 2, [], false, { rating: 4.5, reviews: 2 }],
  ['Empty local provider remains unrated', 0, 0, [], false, { rating: 0, reviews: 0 }],
];
for (const [name, rating, count, reviews, live, expected] of cases) {
  assert.deepEqual(JSON.parse(JSON.stringify(calculate(rating, count, reviews, live))), expected, name);
  console.log('PASS ' + name);
}
const call = nodes.find(n => ts.isCallExpression(n) && n.expression.getText(ast) === 'calculateDisplayedServiceRating');
assert.equal(call.arguments[3]?.getText(ast), 'dataSourceMode === "live"');
console.log('PASS Live/local mode is supplied by the actual chat metric consumer');
console.log(JSON.stringify({ status: 'PASS', passed: cases.length + 1, scope: 'Chat service review counts; native comparison remains separate' }));
