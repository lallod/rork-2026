'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
const json = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const priorFile = 'docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json';
const prior = json(priorFile);
const unresolved = prior.resolutions.filter((x) => x.status === 'UNRESOLVED');
const output = path.join(__dirname, 'collection.json');
assert.ok(!fs.existsSync(output), 'Never overwrite or blindly rerun completed collection');
const textDir = path.join(__dirname, 'texts');
const metadataDir = path.join(__dirname, 'metadata');
fs.mkdirSync(textDir, { recursive: true });
fs.mkdirSync(metadataDir, { recursive: true });
const receipt = {
  format: 'kurdlove-pinned-root-license-collection-v1', taskIds: ['B06', 'C04'], startedAt: new Date().toISOString(),
  newAccessBasis: {
    discovery: 'The already retained infer-annotation POM explicitly names SCM tag infer-annotation-0.18.0.',
    initialPublicWebLookup: { url: 'https://github.com/facebook/infer/tree/infer-annotation-0.18.0', result: 'Reader cache miss; no HTTP status reported' },
    subsequentPublicApiObservation: {
      url: 'https://api.github.com/repos/facebook/infer/git/ref/tags/infer-annotation-0.18.0', httpStatus: 200,
      ref: 'refs/tags/infer-annotation-0.18.0',
      object: { sha: '0ce0be1721d7195b3b0e1a0be483d619ab25c7f4', type: 'tag', url: 'https://api.github.com/repos/meta/infer/git/tags/0ce0be1721d7195b3b0e1a0be483d619ab25c7f4' },
      conclusion: 'Public source API is now demonstrably reachable. This says nothing about private CI/billing access.',
    },
  },
  limits: { apiRequests: 48, reserveRemaining: 5, timeoutMs: 15000, elapsedMs: 20 * 60 * 1000, networkFailuresPerHost: 2, candidateTagsPerGroup: 2, bytesPerResponse: 3000000 },
  requests: [], groups: [], source: priorFile,
  boundaries: { authenticationUsed: false, privateAccountsRead: false, codeExecuted: false, appChanged: false, agreementsAccepted: false, published: false },
};
let apiCalls = 0;
let remaining = Infinity;
const started = Date.now();
const hostFailures = new Map();
const cache = new Map();
const save = () => fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');

async function get(url, kind = 'json') {
  if (cache.has(url)) return cache.get(url);
  const original = new URL(url);
  assert.equal(original.protocol, 'https:');
  assert.ok(['api.github.com', 'raw.githubusercontent.com'].includes(original.hostname));
  if (Date.now() - started > receipt.limits.elapsedMs || (hostFailures.get(original.hostname) || 0) >= 2 ||
      (original.hostname === 'api.github.com' && (apiCalls >= receipt.limits.apiRequests || remaining <= receipt.limits.reserveRemaining))) {
    return { ok: false, reason: 'NOT_REQUESTED_STOP_BOUND' };
  }
  const event = { url, kind };
  receipt.requests.push(event);
  let current = url;
  try {
    let response;
    for (let redirects = 0; redirects <= 3; redirects++) {
      if (new URL(current).hostname === 'api.github.com') {
        if (apiCalls >= receipt.limits.apiRequests || remaining <= receipt.limits.reserveRemaining) throw new Error('API request bound');
        apiCalls++;
      }
      response = await fetch(current, { headers: { Accept: kind === 'json' ? 'application/vnd.github+json' : 'text/plain', 'User-Agent': 'KurdLove-bounded-public-license-read' }, redirect: 'manual', signal: AbortSignal.timeout(receipt.limits.timeoutMs) });
      if (response.headers.has('x-ratelimit-remaining')) remaining = Number(response.headers.get('x-ratelimit-remaining'));
      if (![301, 302, 307, 308].includes(response.status)) break;
      const location = new URL(response.headers.get('location'), current);
      assert.equal(location.protocol, 'https:');
      assert.equal(location.hostname, new URL(current).hostname, 'Only same-host public redirect');
      event.redirects ??= [];
      event.redirects.push({ status: response.status, from: current, to: location.href });
      current = location.href;
    }
    event.finalUrl = current;
    event.httpStatus = response.status;
    if (Number.isFinite(remaining)) event.apiRemaining = remaining;
    if (!response.ok) {
      if (response.status !== 404) hostFailures.set(original.hostname, (hostFailures.get(original.hostname) || 0) + 1);
      const result = { ok: false, reason: `HTTP_${response.status}` };
      cache.set(url, result);
      return result;
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      assert.ok(length <= receipt.limits.bytesPerResponse, 'Response size limit');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    event.bytes = bytes.length;
    event.sha256 = hash(bytes);
    if (kind === 'json') {
      const file = path.join(metadataDir, `${event.sha256}.json`);
      if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: 'wx' });
      event.file = rel(file);
    }
    hostFailures.set(original.hostname, 0);
    const result = { ok: true, data: kind === 'json' ? JSON.parse(bytes) : bytes, finalUrl: current };
    cache.set(url, result);
    return result;
  } catch (error) {
    event.error = { name: error.name, message: error.message, cause: error.cause?.code || null };
    hostFailures.set(original.hostname, (hostFailures.get(original.hostname) || 0) + 1);
    const result = { ok: false, reason: 'REQUEST_OR_VALIDATION_FAILED' };
    cache.set(url, result);
    return result;
  } finally { save(); }
}

const groups = [
  { key: 'infer', repo: 'meta/infer', tags: ['infer-annotation-0.18.0'], prefix: 'com.facebook.infer.annotation:', version: '0.18.0', seed: receipt.newAccessBasis.subsequentPublicApiObservation.object },
  { key: 'fresco', repo: 'facebook/fresco', tags: ['v3.6.0', '3.6.0'], prefix: 'com.facebook.fresco:', version: '3.6.0' },
  { key: 'glide', repo: 'bumptech/glide', tags: ['v5.0.5', '5.0.5'], prefix: 'com.github.bumptech.glide:', version: '5.0.5' },
  { key: 'yoga', repo: 'facebook/yoga', tags: ['v1.19.0', '1.19.0'], prefix: 'com.facebook.yoga:', version: '1.19.0' },
  { key: 'sentry-java', repo: 'getsentry/sentry-java', tags: ['8.31.0', 'v8.31.0'], prefix: 'io.sentry:', version: '8.31.0' },
  { key: 'sentry-native', repo: 'getsentry/sentry-native', tags: ['0.12.3', 'v0.12.3'], prefix: 'io.sentry:', version: '0.12.3' },
  { key: 'pika', repo: 'lukmccall/pika', tags: ['v0.3.2', '0.3.2'], prefix: 'io.github.lukmccall.pika:', version: '0.3.2' },
  { key: 'purchases-hybrid', repo: 'RevenueCat/purchases-hybrid-common', tags: ['18.26.0', 'v18.26.0'], prefix: 'com.revenuecat.purchases:', version: '18.26.0' },
  { key: 'purchases-android', repo: 'RevenueCat/purchases-android', tags: ['10.15.1', 'v10.15.1'], prefix: 'com.revenuecat.purchases:', version: '10.15.1' },
  { key: 'protobuf', repo: 'protocolbuffers/protobuf', tags: ['v3.25.8', '3.25.8'], prefix: 'com.google.protobuf:', version: '3.25.8' },
  { key: 'bolts', repo: 'BoltsFramework/Bolts-Android', tags: ['1.4.0', 'v1.4.0'], prefix: 'com.parse.bolts:', version: '1.4.0' },
  { key: 'brotli', repo: 'google/brotli', tags: ['v0.1.2', '0.1.2'], prefix: 'org.brotli:', version: '0.1.2' },
  { key: 'avif', repo: 'AOMediaCodec/libavif', commitPrefix: '14d8e3c4', tags: [], prefix: 'org.aomedia.avif.android:', version: '1.1.1.14d8e3c4' },
];

async function collect(group) {
  const row = { key: group.key, repo: group.repo, components: unresolved.filter((x) => x.coordinate.startsWith(group.prefix) && x.coordinate.endsWith(`:${group.version}`)).map((x) => x.coordinate), attemptedTags: [], texts: [] };
  assert.ok(row.components.length);
  receipt.groups.push(row);
  let object;
  if (group.seed) { object = group.seed; row.observedRef = group.tags[0]; row.reusedPreflightTag = true; }
  else if (group.commitPrefix) {
    const r = await get(`https://api.github.com/repos/${group.repo}/commits/${group.commitPrefix}`);
    if (r.ok && r.data.sha.startsWith(group.commitPrefix)) { object = { type: 'commit', sha: r.data.sha }; row.observedRef = group.commitPrefix; }
    else row.failure = r.reason || 'COMMIT_PREFIX_MISMATCH';
  } else {
    for (const tag of group.tags) {
      const r = await get(`https://api.github.com/repos/${group.repo}/git/ref/tags/${encodeURIComponent(tag)}`);
      row.attemptedTags.push({ tag, result: r.ok ? 'FOUND' : r.reason });
      if (r.ok) { object = r.data.object; row.observedRef = tag; break; }
      if (r.reason !== 'HTTP_404') break;
    }
  }
  for (let depth = 0; object?.type === 'tag' && depth < 2; depth++) {
    assert.match(object.sha, /^[a-f0-9]{40}$/);
    const r = await get(`https://api.github.com/repos/${group.repo}/git/tags/${object.sha}`);
    if (!r.ok) { row.failure = r.reason; object = null; break; }
    row.annotatedTag = { sha: object.sha, tag: r.data.tag };
    object = r.data.object;
  }
  if (object?.type !== 'commit') { row.result = 'NO_VERSION_BOUND_COMMIT'; return; }
  assert.match(object.sha, /^[a-f0-9]{40}$/);
  row.commit = object.sha;
  const tree = await get(`https://api.github.com/repos/${group.repo}/git/trees/${row.commit}`);
  if (!tree.ok || tree.data.truncated) { row.result = 'ROOT_TREE_UNAVAILABLE'; row.failure = tree.reason || 'TRUNCATED_TREE'; return; }
  const notices = tree.data.tree.filter((x) => x.type === 'blob' && /^(?:licen[sc]e|notice|copying|patents)(?:[._-].*)?$/i.test(x.path));
  row.rootEntries = notices.map(({ path, sha, size }) => ({ path, sha, size }));
  for (const entry of notices.slice(0, 8)) {
    assert.ok(!entry.path.includes('/') && entry.size <= 256000);
    const url = `https://raw.githubusercontent.com/${group.repo}/${row.commit}/${encodeURIComponent(entry.path)}`;
    const raw = await get(url, 'text');
    if (!raw.ok) { row.textFailures ??= []; row.textFailures.push({ path: entry.path, reason: raw.reason }); continue; }
    const bytes = raw.data;
    assert.equal(crypto.createHash('sha1').update(Buffer.from(`blob ${bytes.length}\0`)).update(bytes).digest('hex'), entry.sha, 'Git tree/blob identity');
    const text = bytes.toString('utf8');
    assert.deepEqual(Buffer.from(text), bytes);
    assert.ok(!/<(?:!doctype|html|body)\b/i.test(text));
    const sha256 = hash(bytes);
    const file = path.join(textDir, `${sha256}.txt`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, bytes, { flag: 'wx' });
    row.texts.push({ path: entry.path, sha256, gitBlobSha1: entry.sha, bytes: bytes.length, file: rel(file), url, kind: /^(?:licen[sc]e|copying)/i.test(entry.path) ? 'ROOT_LICENSE' : 'ROOT_NOTICE' });
  }
  row.result = row.texts.some((x) => x.kind === 'ROOT_LICENSE') ? 'PINNED_ROOT_TEXT_COLLECTED_REQUIRES_REVIEW' : 'ROOT_LICENSE_NOT_COLLECTED';
}

(async () => {
  for (const group of groups) {
    await collect(group); save();
    const row = receipt.groups.at(-1);
    console.log(JSON.stringify({ key: row.key, result: row.result, components: row.components.length, texts: row.texts.length, remaining }));
  }
  receipt.finishedAt = new Date().toISOString();
  receipt.apiRequests = apiCalls;
  receipt.notAttemptedExactBindings = unresolved.filter((x) => !receipt.groups.some((g) => g.components.includes(x.coordinate))).map((x) => x.coordinate);
  save();
})().catch((error) => { receipt.fatal = error.message; save(); console.error(error.message); process.exitCode = 1; });
