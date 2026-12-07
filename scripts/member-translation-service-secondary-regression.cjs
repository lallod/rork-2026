const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..'), app = path.join(root, 'rork-2026-main/expo');
const sharedAi = process.argv.includes('--shared-ai');
const questions = process.argv.includes('--questions');
const syntheticServices = process.argv.includes('--synthetic-services') || questions;
const syntheticEvents = process.argv.includes('--synthetic-events') || syntheticServices;
const memberComments = process.argv.includes('--member-comments');
const syntheticPosts = process.argv.includes('--synthetic-posts') || memberComments;
const story = process.argv.includes('--story') || syntheticPosts;
const scripts = ['member-translation-fields-check.cjs', 'member-translation-services-check.cjs', 'member-translation-chat-extras-check.cjs',
  'member-translation-chat-context-check.cjs', 'member-translation-mobile-check.cjs', 'member-translation-boundary-check.cjs', 'member-translation-runtime-check.cjs',
  'ordinary-message-shares-check.cjs', 'message-send-foreground-check.cjs', ...(story ? ['member-translation-service-secondary-check.cjs', 'member-translation-story-check.cjs'] : []),
  ...(syntheticPosts ? ['member-translation-synthetic-posts-check.cjs', 'synthetic-comment-read-check.cjs', 'synthetic-comment-safety-check.cjs',
  'post-comment-read-check.cjs', 'post-comment-mutation-check.cjs'] : []), ...(memberComments ? ['member-translation-ai-member-comments-check.cjs'] : []),
  ...(sharedAi || syntheticEvents ? ['member-translation-synthetic-posts-check.cjs', 'member-translation-shared-ai-posts-check.cjs'] : []),
  ...(syntheticEvents ? ['member-translation-lists-check.cjs','member-translation-previews-check.cjs','member-translation-profile-check.cjs',
    'member-translation-synthetic-events-check.cjs','member-translation-ai-member-comments-check.cjs','member-translation-story-check.cjs'] : []),
  ...(syntheticServices ? ['member-translation-service-secondary-check.cjs','member-translation-synthetic-services-check.cjs'] : []),
  ...(questions ? ['member-translation-questions-check.cjs'] : [])];
const changed = questions ? ['app/questions.tsx','app/question-detail.tsx','app/search.tsx','app/(tabs)/profile/index.tsx',
  'components/translation/QuestionTextTranslation.tsx','lib/translation/questionTranslationSource.ts','lib/translation/useQuestionTranslationAccess.ts',
  'lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts']
  : syntheticServices ? ['app/service-profile.tsx','components/translation/ServiceDurationText.tsx',
  'components/translation/ServiceOfferingTranslation.tsx','components/translation/SyntheticServiceTranslation.tsx','components/translation/AiServiceMemberReviewTranslation.tsx',
  'lib/translation/syntheticServiceTranslationSource.ts','lib/translation/aiServiceMemberReviewSource.ts','lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts']
  : syntheticEvents ? ['app/events.tsx','app/event-detail.tsx','app/search.tsx','app/(tabs)/profile/index.tsx',
  'components/translation/SyntheticEventTranslation.tsx','components/translation/SharedMemberTranslation.tsx',
  'lib/translation/syntheticEventTranslationSource.ts','lib/translation/memberTranslationField.ts','lib/translation/memberTranslationText.ts']
  : sharedAi ? ['components/translation/SharedMemberTranslation.tsx', 'components/translation/SharedSyntheticPostTranslation.tsx',
  'lib/translation/sharedSyntheticPostSource.ts', 'lib/api/social.ts']
  : memberComments ? ['components/CommentsSheet.tsx', 'components/translation/AiPostMemberCommentTranslation.tsx',
  'lib/translation/aiPostMemberCommentSource.ts', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts']
  : syntheticPosts ? ['components/PostCard.tsx', 'components/CommentsSheet.tsx', 'components/translation/SyntheticPostTranslation.tsx',
  'lib/translation/syntheticPostTranslationSource.ts', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts']
  : story ? ['app/story-viewer.tsx', 'lib/translation/storyTranslationSource.ts', 'components/translation/StoryCaptionTranslation.tsx',
  'components/translation/MemberTranslationField.tsx', 'components/translation/MemberTranslationControls.tsx',
  'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts']
  : ['app/service-profile.tsx', 'app/(tabs)/messages/chat.tsx', 'lib/api/services.ts', 'components/translation/ServiceDurationText.tsx',
    'lib/services/serviceTagLabel.ts', 'lib/translation/memberTranslationField.ts', 'lib/translation/memberTranslationText.ts'];
const candidate = ['contentFields.ts', 'supabaseAccess.ts'].map(file => 'supabase/candidates/b01-member-translation/' + file);
const results = [];
function run(args, cwd = root, parse = false) {
  const result = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 10 * 1024 * 1024, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`${args.join(' ')}\n${result.error ?? ''}\n${result.stdout}\n${result.stderr}`);
  const report = parse ? JSON.parse(result.stdout) : null;
  const failed = report?.results?.filter(row => row.status !== 'PASS') ?? report?.failures ?? [];
  if (failed.length) throw Error(JSON.stringify(failed));
  results.push({ command: ['node', ...args], cwd: path.relative(root, cwd).replaceAll('\\', '/') || '.', status: 'PASS',
    ...(report ? { checks: report.passed ?? report.passedGroups ?? report.results?.length } : {}), stderr: result.stderr.trim() });
  console.log(`PASS ${args[0]}`);
}
try {
  for (const file of scripts) run(['scripts/' + file, ...((sharedAi || syntheticEvents) && file === 'ordinary-message-shares-check.cjs' ? ['--synthetic-translation-candidate'] : [])], root, true);
  run(['node_modules/typescript/bin/tsc', '--noEmit'], app);
  run(['node_modules/eslint/bin/eslint.js', ...changed, '--max-warnings', '0'], app);
  run(['node_modules/typescript/bin/tsc', '--noEmit', '--strict', '--target', 'es2022', '--lib', 'es2022,dom', '--module', 'esnext',
    '--moduleResolution', 'bundler', '--allowImportingTsExtensions', '--skipLibCheck', ...candidate]);
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');
  const files = [...changed.map(file => 'rork-2026-main/expo/' + file), ...candidate, ...scripts.map(file => 'scripts/' + file),
    ...(sharedAi ? ['supabase/candidates/b01-member-translation/sharedPostPreview.sql', 'rork-2026-main/expo/lib/translation/syntheticPostTranslationSource.ts'] : [])];
  const receipt = { recordedAt: new Date().toISOString(), taskId: 'B01', status: questions ? 'LOCAL_QUESTIONS_REGRESSION_PASS' : syntheticServices ? 'LOCAL_SYNTHETIC_SERVICES_REGRESSION_PASS' : syntheticEvents ? 'LOCAL_SYNTHETIC_EVENTS_REGRESSION_PASS' : sharedAi ? 'LOCAL_SHARED_AI_POST_REGRESSION_PASS' : memberComments ? 'LOCAL_AI_MEMBER_COMMENT_REGRESSION_PASS' : syntheticPosts ? 'LOCAL_SYNTHETIC_POST_REGRESSION_PASS' : story ? 'LOCAL_STORY_REGRESSION_PASS' : 'LOCAL_SERVICE_SECONDARY_REGRESSION_PASS', results,
    sourceFiles: files.map(file => ({ path: file, sha256: hash(file) })), testSha256: hash('scripts/member-translation-service-secondary-regression.cjs'),
    activation: false, deployment: false, realMemberData: false,
    limits: ['Local source/runtime regression and strict app/candidate types; no hosted or physical-device acceptance.',
      'Earlier receipts remain unchanged. Relevant source changes are evidenced in this new receipt.'] };
  fs.writeFileSync(path.join(root, `docs/verification/b01-cloudflare-pilot-2026-10-16/local-${questions ? 'questions' : syntheticServices ? 'synthetic-services' : syntheticEvents ? 'synthetic-events' : sharedAi ? 'shared-ai-posts' : memberComments ? 'ai-member-comments' : syntheticPosts ? 'synthetic-posts' : story ? 'story' : 'service-secondary'}-regression-2026-10-18.json`), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify({ status: receipt.status, checks: results.reduce((sum, row) => sum + (row.checks ?? 0), 0), results }, null, 2));
} catch (error) { console.error(error); process.exitCode = 1; }
