'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-runtime-notices-2026-11-18';
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ledger = path.join(__dirname, 'extraction.json');
const state = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger)) : { taskIds: ['B06', 'C04'], entries: [], codeExecuted: false };
const sources = JSON.parse(fs.readFileSync(path.join(__dirname, 'collection.json'))).requests;
const configs = {
  hermes: ['facebook/hermes', '3477757eb2475555cf8d8df24bfb1deb0613880d', '6fdf2874c8a2d1c814fb59a88e00c87251bb970cd9d140f470ec7eac7d0e9a75'],
  sentry: ['getsentry/sentry-native', '4579100e18f9118f766440adf5f2f6c5ddd03efb', '20349a84a640f42d481a720b3d3c34acf55a16c6246846e8facd19bf9bb09dd4'],
  zstd: ['square/zstd-kmp', '4fbdf35df030888d2a0cce4a84329d107438134f', 'a6634bab3eb4a006dd89c7b1994617ff0bfd8fc291d4c69d270fccfbbb5843e4'],
  unwind: ['getsentry/libunwindstack-ndk', '284202fb1e42dbeba6598e26ced2e1ec404eecd1', '0a27d91ac452e4cfab6967cc923a53d53bd49ad017b616a096d91a2382bcbace'],
};
const [key, ...files] = process.argv.slice(2);
assert.ok(configs[key]);
const [repo, commit, digest] = configs[key];
const source = sources.find((r) => r.url === `https://codeload.github.com/${repo}/tar.gz/${commit}`);
assert.equal(source?.status, 200); assert.equal(source.sha256, digest);
const archive = path.join(root, source.file);
assert.equal(hash(fs.readFileSync(archive)), digest);
for (const file of files) {
  assert.ok(!file.startsWith('/') && !file.includes('..') && !file.includes('\\'));
  const member = `${repo.split('/')[1]}-${commit}/${file}`;
  const old = state.entries.find((r) => r.repository === repo && r.path === file);
  if (old) { console.log(JSON.stringify(old)); continue; }
  const bytes = cp.execFileSync('tar', ['-xOf', archive, member], { windowsHide: true, timeout: 20000, maxBuffer: 2000000 });
  assert.ok(bytes.length);
  const row = { repository: repo, commit, path: file, archive: source.file, archiveSha256: digest, member, bytes: bytes.length, sha256: hash(bytes), file: `${folder}/sources/${hash(bytes)}.txt` };
  fs.writeFileSync(path.join(root, row.file), bytes); state.entries.push(row);
  fs.writeFileSync(ledger, JSON.stringify(state, null, 2) + '\n'); console.log(JSON.stringify({ path: file, bytes: row.bytes, sha256: row.sha256 }));
}
