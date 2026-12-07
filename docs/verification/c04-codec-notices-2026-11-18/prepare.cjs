'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-codec-notices-2026-11-18';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const output = path.join(__dirname, 'extraction.json');
assert.ok(!fs.existsSync(output), 'Preserve existing extraction');
const collection = JSON.parse(fs.readFileSync(path.join(__dirname, 'collection.json')));
const archive = collection.requests.find((r) => r.url === 'https://downloads.sourceforge.net/project/giflib/giflib-5.x/giflib-5.2.1.tar.gz');
assert.equal(archive.sha256, '31da5562f44c5f15d63340a09a4fd62b48c45620cd302f77a6d9acf0077879bd');
assert.equal(hash(fs.readFileSync(path.join(root, archive.file))), archive.sha256);
const sources = [];
for (const name of ['COPYING', 'openbsd-reallocarray.c', 'dgif_lib.c', 'gifalloc.c']) {
  const member = `giflib-5.2.1/${name}`;
  const bytes = cp.execFileSync('tar', ['-xOf', path.join(root, archive.file), member], { windowsHide: true, timeout: 10000, maxBuffer: 100000 });
  assert.ok(bytes.length > 0 && bytes.length < 100000);
  const row = { archive: archive.file, archiveSha256: archive.sha256, member, sha256: hash(bytes), bytes: bytes.length, file: `${folder}/sources/${hash(bytes)}.txt` };
  fs.writeFileSync(path.join(root, row.file), bytes);
  sources.push(row);
}
fs.writeFileSync(output, JSON.stringify({ taskIds: ['B06', 'C04'], source: archive.url, publishedArchiveHashSource: 'https://sourceforge.net/projects/giflib/files/giflib-5.2.1.tar.gz/download', sources, codeExecuted: false }, null, 2) + '\n');
console.log(JSON.stringify(sources.map(({ member, sha256, bytes }) => ({ member, sha256, bytes }))));
