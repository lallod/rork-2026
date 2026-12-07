const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../../..');
const appPrefix = 'rork-2026-main/expo/';
const lockPath = 'docs/verification/b01-feed-startup146-build-2026-11-17/source-lock.json';
const outputPath = path.join(__dirname, 'source-selection.json');
const rootFiles = new Set(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'tsconfig.base.json', '.gitignore', '.gitattributes', '.easignore', '.env.example', 'app.json']);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

function safePath(file) {
  if (!file || file.includes('\\') || path.posix.isAbsolute(file) || file.split('/').some(part => part === '..' || part === '.')) throw new Error('Unsafe relative path');
  return file;
}

function parseStatus(input) {
  const fields = input.replace(/[\r\n]+$/, '').split('\0');
  if (fields.pop() !== '') throw new Error('Incomplete NUL-terminated Git input');
  const result = [];
  for (let i = 0; i < fields.length; i++) {
    const item = fields[i];
    if (item.length < 4 || item[2] !== ' ' || !/^[ MADRCUT?!]{2}$/.test(item.slice(0, 2))) throw new Error('Unexpected Git status record');
    const entry = { status: item.slice(0, 2), path: safePath(item.slice(3)) };
    if (/[RC]/.test(entry.status)) entry.originalPath = safePath(fields[++i]);
    result.push(entry);
  }
  if (new Set(result.map(entry => entry.path)).size !== result.length) throw new Error('Duplicate Git paths');
  return result;
}

function classify(file, controls) {
  const base = path.posix.basename(file);
  if (/(^|\/)(?:\.next[^/]*|\.wrangler|node_modules|\.expo|\.git)(\/|$)/.test(file)) return 'excluded-generated-runtime';
  if ((base.startsWith('.env') && base !== '.env.example') || /\.(?:jks|keystore|p12|pfx|pem|sqlite(?:-shm|-wal)?)$/i.test(base) || /^(?:credentials|google-services)\.json$/i.test(base)) return 'excluded-private-or-machine-config';
  if (file.startsWith(appPrefix)) return Object.hasOwn(controls, file.slice(appPrefix.length)) ? 'android146-source' : 'app-extra-review';
  if (file === 'apps/web/next-env.d.ts') return 'generated-types-review';
  if (file.startsWith('apps/web/')) return 'admin-source-review';
  if (file.startsWith('packages/shared/')) return 'shared-source-review';
  if (file.startsWith('supabase/candidates/')) return 'held-backend-candidate-not-deployment';
  if (file.startsWith('supabase/migrations/')) return 'migration-source-not-live-attestation';
  if (file.startsWith('supabase/functions/') || file === 'supabase/config.toml') return 'backend-source-not-live-attestation';
  if (file.startsWith('scripts/') || file.startsWith('.github/') || file.startsWith('patches/') || (rootFiles.has(file) && file !== 'app.json')) return 'build-test-tooling-review';
  if (file.startsWith('services/') || file.startsWith('sites/')) return 'service-source-not-live-attestation';
  if (file.startsWith('apps/api/') || file.startsWith('apps/mobile/')) return 'other-workspace-source-review';
  return 'held-unclassified';
}

function fileMetadata(file) {
  safePath(file);
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) return { state: 'absent' };
  const real = fs.realpathSync(absolute);
  const relative = path.relative(root, real);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('File escapes workspace');
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new Error('Expected regular file');
  if (stat.size > 25 * 1024 * 1024) return { state: 'held-size-limit', bytes: stat.size };
  return { state: 'present', bytes: stat.size, sha256: hash(fs.readFileSync(real)) };
}

function selfTest() {
  const controls = { 'app/auth.tsx': 'example' };
  assert.deepEqual(parseStatus(' M a.ts\0?? space name.ts\0\r\n'), [{status:' M',path:'a.ts'},{status:'??',path:'space name.ts'}]);
  assert.deepEqual(parseStatus('R  new.ts\0old.ts\0'), [{status:'R ',path:'new.ts',originalPath:'old.ts'}]);
  assert.throws(() => parseStatus(' M incomplete.ts'));
  assert.throws(() => parseStatus(' M ../outside.ts\0'));
  assert.throws(() => parseStatus('?? same.ts\0?? same.ts\0'));
  assert.equal(classify('apps/web/.next-c01-ui/cache/data', controls), 'excluded-generated-runtime');
  assert.equal(classify('services/city-lookup/.wrangler/state/data.sqlite', controls), 'excluded-generated-runtime');
  assert.equal(classify('apps/web/.env.local', controls), 'excluded-private-or-machine-config');
  assert.equal(classify(`${appPrefix}app/auth.tsx`, controls), 'android146-source');
  assert.equal(classify('supabase/candidates/c02-language-release/worker.cjs', controls), 'held-backend-candidate-not-deployment');
  assert.equal(classify('output/unrelated.html', controls), 'held-unclassified');
  assert.equal(classify('scripts/test.cjs', controls), 'build-test-tooling-review');
  console.log(JSON.stringify({ result: 'PASS_METADATA_HELPER', assertions: 12, productTests: 0 }));
}

function capture() {
  const input = fs.readFileSync(0, 'utf8');
  const entries = parseStatus(input);
  if (entries.length === 0) throw new Error('Empty Git input is not a candidate inventory');
  const sourceLockBytes = fs.readFileSync(path.join(root, lockPath));
  const lock = JSON.parse(sourceLockBytes);
  if (lock.versionCode !== 146 || Object.keys(lock.sourceControls).length !== lock.sourceCount) throw new Error('Unexpected Android source evidence');
  const mismatches = [];
  for (const [file, expected] of Object.entries(lock.sourceControls)) {
    const actual = fileMetadata(appPrefix + file);
    if (actual.sha256 !== expected) mismatches.push({file,expected,...actual});
  }
  const counts = {};
  const records = entries.map(entry => {
    const category = classify(entry.path, lock.sourceControls);
    counts[category] = (counts[category] || 0) + 1;
    const excluded = category.startsWith('excluded-') || category === 'held-unclassified';
    return {...entry, category, ...(!excluded ? fileMetadata(entry.path) : { contentRead: false })};
  });
  const report = {
    format: 'kurdlove.c04-source-selection.v1',
    recordedAt: new Date().toISOString(),
    taskIds: ['C04'],
    result: mismatches.length ? 'SOURCE_EVIDENCE_CHANGED_REVIEW_REQUIRED' : 'ANDROID146_SOURCE_MATCH_SCOPED_CANDIDATE_BOUNDARY_RECORDED',
    method: 'Fixed-scope Git porcelain metadata piped on stdin; source hashes only. No Git subprocess, network, database, app test, staging, commit or deployment.',
    inputMetadataSha256: hash(input),
    sourceEvidence: { path:lockPath, sha256:hash(sourceLockBytes), versionCode:146, entries:lock.sourceCount, matching:lock.sourceCount-mismatches.length, mismatches },
    counts,
    entries: records,
    boundaries: {
      generatedAndMachineDataNotRead: true,
      fileDeletion: false,
      productFileWrites: false,
      gitWrites: false,
      backendChanges: false,
      finalCandidateAccepted: false,
      secretsFreeCertification: false,
      sourceSemanticsReaudited: false,
      newUserJourneysApproved: [],
      scope: 'Only the explicit Git pathspec passed by the recorded invocation. Historical docs, tmp, unrelated output, installed dependencies and private ignored files are not enumerated or selected.',
      meaning: 'Review classes are an inventory, not an approved git-add list. Backend candidate paths are held separately, not assumed deployed or migration-ready. Existing app evidence remains bounded by its original tests.'
    }
  };
  fs.writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({result:report.result, sourceEvidence:report.sourceEvidence, counts, appExtra:records.filter(x=>x.category==='app-extra-review'), held:records.filter(x=>x.category==='held-unclassified'), output:path.relative(root,outputPath).replaceAll('\\','/')},null,2));
}

if (process.argv[2] === '--self-test') selfTest();
else if (process.argv[2] === '--capture') capture();
else throw new Error('Use --self-test or --capture with scoped Git metadata on stdin');
