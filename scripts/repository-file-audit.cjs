const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');

function category(file) {
  if (file.startsWith('rork-2026-main/expo/')) return 'active-app';
  if (file.startsWith('apps/web/')) return 'admin-and-public-web';
  if (file.startsWith('apps/mobile/')) return 'legacy-mobile';
  if (file.startsWith('apps/api/')) return 'legacy-api';
  if (file.startsWith('supabase/')) return 'supabase';
  if (file.startsWith('docs/')) return 'documentation';
  if (file.startsWith('scripts/')) return 'tooling';
  return file.split('/')[0];
}

function inspectFiles(base, files) {
  const groups = new Map();
  const counts = {};
  const missing = [];
  const symlinks = [];
  const oldNameCandidates = [];
  const caseGroups = new Map();
  let totalBytes = 0;
  for (const file of [...new Set(files)].sort()) {
    const absolute = path.resolve(base, file);
    if (!absolute.startsWith(`${path.resolve(base)}${path.sep}`)) throw new Error('File outside repository');
    if (!fs.existsSync(absolute)) { missing.push(file); continue; }
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) { symlinks.push(file); continue; }
    if (!stat.isFile()) continue;
    const area = category(file);
    counts[area] = (counts[area] || 0) + 1;
    totalBytes += stat.size;
    const folded = file.toLowerCase();
    caseGroups.set(folded, [...(caseGroups.get(folded) || []), file]);
    if (/(?:\.bak|\.orig|\.rej|~)$|(?:^|[ /_.-])(?:backup|copy|old)(?:[ /_.-]|$)/iu.test(file)) oldNameCandidates.push(file);
    if (!stat.size) continue;
    // Exact bytes only: matching names or similar code are not deletion evidence.
    const digest = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    const group = groups.get(digest) || { bytes: stat.size, files: [] };
    group.files.push(file);
    groups.set(digest, group);
  }
  const duplicates = [...groups.values()].filter((group) => group.files.length > 1)
    .map((group) => ({ ...group, redundantBytes: group.bytes * (group.files.length - 1) }))
    .sort((a, b) => b.redundantBytes - a.redundantBytes);
  return { fileCount: Object.values(counts).reduce((sum, count) => sum + count, 0), totalBytes,
    counts, duplicates, oldNameCandidates, missing, symlinks,
    caseCollisions: [...caseGroups.values()].filter((group) => group.length > 1) };
}

function main() {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, maxBuffer: 32 * 1024 * 1024 })
    .toString('utf8').split('\0').filter(Boolean);
  const result = inspectFiles(root, files);
  const output = path.join(root, 'tmp', 'repository-file-audit.json');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify({ scope: 'Tracked and unignored files; generated/dependency/secret directories are excluded by Git ignore rules. No files deleted.', ...result }, null, 2)}\n`);
  console.log(JSON.stringify({ fileCount: result.fileCount, counts: result.counts,
    duplicateGroups: result.duplicates.length, redundantBytes: result.duplicates.reduce((sum, group) => sum + group.redundantBytes, 0),
    oldNameCandidates: result.oldNameCandidates, caseCollisions: result.caseCollisions,
    missing: result.missing, output }, null, 2));
  if (result.caseCollisions.length) process.exitCode = 1;
}

module.exports = { category, inspectFiles };
if (require.main === module) main();
