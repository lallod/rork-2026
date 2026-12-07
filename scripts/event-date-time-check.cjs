const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { evaluate, variableInitializer, ts } = require('./lib/isolated-source-test.cjs');

const file = 'rork-2026-main/expo/app/create-event.tsx';
const source = fs.readFileSync(file, 'utf8');
const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const names = ['padNumber', 'toInputDate', 'getTodayInputDate', 'getDateOptions', 'getTimeOptions', 'formatEventDate', 'formatEventTime', 'buildStartsAt'];
const declarations = names.map(name => {
  const node = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
  assert.ok(node, `Missing actual event function: ${name}`);
  return node.getText(ast);
}).join('\n');
const constants = ['DATE_PICKER_DAYS', 'TIME_PICKER_INTERVAL_MINUTES'].map(name => {
  const node = ast.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations.some(item => item.name.getText(ast) === name));
  assert.ok(node, `Missing actual event constant: ${name}`);
  return node.getText(ast);
}).join('\n');

function functions(locale = 'en-US', now) {
  const LocalDate = now ? class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  } : Date;
  return evaluate(`${constants}\n${declarations}\nmodule.exports = { ${names.join(', ')} };`, file, { globals: {
    Date: LocalDate,
    formatAppDate: (value, options) => new Intl.DateTimeFormat(locale, options).format(value),
    formatAppTime: (value, options) => new Intl.DateTimeFormat(locale, options).format(value),
  } });
}

const zones = [
  { zone: 'Europe/Oslo', gap: ['2027-03-28', '02:30'], before: ['2027-03-28', '01:30', '2027-03-28T00:30:00.000Z'], after: ['2027-03-28', '03:30', '2027-03-28T01:30:00.000Z'], fold: ['2027-10-31', '02:30', '2027-10-31T00:30:00.000Z'], count: 46 },
  { zone: 'Europe/Stockholm', gap: ['2027-03-28', '02:30'], after: ['2027-03-28', '03:30', '2027-03-28T01:30:00.000Z'], count: 46 },
  { zone: 'Europe/Berlin', gap: ['2027-03-28', '02:00'], after: ['2027-03-28', '03:00', '2027-03-28T01:00:00.000Z'], count: 46 },
  { zone: 'America/New_York', gap: ['2027-03-14', '02:30'], before: ['2027-03-14', '01:30', '2027-03-14T06:30:00.000Z'], after: ['2027-03-14', '03:30', '2027-03-14T07:30:00.000Z'], fold: ['2027-11-07', '01:30', '2027-11-07T05:30:00.000Z'], count: 46 },
  { zone: 'Australia/Lord_Howe', gap: ['2027-10-03', '02:00'], before: ['2027-10-03', '01:30', '2027-10-02T15:00:00.000Z'], after: ['2027-10-03', '02:30', '2027-10-02T15:30:00.000Z'], fold: ['2027-04-04', '01:30', '2027-04-03T14:30:00.000Z'], count: 47 },
  { zone: 'Asia/Baghdad', after: ['2027-03-28', '02:30', '2027-03-27T23:30:00.000Z'], count: 48 },
  { zone: 'Asia/Kolkata', after: ['2027-03-28', '02:30', '2027-03-27T21:00:00.000Z'], count: 48 },
  { zone: 'UTC', after: ['2027-03-28', '02:30', '2027-03-28T02:30:00.000Z'], count: 48 },
];

function runZone(config) {
  const results = [];
  function test(name, run) {
    try { run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  const api = functions();
  test('Process uses requested device zone', () => assert.equal(new Intl.DateTimeFormat().resolvedOptions().timeZone, config.zone === 'Asia/Kolkata' ? 'Asia/Calcutta' : config.zone));
  for (const [date, time, expected] of [config.before, config.after, config.fold].filter(Boolean)) {
    test(`Exact UTC conversion and local round trip ${date} ${time}`, () => {
      const actual = api.buildStartsAt(date, time);
      assert.equal(actual, expected);
      const parsed = new Date(actual);
      assert.equal(api.toInputDate(parsed), date);
      assert.equal(`${api.padNumber(parsed.getHours())}:${api.padNumber(parsed.getMinutes())}`, time);
    });
  }
  if (config.gap) test('Nonexistent DST time is rejected, never silently moved', () => assert.equal(api.buildStartsAt(...config.gap), undefined));
  test('Only valid half-hour slots are offered for the selected date', () => {
    const date = config.after[0];
    const options = api.getTimeOptions(date);
    assert.equal(options.length, config.count);
    assert.equal(new Set(options.map(option => option.value)).size, options.length);
    for (const option of options) {
      const iso = api.buildStartsAt(date, option.value);
      assert.ok(iso, option.value);
      const parsed = new Date(iso);
      assert.equal(`${api.padNumber(parsed.getHours())}:${api.padNumber(parsed.getMinutes())}`, option.value);
    }
    if (config.gap) assert.ok(!options.some(option => option.value === config.gap[1]));
  });
  test('Ordinary day and no date keep all 48 slots', () => {
    assert.equal(api.getTimeOptions('2027-01-15').length, 48);
    assert.equal(api.getTimeOptions().length, 48);
  });
  test('Invalid calendar and clock inputs are rejected', () => {
    for (const date of ['', '2027-02-29', '2027-04-31', '2027-00-20', '2027-13-01', '2027-01-00', '27-01-01', '2027-1-1']) assert.equal(api.buildStartsAt(date, '12:00'), undefined, date);
    for (const time of ['', '24:00', '12:60', '-1:00', '9:30', '12:30:00']) assert.equal(api.buildStartsAt('2027-01-15', time), undefined, time);
    assert.ok(api.buildStartsAt('2028-02-29', '00:00'));
    assert.ok(api.buildStartsAt('2027-12-31', '23:59'));
  });
  test('Event reader formats the stored UTC instant in the current device zone', () => {
    const readerFile = 'rork-2026-main/expo/lib/api/events.ts';
    const readerAst = ts.createSourceFile(readerFile, fs.readFileSync(readerFile, 'utf8'), ts.ScriptTarget.Latest, true);
    const readerSource = ['formatEventDate', 'formatEventTime'].map(name => readerAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name).getText(readerAst)).join('\n');
    const reader = evaluate(`${readerSource}\nmodule.exports = { formatEventDate, formatEventTime };`, readerFile, { globals: {
      Date, formatAppDate: (value, options) => new Intl.DateTimeFormat('en-US', options).format(value), formatAppTime: (value, options) => new Intl.DateTimeFormat('en-US', options).format(value),
    } });
    for (const value of ['2027-03-28T01:30:00Z', '2027-10-31T01:30:00Z', '2027-01-01T00:15:00Z']) {
      const parsed = new Date(value);
      assert.equal(reader.formatEventDate(value), new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(parsed));
      assert.equal(reader.formatEventTime(value), new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(parsed));
    }
  });
  for (const locale of ['en-US', 'nb-NO', 'ckb-IQ']) test(`Time label follows ${locale}, including digits and day period`, () => {
    const localized = functions(locale);
    const value = new Date(2000, 0, 1, 14, 30);
    assert.equal(localized.formatEventTime('14:30'), new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(value));
    assert.equal(localized.formatEventTime('24:00'), '');
  });
  test('365 local calendar dates stay unique across DST, midnight and year end', () => {
    for (const now of ['2026-12-31T23:30:00Z', '2027-03-27T23:30:00Z', '2027-10-30T23:30:00Z']) {
      const dated = functions('en-US', now), options = dated.getDateOptions();
      assert.equal(options.length, 365);
      assert.equal(new Set(options.map(option => option.value)).size, 365);
      assert.equal(options[0].value, dated.toInputDate(new Date(now)));
      for (let i = 1; i < options.length; i++) {
        const previous = new Date(`${options[i - 1].value}T12:00:00`);
        previous.setDate(previous.getDate() + 1);
        assert.equal(options[i].value, dated.toInputDate(previous));
      }
    }
  });
  return results.map(result => ({ zone: config.zone, ...result }));
}

if (process.argv[2] === '--zone') {
  console.log(JSON.stringify(runZone(zones.find(item => item.zone === process.argv[3]))));
} else {
  const results = zones.flatMap(config => {
    const child = spawnSync(process.execPath, [__filename, '--zone', config.zone], { encoding: 'utf8', env: { ...process.env, TZ: config.zone }, timeout: 30000 });
    if (child.status !== 0) throw Error(child.stderr || `Zone subprocess failed: ${config.zone}`);
    return JSON.parse(child.stdout);
  });
  for (const [name, run] of [
    ['Selected date reaches the native time picker', () => assert.match(source, /mode="time" dateValue=\{date\}/)],
    ['Date and language changes recompute available times', () => assert.match(source, /getTimeOptions\(dateValue\)\), \[mode, dateValue, language\]/)],
    ['An invalid retained/web time has a translated accessible error', () => assert.match(source, /date && time && !startsAt \? <Text accessibilityRole="alert" testID="create-event-invalid-time"[^>]+>Choose a valid date and time before submitting\.<\/Text>/)],
    ['Invalid times cannot enable submit but pending readback remains available', () => {
      const { node, source: parsed } = variableInitializer(file, 'canPublish');
      const check = (startsAt, isLocalEventPending = false, isLiveEventPending = false) => evaluate('module.exports = ' + node.getText(parsed), file, { globals: { startsAt, isLocalEventPending, isLiveEventPending, isPickingCover: false, title: 'Test', description: 'Test', city: 'Oslo', hasValidCapacity: true } });
      assert.equal(check(undefined), false);
      assert.equal(check('2027-03-28T01:30:00.000Z'), true);
      assert.equal(check(undefined, true), true);
      assert.equal(check(undefined, false, true), true);
    }],
  ]) {
    try { run(); results.push({ name, status: 'PASS' }); }
    catch (error) { results.push({ name, status: 'FAIL', detail: error.message }); }
  }
  const failures = results.filter(result => result.status !== 'PASS');
  console.log(JSON.stringify({ ok: !failures.length, passed: results.length - failures.length, total: results.length, zones: zones.map(item => item.zone), failures }, null, 2));
  if (failures.length) process.exitCode = 1;
}

module.exports = { functions, zones };
