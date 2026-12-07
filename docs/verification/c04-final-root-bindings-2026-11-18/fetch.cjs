'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const report = path.join(__dirname, 'requests.json');
const hosts = new Set(['api.github.com', 'raw.githubusercontent.com', 'android.googlesource.com', 'developer.android.com']);
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const state = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report)) : { taskIds: ['B06', 'C04'], requests: [], boundaries: { authenticated: false, downloadedCodeExecuted: false, contractsAccepted: false } };
const save = () => fs.writeFileSync(report, JSON.stringify(state, null, 2) + '\n');
async function main() {
  for (const original of process.argv.slice(2)) {
    const url = new URL(original);
    if (url.protocol !== 'https:' || !hosts.has(url.hostname) || url.username || url.password) throw Error('Public source host only');
    const cached = state.requests.find((r) => r.url === original);
    if (cached) { console.log(JSON.stringify({ cached: true, ...cached })); continue; }
    if (state.requests.length >= 30) throw Error('Request budget exhausted');
    if (state.requests.filter((r) => new URL(r.url).host === url.host && (r.error || r.status === 403 || r.status === 429)).length >= 2) throw Error('Host stop limit');
    const row = { url: original, startedAt: new Date().toISOString() };
    state.requests.push(row);
    try {
      let current = url;
      for (let redirect = 0; redirect < 4; redirect++) {
        const res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'KurdLove-bounded-public-license-review', Accept: '*/*' } });
        if ([301, 302, 307, 308].includes(res.status)) {
          const next = new URL(res.headers.get('location'), current);
          if (next.protocol !== 'https:' || next.host !== current.host) throw Error('Unexpected redirect');
          current = next;
          continue;
        }
        row.status = res.status;
        row.finalUrl = current.href;
        row.rateRemaining = res.headers.get('x-ratelimit-remaining');
        const bytes = Buffer.from(await res.arrayBuffer());
        if (bytes.length > 3_000_000) throw Error('Response size bound');
        row.bytes = bytes.length;
        row.sha256 = hash(bytes);
        row.file = path.relative(root, path.join(__dirname, 'sources', row.sha256 + '.txt')).replaceAll('\\', '/');
        fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true });
        fs.writeFileSync(path.join(root, row.file), bytes);
        break;
      }
      if (!row.status) throw Error('Redirect bound');
    } catch (error) { row.error = error.message; }
    save();
    console.log(JSON.stringify(row));
    if (row.error || row.status === 429) process.exitCode = 1;
  }
}
main().catch((e) => { save(); console.error(e.message); process.exitCode = 1; });
