const assert = require('node:assert/strict');
const { auditNewUserContent, contentIsAvailable } = require('./supabase-new-user-content-surface-check.cjs');
const { connectionOptions } = require('./profile-access-read-audit.cjs');

const complete = () => ({ activityCounts: { post: 25, story: 20, event: 8, service: 8 }, swipeProfiles: 50 });
function database(samples, fail = false) {
  const calls = [];
  let current = null;
  let role = 'postgres';
  return {
    calls,
    async query(input, values) {
      const text = typeof input === 'string' ? input : input.text;
      values ??= input.values;
      calls.push(text);
      if (text.includes('from auth.users')) return { rows: samples.map((_, index) => ({ user_id: `private-${index}` })) };
      if (text.includes("set_config('request.jwt.claim.sub'")) current = Number(values[0].split('-')[1]);
      if (text === 'set local role authenticated') role = 'authenticated';
      if (text.startsWith('select current_user')) return { rows: [{ role, user_id: `private-${current}`, read_only: 'on' }] };
      if (text.includes('beta_synthetic_public_activities')) {
        if (fail) throw new Error('Fixture query rejected');
        return { rows: Object.entries(samples[current].activityCounts).map(([activity_type, item_count]) => ({ activity_type, item_count })) };
      }
      if (text.includes('beta_synthetic_dating_profiles')) return { rows: [{ profile_count: samples[current].swipeProfiles }] };
      if (text === 'rollback to savepoint audit_identity') { current = null; role = 'postgres'; }
      return { rows: [] };
    },
  };
}

async function main() {
  const options = connectionOptions({ SUPABASE_TARGET_PROJECT_REF: 'abcdefghijklmnopqrst', SUPABASE_TARGET_DB_HOST: 'aws-0-eu-central-1.pooler.supabase.com' });
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.ok(options.options.includes('default_transaction_read_only=on'));
  assert.ok(options.statement_timeout > 0);
  assert.equal(contentIsAvailable(complete()), true);
  for (const type of ['post', 'story', 'event', 'service']) {
    const content = complete();
    delete content.activityCounts[type];
    assert.equal(contentIsAvailable(content), false, `Missing ${type} cannot pass`);
  }
  assert.equal(contentIsAvailable({ ...complete(), swipeProfiles: 0 }), false);
  assert.equal((await auditNewUserContent(database([]))).ok, false, 'No members cannot be counted as pass');
  const success = database([complete(), complete()]);
  const report = await auditNewUserContent(success);
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 2);
  assert.ok(!JSON.stringify(report).includes('private-'), 'Member IDs must not enter the report');
  assert.equal(success.calls[0], 'begin isolation level repeatable read read only');
  assert.equal(success.calls.at(-1), 'rollback');
  const partial = complete();
  partial.activityCounts.story = 0;
  assert.equal((await auditNewUserContent(database([complete(), partial]))).ok, false, 'Every sampled member must pass');
  const failure = database([complete()], true);
  await assert.rejects(auditNewUserContent(failure), /Fixture/);
  assert.equal(failure.calls.at(-1), 'rollback');
  assert.ok(failure.calls.includes('rollback to savepoint audit_identity'));
  console.log('New-user content audit: TLS, read-only guard, all-member coverage, empty results, redacted output and rollback pass.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
