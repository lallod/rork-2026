'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyForgeRoot, verifyProject } = require('../rork-2026-main/expo/build-support/verify-forge-patch.cjs');

const root = path.resolve(__dirname, '..');
let passed = 0;
function test(name, run) {
  run();
  passed += 1;
  console.log(`PASS ${name}`);
}

const pnpmPatch = fs.readFileSync(path.join(root, 'patches/node-forge@1.4.0.patch'), 'utf8');
const npmPatch = fs.readFileSync(path.join(root, 'rork-2026-main/expo/patches/node-forge+1.4.0.patch'), 'utf8');
test('npm and pnpm apply the same reviewed source change', () => {
  assert.equal(npmPatch.replaceAll('node_modules/node-forge/', ''), pnpmPatch);
});

const locations = [];
for (const project of ['apps/mobile', 'rork-2026-main/expo']) {
  test(`${project}: real CLI and certificate dependencies contain the patch`, () => {
    locations.push(...verifyProject(path.join(root, project)));
  });
}

for (const directory of new Set(locations)) {
  const forge = require(directory);
  const label = path.relative(root, directory).replaceAll('\\', '/');
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 65537 });
  const message = 'KurdLove build dependency regression; synthetic only';
  const digest = () => forge.md.sha256.create().update(message);
  const bytes = digest().digest().getBytes();
  const a = forge.asn1;
  const node = (type, value, constructed = false) => a.create(a.Class.UNIVERSAL, type, constructed, value);
  const oid = () => node(a.Type.OID, a.oidToDer(forge.oids.sha256).getBytes());
  function signature(children) {
    const der = a.toDer(node(a.Type.SEQUENCE, [node(a.Type.SEQUENCE, children, true), node(a.Type.OCTETSTRING, bytes)], true)).getBytes();
    return keys.privateKey.sign(der, null);
  }
  test(`${label}: valid signature and wrong-message rejection`, () => {
    const signed = keys.privateKey.sign(digest());
    assert(keys.publicKey.verify(bytes, signed));
    assert.equal(keys.publicKey.verify(forge.md.sha256.create().update('different').digest().getBytes(), signed), false);
  });
  test(`${label}: valid absent or present SHA-256 NULL parameter`, () => {
    assert(keys.publicKey.verify(bytes, signature([oid()])));
    assert(keys.publicKey.verify(bytes, signature([oid(), node(a.Type.NULL, '')])));
  });
  for (const [name, children] of [
    ['extra NULL', [oid(), node(a.Type.NULL, ''), node(a.Type.NULL, '')]],
    ['extra octets', [oid(), node(a.Type.NULL, ''), node(a.Type.OCTETSTRING, 'test')]],
    ['non-NULL parameter', [oid(), node(a.Type.OCTETSTRING, 'test')]],
    ['NULL with content', [oid(), node(a.Type.NULL, 'x'.repeat(100))]],
    ['nested extra sequence', [oid(), node(a.Type.NULL, ''), node(a.Type.SEQUENCE, [], true)]],
  ]) {
    test(`${label}: rejects ${name}`, () => {
      assert.throws(() => keys.publicKey.verify(bytes, signature(children)), /DigestInfo/);
    });
  }
  const canonical = a.toDer(node(a.Type.SEQUENCE, [node(a.Type.SEQUENCE,
    [oid(), node(a.Type.NULL, '')], true), node(a.Type.OCTETSTRING, bytes)], true)).getBytes();
  for (const [name, der] of [
    ['outer', canonical[0] + '\x81' + canonical.slice(1)],
    ['inner', canonical[0] + String.fromCharCode(canonical.charCodeAt(1) + 1) + canonical[2] + '\x81' + canonical.slice(3)],
  ]) {
    test(`${label}: rejects non-minimal ${name} length`, () => {
      assert.throws(() => keys.publicKey.verify(bytes, keys.privateKey.sign(der, null)), /DigestInfo/);
    });
  }
}

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'kurdlove-forge-guard-'));
try {
  fs.mkdirSync(path.join(fixture, 'lib'));
  fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ name: 'node-forge', version: '1.4.0' }));
  fs.writeFileSync(path.join(fixture, 'lib/rsa.js'), '// not the reviewed implementation\n');
  test('guard rejects an absent or modified security patch', () => {
    assert.throws(() => verifyForgeRoot(fixture), /security patch is missing or changed/);
  });
  fs.writeFileSync(path.join(fixture, 'package.json'), JSON.stringify({ name: 'node-forge', version: '1.4.1' }));
  test('guard requires review for a changed dependency version', () => {
    assert.throws(() => verifyForgeRoot(fixture), /Review the signing patch/);
  });
} finally {
  // This test owns exactly these files; do not recursively delete a computed path.
  fs.unlinkSync(path.join(fixture, 'lib/rsa.js'));
  fs.unlinkSync(path.join(fixture, 'package.json'));
  fs.rmdirSync(path.join(fixture, 'lib'));
  fs.rmdirSync(fixture);
}
console.log(`${passed} dependency patch checks passed.`);
