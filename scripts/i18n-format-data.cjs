const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const app = path.join(root, 'rork-2026-main/expo');
const output = path.join(app, 'lib/i18n/format-data');
const check = process.argv.includes('--check');
const packages = {
  'intl-datetimeformat': '7.8.0',
  'intl-numberformat': '9.4.3',
};
const inputs = [
  ['intl-datetimeformat', 'locale-data/ckb.js', 'DateTimeFormat', '__addLocaleData', 'ckb-date.json'],
  ['intl-datetimeformat', 'add-all-tz.js', 'DateTimeFormat', '__addTZData', 'time-zones.json'],
  ['intl-numberformat', 'locale-data/ckb.js', 'NumberFormat', '__addLocaleData', 'ckb-number.json'],
];
const manifest = { packages, files: [] };

function emit(name, content) {
  const target = path.join(output, name);
  if (check) assert.equal(fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n'), content, `Regenerate ${name} with node scripts/i18n-format-data.cjs`);
  else {
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(target, content);
  }
}

for (const [name, version] of Object.entries(packages)) {
  const directory = path.join(app, 'node_modules/@formatjs', name);
  assert.equal(JSON.parse(fs.readFileSync(path.join(directory, 'package.json'))).version, version);
  emit(`${name}-LICENSE.txt`, fs.readFileSync(path.join(directory, 'LICENSE.md'), 'utf8').replace(/\r\n/g, '\n'));
}

for (const [name, file, constructor, method, target] of inputs) {
  const source = fs.readFileSync(path.join(app, 'node_modules/@formatjs', name, file), 'utf8');
  const captured = [];
  // Upstream registration scripts run against an isolated receiver, never the host Intl.
  vm.runInNewContext(source, { Intl: { [constructor]: { [method]: data => captured.push(data) } } }, { timeout: 2000 });
  assert.equal(captured.length, 1, `Expected exactly one data registration in ${file}`);
  if (method === '__addLocaleData') assert.equal(captured[0].locale, 'ckb');
  const json = `${JSON.stringify(captured[0])}\n`;
  emit(target, json);
  manifest.files.push({ package: name, source: file, target, sha256: createHash('sha256').update(json).digest('hex') });
}
emit('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Sorani format data ${check ? 'verified' : 'generated'} (${inputs.length} datasets, no global Intl changes).`);
