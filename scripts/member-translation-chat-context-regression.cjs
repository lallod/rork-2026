const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const scripts = ['member-translation-fields-check.cjs', 'member-translation-services-check.cjs', 'member-translation-chat-extras-check.cjs',
  'chat-share-context-recovery-check.cjs', 'message-send-foreground-check.cjs', 'ordinary-message-shares-check.cjs', 'chat-image-account-safety-check.cjs'];
const changed = ['app/(tabs)/messages/chat.tsx', 'components/translation/SharedMemberTranslation.tsx', 'lib/translation/sharedTranslationSource.ts'];
const results = [];
function run(args, cwd = root, parse = false) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 10 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`${args.join(' ')}\n${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  const report = parse ? JSON.parse(result.stdout) : null;
  const failed = report?.results?.filter(row => row.status !== 'PASS') ?? report?.failures ?? [];
  if (failed.length) throw Error(JSON.stringify(failed));
  results.push({ command: ['node', ...args], cwd: path.relative(root, cwd).replaceAll('\\', '/') || '.', status: 'PASS',
    ...(report ? { checks: report.passed ?? report.passedGroups ?? report.results.length } : {}), stderr: result.stderr.trim() });
  console.log(`PASS ${args[0]}`);
}
try {
  for (const file of scripts) run(['scripts/' + file], root, true);
  run(['node_modules/typescript/bin/tsc', '--noEmit'], app);
  run(['node_modules/eslint/bin/eslint.js', ...changed, '--max-warnings', '0'], app);
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  const files = [...changed.map(file => 'rork-2026-main/expo/' + file), ...scripts.map(file => 'scripts/' + file)];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: 'LOCAL_CHAT_CONTEXT_REGRESSION_PASS', results,
    sourceFiles: files.map(file => ({ path: file, sha256: hash(file) })), testSha256: hash('scripts/member-translation-chat-context-regression.cjs'),
    activation: false, deployment: false, realMemberData: false,
    limits: ['Local actual-source regression, fixture SQL and isolated transport/storage; no hosted or physical-device acceptance.',
      'Earlier receipts remain unchanged. Original field-consumer selection excludes the newly covered service-introduction fields.'] };
  fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-chat-context-regression-2026-10-18.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, checks: results.reduce((sum, row) => sum + (row.checks ?? 0), 0), results }, null, 2));
} catch (error) { console.error(error); process.exitCode = 1; }
