const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const profilesPath = path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'profiles.ts');
const migrationPath = path.join(root, 'supabase', 'migrations', '202608020006_foreign_key_performance_indexes.sql');
const profiles = fs.readFileSync(profilesPath, 'utf8');
const social = fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'social.ts'), 'utf8');
const postComments = fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'postComments.ts'), 'utf8');
const events = fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'events.ts'), 'utf8');
const questions = fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'questions.ts'), 'utf8');
const services = fs.readFileSync(path.join(root, 'rork-2026-main', 'expo', 'lib', 'api', 'services.ts'), 'utf8');
const migration = fs.readFileSync(migrationPath, 'utf8');
const failures = [];

const ts = require('typescript');
for (const file of ['welcome.tsx', 'auth.tsx']) {
  const sourceFile = ts.createSourceFile(file, fs.readFileSync(path.join(root, 'rork-2026-main/expo/app', file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  for (const node of sourceFile.statements) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text === '@expo/vector-icons') {
      failures.push(`${file} imports every icon font; use the required icon-set subpath.`);
    }
  }
}

for (const marker of [
  'hydrateSupabasePublicProfiles',
  '.in("user_id", uniqueProfileIds)',
  '.limit(LIVE_PROFILES_LIMIT)',
]) {
  if (!profiles.includes(marker)) failures.push(`profiles.ts is missing performance guard: ${marker}`);
}
if (/Promise\.all\(uniqueProfileIds\.map/u.test(profiles)) {
  failures.push('Social profile hydration still uses one request chain per profile.');
}

for (const [file, source, markers] of [
  ['social.ts', social, ['MESSAGE_HISTORY_LIMIT', 'CONVERSATION_LIST_LIMIT', 'fetchSupabasePostComments(postId, userId ?? "", signal)', 'SAVED_ITEM_LIMIT', 'DATING_ACTION_HISTORY_LIMIT']],
  ['postComments.ts', postComments, ['const COMMENT_LIMIT = 100;', '.limit(COMMENT_LIMIT)', 'const REACTION_PAGE_SIZE = 500;', 'const REACTION_LIMIT = 10_000;',
    '.range(offset, offset + REACTION_PAGE_SIZE - 1)', 'total > REACTION_LIMIT', 'total !== expectedTotal', 'page.length !== Math.min(REACTION_PAGE_SIZE, total - offset)']],
  ['events.ts', events, ['discoveryPageBounds(params)', 'fetchVisiblePrefix(offset + limit', 'query.range(offset, offset + limit - 1)']],
  ['questions.ts', questions, ['params.limit ?? 25', 'Math.min(Math.max', '.limit(100)']],
  ['services.ts', services, ['discoveryPageBounds(params)', 'fetchVisiblePrefix(offset + limit', 'query.range(offset, offset + limit - 1)', '.limit(100)']],
]) {
  for (const marker of markers) {
    if (!source.includes(marker)) failures.push(`${file} is missing bounded-list guard: ${marker}`);
  }
}

const { loadSource } = require('./lib/isolated-source-test.cjs');
const { discoveryPageBounds } = loadSource('rork-2026-main/expo/lib/api/discoveryPaging.ts');
for (const limit of [undefined, NaN, Infinity, -Infinity, -10, 0, 0.5, 1, 25, 100, 10000]) {
  const bounds = discoveryPageBounds({ limit, offset: -10 });
  if (!Number.isInteger(bounds.limit) || bounds.limit < 1 || bounds.limit > 100 || bounds.offset !== 0) {
    failures.push(`Discovery page bounds are invalid for limit ${String(limit)}.`);
  }
}

const indexCount = (migration.match(/create index if not exists/gu) ?? []).length;
if (indexCount < 50) failures.push(`Foreign-key index migration is incomplete (${indexCount} indexes).`);

if (failures.length > 0) {
  console.error('Active app performance integrity check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`Active app performance integrity check passed: batched social hydration and ${indexCount} FK indexes.`);
require('./feed-startup-scheduling-check.cjs').main().catch(error => {
  console.error(error); process.exitCode = 1;
});
