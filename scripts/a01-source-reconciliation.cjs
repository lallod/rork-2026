const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const APP = 'rork-2026-main/expo/app/';
const OUT = 'docs/verification/a01-source-2026-09-30/source.json';
const GROUPS = {
  S01: ['/welcome', '/auth', '/legal-consent'],
  S02: ['/onboarding-profile'],
  S03: ['/', '/feed', '/post-detail'],
  S04: ['/create-post'],
  S05: ['/story-viewer'],
  S06: ['/swipe', '/dating', '/swipe-filters'],
  S07: ['/profile'],
  S08: ['/edit-profile'],
  S09: ['/user-profile', '/photo-access'],
  S10: ['/messages', '/messages/chat', '/messages/requests', '/message-requests', '/chat', '/chat-detail'],
  S11: ['/notifications', '/alerts'],
  S12: ['/search', '/social-list'],
  S13: ['/questions', '/create-question', '/question-detail'],
  S14: ['/events', '/my-events', '/event-detail', '/create-event'],
  S15: ['/services', '/service-profile', '/create-service-profile', '/my-services'],
  S16: ['/discover', '/service-map'],
  S17: ['/settings', '/settings/[section]', '/settings-detail', '/profile/settings'],
  S18: ['/photo-access', '/settings-detail'],
  S19: ['/safety', '/report', '/settings-detail'],
  S20: ['/premium', '/modal', '/settings-detail'],
  S21: ['/settings-detail', '/settings/[section]', '/legal-consent'],
  S22: ['/+not-found', '/+native-intent', '/admin-dashboard', '/admin/users', '/admin/events', '/admin/services', '/admin/moderation'],
};
const EVIDENCE = [
  'docs/kurdlove-mobile-audit-route-index-2026-09-12.md',
  'docs/kurdlove-mobile-security-audit-2026-09-25.md',
  'docs/verification/consolidation-2026-09-27.md',
  'docs/kurdlove-content-reference-2026-09-30.md',
];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const normalize = value => value.replace(/\\/g, '/');
function isSource(file) {
  if (/(^|\/)(node_modules|dist|build|\.expo|\.next|tmp)(\/|$)/.test(file)) return false;
  if (/(^|\/)\.env(?:\.|$)/.test(file)) return false;
  const roots = ['rork-2026-main/expo/', 'apps/web/', 'packages/shared/', 'supabase/', 'scripts/', '.github/'];
  return (roots.some(root => file.startsWith(root)) || ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'turbo.json'].includes(file))
    && /\.(?:ts|tsx|js|jsx|mjs|cjs|json|css|sql|toml|yaml|yml)$/.test(file);
}
function route(file) {
  if (!file.startsWith(APP) || !/\.tsx$/.test(file)) return null;
  const parts = file.slice(APP.length, -4).split('/');
  if (parts.at(-1) === '_layout') return null;
  return '/' + parts.filter(part => part !== 'index' && !/^\(.+\)$/.test(part)).join('/');
}
function routeRecord(file) {
  const url = route(file);
  if (url === null) return null;
  const groups = Object.entries(GROUPS).filter(([, urls]) => urls.includes(url)).map(([id]) => id);
  if (!groups.length) throw new Error(`Unmapped active route: ${file}`);
  return { file, route: url, groups };
}
function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--capture') throw new Error('Use --capture; local metadata only.');
  const candidates = [...new Set(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(Boolean).map(normalize))].sort();
  const files = candidates.filter(isSource).map(file => {
    const absolute = path.join(ROOT, file);
    if (!fs.existsSync(absolute)) return { file, deleted: true };
    const stat = fs.lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Not an ordinary source file: ${file}`);
    return { file, bytes: stat.size, sha256: hash(fs.readFileSync(absolute)) };
  });
  const routes = files.filter(item => !item.deleted).map(item => routeRecord(item.file)).filter(Boolean);
  const evidence = EVIDENCE.map(file => ({ file, sha256: hash(fs.readFileSync(path.join(ROOT, file))), historicalNotRerun: true }));
  const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'rork-2026-main/expo/eas.json'), 'utf8'));
  const declaredBuilds = Object.fromEntries(['preview', 'production'].map(name => [name,
    Object.fromEntries(['EXPO_PUBLIC_AUTH_PROVIDER', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_REQUIRE_AUTH', 'EXPO_PUBLIC_ENABLE_E2E_AUTH', 'EXPO_PUBLIC_PAYMENTS_ENABLED'].map(key => [key, eas.build[name].env[key] ?? 'not pinned here']))]));
  const result = {
    task: 'A01', capturedAt: new Date().toISOString(), head: git(['rev-parse', 'HEAD']).trim(),
    branch: git(['branch', '--show-current']).trim(),
    workingTreeStatus: git(['status', '--porcelain=v1', '-z', '--untracked-files=all']).split('\0').filter(Boolean),
    sourceFingerprint: hash(JSON.stringify(files)), files, routes, evidence, declaredBuilds,
    limits: [
      'Code/config byte identity only; not a signed build, asset inventory or test pass.',
      'No .env, process environment, credentials, remote configuration or database data read.',
      'Historical evidence keeps its original date and scope; current hashes cannot retroactively bind old tests.',
      'Untracked source is included; ignored files, generated output and legacy apps/api/apps/mobile are excluded.',
      'S18-S21 share settings routes; component/dialog coverage remains in the existing route-state gallery.',
    ],
  };
  fs.mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ output: OUT, head: result.head, sourceFingerprint: result.sourceFingerprint, files: files.length, routeFiles: routes.length, uniqueRoutes: new Set(routes.map(row => row.route)).size, groups: new Set(routes.flatMap(row => row.groups)).size }));
}
if (require.main === module) main();
module.exports = { isSource, route, routeRecord, GROUPS };
