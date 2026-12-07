'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-runtime-notices-2026-11-18';
const ledger = path.join(__dirname, 'collection.json');
const state = fs.existsSync(ledger) ? JSON.parse(fs.readFileSync(ledger)) : { taskIds: ['B06', 'C04'], startedAt: new Date().toISOString(), requests: [], pins: [], limits: { requests: 35, consecutiveFailures: 2, bytes: 50000000, timeoutMs: 60000 }, boundaries: { credentialsUsed: false, downloadedCodeExecuted: false, appBuilt: false, published: false } };
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const save = () => fs.writeFileSync(ledger, JSON.stringify(state, null, 2) + '\n');
async function main() {
  if (process.argv[2] === '--pin') {
    const [repo, pattern] = process.argv.slice(3);
    assert.match(repo, /^[\w.-]+\/[\w.-]+$/); assert.match(pattern, /^[\w.*-]+$/);
    assert.ok(!state.pins.some((p) => p.repository === repo && p.pattern === pattern), 'No repeated pin lookup');
    const result = cp.spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', 'ls-remote', `https://github.com/${repo}.git`, `refs/tags/${pattern}`, `refs/tags/${pattern}^{}`], { encoding: 'utf8', timeout: 25000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    assert.equal(result.status, 0, result.stderr);
    const refs = result.stdout.trim().split(/\r?\n/).filter(Boolean).map((l) => { const [commit, ref] = l.split(/\s+/); assert.match(commit, /^[a-f0-9]{40}$/); return { commit, ref }; });
    const pin = { repository: repo, pattern, refs }; state.pins.push(pin); save(); console.log(JSON.stringify(pin)); return;
  }
  for (const url of process.argv.slice(2)) {
    const old = state.requests.find((r) => r.url === url);
    if (old) { assert.equal(old.status, 200, 'No retry of failed URLs'); console.log(JSON.stringify(old)); continue; }
    const last = state.requests.findLastIndex((r) => r.status === 200 && !r.error);
    assert.ok(state.requests.slice(last + 1).filter((r) => r.error).length < 2, 'Stop repeated failure without new evidence');
    assert.ok(state.requests.length < 35);
    const parsed = new URL(url);
    assert.equal(parsed.protocol, 'https:'); assert.ok(['raw.githubusercontent.com', 'codeload.github.com'].includes(parsed.hostname));
    const row = { url }; state.requests.push(row);
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
      row.status = response.status; assert.equal(response.status, 200);
      const chunks = []; let length = 0;
      for await (const chunk of response.body) { length += chunk.length; assert.ok(length <= state.limits.bytes); chunks.push(chunk); }
      const bytes = Buffer.concat(chunks); assert.ok(bytes.length);
      row.sha256 = hash(bytes); row.bytes = bytes.length;
      row.file = `${folder}/sources/${row.sha256}${parsed.hostname === 'codeload.github.com' ? '.tar.gz' : '.txt'}`;
      fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true }); fs.writeFileSync(path.join(root, row.file), bytes);
    } catch (e) { row.error = `${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}`; throw e; }
    finally { save(); }
    console.log(JSON.stringify(row));
  }
}
main().catch((e) => { console.error(e.message); process.exitCode = 1; });
