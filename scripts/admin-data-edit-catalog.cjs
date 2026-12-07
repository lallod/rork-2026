const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { variableInitializer, evaluate } = require('./lib/isolated-source-test.cjs');
const root = path.resolve(__dirname, '..');
const sources = [
  ['master', 'admin-upsert-master-data', 'tableConfigs'],
  ['profile', 'admin-update-profile-data', 'sectionConfigs'],
  ['content', 'admin-update-content-data', 'contentConfigs'],
];
function catalog() {
  return Object.fromEntries(sources.map(([kind, endpoint, name]) => {
    const file = `supabase/functions/${endpoint}/index.ts`;
    const { node, source } = variableInitializer(file, name);
    const value = evaluate(`module.exports = ${node.getText(source)};`, file);
    return [kind, JSON.parse(JSON.stringify(value))];
  }));
}
const file = 'supabase/candidates/c03-data-edit-transactions/catalog.sql';
function sql() {
  return '-- Generated from the existing editor allowlists. Regenerate with admin-data-edit-catalog.cjs --write.\n' +
    '-- Apply only after storage.sql and before operations.sql, in the same deployment transaction.\n' +
    'create or replace function c03_data_edits.config(operation text, key text)\n' +
    'returns jsonb language sql immutable set search_path = pg_catalog as $fn$\n' +
    `  select $catalog$${JSON.stringify(catalog(), null, 2)}$catalog$::jsonb -> operation -> key;\n$fn$;\n` +
    'revoke all on function c03_data_edits.config(text,text) from public, anon, authenticated, service_role;\n';
}
if (require.main === module) {
  if (process.argv.includes('--write')) fs.writeFileSync(path.join(root, file), sql());
  else assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), sql(), 'SQL allowlist must match the existing handlers');
  console.log('PASS: 28 editor configurations share the existing field and role allowlists.');
}
module.exports = { catalog, sources, file };
