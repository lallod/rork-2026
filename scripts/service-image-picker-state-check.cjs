const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../rork-2026-main/expo/app/create-service-profile.tsx');
const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const button = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'ImagePickButton');
assert(button, 'ImagePickButton must exist');
const calls = [];
function visit(node) {
  if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'ImagePickButton') calls.push(node.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);
assert.equal(calls.length, 3, 'All three image controls must be tested');

const compiled = ts.transpileModule(`${button.getText(source)}
function renderButtons(isPickingImage, isSaving, galleryImageUrls, isServicePending) { const formLocked = isSaving || isServicePending; return [${calls.join(',')}]; }
module.exports = renderButtons;`, {
  fileName: filename,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React },
});
const presses = [];
const context = {
  module: { exports: {} },
  React: { createElement(type, props, ...children) {
    return typeof type === 'function' ? type({ ...props, children }) : { type, props: { ...props, children } };
  } },
  useTheme: () => ({ colors: { secondary: '#eee', primary: '#222' } }),
  styles: {}, TouchableOpacity: 'TouchableOpacity', ImagePlus: 'ImagePlus', Text: 'Text',
  MAX_SERVICE_GALLERY_IMAGES: 8,
  pickProviderImage: target => presses.push(target),
};
vm.runInNewContext(compiled.outputText, context, { filename, timeout: 2000 });
const render = context.module.exports;
const results = [];
function test(name, fn) {
  try { fn(); results.push({ name, status: 'PASS' }); }
  catch (error) { results.push({ name, status: 'FAIL', message: error.message }); }
}

const controls = [
  ['profile', 'create-service-pick-profile-image', 'Choose logo'],
  ['cover', 'create-service-pick-cover-image', 'Choose cover'],
  ['gallery', 'create-service-pick-gallery-images', 'Choose gallery'],
];
for (const count of [0, 7, 8]) {
  for (const active of [null, 'profile', 'cover', 'gallery']) {
    for (const saving of [false, true]) for (const pending of [false,true]) test(`gallery=${count}, picker=${active ?? 'idle'}, saving=${saving}, pending=${pending}`, () => {
      const rendered = render(active, saving, Array.from({ length: count }, (_, i) => `file:///image-${i}.png`), pending);
      controls.forEach(([target, testID, label], index) => {
        const { type, props } = rendered[index];
        const disabled = Boolean(active) || saving || pending || (target === 'gallery' && count >= 8);
        const expectedLabel = active === target ? 'Opening...' : target === 'gallery' && count >= 8 ? 'Gallery full' : label;
        assert.equal(type, 'TouchableOpacity');
        assert.equal(props.testID, testID);
        assert.equal(props.accessibilityRole, 'button');
        assert.equal(props.accessibilityLabel, expectedLabel);
        assert.equal(props.children[1].props.children[0], expectedLabel);
        assert.equal(props.disabled, disabled, target + ' native disabled');
        assert.equal(props['aria-disabled'], disabled, target + ' web disabled');
        assert.equal(props.accessibilityState.disabled, disabled, target + ' accessible disabled');
        assert.equal(props.accessibilityState.busy, active === target, target + ' busy must mean its picker is opening');
        if (!disabled) { props.onPress(); assert.equal(presses.at(-1), target); }
      });
    });
  }
}
const failures = results.filter(result => result.status === 'FAIL');
console.log(JSON.stringify({ status: failures.length ? 'FAIL' : 'PASS', checks: results.length, results }, null, 2));
if (failures.length) process.exitCode = 1;
