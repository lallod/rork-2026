const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { phases, checkedFolder, fixture, seed, writeJson, hash, project, otherProject, A, B, id, payload, server } = require('./lib/report-preparation-crash-fixture.cjs');
const root = path.resolve(__dirname, '..');
const clone = value => JSON.parse(JSON.stringify(value));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function worker() {
  const [, , , folder, platform, phase] = process.argv;
  checkedFolder(folder);
  const f = fixture(folder, platform, phase); await seed(f);
  try {
    await f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral-one', 'neutral-two', 'neutral-three'], () => true);
  } finally { writeJson(path.join(folder, 'worker-finally.json'), { ran: true }); }
  throw Error('The worker should have been terminated at its checkpoint');
}
async function crash(folder, platform, phase) {
  const child = spawn(process.execPath, [__filename, '--worker', folder, platform, phase], { cwd: root, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let error = '', spawnError = null, closed = false;
  child.stderr.on('data', data => { error += data; });
  child.on('error', value => { spawnError = value; });
  const closedPromise = new Promise(resolve => child.on('close', (code, signal) => { closed = true; resolve({ code, signal }); }));
  let paused;
  try {
    const deadline = Date.now() + 30000;
    while (!fs.existsSync(path.join(folder, 'paused.json'))) {
      if (spawnError) throw spawnError;
      if (closed) throw Error('Worker exited before its checkpoint: ' + error);
      if (Date.now() > deadline) throw Error('Worker checkpoint timed out');
      await delay(25);
    }
    paused = JSON.parse(fs.readFileSync(path.join(folder, 'paused.json'), 'utf8'));
    assert.equal(paused.phase, phase); assert.equal(paused.pid, child.pid);
    assert.equal(child.kill('SIGKILL'), true);
    const exit = await closedPromise;
    assert.equal(exit.signal, 'SIGKILL'); assert.equal(error, '');
    assert.equal(fs.existsSync(path.join(folder, 'worker-finally.json')), false);
    return { ...paused, exit, cleanupFinallyRan: false };
  } finally {
    if (!closed) { child.kill('SIGKILL'); await closedPromise; }
  }
}
async function verify(folder, platform, phase) {
  const f = fixture(folder, platform), before = JSON.parse(fs.readFileSync(path.join(folder, 'baseline.json'), 'utf8'));
  const crashedFiles = f.files(), hasJournal = phase === 'after-journal-write';
  const ownImages = crashedFiles.filter(file => /\.(jpg|part)$/.test(file.name));
  const counts = {
    'before-first-photo': [0, 0], 'first-empty-scratch': [0, 1], 'first-written-scratch': [0, 1],
    'first-renamed-photo': [1, 0], 'second-written-scratch': [1, 1], 'third-renamed-photo': [3, 0],
    'before-journal-write': [3, 0], 'after-journal-write': [3, 0],
  };
  assert.deepEqual([ownImages.filter(file => file.name.endsWith('.jpg')).length, ownImages.filter(file => file.name.endsWith('.part')).length], counts[phase]);
  assert.equal(f.remote.keys().length, 0);
  const initial = await f.api.readReportRecovery(A, () => true);
  assert.equal(Boolean(initial), hasJournal);
  assert.equal(f.remote.keys().length, 0, 'A cold read must not upload');
  assert.deepEqual(f.files(), crashedFiles, 'A read must not assume uncertain private copies are disposable');
  const diskBefore = fs.readFileSync(path.join(folder, 'journal.json'), 'utf8');
  await assert.rejects(() => f.api.prepareReportRecovery({ ownerId: A, submission: payload() }, ['neutral-replacement'], () => false));
  assert.deepEqual(f.files(), crashedFiles); assert.equal(fs.readFileSync(path.join(folder, 'journal.json'), 'utf8'), diskBefore);
  let saved;
  if (hasJournal) {
    assert.equal(initial.uploads.length, 3); assert.equal(initial.submission.details, payload().details);
    assert.equal(initial.submission.clientActionId, id(90));
    assert.equal(diskBefore.includes(payload().details), false); assert.equal(diskBefore.includes(A), false);
    await assert.rejects(() => f.api.prepareReportRecovery({ ownerId: A, submission: { ...payload(), clientActionId: id(91) } }, ['neutral-replacement'], () => true));
    assert.deepEqual(f.files(), crashedFiles); saved = initial;
  } else {
    saved = await f.api.prepareReportRecovery({ ownerId: A, submission: { ...payload(), clientActionId: id(91) } }, ['neutral-replacement'], () => true);
    const nextFiles = f.files().filter(file => /\.(jpg|part)$/.test(file.name));
    assert.equal(nextFiles.length, 1); assert.equal(nextFiles[0].name, saved.uploads[0].id + '.jpg');
    for (const old of ownImages) assert.equal(nextFiles.some(file => file.name === old.name), false);
  }
  assert.equal(f.remote.keys().length, 0, 'Only an explicit resume can upload');
  await f.api.resumeReportRecoveryUploads(saved, () => true);
  await f.api.resumeReportRecoveryUploads(saved, () => true);
  assert.equal(f.state.uploads, saved.uploads.length); assert.equal(f.remote.keys().length, saved.uploads.length);
  for (const photo of saved.uploads) assert.equal(f.remote.get(photo.id).sha256, photo.sha256);
  const backend = server();
  await backend.api.createLiveReport(saved.submission, A); await backend.api.createLiveReport(saved.submission, A);
  assert.equal(backend.state.rows.size, 1); assert.equal(backend.state.inserts, 1);
  await f.api.clearReportRecovery(saved, () => true);
  const next = fixture(folder, platform);
  assert.equal(await next.api.readReportRecovery(A, () => true), null);
  assert.deepEqual(next.files(), before.protectedFiles);
  assert.equal(fs.readFileSync(path.join(next.ownerFolder(), 'unrelated-directory', 'keep.txt'), 'utf8'), 'Preserve the nested test file');
  assert.deepEqual(clone(await next.api.readReportRecovery(B, () => true)), before.other);
  assert.deepEqual(next.files(B), before.otherFiles);
  next.state.project = otherProject;
  assert.deepEqual(clone(await next.api.readReportRecovery(A, () => true)), before.elsewhere);
  assert.deepEqual(next.files(A, otherProject), before.projectFiles); next.state.project = project;
  return { phase, branch: platform, journalCommitted: hasJournal, abandonedCopiesAtRestart: ownImages.length,
    replayedOldAttempt: hasJournal, explicitlyCreatedReplacement: !hasJournal, uploadsAfterExplicitResume: f.state.uploads,
    simulatedReports: backend.state.rows.size, otherOwnerAndProjectPreserved: true, unknownFilesPreserved: true,
    readTriggeredUpload: false, sourceBytesVerified: true, ownCopiesAfterCompletion: 0 };
}
async function main() {
  const output = fs.mkdtempSync(path.join(root, 'tmp/report-preparation-crash-'));
  const results = [];
  for (const platform of ['android', 'ios']) for (const phase of phases) {
    const folder = path.join(output, platform + '-' + phase); fs.mkdirSync(folder);
    try {
      const termination = await crash(folder, platform, phase);
      const checks = await verify(folder, platform, phase);
      const result = { status: 'PASS', ...checks, termination }; results.push(result); writeJson(path.join(folder, 'result.json'), result);
    } catch (error) {
      const result = { status: 'FAIL', branch: platform, phase, detail: error.stack }; results.push(result); writeJson(path.join(folder, 'result.json'), result);
    }
  }
  const sourceFiles = ['rork-2026-main/expo/lib/moderation/reportRecovery.ts', 'rork-2026-main/expo/lib/moderation/reportRecoveryPhotos.ts',
    'rork-2026-main/expo/lib/onboarding/draftEncryption.ts', 'scripts/report-preparation-crash-check.cjs', 'scripts/lib/report-preparation-crash-fixture.cjs'];
  const summary = { at: new Date().toISOString(), status: results.every(result => result.status === 'PASS') ? 'PASS' : 'FAIL',
    total: results.length, passed: results.filter(result => result.status === 'PASS').length, host: process.platform,
    scope: 'Real child-process termination, host filesystem copies and encrypted journal; real report/photo/encryption code with isolated OS adapters and fake transport.',
    nativeDeviceAcceptance: false, imageDecoderAcceptance: false, appCodeChanged: false, networkUsed: false,
    limitations: ['SecureStore and native filesystem APIs are adapted to test-only host files.', 'Native process guard/lock recovery is not reverified.',
      'Upload and report transports are local test doubles, not Supabase calls.', 'Before a journal commit, restart has no saved report; cleanup occurs on the next explicit preparation, not immediately on read.'],
    sourceFiles: sourceFiles.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(root, file))) })), results };
  writeJson(path.join(output, 'result.json'), summary);
  console.log(JSON.stringify({ ...summary, evidence: path.relative(root, path.join(output, 'result.json')).split(path.sep).join('/') }, null, 2));
  if (summary.status !== 'PASS') process.exitCode = 1;
}
if (process.argv[2] === '--worker') worker().catch(error => { console.error(error); process.exitCode = 1; });
else main().catch(error => { console.error(error); process.exitCode = 1; });
