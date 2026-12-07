const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../../..');
const rel = (p) => path.relative(root, p).replaceAll('\\', '/');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const prior = read('docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json');
const metadata = read('docs/verification/c04-candidate146-github-2026-11-17/native-license-metadata.json');
const cache = path.join(root, 'tmp/c04-source-license-archives-20261118');
const output = path.join(__dirname, 'collection.json');
if (fs.existsSync(output)) throw new Error('Existing receipt must not be overwritten or automatically retried');
fs.mkdirSync(cache, { recursive: true });
const result = {
  format: 'kurdlove-versioned-source-license-collection-v1',
  taskIds: ['B06', 'C04'], startedAt: new Date().toISOString(),
  purpose: 'Only previously unresolved full-text license bindings; no code execution or product changes',
  priorReceipt: 'docs/verification/c04-native-fulltexts-2026-11-18/fulltext-reconciliation.json',
  hermesClassifierEvidence: {
    url: 'https://repo.maven.apache.org/maven2/com/facebook/hermes/hermes-android/250829098.0.17/',
    status: 200,
    observedLink: 'hermes-android-250829098.0.17-release-sources.jar',
    obtainedBeforeCollector: true,
  },
  limits: { requestTimeoutMs: 20000, archiveBytes: 32 * 1024 * 1024, hostFailures: 2, elapsedMs: 20 * 60 * 1000 },
  archives: [],
};
const failures = new Map();
const started = Date.now();
const save = () => fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
async function collect(component) {
  const m = metadata.libraries.find((x) => x.coordinate === component.coordinate);
  if (!m?.source?.url?.endsWith('.pom')) throw new Error('Missing version-bound POM URL');
  const url = m.source.url.replace(/\.pom$/, component.coordinate.startsWith('com.facebook.hermes:') ? '-release-sources.jar' : '-sources.jar');
  const parsed = new URL(url);
  if (!['repo.maven.apache.org', 'dl.google.com'].includes(parsed.hostname) || parsed.protocol !== 'https:') throw new Error('Unexpected source repository');
  const row = { coordinate: component.coordinate, declaredLicenses: component.declared, pom: m.source, pomSha256: m.sha256, url };
  result.archives.push(row);
  if ((failures.get(parsed.hostname) || 0) >= 2 || Date.now() - started > result.limits.elapsedMs) {
    row.result = 'NOT_REQUESTED_STOP_BOUND';
    return;
  }
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(result.limits.requestTimeoutMs) });
    row.httpStatus = response.status;
    if (!response.ok) {
      row.result = 'HTTP_FAILURE';
      failures.set(parsed.hostname, (failures.get(parsed.hostname) || 0) + 1);
      return;
    }
    const declaredLength = Number(response.headers.get('content-length'));
    if (declaredLength > result.limits.archiveBytes) throw new Error('Archive size limit');
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > result.limits.archiveBytes) throw new Error('Archive size limit');
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.readUInt32LE(0) !== 0x04034b50 && bytes.readUInt32LE(0) !== 0x06054b50) throw new Error('Not a ZIP archive');
    row.sha256 = hash(bytes);
    row.bytes = length;
    row.file = rel(path.join(cache, `${row.sha256}.jar`));
    const target = path.join(root, row.file);
    if (fs.existsSync(target)) {
      if (!fs.readFileSync(target).equals(bytes)) throw new Error('Cache digest collision');
      row.reusedIdenticalBytes = true;
    } else {
      fs.writeFileSync(target, bytes, { flag: 'wx' });
    }
    row.result = 'DOWNLOADED_NOT_EXECUTED';
    failures.set(parsed.hostname, 0);
  } catch (error) {
    row.result = 'REQUEST_OR_VALIDATION_FAILED';
    row.error = { name: error.name, message: error.message, cause: error.cause?.code || null };
    failures.set(parsed.hostname, (failures.get(parsed.hostname) || 0) + 1);
  }
}
(async () => {
  for (const component of prior.resolutions.filter((x) => x.status === 'UNRESOLVED')) {
    await collect(component);
    save();
    const row = result.archives.at(-1);
    console.log(JSON.stringify({ coordinate: row.coordinate, result: row.result, status: row.httpStatus, bytes: row.bytes }));
  }
  result.finishedAt = new Date().toISOString();
  result.summary = result.archives.reduce((a, x) => ({ ...a, [x.result]: (a[x.result] || 0) + 1 }), {});
  save();
  console.log(JSON.stringify(result.summary));
})().catch((error) => { result.fatal = error.message; save(); process.exitCode = 1; });
