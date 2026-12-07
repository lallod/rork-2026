'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-avif-notices-2026-11-18';
const ledger = path.join(__dirname, 'collection.json');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const state = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger)) : { taskIds: ['B06','C04'], startedAt: new Date().toISOString(), requests: [], limits: { requests: 25, consecutiveFailures: 2, bytes: 50000000, timeoutMs: 60000 }, boundaries: { credentialsUsed: false, downloadedCodeExecuted: false, appBuilt: false, published: false } };
const save = () => fs.writeFileSync(ledger, JSON.stringify(state, null, 2) + '\n');
async function main() {
  for (const url of process.argv.slice(2)) {
    const old = state.requests.find((r) => r.url === url);
    if (old) { assert.equal(old.status, 200, 'Do not retry failed requests'); console.log(JSON.stringify(old)); continue; }
    const last = state.requests.findLastIndex((r) => r.status === 200 && !r.error);
    assert.ok(state.requests.slice(last + 1).filter((r) => r.error).length < 2);
    assert.ok(state.requests.length < 25);
    const u = new URL(url);
    assert.equal(u.protocol, 'https:');
    assert.ok(['raw.githubusercontent.com','codeload.github.com','chromium.googlesource.com','android.googlesource.com','code.videolan.org'].includes(u.hostname));
    const row = { url }; state.requests.push(row);
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
      row.status = response.status; assert.equal(response.status, 200);
      const chunks = []; let size = 0;
      for await (const chunk of response.body) { size += chunk.length; assert.ok(size <= state.limits.bytes); chunks.push(chunk); }
      const bytes = Buffer.concat(chunks); assert.ok(bytes.length);
      row.sha256 = hash(bytes); row.bytes = bytes.length;
      row.file = `${folder}/sources/${row.sha256}${url.includes('/tar.gz/') || url.includes('.tar.gz') ? '.tar.gz' : '.txt'}`;
      fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true }); fs.writeFileSync(path.join(root, row.file), bytes);
    } catch (e) { row.error = `${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`; throw e; }
    finally { save(); }
    console.log(JSON.stringify(row));
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
