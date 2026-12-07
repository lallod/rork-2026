const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const REPORT = path.resolve(__dirname, '../.local/state/c05-recovery-runtime/host-protection.json');
const MAX_AGE_MS = 5 * 60 * 1000;

function assessHostProtection(report, now = Date.now(), expectedDrive = 'C:') {
  const pending = reason => ({ accepted: false, reason });
  if (!report || typeof report !== 'object' || Array.isArray(report)) return pending('PROTECTION_REPORT_MISSING');
  if (report.readOnly !== true || report.drive !== expectedDrive || report.error !== null) {
    return pending('PROTECTION_QUERY_NOT_VERIFIED');
  }
  const captured = typeof report.checkedAt === 'string' ? Date.parse(report.checkedAt) : NaN;
  if (!Number.isFinite(captured) || !Number.isFinite(now) || captured > now || now - captured > MAX_AGE_MS) {
    return pending('FRESH_PROTECTION_QUERY_REQUIRED');
  }
  // A rounded 100% does not prove complete encryption; suspended protectors also fail.
  if (report.protectionStatus !== 1 || report.conversionStatus !== 1) {
    return pending('ACTIVE_FULL_VOLUME_PROTECTION_NOT_VERIFIED');
  }
  return { accepted: true, reason: 'WORKSPACE_VOLUME_PROTECTION_VERIFIED' };
}

function main(args, io = fs, now = Date.now()) {
  assert.deepEqual(args, ['--check'], 'Explicit read-only host check required');
  let report, readError = null;
  try {
    const stat = io.statSync(REPORT);
    if (!stat.isFile() || stat.size > 8192) throw new Error('Invalid report file');
    report = JSON.parse(io.readFileSync(REPORT, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    readError = error.code === 'ENOENT' ? 'PROTECTION_REPORT_MISSING' : 'PROTECTION_REPORT_UNREADABLE';
  }
  const assessment = readError ? { accepted: false, reason: readError } : assessHostProtection(report, now);
  return { taskIds: ['C05', 'H08'], ...assessment, checkedAt: new Date(now).toISOString(),
    scope: 'Workspace volume only; other paging volumes and runtime isolation require separate checks',
    backupOpened: false, keyRead: false, restoreStarted: false, settingsChanged: false };
}

if (require.main === module) {
  try {
    const result = main(process.argv.slice(2));
    console.log(JSON.stringify(result));
    if (!result.accepted) process.exitCode = 2;
  } catch (error) {
    console.error(JSON.stringify({ accepted: false, reason: error.code || error.name }));
    process.exitCode = 1;
  }
}
module.exports = { assessHostProtection, main, MAX_AGE_MS };
