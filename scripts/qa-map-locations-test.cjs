const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { assignments, verifyAccount, verifyExistingLocation } = require('./supabase-target-assign-qa-map-locations.cjs');

assert.equal(assignments.length, 8);
assert.equal(new Set(assignments.map(item => item.email)).size, 8);
assert.deepEqual(assignments.map(item => item.testerId), ['QA-03', 'QA-04', 'QA-05', 'QA-06', 'QA-07', 'QA-08', 'QA-09', 'QA-10']);
const first = assignments[0];
const account = {
  tester_id: first.testerId, display_name: first.name,
  is_internal_test_account: true, is_synthetic_user: false,
  role: 'member', status: 'incomplete', deleted_at: null,
};
verifyAccount(account, first);
assert.throws(() => verifyAccount(undefined, first));
for (const change of [
  { tester_id: 'QA-01' }, { display_name: 'Different account' },
  { is_internal_test_account: false }, { is_synthetic_user: true },
  { role: 'admin' }, { role: 'super_admin' }, { status: 'active' },
  { deleted_at: '2026-08-30T00:00:00Z' },
]) assert.throws(() => verifyAccount({ ...account, ...change }, first));

const location = { city: first.city, country: first.country, source: 'admin_test_assignment', has_coordinates: false };
verifyExistingLocation(undefined, first);
verifyExistingLocation(location, first);
for (const change of [
  { city: 'Oslo' }, { country: 'Norway' }, { source: 'device' }, { has_coordinates: true },
]) assert.throws(() => verifyExistingLocation({ ...location, ...change }, first));

const root = path.resolve(__dirname, '..');
const geographyPath = path.join(root, 'apps/web/app/admin/overview/geography.ts');
const geography = new Module(geographyPath, module);
geography.paths = module.paths;
geography._compile(ts.transpileModule(fs.readFileSync(geographyPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, geographyPath);
const { createGeographyIndex, aggregateGeography } = geography.exports;
const index = createGeographyIndex(
  JSON.parse(fs.readFileSync(path.join(root, 'apps/web/public/admin-geography/world.json'), 'utf8')),
  JSON.parse(fs.readFileSync(path.join(root, 'apps/web/public/admin-geography/cities.json'), 'utf8')),
);
for (const assignment of assignments) {
  const result = aggregateGeography({
    rows: [{ city: assignment.city, country: assignment.country, createdAt: null }],
    sampledProfiles: 1, totalProfiles: 1, limit: 500,
  }, index, null);
  assert.equal(result.located, 1, `${assignment.city} must be mapped`);
  assert.equal(result.unresolved, 0);
  assert.equal(result.groups[0].precision, 'city', `${assignment.city} must resolve to its city, not the country center`);
  assert.equal(result.groups[0].code, assignment.countryCode);
}
console.log('Passed: eight city-level map resolutions, exact QA scope, admin protection and existing-location protection.');
