'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const folder = 'docs/verification/c04-rn-native-notices-2026-11-18';
const receipt = path.join(__dirname, 'collection.json');
if (fs.existsSync(receipt)) throw Error('Preserve existing collection; do not repeat');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const sourceRoot = 'rork-2026-main/expo/node_modules/react-native';
const catalogFile = `${sourceRoot}/gradle/libs.versions.toml`;
const buildFile = `${sourceRoot}/ReactAndroid/build.gradle.kts`;
const run = (cmd, args) => {
  const p = cp.spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 25000, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  if (p.status !== 0 || p.error) throw Error(`${cmd}: ${p.error?.message || p.stderr?.slice(0, 300) || p.status}`);
  return p.stdout;
};
const state = { taskIds: ['B06', 'C04'], startedAt: new Date().toISOString(), sources: [], groups: [], requests: [], limits: { repositories: 7, rawRequests: 14, timeoutMs: 15000, failedRequests: 2 }, boundaries: { authentication: false, downloadedCodeExecuted: false, appChanged: false, legalAcceptance: false, published: false } };
let failures = 0;
const save = () => fs.writeFileSync(receipt, JSON.stringify(state, null, 2) + '\n');
function pin(repo, tag) {
  const output = run('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', 'ls-remote', `https://github.com/${repo}.git`, `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  const refs = output.trim().split(/\r?\n/).filter(Boolean).map((line) => { const [commit, ref] = line.split(/\s+/); assert.match(commit, /^[a-f0-9]{40}$/); return { commit, ref }; });
  const base = refs.find((r) => r.ref === `refs/tags/${tag}`);
  assert.ok(base, 'Explicit version tag must exist');
  return { repository: repo, tag, refs, commit: refs.find((r) => r.ref === `refs/tags/${tag}^{}`)?.commit || base.commit, observation: 'Public git ls-remote; credential helper and prompts disabled' };
}
async function fetchSource(binding, file) {
  assert.ok(failures < 2 && state.requests.length < 14, 'Bounded collection stop');
  const url = `https://raw.githubusercontent.com/${binding.repository}/${binding.commit}/${file}`;
  const row = { url, repositoryPath: file };
  state.requests.push(row);
  try {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    row.status = res.status;
    assert.equal(res.status, 200, 'Public source HTTP status');
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.ok(bytes.length > 0 && bytes.length < 100000, 'Source size bound');
    row.sha256 = sha(bytes);
    row.bytes = bytes.length;
    row.file = `${folder}/sources/${row.sha256}.txt`;
    fs.mkdirSync(path.dirname(path.join(root, row.file)), { recursive: true });
    fs.writeFileSync(path.join(root, row.file), bytes);
    return { ...row };
  } catch (e) { failures++; row.error = e.message; throw e; } finally { save(); }
}
async function main() {
  const packageFile = `${sourceRoot}/package.json`;
  const pkg = JSON.parse(fs.readFileSync(path.join(root, packageFile)));
  assert.equal(pkg.version, '0.86.3');
  const versions = JSON.parse(run('python', ['-c', 'import json,sys,tomllib; print(json.dumps(tomllib.load(open(sys.argv[1], "rb"))["versions"]))', catalogFile]));
  state.versions = Object.fromEntries(['boost', 'doubleconversion', 'fastFloat', 'fmt', 'folly', 'glog'].map((k) => [k, versions[k]]));
  for (const file of [packageFile, catalogFile, buildFile]) state.sources.push({ file, sha256: sha(fs.readFileSync(path.join(root, file))) });
  state.reactNative = pin('facebook/react-native', 'v0.86.3');
  state.reactNative.catalog = await fetchSource(state.reactNative, 'packages/react-native/gradle/libs.versions.toml');
  state.reactNative.build = await fetchSource(state.reactNative, 'packages/react-native/ReactAndroid/build.gradle.kts');
  for (const [source, local] of [[state.reactNative.catalog, catalogFile], [state.reactNative.build, buildFile]]) {
    const downloaded = fs.readFileSync(path.join(root, source.file));
    const installed = fs.readFileSync(path.join(root, local));
    source.byteIdenticalToInstalled = downloaded.equals(installed);
    source.lineEndingNormalizedMatch = downloaded.toString().replaceAll('\r\n', '\n') === installed.toString().replaceAll('\r\n', '\n');
    assert.ok(source.lineEndingNormalizedMatch, 'Declared recipe differs from pinned release');
  }
  const configs = [
    { key: 'boost', repository: 'boostorg/boost', tag: `boost-${versions.boost.replaceAll('_', '.')}`, files: ['LICENSE_1_0.txt'] },
    { key: 'doubleconversion', repository: 'google/double-conversion', tag: `v${versions.doubleconversion}`, files: ['LICENSE'] },
    { key: 'fastFloat', repository: 'fastfloat/fast_float', tag: `v${versions.fastFloat}`, files: ['LICENSE-MIT', 'LICENSE-APACHE', 'LICENSE-BOOST'] },
    { key: 'fmt', repository: 'fmtlib/fmt', tag: versions.fmt, files: ['LICENSE'] },
    { key: 'folly', repository: 'facebook/folly', tag: `v${versions.folly}`, files: ['LICENSE'] },
    { key: 'glog', repository: 'google/glog', tag: `v${versions.glog}`, files: ['COPYING'] },
  ];
  for (const config of configs) {
    if (failures >= 2) break;
    const group = { key: config.key, version: versions[config.key], texts: [] };
    state.groups.push(group);
    try {
      if (config.key === 'fmt') {
        group.binding = { repository: 'fmtlib/fmt', tag: '12.1.0', commit: '407c905e45ad75fc29bf0f9bb7c5c2fd3475976f', refs: [{ commit: '407c905e45ad75fc29bf0f9bb7c5c2fd3475976f', ref: 'refs/tags/12.1.0' }], observation: 'Reused public git ls-remote result from this turn, exit 0; no repeat' };
      } else group.binding = pin(config.repository, config.tag);
      for (const file of config.files) group.texts.push(await fetchSource(group.binding, file));
      group.result = 'PINNED_DECLARED_NATIVE_DEPENDENCY_ROOT_TEXT_COLLECTED';
    } catch (e) { group.result = 'UNRESOLVED'; group.error = e.message; if (!state.requests.at(-1)?.error) failures++; }
    save();
    console.log(JSON.stringify({ key: group.key, result: group.result, texts: group.texts.length }));
  }
  state.finishedAt = new Date().toISOString();
  save();
}
main().catch((e) => { state.error = e.message; save(); console.error(e.message); process.exitCode = 1; });
