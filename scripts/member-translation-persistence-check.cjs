const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { loadSource } = require('./lib/isolated-source-test.cjs');

const root = path.resolve(__dirname, '..');
const file = 'supabase/candidates/b01-member-translation/persistence.sql';
const sql = fs.readFileSync(path.join(root, file), 'utf8');
const legalFile = 'supabase/migrations/202608020001_versioned_legal_consents.sql';
const legalSql = fs.readFileSync(path.join(root, legalFile), 'utf8');
const start = legalSql.indexOf('create or replace function public.has_current_legal_consents(');
assert.ok(start >= 0);
const legalDefinition = legalSql.slice(start, legalSql.indexOf('$$;', start) + 3);
const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [a, b, outsider, legalId] = [1, 2, 3, 10].map(uid);
const results = [];
const boundaryFiles = ['memberBoundary.ts', 'pilotTransport.ts', 'pilotContract.ts', 'contentFields.ts']
  .map((name) => `supabase/candidates/b01-member-translation/${name}`);
const contract = loadSource(boundaryFiles[2]);
const transport = loadSource(boundaryFiles[1], {
  imports: { './pilotContract.ts': contract },
  globals: { AbortController, TextDecoder, setTimeout, clearTimeout },
});
const boundary = loadSource(boundaryFiles[0], {
  imports: { './pilotContract.ts': contract, './pilotTransport.ts': transport,
    './contentFields.ts': loadSource('supabase/candidates/b01-member-translation/contentFields.ts') },
});

async function main() {
  const tempRoot = path.resolve(root, 'tmp');
  fs.mkdirSync(tempRoot, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(tempRoot, 'b01-translation-persistence-'));
  let db = new PGlite(dataDir);
  let closed = false;
  let removed = false;
  let reopened = false;
  try {
    await db.exec(`
      create role authenticated; create role anon; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      create table public.profiles(user_id uuid primary key, status text not null, birthday date,
        deleted_at timestamptz, suspended_at timestamptz, is_synthetic_user boolean not null default false);
      create table public.legal_policy_versions(id uuid primary key, status text, required boolean, locale text);
      create table public.user_legal_consents(user_id uuid, policy_id uuid, revoked_at timestamptz);
    `);
    await db.exec(legalDefinition);
    await db.exec(sql);

    const asRole = async (role, actor, run, claimRole = role) => {
      assert.ok(['authenticated', 'anon', 'service_role'].includes(role));
      await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
        [actor || '', JSON.stringify({ sub: actor || null, role: claimRole })]);
      await db.exec(`set role ${role}`);
      try { return await run(); } finally { await db.exec('reset role'); }
    };
    const status = (actor = a) => asRole('authenticated', actor,
      async () => (await db.query('select public.member_translation_status() value')).rows[0].value);
    const decide = (granted = true, actor = a, version = 'synthetic-v1') => asRole('authenticated', actor,
      async () => (await db.query('select public.set_member_translation_consent($1, $2) value', [version, granted])).rows[0].value);
    const debit = (actor = a, version = 'synthetic-v1') => asRole('service_role', null,
      async () => (await db.query('select public.debit_member_translation_budget($1, $2) value', [actor, version])).rows[0].value);
    const stats = async () => (await db.query(`select
      (select coalesce(sum(attempts),0)::int from translation_private.app_daily_usage) app,
      (select coalesce(sum(attempts),0)::int from translation_private.member_daily_usage where member_id=$1) a,
      (select coalesce(sum(attempts),0)::int from translation_private.member_daily_usage where member_id=$2) b,
      (select count(*)::int from translation_private.consent_events) events`, [a, b])).rows[0];
    const reset = async () => {
      await db.exec(`truncate translation_private.consents, translation_private.consent_events,
        translation_private.member_daily_usage, translation_private.app_daily_usage;
        delete from public.user_legal_consents; delete from public.legal_policy_versions;
        delete from public.profiles;
        insert into translation_private.policy(singleton) values(true) on conflict do nothing;
        update translation_private.policy set enabled=true, version='synthetic-v1',
          member_processing_approved=true, language_quality_approved=true, member_daily_limit=2, app_daily_limit=3;`);
      await db.query(`insert into public.profiles(user_id,status,birthday) values($1,'active','1995-01-01'),($2,'active','1995-01-01')`, [a, b]);
      await db.query("insert into public.legal_policy_versions values($1,'current',true,'en')", [legalId]);
      await db.query('insert into public.user_legal_consents(user_id,policy_id) values($1,$3),($2,$3)', [a, b, legalId]);
      await db.exec("set timezone='UTC'");
    };
    const test = async (name, run, resetFirst = true) => {
      try { if (resetFirst) await reset(); await run(); results.push({ name, status: 'PASS' }); }
      catch (error) { results.push({ name, status: 'FAIL', detail: String(error.stack || error) }); }
    };

    await test('Fresh SQL installs disabled processing, unapproved gates and zero budgets; no consent or quota history exists', async () => {
      const p = (await db.query('select * from translation_private.policy')).rows[0];
      assert.equal(p.enabled, false); assert.equal(p.member_processing_approved, false);
      assert.equal(p.language_quality_approved, false); assert.equal(p.member_daily_limit, 0); assert.equal(p.app_daily_limit, 0);
      assert.deepEqual(await stats(), { app: 0, a: 0, b: 0, events: 0 });
      assert.equal(await debit(), false);
    }, false);
    await test('All five private tables have RLS; public, anonymous, member and service roles have no direct table grants', async () => {
      const tables = (await db.query(`select c.relname,c.relrowsecurity from pg_class c
        join pg_namespace n on n.oid=c.relnamespace where n.nspname='translation_private' and c.relkind='r'`)).rows;
      assert.equal(tables.length, 5);
      for (const table of tables) {
        assert.equal(table.relrowsecurity, true);
        for (const role of ['anon', 'authenticated', 'service_role']) {
          const r = (await db.query("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') allowed",
            [role, `translation_private.${table.relname}`])).rows[0];
          assert.equal(r.allowed, false);
        }
      }
      for (const role of ['anon', 'authenticated', 'service_role']) {
        await asRole(role, a, async () => assert.rejects(db.query('select * from translation_private.consents'), /permission denied/i));
      }
    });
    await test('Only authenticated users can read own status/change own consent; only service role can debit budgets', async () => {
      const checks = [
        ['public.member_translation_status()', 'authenticated', true],
        ['public.member_translation_status()', 'anon', false],
        ['public.member_translation_status()', 'service_role', false],
        ['public.set_member_translation_consent(text,boolean)', 'authenticated', true],
        ['public.set_member_translation_consent(text,boolean)', 'service_role', false],
        ['public.debit_member_translation_budget(uuid,text)', 'authenticated', false],
        ['public.debit_member_translation_budget(uuid,text)', 'anon', false],
        ['public.debit_member_translation_budget(uuid,text)', 'service_role', true],
      ];
      for (const [name, role, expected] of checks) {
        assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') allowed", [role, name])).rows[0].allowed, expected);
      }
      await asRole('authenticated', a, async () => assert.rejects(
        db.query('select public.debit_member_translation_budget($1,$2)', [a, 'synthetic-v1']), /permission denied/i), 'service_role');
      await asRole('service_role', null, async () => assert.rejects(
        db.query('select public.debit_member_translation_budget($1,$2)', [a, 'synthetic-v1']), /FORBIDDEN/), 'authenticated');
    });
    await test('Missing identity and wrong JWT role are rejected; an unknown member gets no eligibility or consent', async () => {
      await assert.rejects(status(null), /UNAUTHORIZED/);
      await asRole('authenticated', a, async () => assert.rejects(db.query('select public.member_translation_status()'), /UNAUTHORIZED/), 'anon');
      const value = await status(outsider); assert.equal(value.member, null); assert.equal(value.consent, null);
      await assert.rejects(decide(true, outsider), /FORBIDDEN/);
      assert.equal(await debit(outsider), false);
    });
    await test('Authenticated status is bound to its own account and exposes no other member receipt or budget', async () => {
      const receipt = await decide();
      const own = await status(); const other = await status(b);
      assert.equal(own.member.id, a); assert.equal(own.consent.id, receipt.id);
      assert.equal(other.member.id, b); assert.equal(other.consent, null);
      assert.ok(!JSON.stringify(other).includes(a)); assert.ok(!JSON.stringify(other).includes(receipt.id));
      assert.deepEqual(Object.keys(own).sort(), ['consent', 'member', 'policy']);
      assert.ok(!JSON.stringify(own).includes('daily_limit'));
    });
    await test('Consent is explicit and versioned; a repeated decision retains one server-stamped receipt', async () => {
      assert.equal((await status()).consent, null); assert.equal(await debit(), false);
      const first = await decide(); const again = await decide();
      assert.deepEqual(again, first); assert.equal(first.memberId, a); assert.equal(first.policyVersion, 'synthetic-v1');
      assert.equal(first.provider, 'cloudflare-workers-ai'); assert.equal(first.granted, true); assert.equal(first.revokedAt, null);
      assert.ok(Number.isFinite(Date.parse(first.decidedAt)));
      assert.equal((await stats()).events, 1);
      await assert.rejects(decide(true, a, 'old-policy'), /CONSENT_UNAVAILABLE/);
      for (const version of ['', 'x'.repeat(129), 'synthetic v1']) await assert.rejects(decide(true, a, version), /INVALID_REQUEST/);
      await assert.rejects(decide(null), /INVALID_REQUEST/);
    });
    await test('Revocation stops debits, is idempotent and re-consent creates a different receipt with preserved decision history', async () => {
      const accepted = await decide(); const revoked = await decide(false); const repeated = await decide(false);
      assert.equal(revoked.granted, false); assert.ok(revoked.revokedAt); assert.notEqual(revoked.id, accepted.id);
      assert.deepEqual(repeated, revoked); assert.equal(await debit(), false);
      const acceptedAgain = await decide(); assert.notEqual(acceptedAgain.id, accepted.id); assert.notEqual(acceptedAgain.id, revoked.id);
      assert.equal((await stats()).events, 3); assert.equal(await debit(), true);
    });
    await test('Revocation works while processing is disabled and the member is suspended or legal consent is missing', async () => {
      await decide();
      await db.exec('update translation_private.policy set enabled=false');
      await db.query("update public.profiles set status='suspended',suspended_at=now() where user_id=$1", [a]);
      await db.query('delete from public.user_legal_consents where user_id=$1', [a]);
      assert.equal((await decide(false)).granted, false); assert.equal(await debit(), false);
      await assert.rejects(decide(), /CONSENT_UNAVAILABLE/);
    });
    await test('An old consent can be withdrawn after a policy change; new policy never inherits the old grant', async () => {
      await decide(); await db.exec("update translation_private.policy set version='synthetic-v2'");
      assert.equal((await status()).consent, null); assert.equal(await debit(a, 'synthetic-v2'), false);
      assert.equal((await decide(false)).granted, false);
      await assert.rejects(decide(), /CONSENT_UNAVAILABLE/);
      assert.equal((await decide(true, a, 'synthetic-v2')).policyVersion, 'synthetic-v2');
      assert.equal(await debit(a, 'synthetic-v2'), true);
    });
    await test('Withdrawing an absent receipt is a no-op, including a removed profile or missing policy row', async () => {
      assert.equal(await decide(false), null); assert.equal((await stats()).events, 0);
      await decide(); await db.exec('delete from translation_private.policy');
      assert.equal((await decide(false)).granted, false);
      await db.query('delete from public.profiles where user_id=$1', [a]);
      assert.equal(await decide(false), null);
    });
    await test('Grant toggling is bounded per member/hour; the limit never prevents revocation or a repeated same decision', async () => {
      let receipt;
      for (let i = 0; i < 10; i++) {
        receipt = await decide();
        if (i < 9) await decide(false);
      }
      assert.deepEqual(await decide(), receipt);
      assert.equal((await decide(false)).granted, false);
      await assert.rejects(decide(), /CONSENT_RATE_LIMITED/);
      assert.equal((await stats()).events, 20);
      assert.equal((await decide(true, b)).granted, true);
    });
    await test('Inactive, hidden, deleted, suspended, synthetic and underage profiles cannot grant or spend', async () => {
      const updates = ["status='incomplete'", "status='hidden'", "status='deleted'", "status='suspended'",
        'deleted_at=now()', 'suspended_at=now()', 'is_synthetic_user=true', "birthday='2015-01-01'", 'birthday=null'];
      for (const update of updates) {
        await reset(); await decide(); await db.query(`update public.profiles set ${update} where user_id=$1`, [a]);
        assert.equal((await status()).member, null); assert.equal(await debit(), false);
        await decide(false); await assert.rejects(decide(), /FORBIDDEN/);
      }
    });
    await test('The existing legal-consent function is actually used for missing, revoked and newly required policies', async () => {
      await decide(); await db.query('update public.user_legal_consents set revoked_at=now() where user_id=$1', [a]);
      assert.equal(await debit(), false); assert.equal((await status()).member, null);
      await db.query('update public.user_legal_consents set revoked_at=null where user_id=$1', [a]);
      assert.equal(await debit(), true);
      await db.query("insert into public.legal_policy_versions values($1,'current',true,'en')", [uid(11)]);
      assert.equal(await debit(), false);
    });
    await test('Age gating includes the UTC eighteenth birthday but excludes the following birthday date', async () => {
      await db.query("update public.profiles set birthday=((clock_timestamp() at time zone 'UTC')::date-interval '18 years')::date where user_id=$1", [a]);
      assert.equal((await status()).member.adultVerified, true);
      await db.query('update public.profiles set birthday=birthday+1 where user_id=$1', [a]);
      assert.equal((await status()).member, null);
    });
    await test('Database constraints prevent activation with missing approval or zero budgets and prevent model/provider substitution', async () => {
      for (const update of ['member_processing_approved=false', 'language_quality_approved=false',
        'member_daily_limit=0', 'app_daily_limit=0', "version='unconfigured'", "provider='other'", "model='other'",
        'member_daily_limit=-1', 'app_daily_limit=1000001']) {
        await assert.rejects(db.exec(`update translation_private.policy set ${update}`), /check constraint/i);
      }
      assert.equal((await status()).policy.enabled, true);
    });
    await test('Missing policy, disabled processing, stale version and absent/revoked consent cause no debit', async () => {
      assert.equal(await debit(), false); await decide();
      assert.equal(await debit(a, 'old-policy'), false); assert.equal(await debit(null), false);
      assert.equal(await debit(a, null), false);
      await db.exec('update translation_private.policy set enabled=false'); assert.equal(await debit(), false);
      await db.exec('delete from translation_private.policy'); assert.equal(await debit(), false);
      assert.deepEqual(await stats(), { app: 0, a: 0, b: 0, events: 1 });
    });
    await test('Each accepted attempt debits member and app together; a member limit does not consume the app budget', async () => {
      await decide(); assert.equal(await debit(), true); assert.equal(await debit(), true);
      const before = await stats(); assert.equal(await debit(), false);
      assert.deepEqual(await stats(), before); assert.deepEqual(before, { app: 2, a: 2, b: 0, events: 1 });
      await decide(true, b); assert.equal(await debit(b), true); assert.equal((await stats()).app, 3);
    });
    await test('One application budget is shared by different members and a global denial cannot partially debit a member', async () => {
      await decide(); await decide(true, b);
      assert.equal(await debit(a), true); assert.equal(await debit(b), true); assert.equal(await debit(a), true);
      const before = await stats(); assert.equal(await debit(b), false);
      assert.deepEqual(await stats(), before); assert.deepEqual(before, { app: 3, a: 2, b: 1, events: 2 });
    });
    await test('Changing policy, lowering limits and disabling/re-enabling processing do not reset daily spending', async () => {
      await decide(); assert.equal(await debit(), true);
      await db.exec("update translation_private.policy set version='synthetic-v2'");
      await decide(true, a, 'synthetic-v2'); assert.equal(await debit(a, 'synthetic-v2'), true);
      await db.exec('update translation_private.policy set enabled=false');
      await db.exec('update translation_private.policy set enabled=true,member_daily_limit=1');
      assert.equal(await debit(a, 'synthetic-v2'), false); assert.equal((await stats()).app, 2);
    });
    await test('A failed second counter update rolls back the first update and both row creations in the same SQL statement', async () => {
      await decide(); const before = await stats();
      await db.exec(`create function public.test_fail_translation_counter() returns trigger language plpgsql as $$
        begin raise exception 'SYNTHETIC_COUNTER_FAILURE'; end $$;
        create trigger test_fail_translation_counter before update on translation_private.member_daily_usage
          for each row execute function public.test_fail_translation_counter();`);
      try {
        await assert.rejects(debit(), /SYNTHETIC_COUNTER_FAILURE/);
        assert.deepEqual(await stats(), before);
        assert.equal((await db.query('select count(*)::int n from translation_private.app_daily_usage')).rows[0].n, 0);
      } finally {
        await db.exec('drop trigger test_fail_translation_counter on translation_private.member_daily_usage; drop function public.test_fail_translation_counter()');
      }
      assert.equal(await debit(), true);
    });
    await test('Confirmed debit remains consumed when no provider reply exists; repeating it is another bounded attempt, not a free replay', async () => {
      await decide(); assert.equal(await debit(), true); assert.equal(await debit(), true);
      assert.equal(await debit(), false); assert.equal((await stats()).a, 2);
      const functions = (await db.query("select proname from pg_proc where pronamespace='translation_private'::regnamespace")).rows;
      assert.ok(!functions.some((row) => /refund|reset|retry/i.test(row.proname)));
    });
    await test('Daily windows are UTC-based, and previous-day spending is preserved but cannot consume today\'s limit', async () => {
      await decide(); assert.equal(await debit(), true);
      await db.exec("update translation_private.app_daily_usage set usage_day=usage_day-1; update translation_private.member_daily_usage set usage_day=usage_day-1");
      for (const zone of ['Pacific/Kiritimati', 'America/Los_Angeles']) {
        await db.query("select set_config('TimeZone',$1,false)", [zone]);
        assert.equal(await debit(), true);
      }
      const rows = (await db.query(`select attempts from translation_private.app_daily_usage
        where usage_day=(clock_timestamp() at time zone 'UTC')::date`)).rows;
      assert.deepEqual(rows, [{ attempts: 2 }]); assert.equal(await debit(), false);
      assert.equal((await stats()).app, 3);
    });
    await test('Profile deletion cascades identity-linked consent/history/member counts but does not refund the app-wide budget', async () => {
      await decide(); await debit(); await db.query('delete from public.profiles where user_id=$1', [a]);
      assert.deepEqual(await stats(), { app: 1, a: 0, b: 0, events: 0 });
      assert.equal((await db.query('select count(*)::int n from translation_private.consents')).rows[0].n, 0);
      assert.equal(await debit(), false);
    });
    await test('Granted and revoked receipt timestamps remain canonical UTC under different connection time zones', async () => {
      for (const granted of [true, false]) {
        const receipt = await decide(granted);
        assert.match(receipt.decidedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
        if (!granted) assert.equal(receipt.revokedAt, receipt.decidedAt);
        for (const zone of ['Pacific/Kiritimati', 'Asia/Kathmandu', 'America/Los_Angeles']) {
          await db.query("select set_config('TimeZone',$1,false)", [zone]);
          assert.deepEqual((await status()).consent, receipt);
          assert.deepEqual(await decide(granted), receipt);
        }
      }
    });
    await test('Authenticated users cannot alter limits, counters or other members\' consent through direct SQL', async () => {
      await decide();
      for (const query of [
        "update translation_private.policy set app_daily_limit=1000000",
        'delete from translation_private.member_daily_usage',
        'update translation_private.consents set granted=true,revoked_at=null',
        'delete from translation_private.consent_events',
      ]) await asRole('authenticated', a, async () => assert.rejects(db.exec(query), /permission denied/i));
      assert.equal((await status()).consent.granted, true);
    });
    await test('Fixed search_path and fully qualified tables resist caller temp-table shadowing', async () => {
      await db.exec('create temp table profiles(user_id uuid, status text); create temp table policy(enabled boolean);');
      try {
        await db.query("insert into pg_temp.profiles values($1,'active')", [outsider]);
        await db.exec('insert into pg_temp.policy values(true); set search_path=pg_temp,public');
        assert.equal((await status(outsider)).member, null); assert.equal(await debit(outsider), false);
        const values = (await db.query(`select proconfig from pg_proc where proname in
          ('member_translation_status','set_member_translation_consent','debit_member_translation_budget')`)).rows;
        assert.equal(values.length, 3);
        for (const value of values) assert.ok(value.proconfig.includes('search_path=pg_catalog'));
      } finally { await db.exec('reset search_path; drop table pg_temp.profiles; drop table pg_temp.policy'); }
    });
    await test('Persistence stores no source text, translated text, message reference, email or provider credential', async () => {
      const columns = (await db.query("select column_name from information_schema.columns where table_schema='translation_private'")).rows;
      assert.ok(!columns.some((row) => /text|body|translation|message|content|email|token|secret|key/.test(row.column_name)));
      assert.doesNotMatch(sql, /\b(?:http_post|net\.http|cron\.schedule|dblink)\b/i);
      assert.ok(!fs.existsSync(path.join(root, 'supabase/migrations/202610170001_member_translation.sql')));
    });
    const exerciseBoundary = async ({ afterDebit, afterSend } = {}) => {
      let simulatedSends = 0;
      const reference = { kind: 'post', id: uid(40), field: 'body', target: 'nb' };
      // Auth and content remain synthetic fixtures; policy, consent and budget use the actual candidate SQL.
      const ports = {
        async readPolicy() { return (await status()).policy; },
        async authenticate() { return (await status()).member; },
        async readConsent(memberId, version) {
          assert.equal(memberId, a); assert.equal(version, 'synthetic-v1');
          return (await status()).consent;
        },
        async readAuthorizedContent(memberId, ref) {
          assert.equal(memberId, a); assert.deepEqual(JSON.parse(JSON.stringify(ref)), reference);
          return { forMemberId: a, ...reference, revision: 'r1', source: 'en', text: 'Hello', preserve: [] };
        },
        async debitQuota(memberId, ref, version) {
          const accepted = await debit(memberId, version);
          if (afterDebit) await afterDebit();
          return accepted;
        },
      };
      const result = await boundary.runMemberTranslationBoundary(reference, ports, {
        accountId: 'a'.repeat(32), apiToken: 'synthetic-only-not-a-key',
        async fetch() {
          simulatedSends++;
          assert.ok((await stats()).a > 0, 'A durable debit must exist before any simulated sending');
          if (afterSend) await afterSend();
          return new Response(JSON.stringify({ success: true, result: { choices: [{ finish_reason: 'stop',
            message: { role: 'assistant', content: JSON.stringify({ translation: 'Hei' }) },
          }] } }), { headers: { 'content-type': 'application/json' } });
        },
      });
      return { result: JSON.parse(JSON.stringify(result)), simulatedSends };
    };
    await test('Actual SQL policy/receipt shapes integrate with the existing boundary and stop a third attempt before simulated sending', async () => {
      assert.equal((await exerciseBoundary()).result.reason, 'consent-required');
      await decide();
      for (let i = 0; i < 2; i++) {
        const { result, simulatedSends } = await exerciseBoundary();
        assert.equal(result.status, 'review-required'); assert.equal(result.semanticAcceptance, false);
        assert.equal(result.translation, 'Hei'); assert.equal(simulatedSends, 1);
      }
      const exhausted = await exerciseBoundary();
      assert.equal(exhausted.result.reason, 'quota-unavailable'); assert.equal(exhausted.simulatedSends, 0);
      assert.equal((await stats()).a, 2);
    });
    await test('SQL revocation after debit prevents simulated dispatch without refunding the reserved attempt', async () => {
      await decide();
      const { result, simulatedSends } = await exerciseBoundary({ afterDebit: () => decide(false) });
      assert.equal(result.reason, 'access-changed'); assert.equal(simulatedSends, 0);
      assert.equal((await stats()).a, 1); assert.equal((await status()).consent.granted, false);
    });
    await test('SQL revocation after simulated dispatch withholds translated output and keeps the spent attempt', async () => {
      await decide();
      const { result, simulatedSends } = await exerciseBoundary({ afterSend: () => decide(false) });
      assert.equal(result.reason, 'access-changed'); assert.equal(simulatedSends, 1);
      assert.ok(!Object.hasOwn(result, 'translation')); assert.equal((await stats()).a, 1);
    });
    await test('Consent and spending survive a real disk-backed database close/reopen; this is not independent-session concurrency proof', async () => {
      const saved = await decide(); await debit(); await debit();
      const before = await stats();
      await db.close(); closed = true;
      db = new PGlite(dataDir); closed = false; await db.waitReady; reopened = true;
      assert.deepEqual((await status()).consent, saved); assert.deepEqual(await stats(), before);
      assert.equal(await debit(), false);
    });
  } finally {
    if (!closed) { await db.close(); closed = true; }
    const realRoot = fs.realpathSync(tempRoot);
    const realDir = fs.realpathSync(dataDir);
    if (path.dirname(realDir) !== realRoot || !path.basename(realDir).startsWith('b01-translation-persistence-')) {
      throw new Error('Refusing cleanup outside the exact generated test directory');
    }
    fs.rmSync(realDir, { recursive: true, force: true });
    removed = !fs.existsSync(realDir);
  }
  const receipt = {
    recordedAt: new Date().toISOString(), taskId: 'B01', status: results.every((r) => r.status === 'PASS') ? 'LOCAL_SQL_PASS' : 'LOCAL_SQL_FAIL',
    sourcePath: file, sourceSha256: hash(sql), testSha256: hash(fs.readFileSync(__filename)),
    boundarySources: boundaryFiles.map((sourcePath) => ({ sourcePath, sha256: hash(fs.readFileSync(path.join(root, sourcePath))) })),
    existingLegalFunctionSource: legalFile, existingLegalFunctionSha256: hash(legalDefinition),
    engine: 'Disk-backed PGlite PostgreSQL, single serialized connection', results,
    passedGroups: results.filter((r) => r.status === 'PASS').length, totalGroups: results.length,
    reopened, closed, generatedDatabaseRemoved: removed,
    realMemberData: false, providerCalls: 0, liveDatabaseConnection: false, deployment: false, activation: false,
    limits: [
      'Fixture auth claims and a minimal profile/legal schema are used; this is not a real Supabase Auth or full-schema deployment test.',
      'Boundary integration uses actual SQL policy/consent/debit functions, but fixture identity/content adapters and a simulated provider response; no hosted route or provider was called.',
      'Locks and transactions execute in PostgreSQL, but independent simultaneous sessions and hosted lock/request timeouts are not proven.',
      'The service-only debit primitive does not authorize content or validate a JWT itself; the future server adapter must supply verified identity and RLS-checked content.',
      'The counters limit application attempts, not Cloudflare neuron usage or monetary charges; provider quota behavior remains a separate live test.',
      'No translation source/output is stored. Retention/operational acceptance, actual adapters, content checks, live revised-contract tests and Sorani review remain open.',
    ],
    sources: ['https://www.postgresql.org/docs/current/explicit-locking.html', 'https://supabase.com/docs/guides/database/functions'],
  };
  if (process.argv.includes('--write-receipt')) {
    fs.writeFileSync(path.join(root, 'docs/verification/b01-cloudflare-pilot-2026-10-16/local-field-persistence-2026-10-17.json'), `${JSON.stringify(receipt, null, 2)}\n`);
  }
  console.log(JSON.stringify({ passedGroups: receipt.passedGroups, totalGroups: receipt.totalGroups,
    reopened, closed, generatedDatabaseRemoved: removed, failures: results.filter((r) => r.status === 'FAIL') }));
  if (receipt.passedGroups !== receipt.totalGroups) process.exitCode = 1;
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
