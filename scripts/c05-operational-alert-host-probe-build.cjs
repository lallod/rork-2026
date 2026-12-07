const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const esbuild = require('esbuild');
const crypto = require('node:crypto');
const { createProbeHost, MARKER } = require('../supabase/candidates/c05-operational-alert/probe-host.cjs');
const ROOT = path.resolve(__dirname, '..');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function buildLocalOnly() {
  const output = path.join(ROOT, 'tmp/c05-hosted-chain-local-20261020');
  assert.ok(!fs.existsSync(output), 'PRESERVE_EXISTING_PACKAGE');
  const checks = JSON.parse(fs.readFileSync('docs/verification/c05-operational-alert-2026-10-20/host-probe-local-checks.json'));
  assert.equal(checks.status, 'PASS_LOCAL_HOSTED_CHAIN_PROBE');
  for (const [file, expected] of Object.entries(checks.sourceHashes)) assert.equal(hash(fs.readFileSync(file)), expected);
  const start = new Date().toISOString();
  const config = {
    serviceKeySha256: '0'.repeat(64),
    dsn: 'https://00000000000000000000000000000000@o4512229563105280.ingest.de.sentry.io/4512229587681360',
    notBefore: start, expiresAt: new Date(Date.parse(start) + 600000).toISOString(),
  };
  createProbeHost({ ...config, env: () => null });
  const sources = ['probe-host', 'host', 'evaluate', 'dispatch'].map(name => {
    const file = `supabase/candidates/c05-operational-alert/${name}.cjs`;
    return { file, sha256: hash(fs.readFileSync(file)) };
  });
  const compiled = await esbuild.build({ entryPoints: [sources[0].file], bundle: true,
    format: 'esm', platform: 'node', target: 'es2022', write: false,
    banner: { js: "import { Buffer } from 'node:buffer';" } });
  const files = {
    'probe.mjs': compiled.outputFiles[0].text,
    'index.ts': "import probe from './probe.mjs';\n"
      + `Deno.serve(probe.createProbeHost({ env: (name: string) => Deno.env.get(name), ...${JSON.stringify(config)} }));\n`,
  };
  const artifacts = Object.entries(files).map(([file, text]) => ({
    file, sha256: hash(text), bytes: Buffer.byteLength(text),
  }));
  const manifest = { taskId: 'C05', localOnly: true, deployable: false, marker: MARKER,
    fakeDsn: true, fakeVerifier: true, actualCredentialsRead: false,
    sources, artifacts, artifactsSha256: hash(JSON.stringify(artifacts)), config };
  fs.mkdirSync(output, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(output, file), text, { flag: 'wx' });
  fs.writeFileSync(path.join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'BUILT_LOCAL_ONLY', output, artifactsSha256: manifest.artifactsSha256 }));
}
if (require.main === module) buildLocalOnly().catch(error => { console.error(error.message); process.exitCode = 1; });
