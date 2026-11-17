const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');
const mode = process.argv[2];
assert(['--saved', '--restored'].includes(mode), 'Expected --saved or --restored');
const expected = mode === '--saved'
  ? { language: 'English', dialect: 'Sorani', education: "Bachelor's degree", smoking: 'never' }
  : { language: '', dialect: '', education: '', smoking: '' };
const out = path.resolve(__dirname, '../docs/verification/b01-discovery-completion-2026-10-20');
const file = path.join(out, mode === '--saved' ? 'member-filters-saved.json' : 'member-filters-restored.json');

async function main() {
  assert(!fs.existsSync(file), 'Refusing to overwrite completed evidence');
  const db = connection();
  try {
    await db.connect();
    await db.query('begin read only');
    await db.query("set local statement_timeout = '10000'");
    const result = await db.query(`
      select s.privacy_preferences->'discoveryFilters' as filters,
        md5((s.privacy_preferences - 'discoveryFilters')::text) as other_privacy_digest,
        md5((to_jsonb(s) - 'privacy_preferences' - 'updated_at')::text) as settings_digest,
        md5((to_jsonb(d) - 'updated_at')::text) as dating_digest
      from public.user_settings s
      join auth.users u on u.id = s.user_id
      left join public.dating_preferences d on d.user_id = s.user_id
      where u.email = $1
        and not exists (select 1 from public.profiles p where p.user_id = u.id and p.role in ('admin', 'super_admin'))
    `, ['lalo.peshawa@gmail.com']);
    assert.equal(result.rowCount, 1, 'Expected only approved ordinary test account A');
    const row = result.rows[0];
    assert.deepEqual(row.filters, expected);
    let otherPreferencesPreservedDuringRestore = null;
    if (mode === '--restored') {
      const saved = JSON.parse(fs.readFileSync(path.join(out, 'member-filters-saved.json'), 'utf8'));
      for (const key of ['other_privacy_digest', 'settings_digest', 'dating_digest']) {
        assert.equal(row[key], saved.result[key], `Unrelated preference changed: ${key}`);
      }
      otherPreferencesPreservedDuringRestore = true;
    }
    await db.query('rollback');
    const receipt = {
      at: new Date().toISOString(), taskId: 'B01', projectRef: 'jajzwkfwuoxkvisvznet',
      account: 'approved ordinary staging test account A', mode,
      status: 'PASS_INDEPENDENT_READBACK', readOnly: true, rowsRead: 1,
      expected, result: row, otherPreferencesPreservedDuringRestore,
      scriptSha256: crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex'),
      limitation: 'Browser writes only. Unrelated-preference preservation is compared between saved and restored observations, not against a pre-save database snapshot.',
    };
    fs.writeFileSync(file, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(receipt));
  } finally {
    await db.query('rollback').catch(() => {});
    await db.end().catch(() => {});
  }
}
main().catch(error => { console.error(error.code || error.message); process.exitCode = 1; });
