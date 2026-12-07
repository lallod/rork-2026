const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('../rork-2026-main/expo/node_modules/typescript');
const file = path.join(__dirname, '../rork-2026-main/expo/app/service-profile.tsx');
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const nodes = [];
function visit(node) { nodes.push(node); ts.forEachChild(node, visit); }
visit(ast);
const declaration = name => nodes.find(n => ts.isVariableDeclaration(n) && n.name.getText(ast) === name);
const attribute = (node, name) => node.attributes.properties.find(p => ts.isJsxAttribute(p) && p.name.getText(ast) === name)?.initializer;
const opening = nodes.filter(n => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n));
function evaluate(node, globals) {
  const code = ts.transpileModule(`(${node.getText(ast)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return vm.runInNewContext(code, globals);
}
let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS ' + name); }
async function main() {
  for (const location of ['header', 'offering', 'request']) for (const fails of [true, false]) {
    await test(`${location} contact ${fails ? 'failure stays near its action' : 'success opens chat once'}`, async () => {
      const events = [], draft = 'QA no booking', name = 'Example consultation';
      const run = evaluate(declaration('openProviderMessage').initializer, {
        provider: { id: 'ai:test', businessName: 'AI test service' }, canContactProvider: true, isServiceActionBusy: false,
        liveCurrentUserId: 'member', serviceActionReady: true, serviceActionAccount: { isCurrent: () => true }, serviceActionPending: { current: null },
        providerUsesLiveApi: true, isSyntheticProvider: true, providerMessageUserId: 'ai:actor',
        setContactErrorLocation: value => events.push(['location', value]), setServiceNotice: value => events.push(['notice', value]),
        setIsCreatingContact: value => events.push(['busy', value]),
        createLiveServiceContact: async args => { events.push(['write', JSON.parse(JSON.stringify(args))]); if (fails) throw new Error('offline'); },
        openChat: args => events.push(['chat', JSON.parse(JSON.stringify(args))]),
      });
      await run(draft, name, location);
      assert.deepEqual(events.find(e => e[0] === 'write')[1], { providerId: 'ai:test', userId: 'member', serviceName: name, message: draft });
      assert.equal(events.filter(e => e[0] === 'write').length, 1);
      assert.equal(events.findLast(e => e[0] === 'busy')[1], false);
      assert.equal(events.find(e => e[0] === 'location')?.[1], null, 'Clear the previous inline error on explicit retry');
      if (fails) {
        assert.equal(events.filter(e => e[0] === 'chat').length, 0);
        assert.equal(events.findLast(e => e[0] === 'location')?.[1], location === 'header' ? null : location);
        assert.equal(events.findLast(e => e[0] === 'notice')?.[1], location === 'header' ? 'Could not create a service request for this provider' : null);
      } else {
        assert.equal(events.filter(e => e[0] === 'chat').length, 1);
        assert.equal(events.findLast(e => e[0] === 'location')[1], null);
        assert.equal(events.find(e => e[0] === 'chat')[1].draftMessage, draft);
      }
    });
  }
  await test('Own/unavailable/busy provider guards do not write or clear the draft', async () => {
    for (const overrides of [{ provider: null }, { canContactProvider: false }, { isServiceActionBusy: true }]) {
      const run = evaluate(declaration('openProviderMessage').initializer, { provider: {}, canContactProvider: true, isServiceActionBusy: false, ...overrides });
      await run('QA', 'Example', 'request');
    }
    assert.doesNotMatch(declaration('openProviderMessage').initializer.getText(ast), /setRequestPreferredTime|setRequestDetails|setTimeout|setInterval/);
  });
  await test('Request and offering buttons select their own inline location', () => {
    for (const [name, location] of [['askAboutService', 'offering'], ['sendStructuredServiceRequest', 'request']]) {
      const fn = declaration(name).initializer;
      const call = nodes.find(n => ts.isCallExpression(n) && n.expression.getText(ast) === 'openProviderMessage' && n.pos >= fn.pos && n.end <= fn.end);
      assert.equal(call.arguments[2]?.text, location);
    }
  });
  await test('Inline errors are translated, announced and placed beside the matching control', () => {
    for (const [location, buttonId] of [['request', 'service-profile-send-request'], ['offering', 'service-profile-ask-']]) {
      const error = opening.find(n => attribute(n, 'testID')?.text === `service-profile-${location}-error`);
      assert(error, location + ' error must be rendered');
      assert.equal(attribute(error, 'accessibilityRole')?.text, 'alert');
      assert.equal(attribute(error, 'accessibilityLiveRegion')?.text, 'polite');
      assert.equal(attribute(error, 'translate'), undefined);
      assert.match(error.parent.getText(ast), /Could not create a service request for this provider/);
      let condition = error.parent;
      while (condition && !ts.isConditionalExpression(condition)) condition = condition.parent;
      assert.equal(condition?.condition.getText(ast), `contactErrorLocation === "${location}"`);
      let section = error.parent.parent;
      while (section && !(ts.isJsxElement(section) && section.openingElement.tagName.getText(ast) === 'View')) section = section.parent;
      assert(section);
      assert(section.getText(ast).includes(buttonId), 'Error must be in the same section as the action');
    }
  });
  console.log(JSON.stringify({ status: 'PASS', passed, scope: 'Actual contact handler and JSX; native evidence remains separate' }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
