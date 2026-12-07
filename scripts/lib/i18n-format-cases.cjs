function runFormattingCases({ i18n, formatters }, native) {
  let checks = 0;
  const samples = {};
  function check(condition, label) {
    if (!condition) throw new Error(label);
    checks += 1;
  }
  function rejects(fn, label, expectedName = 'RangeError') {
    let rejected = false;
    try { fn(); } catch (error) { rejected = error.name === expectedName; }
    check(rejected, label);
  }
  const date = new Date('2026-09-26T23:05:07.123Z');
  const dateOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' };
  samples.soraniDate = i18n.formatAppDate(date, dateOptions, 'ckb');
  check(samples.soraniDate.includes('ئەیلوول'), 'Sorani month must not fall back to the device language');
  check(samples.soraniDate.includes('٢٠٢٦'), 'Sorani year uses the locale numbering system');
  check(!/[A-Za-z]/.test(samples.soraniDate), 'No English/Norwegian month in Sorani');
  check(i18n.formatAppDate(date, dateOptions, 'en') === new native.DateTimeFormat('en-US', dateOptions).format(date), 'English date unchanged');
  check(i18n.formatAppDate(date.toISOString(), dateOptions, 'ckb') === samples.soraniDate, 'String input preserved');
  check(i18n.formatAppDate(date.getTime(), dateOptions, 'ckb') === samples.soraniDate, 'Numeric input preserved');
  check(i18n.formatAppDate('not-a-date', dateOptions, 'ckb') === '', 'Invalid date remains empty');
  check(i18n.formatAppTime(NaN, {}, 'ckb') === '', 'Invalid time remains empty');
  check(i18n.formatAppDate(new Date(NaN), {}, 'en') === '', 'Invalid English date remains empty');
  check(i18n.formatAppDate(date, {}, 'ckb') === i18n.formatAppTime(date, {}, 'ckb'), 'Existing no-options defaults retained');
  i18n.setActiveLanguage('ckb');
  check(i18n.formatAppDate(date, dateOptions) === samples.soraniDate, 'Active app language is used');
  i18n.setActiveLanguage('en');
  check(i18n.formatAppDate(date, dateOptions) === i18n.formatAppDate(date, dateOptions, 'en'), 'Language switching does not reuse Sorani output');
  check(i18n.formatAppDate(date, { ...dateOptions, numberingSystem: 'latn' }, 'ckb').includes('2026'), 'Explicit numbering system preserved');
  const frozen = Object.freeze({ ...dateOptions });
  i18n.formatAppDate(date, frozen, 'ckb');
  check(JSON.stringify(frozen) === JSON.stringify(dateOptions), 'Caller options are not mutated');

  const fields = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', numberingSystem: 'latn' };
  function numericParts(formatter, value) {
    return Object.fromEntries(formatter.formatToParts(value).filter(part => ['year', 'month', 'day', 'hour', 'minute', 'second'].includes(part.type)).map(part => [part.type, Number(part.value)]));
  }
  for (const [zone, instants] of [
    ['UTC', ['2026-12-31T23:59:59Z', '2027-01-01T00:00:00Z']],
    ['Asia/Baghdad', ['2026-09-26T20:59:59Z', '2026-09-26T21:00:00Z']],
    ['Europe/Oslo', ['2026-03-29T00:59:59Z', '2026-03-29T01:00:00Z', '2026-10-25T00:59:59Z', '2026-10-25T01:00:00Z']],
    ['America/New_York', ['2026-03-08T06:59:59Z', '2026-03-08T07:00:00Z', '2026-11-01T05:59:59Z', '2026-11-01T06:00:00Z']],
    ['Asia/Kathmandu', ['2026-09-26T23:05:07Z']],
    ['Pacific/Chatham', ['2026-09-26T13:59:59Z', '2026-09-26T14:00:00Z']],
    ['Australia/Lord_Howe', ['2026-10-03T15:29:59Z', '2026-10-03T15:30:00Z']],
    ['Europe/Berlin', ['2024-02-29T23:59:59Z']],
  ]) {
    for (const instant of instants) {
      const options = { ...fields, timeZone: zone };
      const actual = numericParts(formatters.createAppDateFormatter('ckb-IQ', options), new Date(instant));
      const expected = numericParts(new native.DateTimeFormat('en-US', options), new Date(instant));
      check(JSON.stringify(actual) === JSON.stringify(expected) || Object.keys(expected).every(key => actual[key] === expected[key]), `Calendar/time-zone fields: ${zone} ${instant}`);
    }
  }
  const defaultZone = new native.DateTimeFormat().resolvedOptions().timeZone;
  check(i18n.formatAppDate(date, fields, 'ckb') === i18n.formatAppDate(date, { ...fields, timeZone: defaultZone }, 'ckb'), 'Device time zone must not silently become UTC');
  samples.deviceTimeZone = defaultZone;
  for (const hourCycle of ['h11', 'h12', 'h23', 'h24']) {
    const options = { hour: 'numeric', minute: '2-digit', hourCycle, timeZone: 'UTC', numberingSystem: 'latn' };
    const actual = numericParts(formatters.createAppDateFormatter('ckb-IQ', options), date);
    const expected = numericParts(new native.DateTimeFormat('en-US', options), date);
    check(Object.keys(expected).every(key => actual[key] === expected[key]), `Hour cycle ${hourCycle}`);
  }
  samples.soraniTime = i18n.formatAppTime(date, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }, 'ckb');
  check(samples.soraniTime.includes('د.ن'), 'Sorani afternoon indicator');
  check(!samples.soraniTime.includes('PM'), 'No English day period');
  samples.soraniDateAndTime = i18n.formatAppDate(date, { ...dateOptions, hour: '2-digit', minute: '2-digit' }, 'ckb');
  check(['٢٦', 'ئەیلوول', '٢٠٢٦', '١١:٠٥'].every(value => samples.soraniDateAndTime.includes(value)), 'Combined Sorani date and time');
  for (const style of ['full', 'long', 'medium', 'short']) {
    check(i18n.formatAppDate(date, { dateStyle: style, timeZone: 'UTC' }, 'ckb').length > 0, `Date style ${style}`);
    check(i18n.formatAppTime(date, { timeStyle: style, timeZone: 'UTC' }, 'ckb').length > 0, `Time style ${style}`);
  }
  check(i18n.formatAppDate(date, { weekday: 'long', timeZone: 'UTC' }, 'ckb').includes('شەممە'), 'Sorani weekday');
  check(i18n.formatAppDate(new Date('2024-02-29T12:00:00Z'), { month: 'long', timeZone: 'UTC' }, 'ckb').includes('شوبات'), 'Sorani leap-month label');
  rejects(() => i18n.formatAppDate(date, { timeZone: 'Invalid/Zone' }, 'ckb'), 'Invalid time zone rejected');
  rejects(() => i18n.formatAppDate(date, { dateStyle: 'short', year: 'numeric' }, 'ckb'), 'Incompatible date options rejected', 'TypeError');
  samples.soraniNumber = i18n.formatAppNumber(12345.67, {}, 'ckb');
  check(samples.soraniNumber.includes('١٢'), 'Sorani digits in numbers');
  check(samples.soraniNumber.includes('٫'), 'Sorani decimal separator');
  check(i18n.formatAppNumber(12345.67, {}, 'en') === new native.NumberFormat('en-US').format(12345.67), 'English number unchanged');
  check(i18n.formatAppNumber(12, { numberingSystem: 'latn' }, 'ckb') === '12', 'Explicit Latin digits in numbers');
  for (const currency of ['USD', 'EUR', 'NOK', 'IQD']) {
    const value = i18n.formatAppNumber(123.45, { style: 'currency', currency }, 'ckb');
    check(value.includes('١٢٣'), `Currency amount ${currency}`);
    check(value !== i18n.formatAppNumber(123.45, { style: 'currency', currency }, 'en'), `Currency locale ${currency}`);
  }
  check(i18n.formatAppNumber(0.5, { style: 'percent' }, 'ckb').includes('٥٠'), 'Sorani percentage');
  check(i18n.formatAppNumber(-12.5, { maximumFractionDigits: 0 }, 'ckb').includes('١٣'), 'Negative-number rounding');
  for (const useGrouping of ['true', 'false']) {
    check(i18n.formatAppNumber(12345, { useGrouping }, 'ckb') === i18n.formatAppNumber(12345, {}, 'ckb'), `Legacy string grouping option ${useGrouping}`);
  }
  rejects(() => i18n.formatAppNumber(1, { style: 'currency', currency: 'invalid' }, 'ckb'), 'Invalid currency rejected');
  return { checks, samples };
}

module.exports = { runFormattingCases };
