'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-codec-notices-2026-11-18';
const file = path.join(__dirname, 'collection.json');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {
  taskIds: ['B06', 'C04'], startedAt: new Date().toISOString(), requests: [],
  limits: { requests: 45, failures: 2, timeoutMs: 15000, bytesPerResponse: 4000000 },
  boundaries: { credentialsUsed: false, downloadedCodeExecuted: false, appBuilt: false, published: false, legalAcceptance: false },
};
const save = () => fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n');
async function collect(url) {
  const old = state.requests.find((r) => r.url === url);
  if (old) { assert.equal(old.status, 200, 'Do not retry failed requests'); return old; }
  assert.ok(state.requests.length < state.limits.requests);
  const lastSuccess = state.requests.findLastIndex((r) => r.status === 200 && !r.error);
  assert.ok(state.requests.slice(lastSuccess + 1).filter((r) => r.error).length < state.limits.failures, 'Stop after two failures without new source evidence');
  const u = new URL(url);
  assert.equal(u.protocol, 'https:');
  const allowedHost = (host) => ['api.github.com', 'raw.githubusercontent.com', 'downloads.sourceforge.net'].includes(host) || host.endsWith('.dl.sourceforge.net');
  assert.ok(allowedHost(u.hostname));
  const row = { url };
  state.requests.push(row);
  try {
    let current = url, response;
    row.redirects = [];
    for (let hops = 0; hops <= 3; hops++) {
      response = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'KurdLove-C04-public-source-review' } });
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const next = new URL(response.headers.get('location'), current);
      assert.equal(next.protocol, 'https:'); assert.ok(allowedHost(next.hostname));
      row.redirects.push(next.href); current = next.href;
    }
    row.status = response.status;
    assert.equal(response.status, 200);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length > 0 && bytes.length <= state.limits.bytesPerResponse);
    row.sha256 = hash(bytes); row.bytes = bytes.length;
    row.file = `${folder}/sources/${row.sha256}.txt`;
    fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true });
    fs.writeFileSync(path.join(root, row.file), bytes);
  } catch (error) { row.error = error.message; throw error; }
  finally { save(); }
  return row;
}
async function main() {
  if (process.argv[2] === '--pin') {
    const [repo, tag] = process.argv.slice(3);
    assert.match(repo, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
    assert.match(tag, /^[A-Za-z0-9_.-]+$/);
    state.pins ||= [];
    const old = state.pins.find((p) => p.repository === repo && p.tag === tag);
    if (old) { console.log(JSON.stringify(old)); return; }
    const result = cp.spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', 'ls-remote', `https://github.com/${repo}.git`, `refs/tags/${tag}`, `refs/tags/${tag}^{}`], { encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    assert.equal(result.status, 0, result.stderr);
    const refs = result.stdout.trim().split(/\r?\n/).filter(Boolean).map((line) => { const [commit, ref] = line.split(/\s+/); assert.match(commit, /^[a-f0-9]{40}$/); return { commit, ref }; });
    const commit = refs.find((r) => r.ref.endsWith('^{}'))?.commit || refs[0]?.commit;
    assert.ok(commit, 'Exact tag required');
    const pin = { repository: repo, tag, refs, commit };
    state.pins.push(pin); save(); console.log(JSON.stringify(pin)); return;
  }
  for (const url of process.argv.slice(2)) {
    const row = await collect(url);
    console.log(JSON.stringify(row));
  }
}
if (require.main === module) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
