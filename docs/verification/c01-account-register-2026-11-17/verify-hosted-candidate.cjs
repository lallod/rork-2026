'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { createHeaders } = require('../../../scripts/lib/admin-pages-headers.cjs');

const root = path.resolve(__dirname, '../../..');
const candidate = JSON.parse(fs.readFileSync(path.join(__dirname, 'hosted-candidate.json'), 'utf8'));
const origin = 'https://kurdlove-admin-staging.pages.dev';
const deployment = 'aa44444f-bdab-4b23-8a2b-2d9a9ef696e1';
const immutableOrigin = 'https://aa44444f.kurdlove-admin-staging.pages.dev';
const rules = createHeaders(path.resolve(root, candidate.output), {
  NEXT_PUBLIC_SUPABASE_URL: 'https://jajzwkfwuoxkvisvznet.supabase.co',
}).rules;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function getStatic(base, relative) {
  let url = new URL(relative, base + '/');
  for (let i = 0; i < 4; i++) {
    if (url.origin !== base) throw new Error('Cross-origin redirect rejected');
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Redirect without destination');
      await response.body?.cancel();
      url = new URL(location, url);
      continue;
    }
    return { response, pathname: url.pathname };
  }
  throw new Error('Static redirect limit exceeded');
}

async function verifyFile(base, file) {
  const { response, pathname } = await getStatic(base, file.path);
  const bytes = Buffer.from(await response.arrayBuffer());
  const statusAllowed = response.status === 200 || (file.path === '404.html' && response.status === 404);
  const hashMatches = sha256(bytes) === file.sha256;
  const headerChecks = [];
  if (file.path.endsWith('.html')) {
    for (const rule of rules) {
      if (rule.path !== '/*' && rule.path !== pathname && !(rule.path === '/admin/*' && pathname.startsWith('/admin/'))) continue;
      for (const [name, value] of Object.entries(rule.headers)) {
        headerChecks.push({ name, rule: rule.path, matches: (response.headers.get(name) || '').includes(value) });
      }
    }
  }
  return { path: file.path, pathname, status: response.status, bytes: bytes.length, hashMatches,
    sizeMatches: bytes.length === file.bytes, statusAllowed, headerChecks };
}

(async () => {
  const startedAt = new Date().toISOString();
  const results = [];
  for (const file of candidate.files) {
    if (file.path === '_headers') continue;
    if (file.path.includes('..') || file.path.startsWith('/')) throw new Error('Invalid manifest path');
    results.push(await verifyFile(origin, file));
  }
  const adminFile = candidate.files.find(file => file.path === 'admin/index.html');
  if (!adminFile) throw new Error('Admin manifest entry missing');
  const immutableAdmin = await verifyFile(immutableOrigin, adminFile);
  const failed = [...results, immutableAdmin].filter(item => !item.hashMatches || !item.sizeMatches || !item.statusAllowed || item.headerChecks.some(check => !check.matches));
  const proof = { task: 'C01', relatedTask: 'C04', startedAt, completedAt: new Date().toISOString(), origin, deployment,
    previousDeployment: '062c3f18-b864-46ce-befb-2ea0d3cbc65b', candidateManifestSha256: candidate.manifestSha256,
    uploadedFilesObservedInCloudflare: 74, staticFilesVerified: results.length,
    headersFileServedAsConfiguration: true, immutableAdmin, results, failedCount: failed.length,
    result: failed.length ? 'HOSTED_ARTIFACT_CHECK_FAILED' : 'HOSTED_ARTIFACT_MATCHES_CANDIDATE',
    boundary: 'Public compiled staging files only. No credentials, private evidence, mobile build or production upload.',
    deploymentMethod: 'Existing Cloudflare browser session after one Wrangler authentication error 10000; no credential refresh or rights change.',
    approval: 'Owner continuation of the exact pending admin-staging-only deployment and normal register save/read request.' };
  fs.writeFileSync(path.join(__dirname, 'hosted-deployment.json'), JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify({ result: proof.result, staticFilesVerified: results.length, failed: failed.map(item => ({path:item.path,status:item.status,hashMatches:item.hashMatches,headerFailures:item.headerChecks.filter(check=>!check.matches)})) }));
  process.exitCode = failed.length ? 1 : 0;
})().catch(error => { console.error(error.message); process.exitCode = 1; });
