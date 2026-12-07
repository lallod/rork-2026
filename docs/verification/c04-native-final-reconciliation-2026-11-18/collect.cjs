'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const folder = 'docs/verification/c04-native-final-reconciliation-2026-11-18';
const root = path.resolve(__dirname, '../../..');
const target = path.join(__dirname, 'collection.json');
const state = fs.existsSync(target) ? JSON.parse(fs.readFileSync(target)) : { taskIds: ['B06', 'C04'], requests: [], startedAt: new Date().toISOString() };
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
async function main() {
  for (const url of process.argv.slice(2)) {
    const prior = state.requests.find((r) => r.url === url);
    if (prior) { assert.equal(prior.status, 200, 'No identical failed requests'); console.log(JSON.stringify(prior)); continue; }
    const last = state.requests.findLastIndex((r) => r.status === 200 && !r.error);
    assert.ok(state.requests.slice(last + 1).filter((r) => r.error).length < 2, 'Stop after two uninformative failures');
    assert.ok(state.requests.length < 35, 'Bounded source review');
    const parsed = new URL(url);
    assert.equal(parsed.protocol, 'https:');
    assert.ok(['android.googlesource.com', 'raw.githubusercontent.com', 'api.github.com', 'developer.android.com'].includes(parsed.hostname));
    const row = { url }; state.requests.push(row);
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000), headers: { 'User-Agent': 'KurdLove-local-attribution-review' } });
      row.status = response.status; assert.equal(response.status, 200);
      const chunks = []; let total = 0;
      for await (const chunk of response.body) { total += chunk.length; assert.ok(total <= 3000000); chunks.push(chunk); }
      const bytes = Buffer.concat(chunks); row.sha256 = hash(bytes); row.bytes = bytes.length;
      row.file = `${folder}/sources/${row.sha256}.txt`;
      fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true });
      fs.writeFileSync(path.join(root, row.file), bytes);
    } catch (e) { row.error = e.message; throw e; }
    finally { fs.writeFileSync(target, JSON.stringify(state, null, 2) + '\n'); }
    console.log(JSON.stringify(row));
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
