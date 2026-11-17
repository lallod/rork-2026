const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const { chromium } = require(require.resolve('playwright', { paths: [path.resolve(__dirname, '../rork-2026-main/expo')] }));
const file = path.resolve(__dirname, '../rork-2026-main/expo/app/service-profile.tsx');
const source = fs.readFileSync(file, 'utf8'), ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const declaration = nodes.find(n => ts.isVariableDeclaration(n) && n.name.getText(ast) === 'styles');
const styles = vm.runInNewContext(ts.transpileModule(`(${declaration.initializer.getText(ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
  { StyleSheet: { create: value => value, absoluteFill: {}, hairlineWidth: 1 }, Platform: { OS: 'android' } });
const results = [];
async function test(name, run) { try { await run(); results.push({ name, status: 'PASS' }); } catch (e) { results.push({ name, status: 'FAIL', error: e.message }); } }
async function main() {
  await test('Actual JSX retains every gallery image and its stable URI key', () => {
    const maps = nodes.filter(n => ts.isCallExpression(n) && n.expression.getText(ast) === 'provider.gallery.map');
    assert.equal(maps.length, 1);
    const image = maps[0].arguments[0].body;
    assert(ts.isParenthesizedExpression(image));
    const jsx = image.expression;
    assert(ts.isJsxSelfClosingElement(jsx));
    assert.equal(jsx.tagName.getText(ast), 'Image');
    const attr = name => jsx.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === name)?.initializer?.getText(ast);
    assert.equal(attr('key'), '{photo}'); assert.equal(attr('source'), '{{ uri: photo }}');
    assert.match(attr('style'), /styles\.galleryImage/); assert.equal(attr('contentFit'), '"cover"');
  });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*', route => route.abort());
    await page.setContent('<main id="gallery"></main>');
    for (const width of [256, 288, 326, 366, 704]) for (const direction of ['ltr', 'rtl']) for (const count of [1, 2, 3, 8]) {
      await test(`${width}px ${direction} ${count} images remain visible without thin strips`, async () => {
        const layout = await page.evaluate(({ styles, width, direction, count }) => {
          const el = document.getElementById('gallery'); el.replaceChildren();
          const apply = (node, style) => { for (const [key, value] of Object.entries(style)) node.style[key] = typeof value === 'number' && !['flex', 'flexGrow', 'flexShrink'].includes(key) ? value + 'px' : String(value); };
          el.removeAttribute('style'); Object.assign(el.style, { display: 'flex', width: width + 'px', direction }); apply(el, styles.gallery);
          for (let i = 0; i < count; i++) { const image = document.createElement('div'); apply(image, styles.galleryImage); el.appendChild(image); }
          const bounds = el.getBoundingClientRect();
          return Array.from(el.children, node => { const b = node.getBoundingClientRect(); return { left: b.left - bounds.left, top: b.top - bounds.top, right: b.right - bounds.left, width: b.width, height: b.height }; });
        }, { styles: { gallery: styles.gallery, galleryImage: styles.galleryImage }, width, direction, count });
        assert.equal(layout.length, count);
        for (const b of layout) { assert(b.width >= (width - 7) / 2 - 1, 'Image compressed into a strip'); assert.equal(b.height, 104); assert(b.left >= -1 && b.right <= width + 1, 'Horizontal overflow'); }
        assert.equal(new Set(layout.map(b => b.top)).size, Math.ceil(count / 2), 'Expected at most two images per row');
        for (let i = 0; i + 1 < count; i += 2) { assert.equal(layout[i].top, layout[i + 1].top); assert.equal(direction === 'ltr' ? layout[i].left < layout[i + 1].left : layout[i].left > layout[i + 1].left, true); }
      });
    }
  } finally { await browser.close(); }
  const failed = results.filter(r => r.status === 'FAIL').length;
  console.log(JSON.stringify({ check: 'service-gallery-layout', status: failed ? 'FAIL' : 'PASS', checks: results.length, passed: results.length - failed, failed, scope: 'Actual JSX and styles in isolated browser flex layout; native acceptance is separate', results }, null, 2));
  if (failed) process.exitCode = 1;
}
module.exports = { main };
if (require.main === module) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
