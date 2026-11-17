const { test } = require('node:test');
const assert = require('node:assert/strict');
const { main, verifyHostMounts } = require('./c05-isolated-runtime-check.cjs');

const root = () => ({ fstype: 'ext4', target: '/', source: '/dev/sdb', options: 'rw' });
const share = (target = '/init', source = 'tools[/init]', options = 'ro,relatime') =>
  ({ fstype: '9p', target, source, options });
const tree = (...children) => ({ filesystems: [{ ...root(), children }] });

test('empty Linux host without shared drives is allowed', () => {
  assert.doesNotThrow(() => verifyHostMounts(tree()));
});
test('only the three read-only WSL system shares are allowed', () => {
  assert.doesNotThrow(() => verifyHostMounts(tree(share(), share('/usr/lib/wsl/drivers', 'drivers'),
    share('/usr/lib/wsl/lib', 'lib'))));
});
test('Windows drive share is rejected', () => {
  assert.throws(() => verifyHostMounts(tree(share('/mnt/c', 'C:\\'))));
});
test('drive filesystem under an unexpected target is rejected', () => {
  assert.throws(() => verifyHostMounts(tree({ ...root(), fstype: 'drvfs', target: '/data' })));
});
test('drive-shaped target is rejected independently of filesystem type', () => {
  assert.throws(() => verifyHostMounts(tree({ ...root(), target: '/mnt/d/secrets' })));
});
test('unknown shared mount is rejected', () => {
  assert.throws(() => verifyHostMounts(tree(share('/shared', 'host'))));
});
test('system share with substituted source is rejected', () => {
  assert.throws(() => verifyHostMounts(tree(share('/init', 'C:\\'))));
});
test('writable system share is rejected', () => {
  assert.throws(() => verifyHostMounts(tree(share('/init', 'tools[/init]', 'rw,relatime'))));
});
test('deeply nested drive is rejected', () => {
  assert.throws(() => verifyHostMounts(tree({ ...root(), children: [share('/data', 'host')] })));
});
test('missing or empty mount inventory is rejected', () => {
  assert.throws(() => verifyHostMounts({}));
  assert.throws(() => verifyHostMounts({ filesystems: [] }));
});
test('no explicit check means no native command is started', () => {
  for (const args of [[], ['--restore'], ['--check', '--restore']]) assert.throws(() => main(args));
});
