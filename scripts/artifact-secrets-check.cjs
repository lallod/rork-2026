const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { parseEnv } = require('node:util');
const { projectSecrets, scanArtifact, expectedArtifactProject } = require('./lib/artifact-secret-policy.cjs');

const root = path.resolve(__dirname, '..');
const buildRoot = path.join(root, 'rork-2026-main/expo/dist');
const textExtensions = new Set(['.js', '.json', '.map', '.html', '.css', '.webmanifest']);

function main() {
  if (!fs.existsSync(path.join(buildRoot, 'index.html'))) throw new Error('Build missing; create a reviewed non-test app build first');
  const env = {};
  const appEnv = {};
  for (const relative of ['.env', '.env.local', 'rork-2026-main/expo/.env', 'rork-2026-main/expo/.env.local']) {
    const file = path.join(root, relative);
    if (fs.existsSync(file)) {
      const values = parseEnv(fs.readFileSync(file, 'utf8'));
      Object.assign(env, values);
      if (relative.startsWith('rork-2026-main/expo/')) Object.assign(appEnv, values);
    }
  }
  const projectRef = expectedArtifactProject({ ...appEnv, ...process.env });
  const knownSecrets = projectSecrets(env);
  const pending = [buildRoot];
  const files = [];
  const excludedExtensions = {};
  let totalBytes = 0;
  while (pending.length) {
    const directory = pending.pop();
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error('Symlinks in build require explicit review');
      if (entry.isDirectory()) { pending.push(file); continue; }
      const extension = path.extname(file);
      if (!textExtensions.has(extension) && !['_headers', '_redirects'].includes(entry.name)) {
        excludedExtensions[extension || '(none)'] = (excludedExtensions[extension || '(none)'] || 0) + 1;
        continue;
      }
      const size = fs.statSync(file).size;
      totalBytes += size;
      if (size > 64 * 1024 * 1024 || totalBytes > 128 * 1024 * 1024) throw new Error('Text artifact byte budget exceeded; review scan scope');
      const content = fs.readFileSync(file);
      const result = scanArtifact(content.toString('utf8'), extension, { projectRef, knownSecrets });
      files.push({ file: path.relative(buildRoot, file), bytes: size, sha256: createHash('sha256').update(content).digest('hex'), ...result });
    }
  }
  const javascriptFiles = files.filter((file) => file.file.endsWith('.js')).length;
  const expectedProjectPresent = files.some((file) => file.matchingSupabaseOrigin);
  const ok = javascriptFiles > 0 && expectedProjectPresent && files.every((file) => !file.findings.length);
  console.log(JSON.stringify({ ok, expectedProjectRef: projectRef,
    scope: 'Existing local web build: raw text plus decoded JavaScript/JSON strings. Pattern matching and known project-secret values; no bundle execution or network access.',
    javascriptFiles, expectedProjectPresent, knownSecretValuesChecked: knownSecrets.length, files, excludedExtensions,
    notProven: ['Native binaries, Git history, images/font metadata, runtime injection, arbitrary obfuscation, endpoint data flow and credential validity'],
  }, null, 2));
  if (!ok) process.exitCode = 1;
}

if (require.main === module) {
  try { main(); } catch { console.error('Artifact secret scan did not complete; inspect build availability, parseability and target configuration. No secret values logged.'); process.exitCode = 1; }
}
