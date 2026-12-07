const test = require('node:test');
const assert = require('node:assert/strict');
const { isSource, route, routeRecord, GROUPS } = require('./a01-source-reconciliation.cjs');
test('Capture excludes secrets, generated output and inactive applications', () => {
  for (const file of ['rork-2026-main/expo/.env', 'apps/web/.env.local', 'apps/web/.next/page.js', 'rork-2026-main/expo/node_modules/example/index.ts', 'apps/api/src/index.ts', 'apps/mobile/app/index.tsx']) assert.equal(isSource(file), false, file);
  for (const file of ['rork-2026-main/expo/app/auth.tsx', 'supabase/migrations/test.sql', 'apps/web/app/admin/page.tsx', 'pnpm-lock.yaml']) assert.equal(isSource(file), true, file);
});
test('Route groups and index normalize without losing dynamic or special entrypoints', () => {
  const root = 'rork-2026-main/expo/app/';
  assert.equal(route(root + '(tabs)/(feed)/index.tsx'), '/');
  assert.equal(route(root + '(tabs)/messages/chat.tsx'), '/messages/chat');
  assert.equal(route(root + 'settings/[section].tsx'), '/settings/[section]');
  assert.equal(route(root + '+native-intent.tsx'), '/+native-intent');
  assert.equal(route(root + '(tabs)/_layout.tsx'), null);
});
test('Every locked side group is represented; new routes fail closed', () => {
  assert.equal(Object.keys(GROUPS).length, 22);
  assert.throws(() => routeRecord('rork-2026-main/expo/app/unknown-new-page.tsx'), /Unmapped/);
  assert.deepEqual(routeRecord('rork-2026-main/expo/app/settings-detail.tsx').groups, ['S17', 'S18', 'S19', 'S20', 'S21']);
});
