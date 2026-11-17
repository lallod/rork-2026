const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadSource } = require('./lib/isolated-source-test.cjs');
const { runFormattingCases } = require('./lib/i18n-format-cases.cjs');
const app = path.resolve(__dirname, '../rork-2026-main/expo');

async function main() {
  const native = { DateTimeFormat: Intl.DateTimeFormat, NumberFormat: Intl.NumberFormat, dateMethod: Date.prototype.toLocaleString };
  const imports = {};
  for (const name of ['intl-datetimeformat', 'intl-numberformat']) imports[`@formatjs/${name}`] = await import(pathToFileURL(path.join(app, `node_modules/@formatjs/${name}/index.js`)));
  for (const name of ['ckb-date', 'ckb-number', 'time-zones']) imports[`./format-data/${name}.json`] = { default: require(path.join(app, `lib/i18n/format-data/${name}.json`)) };
  let checks = 0;
  for (const forceFallback of [false, true]) {
    function DateTimeFormat(...args) { return new native.DateTimeFormat(...args); }
    DateTimeFormat.supportedLocalesOf = (locales, options) => forceFallback ? [] : native.DateTimeFormat.supportedLocalesOf(locales, options);
    function NumberFormat(...args) { return new native.NumberFormat(...args); }
    NumberFormat.supportedLocalesOf = (locales, options) => forceFallback ? [] : native.NumberFormat.supportedLocalesOf(locales, options);
    const formatters = loadSource('rork-2026-main/expo/lib/i18n/formatters.ts', { imports, globals: { Intl: { DateTimeFormat, NumberFormat } } });
    const i18n = loadSource('rork-2026-main/expo/lib/i18n/index.ts', { imports: {
      '@/lib/i18n/formatters': formatters,
      './appLanguagePacks': { appLanguagePacks: { lookup: () => undefined } },
      '@/lib/i18n/soraniLegacy.generated': { soraniLegacyTranslations: {} },
      '@/lib/i18n/soraniManual': { soraniManualTranslations: {} },
      '@/lib/i18n/soraniDynamic': { translateSoraniDynamic: () => undefined },
    }, globals: { Date } });
    const result = runFormattingCases({ i18n, formatters }, native);
    checks += result.checks;
    assert.equal(Intl.DateTimeFormat, native.DateTimeFormat);
    assert.equal(Intl.NumberFormat, native.NumberFormat);
    assert.equal(Date.prototype.toLocaleString, native.dateMethod);
    checks += 3;
    console.log(JSON.stringify({ forceFallback, ...result }));
  }
  console.log(`${checks} source-based Sorani formatting checks passed.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
