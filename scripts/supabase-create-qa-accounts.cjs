const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Entry } = require('@napi-rs/keyring');
const { Client } = require('pg');

const rootDir = path.resolve(__dirname, '..');
const projectRef = process.env.SUPABASE_TARGET_PROJECT_REF;
const confirmedProjectRef = process.env.SUPABASE_TARGET_CONFIRM;
const host = process.env.SUPABASE_TARGET_DB_HOST;
const reportPath = path.join(rootDir, 'tmp', 'supabase-migration', 'qa-accounts.json');

const testers = [
  ['QA-01', 'Sara', 'iPhone 14', 'Dating flow A', 'QA-02'],
  ['QA-02', 'Baran', 'Samsung S23', 'Dating flow B', 'QA-01'],
  ['QA-03', 'Dilan', 'iPhone 13', 'Community author', 'QA-04'],
  ['QA-04', 'Rojda', 'Samsung S22', 'Community responder', 'QA-03'],
  ['QA-05', 'Azad', 'iPhone 15', 'Q&A author', 'QA-04'],
  ['QA-06', 'Berfin', 'Samsung A54', 'Event organizer', 'QA-07'],
  ['QA-07', 'Shivan', 'iPhone 12', 'Event attendee', 'QA-06'],
  ['QA-08', 'Narin', 'Samsung S24', 'Service provider', 'QA-09'],
  ['QA-09', 'Aram', 'iPhone 14', 'Service customer', 'QA-08'],
  ['QA-10', 'Helin', 'Samsung S23', 'Native push and safety QA', ''],
].map(([testerId, name, device, assignment, pairedWith]) => ({
  testerId,
  name,
  device,
  assignment,
  pairedWith,
  email: `kurdish.designer+${testerId.toLowerCase().replace('-', '')}@gmail.com`,
}));

function requireTarget() {
  if (!projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
    throw new Error('SUPABASE_TARGET_PROJECT_REF must be a 20-character project ref');
  }
  if (confirmedProjectRef !== projectRef) {
    throw new Error('SUPABASE_TARGET_CONFIRM must exactly match the target project ref');
  }
  if (!host || !host.endsWith('.pooler.supabase.com')) {
    throw new Error('SUPABASE_TARGET_DB_HOST must be a Supabase pooler host');
  }
}

function getOrCreateCredential(service, username, bytes = 24) {
  const entry = new Entry(service, username);
  let value = entry.getPassword();
  if (!value) {
    value = `${crypto.randomBytes(bytes).toString('base64url')}Aa!9`;
    entry.setPassword(value);
  }
  return value;
}

async function authRequest(supabaseUrl, serviceRoleKey, endpoint, init = {}) {
  const response = await fetch(`${supabaseUrl}/auth/v1${endpoint}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Supabase Auth ${endpoint} failed (${response.status}): ${body.message || body.msg || 'unknown error'}`);
  }
  return body;
}

async function main() {
  requireTarget();
  const supabaseUrl = `https://${projectRef}.supabase.co`;
  const serviceRoleKey = new Entry('kurdlove-supabase-service-role', projectRef).getPassword();
  const databasePassword = new Entry('kurdlove-supabase', projectRef).getPassword();
  if (!serviceRoleKey || !databasePassword) throw new Error('Required Supabase credentials are missing');

  const existingResponse = await authRequest(supabaseUrl, serviceRoleKey, '/admin/users?page=1&per_page=1000');
  const existingUsers = new Map(
    (existingResponse.users || []).map((user) => [String(user.email || '').toLowerCase(), user]),
  );

  const client = new Client({
    host,
    port: 5432,
    user: `postgres.${projectRef}`,
    password: databasePassword,
    database: 'postgres',
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 20_000,
  });
  await client.connect();

  const report = [];
  try {
    for (const tester of testers) {
      const password = getOrCreateCredential(`kurdlove-qa-password-${projectRef}`, tester.email);
      const inviteCode = getOrCreateCredential(`kurdlove-qa-invite-${projectRef}`, tester.email, 12)
        .replace(/[^A-Za-z0-9]/gu, '')
        .slice(0, 12)
        .toUpperCase();
      let user = existingUsers.get(tester.email);
      let created = false;

      if (!user) {
        const createdUser = await authRequest(supabaseUrl, serviceRoleKey, '/admin/users', {
          method: 'POST',
          body: JSON.stringify({
            email: tester.email,
            password,
            email_confirm: true,
            user_metadata: {
              display_name: tester.name,
              qa_tester_id: tester.testerId,
              qa_device: tester.device,
              consent_confirmed: true,
            },
          }),
        });
        user = createdUser.user || createdUser;
        created = true;
      }

      if (!user?.id) throw new Error(`Auth user id missing for ${tester.testerId}`);

      await client.query('begin');
      try {
        await client.query(
          `update public.profiles
           set email = $2, display_name = $3, role = 'member', status = 'incomplete',
               is_synthetic_user = false, is_internal_test_account = true,
               synthetic_source = null, updated_at = now()
           where user_id = $1`,
          [user.id, tester.email, tester.name],
        );
        await client.query(
          `insert into public.user_settings (user_id, app_language, profile_visibility)
           values ($1, 'en', 'none')
           on conflict (user_id) do update set profile_visibility = 'none', updated_at = now()`,
          [user.id],
        );
        const inviteValues = [
          tester.email,
          `KL-${inviteCode.slice(0, 4)}-${inviteCode.slice(4, 8)}`,
          user.id,
          `${tester.testerId}: ${tester.assignment}`,
          JSON.stringify({
            tester_id: tester.testerId,
            required_actions: tester.assignment,
            paired_with: tester.pairedWith,
            device: tester.device,
            consent_confirmed: true,
            mailbox: 'kurdish.designer@gmail.com',
          }),
        ];
        const existingInvite = await client.query(
          'select id from public.beta_invites where lower(email) = lower($1) limit 1',
          [tester.email],
        );
        if (existingInvite.rowCount) {
          await client.query(
            `update public.beta_invites set
               invite_code = $2, status = 'accepted', accepted_by = $3,
               accepted_at = coalesce(accepted_at, now()), note = $4,
               metadata = $5::jsonb, updated_at = now()
             where id = $6`,
            [...inviteValues, existingInvite.rows[0].id],
          );
        } else {
          await client.query(
            `insert into public.beta_invites (
               email, invite_code, status, accepted_by, accepted_at, note, metadata
             ) values ($1, $2, 'accepted', $3, now(), $4, $5::jsonb)`,
            inviteValues,
          );
        }
        await client.query('commit');
      } catch (error) {
        await client.query('rollback');
        if (created) {
          await authRequest(supabaseUrl, serviceRoleKey, `/admin/users/${user.id}`, { method: 'DELETE' })
            .catch(() => undefined);
        }
        throw error;
      }

      report.push({
        testerId: tester.testerId,
        name: tester.name,
        email: tester.email,
        device: tester.device,
        assignment: tester.assignment,
        pairedWith: tester.pairedWith,
        userId: user.id,
        created,
        emailConfirmed: true,
        inviteAccepted: true,
        publicProfile: false,
      });
      console.log(`ready ${tester.testerId}`);
    }
  } finally {
    await client.end();
  }

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), projectRef, accounts: report }, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  console.log(JSON.stringify({ ok: true, projectRef, accounts: report.length, report: path.relative(rootDir, reportPath) }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
