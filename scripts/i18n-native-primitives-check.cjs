const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { rawReactNativePrimitives: inspect } = require('./lib/i18n-native-primitives.cjs');
const file = 'rork-2026-main/expo/app/(tabs)/messages/chat.tsx';
const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const checks = [];
function check(name, run) { run(); checks.push(name); }
check('Reviewed banner already translates its accessible name exactly once', () => assert.deepEqual(inspect(file, source), []));
check('Windows and Unix line endings preserve the reviewed implementation', () => assert.deepEqual(inspect(file, source.replace(/\r?\n/g, '\r\n')), []));
check('The reviewed implementation cannot exempt another file', () => assert.deepEqual(inspect('rork-2026-main/expo/app/fixture.tsx', source), ['TouchableOpacity']));
check('Extra native alias use remains forbidden', () => assert.deepEqual(inspect(file, source + '\nconst Unsafe = NativeTouchableOpacity;'), ['TouchableOpacity']));
check('Removing label translation invalidates review', () => assert.deepEqual(inspect(file, source.replace('label: t(label)', 'label')), ['TouchableOpacity']));
check('Changing the translated template invalidates review', () => assert.deepEqual(inspect(file, source.replace('{{name}}. Open {{label}}', '{{name}}. New label {{label}}')), ['TouchableOpacity']));
check('Renaming the reviewed alias requires another review', () => assert.deepEqual(inspect(file, source.replaceAll('NativeTouchableOpacity', 'OtherTouchable')), ['TouchableOpacity']));
check('Raw visible text added outside the reviewed banner is still rejected', () => assert.deepEqual(inspect(file, source + '\nimport { Text as OtherText } from "react-native";'), ['Text']));
check('Invalid syntax fails closed', () => assert.deepEqual(inspect(file, source + '\nconst broken = ('), ['Unparseable localization source']));
check('Namespace imports cannot bypass guarded primitive detection', () => assert.deepEqual(inspect(file, 'import * as RN from "react-native";'), ['react-native namespace import']));
check('Type-only imports do not render a native control', () => {
  assert.deepEqual(inspect(file, 'import type { TextInput } from "react-native";'), []);
  assert.deepEqual(inspect(file, 'import { View, type TextInput as NativeTextInput } from "react-native";'), []);
  assert.deepEqual(inspect(file, 'import type * as RN from "react-native";'), []);
});
check('Type-only metadata does not exempt adjacent runtime controls', () => assert.deepEqual(inspect(file, 'import { type TextInput as NativeTextInput, Text, TouchableOpacity } from "react-native";'), ['Text', 'TouchableOpacity']));
for (const primitive of ['Text', 'TextInput', 'TouchableOpacity', 'TouchableWithoutFeedback', 'Pressable', 'Switch', 'ActivityIndicator', 'Image', 'Alert']) {
  check('Raw and aliased ' + primitive + ' remain forbidden', () => {
    assert.deepEqual(inspect(file, `import { ${primitive} } from "react-native";`), [primitive]);
    assert.deepEqual(inspect(file, `import { ${primitive} as Native } from "react-native";`), [primitive]);
  });
}
check('Localized wrappers and layout imports are unaffected', () => assert.deepEqual(inspect(file, 'import { View, ScrollView } from "react-native"; import { LocalizedText as Text } from "@/components/LocalizedText";'), []));
console.log(JSON.stringify({ status: 'PASS', checks: checks.length, results: checks }));
