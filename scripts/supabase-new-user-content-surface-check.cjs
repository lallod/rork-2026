#!/usr/bin/env node

const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');
const { connectionOptions, readAs } = require('./profile-access-read-audit.cjs');

const activityTypes = ['post', 'story', 'event', 'service'];

async function readContentAsUser(client, userId) {
  return readAs(client, 'authenticated', userId, async () => {
    const context = await client.query("select current_user as role, auth.uid()::text as user_id, current_setting('transaction_read_only') as read_only");
    const identity = context.rows[0];
    if (identity?.role !== 'authenticated' || identity.user_id !== userId || identity.read_only !== 'on') {
      throw new Error('Content audit identity or read-only guard failed');
    }
    const result = await client.query({
      text: `select requested.activity_type, count(activity.activity)::integer as item_count
        from unnest($1::text[]) requested(activity_type)
        left join lateral public.beta_synthetic_public_activities(requested.activity_type, null, null, 100) activity on true
        group by requested.activity_type order by requested.activity_type`,
      values: [activityTypes], queryMode: 'extended',
    });
    const swipe = await client.query({
      text: 'select count(*)::integer as profile_count from public.beta_synthetic_dating_profiles(null, 200)',
      queryMode: 'extended',
    });
    return {
      activityCounts: Object.fromEntries(result.rows.map((row) => [row.activity_type, row.item_count])),
      swipeProfiles: swipe.rows[0]?.profile_count ?? 0,
    };
  });
}

function contentIsAvailable(content) {
  const positive = (value) => Number.isInteger(value) && value > 0;
  return positive(content.swipeProfiles) && activityTypes.every((type) => positive(content.activityCounts[type]));
}

async function auditNewUserContent(client) {
  await client.query('begin isolation level repeatable read read only');
  try {
    const users = await client.query({
      text: `select auth_user.id::text as user_id
        from auth.users auth_user
        left join public.profiles profile on profile.user_id = auth_user.id
        where coalesce(profile.is_synthetic_user, false) = false
          and coalesce(profile.is_internal_test_account, false) = false
          and profile.deleted_at is null
          and coalesce(profile.status::text, '') not in ('deleted', 'hidden', 'suspended')
          and coalesce(profile.role::text, 'member') = 'member'
          and auth_user.deleted_at is null
          and (auth_user.banned_until is null or auth_user.banned_until <= now())
        order by auth_user.created_at desc, auth_user.id limit 5`,
      queryMode: 'extended',
    });
    const checks = [];
    for (const user of users.rows) {
      const content = await readContentAsUser(client, user.user_id);
      checks.push({ sample: checks.length + 1, ...content, ok: contentIsAvailable(content) });
    }
    return {
      ok: checks.length > 0 && checks.every((check) => check.ok),
      scope: 'Read-only role/claim simulation for up to five newest eligible real members; disclosed AI content availability only.',
      notProven: ['Signed client sessions', 'Swipe cards after client filters', 'Rendered content and physical devices'],
      checks,
    };
  } finally {
    await client.query('rollback');
  }
}

async function main() {
  loadLocalTargetContext({ allowedKeys: ['SUPABASE_TARGET_PROJECT_REF', 'SUPABASE_TARGET_DB_HOST', 'SUPABASE_TARGET_DB_CA_FILE'] });
  const options = connectionOptions(process.env);
  const { Entry } = require('@napi-rs/keyring');
  const { Client } = require('pg');
  const password = new Entry('kurdlove-supabase', process.env.SUPABASE_TARGET_PROJECT_REF).getPassword();
  if (!password) throw new Error('Database credential unavailable');
  const client = new Client({ ...options, password });
  try {
    await client.connect();
    const result = await auditNewUserContent(client);
    console.log(JSON.stringify({ projectRef: process.env.SUPABASE_TARGET_PROJECT_REF, ...result }, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } finally {
    await client.end();
  }
}

module.exports = { auditNewUserContent, contentIsAvailable };
if (require.main === module) main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: 'New-user content audit did not complete', code: /^[A-Z0-9_]{5,50}$/u.test(error.code || '') ? error.code : 'AUDIT_ERROR' }));
  process.exitCode = 2;
});
