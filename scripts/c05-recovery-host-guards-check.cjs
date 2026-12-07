const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assessHostProtection, main, MAX_AGE_MS } = require('./c05-recovery-host-check.cjs');
const now = Date.parse('2026-10-10T12:00:00.000Z');
const report = overrides => ({ checkedAt: new Date(now - 1000).toISOString(), readOnly: true,
  drive: 'C:', protectionStatus: 1, conversionStatus: 1, encryptionPercentage: 100,
  error: null, ...overrides });

test('fresh complete encryption with active protectors passes only this prerequisite', () => {
  assert.equal(assessHostProtection(report(), now).accepted, true);
});
test('suspended or unknown protectors are not accepted', () => {
  for (const protectionStatus of [0, 2, null, '1', undefined]) {
    assert.equal(assessHostProtection(report({ protectionStatus }), now).accepted, false);
  }
});
test('rounded 100 percent does not replace full conversion status', () => {
  for (const conversionStatus of [0, 2, 3, 4, 5, null, '1', undefined]) {
    assert.equal(assessHostProtection(report({ conversionStatus }), now).accepted, false);
  }
});
test('wrong drive, mutating report and query failure are rejected', () => {
  for (const value of [{ drive: 'D:' }, { readOnly: false }, { error: 'AccessDenied' }, { error: undefined }]) {
    assert.equal(assessHostProtection(report(value), now).accepted, false);
  }
});
test('stale, invalid and future timestamps are rejected', () => {
  for (const checkedAt of [new Date(now - MAX_AGE_MS - 1).toISOString(),
    new Date(now + 1).toISOString(), 'not a date', null, 0]) {
    assert.equal(assessHostProtection(report({ checkedAt }), now).accepted, false);
  }
});
test('missing reports never imply protection', () => {
  for (const value of [null, undefined, [], {}, 'yes']) assert.equal(assessHostProtection(value, now).accepted, false);
});
test('only the exact check argument can read a report', () => {
  const io = { statSync() { throw new Error('must not read'); } };
  for (const args of [[], ['--restore'], ['--check', '--force']]) assert.throws(() => main(args, io, now), /Explicit/);
});
test('missing report returns a bounded pending result without private inputs', () => {
  const result = main(['--check'], { statSync() { const error = new Error('private path'); error.code = 'ENOENT'; throw error; } }, now);
  assert.equal(result.reason, 'PROTECTION_REPORT_MISSING');
  assert.equal(result.backupOpened, false);
  assert.equal(result.keyRead, false);
  assert.equal(result.restoreStarted, false);
  assert.ok(!JSON.stringify(result).includes('private path'));
});
test('unreadable, malformed and oversized reports fail closed', () => {
  const base = { statSync: () => ({ isFile: () => true, size: 100 }) };
  for (const io of [{ statSync() { throw new Error('secret diagnostic'); } },
    { ...base, readFileSync: () => '{ invalid' },
    { statSync: () => ({ isFile: () => true, size: 9000 }), readFileSync() { throw new Error('must not read'); } }]) {
    assert.equal(main(['--check'], io, now).reason, 'PROTECTION_REPORT_UNREADABLE');
  }
});
test('PowerShell UTF-8 BOM is supported without accepting a stale result', () => {
  const io = { statSync: () => ({ isFile: () => true, size: 100 }),
    readFileSync: () => '\uFEFF' + JSON.stringify(report()) };
  assert.equal(main(['--check'], io, now).accepted, true);
  assert.equal(main(['--check'], io, now + MAX_AGE_MS).accepted, false);
});
