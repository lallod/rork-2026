'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-avif-notices-2026-11-18';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const output = path.join(__dirname, 'extraction.json');
const state = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output)) : { taskIds: ['B06','C04'], entries: [], downloadedCodeExecuted: false };
const collection = JSON.parse(fs.readFileSync(path.join(__dirname, 'collection.json')));
const commit = '14d8e3c4b8d74158ec96b4684e663fcea9cf5fb6';
const source = collection.requests.find((r) => r.url === `https://codeload.github.com/AOMediaCodec/libavif/tar.gz/${commit}`);
assert.equal(source?.status, 200); assert.equal(source.sha256, 'ab88706510f722bc0a8ec2f60ae324995e2e088b6dc9783ff40b8d793f7b1b9f');
const archive = path.join(root, source.file); assert.equal(hash(fs.readFileSync(archive)), source.sha256);
for (const file of process.argv.slice(2)) {
  assert.ok(!file.startsWith('/') && !file.includes('..') && !file.includes('\\'));
  const old = state.entries.find((r) => r.path === file);
  if (old) { console.log(JSON.stringify(old)); continue; }
  const member = `libavif-${commit}/${file}`;
  const bytes = cp.execFileSync('tar', ['-xOf', archive, member], { windowsHide: true, timeout: 20000, maxBuffer: 2000000 });
  assert.ok(bytes.length);
  const row = { repository: 'AOMediaCodec/libavif', commit, path: file, archive: source.file, archiveSha256: source.sha256, member, sha256: hash(bytes), bytes: bytes.length, file: `${folder}/sources/${hash(bytes)}.txt` };
  fs.writeFileSync(path.join(root, row.file), bytes); state.entries.push(row); fs.writeFileSync(output, JSON.stringify(state, null, 2) + '\n'); console.log(JSON.stringify({ path: file, sha256: row.sha256, bytes: row.bytes }));
}
