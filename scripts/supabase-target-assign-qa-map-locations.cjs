const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

const root = path.resolve(__dirname, '..');
const source = 'admin_test_assignment';
const assignments = [
  ['QA-03', 'Dilan', 'Erbil', 'Iraq', 'IQ'],
  ['QA-04', 'Rojda', 'Diyarbakir', 'Turkey', 'TR'],
  ['QA-05', 'Azad', 'Al Qamishli', 'Syria', 'SY'],
  ['QA-06', 'Berfin', 'Sanandaj', 'Iran', 'IR'],
  ['QA-07', 'Shivan', 'Stockholm', 'Sweden', 'SE'],
  ['QA-08', 'Narin', 'Gothenburg', 'Sweden', 'SE'],
  ['QA-09', 'Aram', 'Berlin', 'Germany', 'DE'],
  ['QA-10', 'Helin', 'Hamburg', 'Germany', 'DE'],
].map(([testerId, name, city, country, countryCode]) => ({
  testerId, name, city, country, countryCode,
  email: `kurdish.designer+${testerId.toLowerCase().replace('-', '')}@gmail.com`,
}));

function verifyAccount(row, assignment) {
  assert.ok(row, `Missing expected account: ${assignment.testerId}`);
  assert.equal(row.tester_id, assignment.testerId, 'Test account metadata mismatch');
  assert.equal(row.display_name, assignment.name, 'Test account name changed');
  assert.equal(row.is_internal_test_account, true, 'Account is not an internal test account');
  assert.equal(row.is_synthetic_user, false, 'Unexpected synthetic account');
  assert.equal(row.role, 'member', 'Admin and privileged accounts must not be changed');
  assert.equal(row.status, 'incomplete', 'Expected an incomplete test account');
  assert.equal(row.deleted_at, null, 'Deleted account must not be changed');
}

function verifyExistingLocation(location, assignment) {
  if (!location) return;
  assert.equal(location.city, assignment.city, 'Existing city must not be overwritten');
  assert.equal(location.country, assignment.country, 'Existing country must not be overwritten');
  assert.equal(location.source, source, 'Existing location source must not be overwritten');
  assert.equal(location.has_coordinates, false, 'Existing coordinates must not be changed');
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const confirmArg = args.find(arg => arg.startsWith('--confirm-project='));
  assert.ok(args.every(arg => arg === '--apply' || arg.startsWith('--confirm-project=')), 'Unknown argument');
  loadLocalTargetContext({ root, allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST'] });
  const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
  const host = process.env.SUPABASE_TARGET_DB_HOST;
  assert.match(projectRef ?? '', /^[a-z0-9]{20}$/u, 'Invalid target project');
  assert.ok(host?.endsWith('.pooler.supabase.com'), 'Invalid target host');
  const webEnv = parseEnv(fs.readFileSync(path.join(root, 'apps/web/.env.local'), 'utf8'));
  assert.equal(new URL(webEnv.NEXT_PUBLIC_SUPABASE_URL).hostname, `${projectRef}.supabase.co`, 'Target must match the admin app');
  if (apply) assert.equal(confirmArg?.slice('--confirm-project='.length), projectRef, 'Explicit target confirmation required');

  const password = new Entry('kurdlove-supabase', projectRef).getPassword();
  assert.ok(password, 'Database credential unavailable');
  const client = new Client({
    host, port: 5432, user: `postgres.${projectRef}`, password, database: 'postgres',
    ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 20_000,
  });
  await client.connect();
  let inTransaction = false;
  try {
    await client.query(apply ? 'begin isolation level serializable' : 'begin transaction read only');
    inTransaction = true;
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local statement_timeout = '15s'");
    const accounts = await client.query(`
      select p.user_id, p.display_name, p.role, p.status, p.deleted_at,
             p.is_internal_test_account, p.is_synthetic_user,
             lower(u.email) as email, u.raw_user_meta_data ->> 'qa_tester_id' as tester_id
      from public.profiles p join auth.users u on u.id = p.user_id
      where lower(u.email) = any($1::text[])
      ${apply ? 'for update of p, u' : ''}
    `, [assignments.map(item => item.email)]);
    assert.equal(accounts.rowCount, assignments.length, 'Expected exactly eight matching test accounts');
    const byEmail = new Map(accounts.rows.map(row => [row.email, row]));
    assert.equal(byEmail.size, assignments.length, 'Test account identities must be unique');
    for (const assignment of assignments) verifyAccount(byEmail.get(assignment.email), assignment);

    const locations = await client.query(`
      select user_id, city, country, source,
             (latitude is not null or longitude is not null) as has_coordinates
      from public.user_locations where user_id = any($1::uuid[])
      ${apply ? 'for update' : ''}
    `, [accounts.rows.map(row => row.user_id)]);
    const byUser = new Map(locations.rows.map(row => [row.user_id, row]));
    for (const assignment of assignments) {
      verifyExistingLocation(byUser.get(byEmail.get(assignment.email).user_id), assignment);
    }

    let inserted = 0;
    for (const assignment of assignments) {
      const account = byEmail.get(assignment.email);
      if (byUser.has(account.user_id)) continue;
      if (apply) {
        // City/country only: no device position or invented GPS coordinates.
        const result = await client.query(`
          insert into public.user_locations (user_id, city, country, source)
          values ($1, $2, $3, $4)
          returning user_id
        `, [account.user_id, assignment.city, assignment.country, source]);
        assert.equal(result.rowCount, 1, 'Expected exactly one inserted location');
      }
      inserted++;
    }
    if (apply) {
      const saved = await client.query(`
        select user_id, city, country, source,
               (latitude is not null or longitude is not null) as has_coordinates
        from public.user_locations where user_id = any($1::uuid[])
      `, [accounts.rows.map(row => row.user_id)]);
      assert.equal(saved.rowCount, assignments.length, 'Not all test locations were saved');
      const savedByUser = new Map(saved.rows.map(row => [row.user_id, row]));
      for (const assignment of assignments) {
        const location = savedByUser.get(byEmail.get(assignment.email).user_id);
        assert.ok(location, 'Saved location is missing');
        verifyExistingLocation(location, assignment);
      }
      await client.query('commit');
    } else {
      await client.query('rollback');
    }
    inTransaction = false;
    console.log(JSON.stringify({
      mode: apply ? 'applied' : 'read-only preview',
      [apply ? 'inserted' : 'wouldInsert']: inserted,
      alreadyAssigned: assignments.length - inserted,
      source, adminAccountChanged: false, coordinatesSaved: false,
      assignments: assignments.map(({ testerId, name, city, country }) => ({ testerId, name, city, country })),
    }));
  } catch (error) {
    if (inTransaction) await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

module.exports = { assignments, verifyAccount, verifyExistingLocation };
if (require.main === module) main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
