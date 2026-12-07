#!/usr/bin/env node

const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');
const { loadLocalTargetContext } = require('./lib/load-local-target-context.cjs');

loadLocalTargetContext();

const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;

if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) throw new Error('Invalid target project ref');
if (confirmedProjectRef !== projectRef) throw new Error('Target project confirmation is required');
if (!host || !host.endsWith('.pooler.supabase.com')) throw new Error('Invalid Supabase target host');

const password = new Entry('kurdlove-supabase', projectRef).getPassword();
if (!password) throw new Error('Target database password was not found');

const client = new Client({
  host,
  port: 5432,
  user: `postgres.${projectRef}`,
  password,
  database: 'postgres',
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
});

async function expectFailure(label, callback) {
  await client.query(`savepoint ${label}`);
  try {
    await callback();
  } catch {
    await client.query(`rollback to savepoint ${label}`);
    return true;
  }
  await client.query(`rollback to savepoint ${label}`);
  throw new Error(`${label} unexpectedly succeeded`);
}

async function main() {
  await client.connect();
  try {
    await client.query('begin');
    const admin = await client.query(`
      select user_id
      from public.profiles
      where role in ('admin', 'super_admin')
        and status = 'active'
        and deleted_at is null
        and coalesce(is_synthetic_user, false) = false
      order by role = 'super_admin' desc, created_at
      limit 1
    `);
    if (!admin.rowCount) throw new Error('No active real admin is available');

    const qualified = await client.query(`
      select bi.id
      from public.beta_invites bi
      join public.profiles p on p.user_id = bi.accepted_by
      where bi.status = 'accepted'
        and p.role = 'member'
        and p.status = 'active'
        and p.deleted_at is null
        and coalesce(p.is_synthetic_user, false) = false
        and p.profile_completed_at is not null
        and coalesce(p.completion_score, 0) >= 70
        and public.has_current_legal_consents(p.user_id)
        and exists (
          select 1 from public.profile_photos pp
          where pp.user_id = p.user_id and pp.status = 'approved' and pp.deleted_at is null
        )
      order by bi.invited_at
      limit 1
    `);
    if (!qualified.rowCount) throw new Error('No qualified beta tester is available for the transaction-scoped positive test');

    const unqualified = await client.query(`
      select bi.id
      from public.beta_invites bi
      left join public.profiles p on p.user_id = bi.accepted_by
      where bi.status in ('pending', 'accepted')
        and not (
          bi.status = 'accepted'
          and p.role = 'member'
          and p.status = 'active'
          and p.deleted_at is null
          and coalesce(p.is_synthetic_user, false) = false
          and p.profile_completed_at is not null
          and coalesce(p.completion_score, 0) >= 70
          and public.has_current_legal_consents(p.user_id)
          and exists (
            select 1 from public.profile_photos pp
            where pp.user_id = p.user_id and pp.status = 'approved' and pp.deleted_at is null
          )
        )
      order by bi.invited_at
      limit 1
    `);
    if (!unqualified.rowCount) throw new Error('No unqualified beta tester is available for the negative test');

    await client.query("select set_config('request.jwt.claim.sub', $1, true)", [admin.rows[0].user_id]);
    await client.query("select set_config('request.jwt.claim.role', 'authenticated', true)");

    await client.query('set local role anon');
    await expectFailure('anon_denied', () => client.query(
      'select public.admin_record_beta_test_session($1, $2, $3, $4, $5)',
      [qualified.rows[0].id, 'not_started', '', '', ''],
    ));

    await client.query('set local role authenticated');
    await expectFailure('unqualified_denied', () => client.query(
      'select public.admin_record_beta_test_session($1, $2, $3, $4, $5)',
      [unqualified.rows[0].id, 'passed', 'Test device', '1.0.0 (test)', 'Transaction-scoped evidence that will be rolled back.'],
    ));

    const beforeAudit = await client.query("select count(*)::int as count from public.admin_actions where action = 'beta_test_session_recorded'");
    await client.query(
      'select public.admin_record_beta_test_session($1, $2, $3, $4, $5)',
      [qualified.rows[0].id, 'passed', 'Test device', '1.0.0 (test)', 'Transaction-scoped evidence that will be rolled back.'],
    );
    const verified = await client.query(
      `select
         metadata ->> 'human_session_status' as status,
         length(metadata ->> 'human_session_evidence') >= 20 as has_evidence
       from public.beta_invites where id = $1`,
      [qualified.rows[0].id],
    );
    const afterAudit = await client.query("select count(*)::int as count from public.admin_actions where action = 'beta_test_session_recorded'");
    if (verified.rows[0]?.status !== 'passed' || verified.rows[0]?.has_evidence !== true) {
      throw new Error('Qualified beta session was not recorded correctly');
    }
    if (afterAudit.rows[0].count !== beforeAudit.rows[0].count + 1) {
      throw new Error('Beta session audit action was not created');
    }

    await client.query('rollback');
    console.log(JSON.stringify({
      ok: true,
      projectRef,
      checks: {
        anonymousDenied: true,
        unqualifiedTesterDenied: true,
        qualifiedTesterAccepted: true,
        adminAuditRecorded: true,
        productionRowsChanged: false,
      },
    }));
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
