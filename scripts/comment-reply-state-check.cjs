const assert = require('node:assert/strict');
const fs = require('node:fs');
const { variableInitializer, evaluate, loadSource, ts } = require('./lib/isolated-source-test.cjs');
const file = 'rork-2026-main/expo/components/CommentsSheet.tsx';
const cases = [];
function fixture(name, overrides = {}) {
  const state = { text: '@Member ', reply: { id: 'other', userName: 'Member' }, notice: 'Write a reply before sending.', writes: 0, ...overrides };
  const globals = {
    useCallback: callback => callback, isSending: Boolean(overrides.sending),
    setInputText: value => { state.text = typeof value === 'function' ? value(state.text) : value; state.writes++; },
    setReplyTo: value => { state.reply = value; state.writes++; },
    setSendNotice: value => { state.notice = value; state.writes++; },
  };
  const { node, source } = variableInitializer(file, name);
  return { state, run: evaluate(`module.exports = ${node.getText(source)}`, 'comment-reply-state.ts', { globals }) };
}
function test(name, run) { run(); cases.push({ name, status: 'PASS' }); }
test('Cancel clears reply target, unsent draft and stale validation notice', () => {
  const f = fixture('handleCancelReply'); f.run();
  assert.equal(f.state.reply, null); assert.equal(f.state.text, ''); assert.equal(f.state.notice, null);
});
test('Cancel clears a failed-send notice without writing or replaying a comment', () => {
  const f = fixture('handleCancelReply', { notice: 'Could not post comment. Your draft is still here.' }); f.run();
  assert.equal(f.state.notice, null); assert.equal(f.state.writes, 3);
});
test('Cancel cannot mutate an in-flight submission', () => {
  const f = fixture('handleCancelReply', { sending: true }); f.run(); assert.equal(f.state.writes, 0);
});
test('Starting a reply clears a previous reply validation notice', () => {
  const f = fixture('handleReply', { text: '' }), target = { id: 'new', userName: 'New Member' }; f.run(target);
  assert.equal(f.state.reply, target); assert.equal(f.state.text, '@New Member '); assert.equal(f.state.notice, null);
});
test('Starting a reply preserves an existing unsent draft', () => {
  const f = fixture('handleReply', { text: 'Unsent body' }); f.run({ id: 'new', userName: 'New Member' });
  assert.equal(f.state.text, 'Unsent body'); assert.equal(f.state.notice, null);
});
test('Reply selection cannot mutate an in-flight submission', () => {
  const f = fixture('handleReply', { sending: true }); f.run({ id: 'new', userName: 'New Member' }); assert.equal(f.state.writes, 0);
});
test('Visible cancel control invokes the tested handler and remains disabled while sending', () => {
  const source = fs.readFileSync(file, 'utf8');
  assert.match(source, /accessibilityLabel="Cancel reply"[^\n]+disabled=\{isSending\}[^\n]+onPress=\{handleCancelReply\}/);
});

for (const count of [0, 1, 2, 120]) {
  test(`Comment count ${count} is one complete translatable label`, () => {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const matches = [];
    function visit(node) {
      if (ts.isJsxElement(node) && node.openingElement.attributes.properties.some(attribute =>
        ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'testID'
        && attribute.initializer && ts.isStringLiteral(attribute.initializer)
        && attribute.initializer.text === 'comments-count')) matches.push(node);
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(matches.length, 1);
    const children = matches[0].children.filter(child => !ts.isJsxText(child) || child.text.trim());
    assert.equal(children.length, 1);
    assert(ts.isJsxExpression(children[0]) && children[0].expression);
    const label = evaluate(`module.exports = ${children[0].expression.getText(source)}`, 'comment-count.ts', { globals: { displayedTotalCount: count } });
    assert.equal(label, `${count} ${count === 1 ? 'comment' : 'comments'}`);
    const { translateSoraniDynamic } = loadSource('rork-2026-main/expo/lib/i18n/soraniDynamic.ts', {
      imports: { './soraniLegacy.generated': { soraniLegacyTranslations: {} }, './soraniManual': { soraniManualTranslations: {} } },
    });
    assert.equal(translateSoraniDynamic(label), `${count} \u0628\u06c6\u0686\u0648\u0648\u0646`);
  });
}
console.log(JSON.stringify({ status: 'PASS', cases: cases.length, results: cases }, null, 2));
