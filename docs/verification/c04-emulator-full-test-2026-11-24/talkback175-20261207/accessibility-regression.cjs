const fs = require('fs'), vm = require('vm'), assert = require('assert/strict');
const { ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/app/(tabs)/profile/index.tsx';
const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declaration = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'ProfileLikedRow');
assert(declaration, 'Liked row must be exercised from production source');
const compiled = ts.transpileModule(declaration.getText(source) + '\nexports.render=ProfileLikedRow;', {
  fileName: 'liked-row.tsx', compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;
function render(id, displayed, original = displayed) {
  const calls = [], context = { exports: {}, useTheme: () => ({colors:{}}), styles: {}, router: {push: value => calls.push(value)} };
  for (const tag of ['TouchableOpacity','View','Text','Heart','ChevronRight','MemberTranslationField']) context[tag] = tag;
  context.React = {createElement: (type, props, ...children) => ({type, props, children})};
  vm.runInNewContext(compiled, context, {timeout:1000});
  const wrapper = context.exports.render({post:{id,userName:'Same author',content:original},translation:{}});
  return {row:wrapper.children[0](displayed), calls};
}
const tests=[];
function check(name, run) {try {run();tests.push({name,status:'PASS'});} catch(error) {tests.push({name,status:'FAIL',error:error.message});}}
check('different posts by one author have distinguishable accessible names', () => {
  const first=render('first','Morning coffee'), second=render('second','Evening walk');
  assert.notEqual(first.row.props.accessibilityLabel,second.row.props.accessibilityLabel);
  assert(first.row.props.accessibilityLabel.includes('Morning coffee'));
  assert(second.row.props.accessibilityLabel.includes('Evening walk'));
});
check('accessible name follows the displayed translation, not hidden original text', () => {
  const label=render('translated','Synlig oversettelse','Hidden original').row.props.accessibilityLabel;
  assert(label.includes('Synlig oversettelse')); assert(!label.includes('Hidden original'));
});
check('activation retains the exact target and button role', () => {
  for (const id of ['first','second']) {const r=render(id,'Caption');assert.equal(r.row.props.accessibilityRole,'button');r.row.props.onPress();assert.equal(r.calls.length,1);assert.equal(r.calls[0].pathname,'/post-detail');assert.equal(r.calls[0].params.postId,id);}
});
check('empty and whitespace captions retain the useful author fallback', () => {
  for (const text of ['', '   ']) assert.equal(render('empty',text).row.props.accessibilityLabel,'Open liked post by Same author');
});
const failed=tests.filter(x=>x.status==='FAIL').length;
console.log(JSON.stringify({status:failed?'FAIL':'PASS',passed:tests.length-failed,failed,tests},null,2));if(failed)process.exitCode=1;
