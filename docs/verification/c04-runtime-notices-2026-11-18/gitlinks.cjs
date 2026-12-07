'use strict';
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
const configs = {
  sentry: ['getsentry/sentry-native', '4579100e18f9118f766440adf5f2f6c5ddd03efb'],
  zstd: ['square/zstd-kmp', '4fbdf35df030888d2a0cce4a84329d107438134f'],
};
const output = path.join(__dirname, 'gitlinks.json');
const state = fs.existsSync(output) ? JSON.parse(fs.readFileSync(output)) : { taskIds: ['B06', 'C04'], repositories: [], boundaries: { workingTreeCheckout: false, hooksRun: false, appRepositoryChanged: false, credentialsUsed: false } };
for (const key of process.argv.slice(2)) {
  assert.ok(configs[key]);
  const [repo, commit] = configs[key];
  assert.ok(!state.repositories.some((r) => r.repository === repo), 'Do not repeat delivered Git tree read');
  const relative = `tmp/c04-runtime-git-20261118/${key}`;
  const dir = path.join(root, relative);
  assert.ok(!fs.existsSync(dir), 'Do not overwrite an existing repository');
  fs.mkdirSync(dir, { recursive: true });
  const git = (args) => {
    const result = cp.spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', '-c', 'core.hooksPath=NUL', ...args], { cwd: dir, encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: 4000000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout;
  };
  git(['init', '--quiet']);
  git(['fetch', '--quiet', '--no-tags', '--depth=1', `https://github.com/${repo}.git`, commit]);
  assert.equal(git(['rev-parse', 'FETCH_HEAD']).trim(), commit);
  const links = git(['ls-tree', '-r', 'FETCH_HEAD']).split(/\r?\n/).filter((line) => line.startsWith('160000 ')).map((line) => {
    const [metadata, file] = line.split('\t');
    return { path: file, commit: metadata.split(' ')[2] };
  });
  const row = { repository: repo, commit, localMetadata: relative, links };
  state.repositories.push(row); fs.writeFileSync(output, JSON.stringify(state, null, 2) + '\n'); console.log(JSON.stringify(row));
}
