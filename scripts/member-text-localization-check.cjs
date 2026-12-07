const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { ts, evaluate, variableInitializer } = require('./lib/isolated-source-test.cjs');
const { translator } = require('./admin-language-profile-display-check.cjs');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const React = require(require.resolve('react', { paths: [app] }));
const { renderToStaticMarkup } = require(require.resolve('react-dom/server', { paths: [app] }));
const { api } = translator();

// Named rendering boundaries only, not a fresh whole-app language inventory.
const originalFields = {
  'components/PostCard.tsx': ['post.userName', 'contentText', 'tag'],
  'components/CommentsSheet.tsx': ['comment.userName', 'comment.text', 'commentAction?.comment.userName', 'commentAction?.comment.text', 'replyTo.userName'],
  'components/ConversationItem.tsx': ['conversation.userName'],
  'components/SwipeCard.tsx': ['profile.name', 'profile.bio', 'profile.location'],
  'app/story-viewer.tsx': ['storyCaption', 'sentReply'],
  'app/(tabs)/messages/chat.tsx': ['name', 'provider.businessName', 'service.name', 'sharedPreview.name', 'item.text', 'displayName'],
  'app/(tabs)/messages/index.tsx': ['match.name'],
  'app/message-requests.tsx': ['request.name', 'request.message'],
  'app/user-profile.tsx': ['profile.name', 'profile.location', 'profile.hometown', 'profile.aboutMe', 'profile.bio', 'culture.connectionToHomeland', 'dating.idealDate'],
  'app/(tabs)/profile/index.tsx': ['currentUser.name', 'currentUser.bio', 'post.content', 'post.userName'],
  'app/events.tsx': ['item.title', 'item.description', 'featuredEvent.title', 'featuredEvent.description', 'featuredEvent.organizer'],
  'app/event-detail.tsx': ['event.title', 'event.organizer', 'event.description'],
  'app/my-events.tsx': ['event.title'],
  'app/questions.tsx': ['item.title', 'item.body'],
  'app/question-detail.tsx': ['answer.body', 'question.title', 'question.body'],
  'app/service-profile.tsx': ['provider.businessName', 'provider.bio', 'service.name', 'item.businessName', 'review.author', 'review.body'],
  'app/my-services.tsx': ['provider.businessName'],
  'app/service-map.tsx': ['item.businessName', 'provider.businessName'],
  'app/search.tsx': ['item.title', 'item.subtitle'],
};

function tree(file) {
  return ts.createSourceFile(file, fs.readFileSync(path.join(app, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
function textFields(file) {
  const source = tree(file), fields = [];
  const visit = node => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'Text') {
      for (const child of node.children) if (ts.isJsxExpression(child) && child.expression) {
        fields.push({ node, expression: child.expression.getText(source), source });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return fields;
}
function translationFlag(field) {
  const attr = field.node.openingElement.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.text === 'translate');
  return attr?.initializer && ts.isJsxExpression(attr.initializer) ? attr.initializer.expression?.getText(field.source) : undefined;
}

function collect(node, predicate) {
  const matches = [];
  const visit = child => { if (predicate(child)) matches.push(child); ts.forEachChild(child, visit); };
  visit(node);
  return matches;
}
function attribute(node, name, source) {
  const opening = ts.isJsxElement(node) ? node.openingElement : node;
  const value = opening.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.text === name)?.initializer;
  return value && ts.isJsxExpression(value) ? value.expression?.getText(source) : value?.getText(source);
}
function elements(source, tag, within = source) {
  return collect(within, node => (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
    (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText(source) === tag);
}
function declaration(source, name) {
  const matches = collect(source, node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.equal(matches.length, 1, `Expected one function ${name}`);
  return matches[0];
}
function renderer(node) {
  const expressions = node.children.filter(child => ts.isJsxExpression(child) && child.expression).map(child => child.expression);
  assert.equal(expressions.length, 1, 'Translation wrapper must have one renderer');
  return expressions[0];
}
function assertRenderer(source, callback, expectedFlag = 'false') {
  assert.ok(ts.isArrowFunction(callback), 'Expected an inline render function');
  assert.equal(callback.parameters.length, 1);
  const parameter = callback.parameters[0].name.getText(source), fields = [];
  const visit = node => {
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return;
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText(source);
      if (tag === 'Text') {
        for (const child of node.children) if (ts.isJsxExpression(child) && child.expression?.getText(source) === parameter) {
          const field = { node, source, expression: parameter };
          assert.equal(translationFlag(field), expectedFlag, `${source.fileName}: ${parameter} must bypass UI dictionary lookup`);
          fields.push(field);
        }
      } else if (node.children.some(child => ts.isJsxExpression(child) && child.expression && ts.isArrowFunction(child.expression))) {
        // Nested translation must receive the preceding result, not silently return to the original text.
        if (attribute(node, 'displayText', source) === parameter) fields.push(...assertRenderer(source, renderer(node), expectedFlag));
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(callback.body);
  assert.ok(fields.length, `${source.fileName}: renderer output ${parameter} does not reach protected Text`);
  return fields;
}
function wrapperFields(source, tag, attrs, count = 1, within = source, flag = 'false') {
  const matches = elements(source, tag, within).filter(node => Object.entries(attrs).every(([name, value]) => attribute(node, name, source) === value));
  assert.equal(matches.length, count, `${source.fileName}: ${tag} ${JSON.stringify(attrs)}`);
  return matches.flatMap(node => { assert.ok(ts.isJsxElement(node)); return assertRenderer(source, renderer(node), flag); });
}

// Explicit source-to-render contracts for fields moved by B01. Keep originalFields as the provenance register.
const movedFields = {
  'components/PostCard.tsx': { contentText: ['MemberTranslationField', { original: 'post.translationBody ?? post.content', displayText: 'contentText' }] },
  'components/CommentsSheet.tsx': { 'comment.text': ['MemberTranslationField', { original: 'comment.text' }] },
  'components/SwipeCard.tsx': { 'profile.bio': ['MemberTranslationField', { original: 'profile.bio' }] },
  'app/story-viewer.tsx': { storyCaption: ['StoryCaptionTranslation', { caption: 'storyCaption' }] },
  'app/(tabs)/messages/chat.tsx': { 'service.name': ['MemberTranslationField', { original: 'service.name' }] },
  'app/user-profile.tsx': {
    'profile.aboutMe': ['MemberTranslationField', { original: 'profile.aboutMe ?? ""' }],
    'profile.bio': ['MemberTranslationField', { original: 'profile.bio' }],
  },
  'app/events.tsx': {
    'item.title': ['EventTranslationField', { original: 'item.title', field: '"title"' }, 2],
    'item.description': ['EventTranslationField', { original: 'item.description', field: '"description"' }, 2],
  },
  'app/event-detail.tsx': {
    'event.title': ['EventTranslationField', { original: 'event.title', field: '"title"' }],
    'event.description': ['EventTranslationField', { original: 'event.description', field: '"description"' }],
  },
  'app/my-events.tsx': { 'event.title': ['MemberTranslationField', { original: 'event.title' }] },
  'app/questions.tsx': {
    'item.title': ['QuestionContentTranslation', { question: 'item', field: '"title"' }],
    'item.body': ['QuestionContentTranslation', { question: 'item', field: '"body"' }],
  },
  'app/question-detail.tsx': {
    'answer.body': ['AnswerContentTranslation', { answer: 'answer' }],
    'question.title': ['QuestionContentTranslation', { question: 'question', field: '"title"' }],
    'question.body': ['QuestionContentTranslation', { question: 'question', field: '"body"' }],
  },
  'app/service-profile.tsx': {
    'provider.bio': ['ServiceBioTranslation', { original: 'provider.bio' }],
    'service.name': ['ServiceOfferingTranslation', { service: 'service', field: '"name"' }, 2],
  },
};
function reconciledFields(file, expression) {
  const source = tree(file), binding = movedFields[file]?.[expression];
  if (binding) return wrapperFields(source, ...binding);
  if (file === 'app/service-profile.tsx' && expression === 'review.body') {
    return ['SyntheticServiceTranslation', 'AiServiceMemberReviewTranslation', 'MemberTranslationField']
      .flatMap(tag => wrapperFields(source, tag, { original: 'review.body' }));
  }
  if (file === 'app/events.tsx' && expression.startsWith('featuredEvent.')) {
    const uses = elements(source, 'FeaturedEventCard');
    assert.equal(uses.length, 1);
    assert.equal(attribute(uses[0], 'item', source), 'featuredEvent');
    const scope = declaration(source, 'FeaturedEventCard'), field = expression.split('.')[1];
    if (field !== 'organizer') return wrapperFields(source, 'EventTranslationField', { original: `item.${field}`, field: JSON.stringify(field) }, 1, scope);
    const fields = textFields(file).filter(item => item.expression === 'item.organizer' && item.node.pos > scope.pos && item.node.end < scope.end);
    assert.equal(fields.length, 1);
    return fields;
  }
  if (file === 'app/(tabs)/messages/chat.tsx' && expression === 'sharedPreview.name') {
    const uses = elements(source, 'ChatSharedPreview');
    assert.equal(uses.length, 1);
    assert.equal(attribute(uses[0], 'preview', source), 'sharedPreview');
    const fields = wrapperFields(source, 'SharedMemberTranslation', { original: 'preview.name', eligible: 'translation.eligible && preview.nameIsOriginal' },
      1, declaration(source, 'ChatSharedPreview'), '!preview.nameIsOriginal');
    for (const original of [true, false]) assert.equal(evaluateExpression(translationFlag(fields[0]), { preview: { nameIsOriginal: original } }), !original);
    return fields;
  }
  if (file === 'app/(tabs)/messages/chat.tsx' && expression === 'item.text') {
    const matches = elements(source, 'MemberTranslationField').filter(node => attribute(node, 'original', source) === 'item.text');
    assert.equal(matches.length, 2);
    return matches.flatMap(node => {
      const callback = renderer(node);
      if (ts.isArrowFunction(callback)) return assertRenderer(source, callback);
      assert.equal(callback.getText(source), 'render');
      const scope = declaration(source, 'ChatAttachment');
      assert.ok(node.pos > scope.pos && node.end < scope.end);
      const calls = collect(scope, child => ts.isCallExpression(child) && child.expression.getText(source) === 'renderBody');
      assert.equal(calls.length, 2);
      return calls.flatMap(call => assertRenderer(source, call.arguments[0]));
    });
  }
  if (file === 'app/search.tsx') {
    const scope = declaration(source, 'SearchResultRow'), alias = expression.split('.')[1];
    const renderers = collect(scope, node => ts.isVariableDeclaration(node) && node.name.getText(source) === 'renderResult');
    assert.equal(renderers.length, 1);
    const render = renderers[0].initializer;
    assert.ok(ts.isArrowFunction(render));
    assert.equal(render.parameters[0].name.getText(source), 'text');
    const variables = collect(render, node => ts.isVariableDeclaration(node) && node.name.getText(source) === alias);
    assert.equal(variables.length, 1);
    const initializer = variables[0].initializer.getText(source);
    for (const slot of ['title', 'subtitle', undefined]) for (const text of [undefined, 'Student', 'Private']) {
      const item = { title: 'Original title', subtitle: 'Original subtitle', translation: slot ? { slot, prefix: 'By author' } : undefined };
      const postPreview = (prefix, value) => `${prefix}: ${value}`;
      const expected = slot === alias && text !== undefined ? alias === 'subtitle' ? postPreview('By author', text) : text : item[alias];
      assert.equal(evaluateExpression(initializer, { item, text, postPreview }), expected);
    }
    for (const tag of ['QuestionTextTranslation', 'EventTranslationField', 'MemberTranslationField']) {
      const wrappers = elements(source, tag, scope);
      assert.equal(wrappers.length, 1);
      assert.equal(attribute(wrappers[0], 'original', source), 'item.translation.original');
      assert.equal(renderer(wrappers[0]).getText(source), 'renderResult');
    }
    const fields = textFields(file).filter(field => field.expression === alias && field.node.pos > render.pos && field.node.end < render.end);
    assert.equal(fields.length, 1);
    return fields;
  }
  return [];
}
function evaluateExpression(expression, globals) {
  return evaluate('module.exports = ' + expression, 'member-text-fixture.ts', { globals });
}

function textRuntime(language) {
  const file = 'components/LocalizedText.tsx';
  const module = { exports: {} };
  const source = ts.transpileModule(tree(file).text, { fileName: file, compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true,
  } }).outputText;
  const imports = {
    react: React,
    'react-native': {
      Text: ({ children, accessibilityLabel, accessibilityHint, 'aria-label': ariaLabel }) => React.createElement('span', {
        'data-label': accessibilityLabel, 'data-hint': accessibilityHint, 'aria-label': ariaLabel,
      }, children),
      TextInput: 'input', TouchableOpacity: 'button', TouchableWithoutFeedback: 'button', Pressable: 'button',
      Switch: 'input', ActivityIndicator: 'span', Image: 'img', Alert: {},
      StyleSheet: { flatten: value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean)) },
    },
    '@/contexts/LanguageContext': { useLanguage: () => ({ language, isRTL: language === 'ckb', fontsReady: true, t: text => api.translate(text, undefined, language) }) },
    '@/contexts/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '@/lib/i18n': api,
    '@/lib/i18n/typography': { containsSoraniScript: () => false, localizedFontStyle: () => ({}) },
  };
  require('node:vm').runInNewContext(source, {
    module, exports: module.exports,
    require(name) { assert.ok(Object.hasOwn(imports, name), name); return imports[name]; },
  }, { filename: file });
  return module.exports.LocalizedText;
}

function check() {
  const results = [], boundaries = [];
  const test = (name, run) => {
    try { run(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, detail: error.message }); }
  };
  for (const [file, expressions] of Object.entries(originalFields)) test(`Original member text: ${file}`, () => {
    const fields = textFields(file);
    for (const expression of expressions) {
      const matches = [...fields.filter(field => field.expression === expression), ...reconciledFields(file, expression)];
      assert.ok(matches.length, `${file}: missing field ${expression}`);
      for (const field of matches) {
        const line = field.source.getLineAndCharacterOfPosition(field.node.getStart(field.source)).line + 1;
        boundaries.push({ file, line, expression, translate: translationFlag(field) ?? 'default' });
        const expected = file === 'app/(tabs)/messages/chat.tsx' && expression === 'sharedPreview.name' ? '!preview.nameIsOriginal' : 'false';
        assert.equal(translationFlag(field), expected, `${file}:${line} ${expression} must preserve original text`);
      }
    }
  });
  test('Field adapters preserve their original source and forward the renderer', () => {
    for (const [file, component, tag, originals] of [
      ['components/translation/QuestionTextTranslation.tsx', 'QuestionContentTranslation', 'QuestionTextTranslation', ['question[field]']],
      ['components/translation/QuestionTextTranslation.tsx', 'AnswerContentTranslation', 'QuestionTextTranslation', ['answer.body']],
      ['components/translation/ServiceOfferingTranslation.tsx', 'ServiceOfferingTranslation', 'MemberTranslationField', ['original']],
      ['components/translation/ServiceOfferingTranslation.tsx', 'ServiceOfferingTranslation', 'SyntheticServiceTranslation', ['original']],
    ]) {
      const source = tree(file), scope = declaration(source, component), wrappers = elements(source, tag, scope);
      assert.deepEqual(wrappers.map(node => attribute(node, 'original', source)), originals);
      for (const wrapper of wrappers) assert.equal(renderer(wrapper).getText(source), 'children');
    }
    const { node, source } = variableInitializer('rork-2026-main/expo/components/translation/ServiceOfferingTranslation.tsx', 'original');
    assert.equal(evaluateExpression(node.getText(source), { field: 'name', service: { name: 'Student', duration: 'Private' } }), 'Student');
  });
  test('Reconciled selector rejects changed sources, missing opt-out, lost output and broken nested forwarding', () => {
    const fixture = '<MemberTranslationField original={item.body}>{ordinary => <SyntheticPostTranslation displayText={ordinary}>{text => <Text translate={false}>{text}</Text>}</SyntheticPostTranslation>}</MemberTranslationField>';
    const inspect = value => wrapperFields(ts.createSourceFile('fixture.tsx', value, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), 'MemberTranslationField', { original: 'item.body' });
    assert.equal(inspect(fixture).length, 1);
    for (const [before, after] of [['item.body', 'item.title'], ['translate={false}', 'translate={true}'], ['translate={false}', ''],
      ['{text}</Text>', '{item.body}</Text>'], ['displayText={ordinary}', 'displayText={item.body}']]) {
      assert.throws(() => inspect(fixture.replace(before, after)));
    }
  });
  test('Service map preserves supplied physical places and translates only remote status', () => {
    const file = 'app/service-map.tsx';
    const expression = 'providerHasPhysicalLocation ? provider.location : "Online"';
    const matches = textFields(file).filter(field => field.expression === expression);
    assert.equal(matches.length, 1);
    const field = matches[0], flag = translationFlag(field);
    assert.equal(flag, '!providerHasPhysicalLocation');
    boundaries.push({ file, line: field.source.getLineAndCharacterOfPosition(field.node.getStart(field.source)).line + 1, expression, translate: flag });
    for (const language of ['en', 'ckb']) {
      const Text = textRuntime(language);
      for (const location of ['Student', 'Private', 'Berlin, Germany', 'Online', 'Remote', '']) {
        const physical = !['Online', 'Remote', ''].includes(location);
        const globals = { provider: { location }, providerHasPhysicalLocation: physical };
        const translate = evaluateExpression(flag, globals);
        const text = evaluateExpression(expression, globals);
        assert.equal(translate, !physical);
        const expected = physical ? location : api.translate('Online', undefined, language);
        assert.equal(renderToStaticMarkup(React.createElement(Text, { translate }, text)), renderToStaticMarkup(React.createElement('span', null, expected)));
      }
    }
  });
  test('Actual text component preserves dictionary collisions, Sorani, mixed scripts and whitespace', () => {
    for (const language of ['en', 'ckb']) {
      const Text = textRuntime(language);
      for (const text of ['Student', 'Engineer', 'Private', 'Save', '\u0626\u0627\u0631\u0627\u0645', 'Student \u0626\u0627\u0631\u0627\u0645 123', '  Save\nPrivate  ']) {
        assert.equal(renderToStaticMarkup(React.createElement(Text, { translate: false }, text)), renderToStaticMarkup(React.createElement('span', null, text)));
      }
      assert.equal(renderToStaticMarkup(React.createElement(Text, { translate: false },
        React.createElement(Text, { translate: false, style: { fontWeight: '700' } }, 'Student'), ' ', 'Private')), '<span><span>Student</span> Private</span>');
    }
  });
  test('Default UI labels and structured choices still translate', () => {
    const Text = textRuntime('ckb');
    for (const text of ['Save', 'Reply', 'Student', 'Engineer', 'Private']) {
      const translated = api.translate(text, undefined, 'ckb');
      assert.notEqual(translated, text);
      assert.equal(renderToStaticMarkup(React.createElement(Text, null, text)), renderToStaticMarkup(React.createElement('span', null, translated)));
    }
  });
  test('Text opt-out also preserves its explicit accessible name; default labels still translate', () => {
    const Text = textRuntime('ckb');
    const raw = renderToStaticMarkup(React.createElement(Text, { translate: false, accessibilityLabel: 'Student', 'aria-label': 'Private' }, 'Save'));
    assert.equal(raw, '<span data-label="Student" aria-label="Private">Save</span>');
    assert.ok(renderToStaticMarkup(React.createElement(Text, { accessibilityLabel: 'Save' }, 'Reply')).includes(api.translate('Save', undefined, 'ckb')));
  });
  test('Translated app labels surrounding member text keep the original member name', () => {
    const Text = textRuntime('ckb');
    for (const label of ['Replying to ', 'You matched with ', 'Asked by ', 'From ']) {
      const rendered = renderToStaticMarkup(React.createElement(Text, null, label, React.createElement(Text, { translate: false }, 'Student')));
      assert.ok(rendered.includes('<span>Student</span>'));
      assert.ok(rendered.includes(api.translateTextNode(label, 'ckb', true)));
      assert.notEqual(api.translateTextNode(label, 'ckb', true), label);
      assert.ok(!rendered.includes(api.translate('Student', undefined, 'ckb')));
    }
  });
  test('Actual conditional JSX flags distinguish system fallbacks from identical member words', () => {
    const cases = [
      ['app/create-service-profile.tsx', 'businessName || "Business name"', [
        [{ businessName: 'Student' }, false], [{ businessName: '' }, true],
      ]],
      ['app/create-service-profile.tsx', 'location || "Location"', [
        [{ location: 'Online' }, false], [{ location: '' }, true],
      ]],
      ['components/ConversationItem.tsx', 'conversation.isTyping ? "typing..." : conversation.lastMessage', [
        [{ conversation: { isTyping: false, lastMessageIsSystem: false, lastMessage: 'New conversation' } }, false],
        [{ conversation: { isTyping: false, lastMessageIsSystem: true, lastMessage: 'New conversation' } }, true],
        [{ conversation: { isTyping: true, lastMessage: 'Private' } }, true],
      ]],
      ['components/StoryCircle.tsx', 'story.isOwn ? "Your Story" : story.userName', [
        [{ story: { isOwn: false, userName: 'Your Story' } }, false], [{ story: { isOwn: true, userName: 'Student' } }, true],
      ]],
      ['app/story-viewer.tsx', 'storyDisplayName', [
        [{ storyNameIsLabel: false, storyDisplayName: 'Your Story' }, false], [{ storyNameIsLabel: true, storyDisplayName: 'Your Story' }, true],
      ]],
      ['app/questions.tsx', 'item.isAnonymous ? "Anonymous" : item.author?.name ?? "Community member"', [
        [{ item: { isAnonymous: false, author: { name: 'Anonymous' } } }, false],
        [{ item: { isAnonymous: true, author: { name: 'Student' } } }, true], [{ item: {} }, true],
      ]],
    ];
    const Text = textRuntime('ckb');
    for (const [file, expression, fixtures] of cases) {
      const matches = textFields(file).filter(field => field.expression === expression);
      assert.equal(matches.length, 1, file);
      const flag = translationFlag(matches[0]);
      assert.ok(flag, file);
      for (const [globals, expected] of fixtures) {
        const translate = evaluateExpression(flag, globals);
        assert.equal(translate, expected);
        const content = evaluateExpression(expression, globals);
        const output = renderToStaticMarkup(React.createElement(Text, { translate }, content));
        const expectedContent = expected ? api.translateTextNode(content, 'ckb', true) : content;
        assert.equal(output, renderToStaticMarkup(React.createElement('span', null, expectedContent)));
      }
    }
  });
  test('Own profile rows explicitly separate eight original values from translated choices', () => {
    const originals = new Set(['Lives in', 'From', 'Short bio', 'About me', 'Hometown', 'Tribe / family', 'Homeland connection', 'Ideal date']);
    let found = 0;
    for (const name of ['aboutRows', 'kurdishRows', 'datingRows']) {
      const { node, source } = variableInitializer('rork-2026-main/expo/app/(tabs)/profile/index.tsx', name);
      const visit = child => {
        if (ts.isArrayLiteralExpression(child) && ts.isStringLiteral(child.elements[0])) {
          const label = child.elements[0].text;
          if (originals.has(label)) {
            assert.equal(child.elements[2]?.getText(source), '"original"', label); found++;
          } else assert.equal(child.elements[2], undefined, label);
        }
        ts.forEachChild(child, visit);
      }; visit(node);
    }
    assert.equal(found, originals.size);
    const field = textFields('app/(tabs)/profile/index.tsx').find(field => field.expression === 'value');
    assert.ok(field);
    assert.equal(evaluateExpression(translationFlag(field), { textKind: 'original' }), false);
    assert.equal(evaluateExpression(translationFlag(field), { textKind: undefined }), true);
  });
  test('Visitor profile only opts out original InfoRow values, not choice labels', () => {
    const source = tree('app/user-profile.tsx'), originals = new Set(['profile.location', 'profile.hometown', 'culture.tribe']);
    let count = 0;
    const visit = node => {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'InfoRow') {
        const attr = name => node.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.text === name);
        const value = attr('value')?.initializer;
        if (value && ts.isJsxExpression(value) && originals.has(value.expression.getText(source))) {
          assert.equal(attr('translateValue')?.initializer?.getText(source), '{false}'); count++;
        } else assert.equal(attr('translateValue'), undefined);
      }
      ts.forEachChild(node, visit);
    }; visit(source); assert.equal(count, 3);
    assert.equal(translationFlag(textFields('app/user-profile.tsx').find(field => field.expression === 'value')), 'translateValue');
  });
  test('Conversation fallback provenance is derived from missing data, never from matching a UI word', () => {
    const files = ['lib/api/social.ts', 'app/(tabs)/messages/index.tsx'];
    const flags = [];
    for (const file of files) {
      const source = tree(file);
      const visit = node => {
        if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'lastMessageIsSystem') flags.push(node.initializer.getText(source));
        ts.forEachChild(node, visit);
      }; visit(source);
    }
    assert.deepEqual(flags.sort(), ['!latestMessage?.body', 'lastMessage?.text == null', 'typeof item.lastMessage !== "string"'].sort());
    for (const value of ['Student', 'New conversation', 'Private']) {
      for (const flag of flags) assert.equal(evaluateExpression(flag, { item: { lastMessage: value }, latestMessage: { body: value }, lastMessage: { text: value } }), false);
    }
    for (const flag of flags) assert.equal(evaluateExpression(flag, { item: {}, latestMessage: undefined, lastMessage: undefined }), true);
  });
  test('Story header provenance handles ordinary stories and the profile-photo union safely', () => {
    const file = 'rork-2026-main/expo/app/story-viewer.tsx';
    const nameFlag = variableInitializer(file, 'storyNameIsLabel');
    const display = variableInitializer(file, 'storyDisplayName');
    for (const [globals, expectedFlag, expectedName] of [
      [{ isProfilePhotoStory: false, currentStory: { isOwn: false, userName: 'Student' } }, false, 'Student'],
      [{ isProfilePhotoStory: false, currentStory: { isOwn: true, userName: 'Student' } }, true, 'Your Story'],
      [{ isProfilePhotoStory: true, profilePhotoUserName: 'Private', currentStory: { userName: 'Private' } }, false, 'Private'],
      [{ isProfilePhotoStory: true, currentStory: { userName: 'Profile photo' } }, true, 'Profile photo'],
    ]) {
      const context = { profilePhotoUserName: undefined, ...globals };
      const flag = evaluateExpression(nameFlag.node.getText(nameFlag.source), context);
      assert.equal(flag, expectedFlag);
      assert.equal(evaluateExpression(display.node.getText(display.source), { ...context, storyNameIsLabel: flag }), expectedName);
    }
  });
  const files = [...Object.keys(originalFields), 'components/LocalizedText.tsx', 'components/StoryCircle.tsx', 'types/domain.ts', 'lib/api/social.ts',
    'components/translation/QuestionTextTranslation.tsx', 'components/translation/ServiceOfferingTranslation.tsx']
    .map(file => 'rork-2026-main/expo/' + file).concat(['scripts/member-text-localization-check.cjs', 'package.json']);
  const inputs = files.map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex') }));
  return { schemaVersion: 1, taskIds: ['B01', 'B02'], passed: results.every(result => result.passed), results, boundaries, inputs,
    limits: ['Isolated React server render with native primitives substituted, not physical mobile or browser acceptance.',
      'Named member-text boundaries only; no external provider, data transfer, language activation or deployment.'] };
}

if (require.main === module) {
  const result = check();
  if (process.argv.length > 2) {
    assert.equal(process.argv[2], '--out');
    assert.equal(process.argv.length, 4);
    const output = path.resolve(root, process.argv[3]);
    assert.ok(output.startsWith(root + path.sep));
    assert.ok(!fs.existsSync(output), 'Evidence output must be new');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  }
  console.log(JSON.stringify({ passed: result.passed, checks: result.results.length, originalFields: result.boundaries.length,
    results: result.results }, null, 2));
  process.exitCode = result.passed ? 0 : 1;
}
module.exports = { check, originalFields, textFields, translationFlag };
