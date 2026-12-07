const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tmp/c05-operation-alert-host-20261020-v2');
const SLUG = 'c05-operation-alert';
const REF = 'jajzwkfwuoxkvisvznet';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function build() {
  assert.ok(!fs.existsSync(OUT), 'PRESERVE_PACKAGE');
  const { Entry } = require('@napi-rs/keyring');
  const { credentialVerifier } = require('./member-translation-source-stage-prepare.cjs');
  const serviceKeySha256 = credentialVerifier(new Entry('kurdlove-supabase-service-role', REF).getPassword());
  const sources = ['host.cjs', 'evaluate.cjs', 'dispatch.cjs'].map(name => ({
    path: `supabase/candidates/c05-operational-alert/${name}`,
    sha256: hash(fs.readFileSync(`supabase/candidates/c05-operational-alert/${name}`)),
  }));
  const result = await esbuild.build({
    entryPoints: [sources[0].path], bundle: true, format: 'esm', platform: 'node', target: 'es2022',
    write: false, minify: false, banner: { js: "import { Buffer } from 'node:buffer';" },
  });
  const files = {
    [`supabase/functions/${SLUG}/host.mjs`]: result.outputFiles[0].text,
    [`supabase/functions/${SLUG}/index.ts`]: "import host from './host.mjs';\n"
      + `Deno.serve(host.createHost({ env: (name: string) => Deno.env.get(name), dispatchEnabled: false, serviceKeySha256: "${serviceKeySha256}" }));\n`,
    'supabase/config.toml': `project_id = "${REF}"\n\n[functions.${SLUG}]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/${SLUG}/index.ts"\n`,
  };
  const artifacts = Object.entries(files).map(([file, body]) => ({ file, bytes: Buffer.byteLength(body), sha256: hash(body) }));
  const manifest = { taskId: 'C05', projectRef: REF, slug: SLUG, verifyJwt: true,
    dispatchEnabled: false, serviceKeySha256, newSecrets: [], schedule: false, sources, artifacts, artifactsSha256: hash(JSON.stringify(artifacts)) };
  for (const [file, body] of Object.entries(files)) {
    const target = path.join(OUT, file); fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body, { flag: 'wx' });
  }
  fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: 'BUILT_OBSERVE_ONLY', artifacts: artifacts.length, artifactsSha256: manifest.artifactsSha256 }));
}
module.exports = { OUT, ROOT, SLUG, REF, hash };
if (require.main === module) build().catch(error => { console.error(error.message); process.exitCode = 1; });
