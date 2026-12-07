const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { candidateEnvironment, assertNoDotEnvFiles, candidateBranch } = require('./staging-candidate-env.cjs');
const root = path.resolve(__dirname, '..');
const yaml = require(require.resolve('yaml', { paths: [path.join(root, 'rork-2026-main/expo')] }));
const config = JSON.parse(fs.readFileSync(path.join(root, 'rork-2026-main/expo/eas.json'), 'utf8'));
const workflow = yaml.parse(fs.readFileSync(path.join(root, '.github/workflows/ci-staging-candidate.yml'), 'utf8'));
const now = Date.UTC(2026, 10, 17);
const sha = 'a'.repeat(40);
const token = (overrides = {}) => ['test-header', Buffer.from(JSON.stringify({
  role: 'anon', ref: 'jajzwkfwuoxkvisvznet', exp: Math.floor(now / 1000) + 600, ...overrides,
})).toString('base64url'), 'test-signature'].join('.');
const env = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REPOSITORY: 'lallod/rork-2026', GITHUB_SHA: sha, C04_EXPECTED_SHA: sha,
  GITHUB_REF: `refs/heads/${candidateBranch}`, C04_DISPATCH_SHA: sha,
  EXPO_PUBLIC_SUPABASE_ANON_KEY: token() };
let checks = 0;
function check(name, run) { run(); checks++; console.log(`PASS ${name}`); }
const prepare = (c = config, e = env, s = sha) => candidateEnvironment(c, e, s, now);
function altered(key, value) { const copy = structuredClone(config); copy.build.preview.env[key] = value; return copy; }
function rejects(run, code) { assert.throws(run, error => error.message === code); }

check('Current preview inputs bind both app and admin to staging', () => {
  const result = prepare();
  for (const [key, value] of Object.entries(config.build.preview.env)) assert.equal(result[key], value);
  assert.equal(result.NEXT_PUBLIC_SUPABASE_URL, config.build.preview.env.EXPO_PUBLIC_SUPABASE_URL);
  assert.equal(result.NEXT_PUBLIC_SUPABASE_ANON_KEY, env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
  assert.equal(result.EXPO_PUBLIC_ALLOW_DEMO_ACCESS, 'false');
  assert.equal(result.EXPO_PUBLIC_ENABLE_DEMO_TOOLS, 'false');
  assert.equal(result.EXPO_NO_DOTENV, '1');
});
check('Only reviewed push or manual runs in the exact repository', () => {
  for (const GITHUB_EVENT_NAME of ['', 'pull_request', 'pull_request_target', 'workflow_run', 'schedule']) {
    rejects(() => prepare(config, { ...env, GITHUB_EVENT_NAME }), 'C04_REVIEWED_CI_ONLY');
  }
  rejects(() => prepare(config, { ...env, GITHUB_ACTIONS: 'false' }), 'C04_REVIEWED_CI_ONLY');
  rejects(() => prepare(config, { ...env, GITHUB_REPOSITORY: 'fork/other' }), 'C04_WRONG_REPOSITORY');
});
check('Bootstrap push binds the same environment without a manual input', () => {
  assert.deepEqual(prepare(config, { ...env, GITHUB_EVENT_NAME: 'push', C04_DISPATCH_SHA: '' }), prepare());
});
check('Both triggers reject main, tags, production CI branches and lookalikes', () => {
  for (const GITHUB_EVENT_NAME of ['push', 'workflow_dispatch']) {
    for (const GITHUB_REF of ['', 'refs/heads/main', 'refs/heads/codex/c04',
      `refs/tags/${candidateBranch}`, `refs/heads/${candidateBranch}-other`]) {
      rejects(() => prepare(config, { ...env, GITHUB_EVENT_NAME, GITHUB_REF }), 'C04_WRONG_BRANCH');
    }
  }
});
check('Reviewed repository variable, runner and checkout must agree for either trigger', () => {
  for (const GITHUB_EVENT_NAME of ['push', 'workflow_dispatch']) {
    for (const C04_EXPECTED_SHA of ['', 'main', 'b'.repeat(40)]) {
      rejects(() => prepare(config, { ...env, GITHUB_EVENT_NAME, C04_EXPECTED_SHA }), 'C04_CHECKOUT_MISMATCH');
    }
    rejects(() => prepare(config, { ...env, GITHUB_EVENT_NAME }, 'b'.repeat(40)), 'C04_CHECKOUT_MISMATCH');
  }
});
check('Manual input cannot override a missing or different reviewed repository SHA', () => {
  for (const C04_DISPATCH_SHA of ['', 'main', 'b'.repeat(40)]) {
    rejects(() => prepare(config, { ...env, C04_DISPATCH_SHA }), 'C04_DISPATCH_MISMATCH');
  }
});
check('Only the direct internal preview profile', () => {
  for (const [key, value] of [['environment', 'production'], ['distribution', 'store'], ['extends', 'production']]) {
    const copy = structuredClone(config); copy.build.preview[key] = value;
    rejects(() => prepare(copy), 'C04_WRONG_PROFILE');
  }
});
check('Public-key target, role and expiry are checked without claiming signature verification', () => {
  for (const claims of [{ ref: 'production-project' }, { role: 'service_role' }, { exp: 0 }, { exp: '9999999999' }]) {
    rejects(() => prepare(config, { ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: token(claims) }), 'C04_ANON_KEY_TARGET_MISMATCH');
  }
  for (const value of ['', 'invalid', token() + '\nINJECT=true']) {
    rejects(() => prepare(config, { ...env, EXPO_PUBLIC_SUPABASE_ANON_KEY: value }), 'C04_ANON_KEY_REQUIRED');
  }
});
check('No production target, payment enablement or auth bypass', () => {
  for (const [key, value] of [
    ['EXPO_PUBLIC_SUPABASE_URL', 'https://eauapgyhgzzasibwfxpp.supabase.co'],
    ['EXPO_PUBLIC_REQUIRE_AUTH', 'false'], ['EXPO_PUBLIC_ENABLE_E2E_AUTH', 'true'],
    ['EXPO_PUBLIC_PAYMENTS_ENABLED', 'true'], ['EXPO_PUBLIC_LAUNCH_QA_MODE', 'false'],
  ]) rejects(() => prepare(altered(key, value)), 'C04_PROFILE_TARGET_MISMATCH');
});
check('No silent profile, release, OAuth or multiline changes', () => {
  rejects(() => prepare(altered('UNREVIEWED_TOKEN', 'x')), 'C04_PROFILE_VARIABLES_CHANGED');
  const missing = structuredClone(config); delete missing.build.preview.env.EXPO_PUBLIC_APP_RELEASE;
  rejects(() => prepare(missing), 'C04_PROFILE_VARIABLES_CHANGED');
  rejects(() => prepare(altered('EXPO_PUBLIC_APP_RELEASE', 'production')), 'C04_PREVIEW_RELEASE_REQUIRED');
  rejects(() => prepare(altered('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID', 'wrong')), 'C04_GOOGLE_ID_REQUIRED');
  rejects(() => prepare(altered('EXPO_PUBLIC_APP_RELEASE', 'preview\nINJECT=true')), 'C04_INVALID_ENV_VALUE');
});
check('Inherited public overrides cannot silently change the candidate', () => {
  for (const key of ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'EXPO_PUBLIC_ENABLE_DEMO_TOOLS', 'EXPO_PUBLIC_UNKNOWN']) {
    rejects(() => prepare(config, { ...env, [key]: 'unexpected' }), 'C04_UNBOUND_PUBLIC_VARIABLE');
  }
});
check('No privileged upload, build or database credentials', () => {
  for (const key of ['SENTRY_AUTH_TOKEN', 'EXPO_TOKEN', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_SERVICE_ROLE_KEY']) {
    rejects(() => prepare(config, { ...env, [key]: 'synthetic-not-a-key' }), 'C04_PRIVILEGED_CREDENTIAL_NOT_ALLOWED');
  }
});
check('Dotenv files cannot override the bound environment', () => {
  const parent = path.join(root, 'tmp'); fs.mkdirSync(parent, { recursive: true });
  const temp = fs.mkdtempSync(path.join(parent, 'c04-env-guard-'));
  try {
    fs.mkdirSync(path.join(temp, 'apps/web'), { recursive: true });
    fs.mkdirSync(path.join(temp, 'rork-2026-main/expo'), { recursive: true });
    fs.writeFileSync(path.join(temp, '.env.example'), 'SYNTHETIC=true\n');
    assertNoDotEnvFiles(temp);
    for (const name of ['.env', 'apps/web/.env.production.local', 'rork-2026-main/expo/.env.local']) {
      const file = path.join(temp, name); fs.writeFileSync(file, 'SYNTHETIC=true\n');
      rejects(() => assertNoDotEnvFiles(temp), 'C04_DOTENV_OVERRIDE_NOT_ALLOWED');
      fs.unlinkSync(file);
    }
  } finally {
    assert.equal(path.dirname(fs.realpathSync(temp)), fs.realpathSync(parent));
    fs.rmSync(temp, { recursive: true });
  }
});
check('Workflow starts only on the named branch and remains read-only and SHA-bound', () => {
  assert.deepEqual(Object.keys(workflow.on), ['push', 'workflow_dispatch']);
  assert.deepEqual(workflow.on.push, { branches: [candidateBranch] });
  assert.equal(workflow.on.workflow_dispatch.inputs.expected_sha.required, true);
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  const job = workflow.jobs['staging-candidate'];
  assert.equal(job.steps[0].with.ref, '${{ github.sha }}');
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.deepEqual(job.env, { C04_EXPECTED_SHA: '${{ vars.C04_REVIEWED_SHA }}',
    C04_DISPATCH_SHA: '${{ inputs.expected_sha }}',
    EXPO_PUBLIC_SUPABASE_ANON_KEY: '${{ secrets.STAGING_SUPABASE_ANON_KEY }}' });
  assert.equal(job.if.replace(/\s+/g, ' ').trim(),
    "${{ github.repository == 'lallod/rork-2026' && github.ref == 'refs/heads/staging-c04-20261117'"
    + " && github.sha == vars.C04_REVIEWED_SHA && github.event.deleted != true"
    + " && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.expected_sha == vars.C04_REVIEWED_SHA)) }}");
});
check('Candidate push does not match the unchanged production workflow triggers', () => {
  const production = yaml.parse(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  assert.deepEqual(production.on.push.branches, ['main', 'codex/**']);
  assert.notEqual(candidateBranch, 'main');
  assert.equal(candidateBranch.startsWith('codex/'), false);
  assert.equal(Object.hasOwn(workflow.on, 'pull_request'), false);
});
check('Existing plan/evidence checks precede installs and full test execution', () => {
  const steps = workflow.jobs['staging-candidate'].steps;
  const index = run => steps.findIndex(step => step.run === run);
  assert.ok(index('node scripts/staging-candidate-env.cjs') < index('pnpm plan:check'));
  assert.ok(index('pnpm plan:check') < index('pnpm install --frozen-lockfile'));
  assert.ok(index('pnpm plan:check') < index('pnpm app:check'));
  assert.ok(steps.every(step => step['continue-on-error'] !== true && step.if === undefined));
  assert.equal(steps.filter(step => step.run).some(step => /\b(deploy|publish|upload|eas build|git push)\b/.test(step.run)), false);
  assert.equal(steps.some(step => /upload-artifact/.test(step.uses || '')), false);
});
console.log(`${checks} focused C04 staging guard groups passed; no network, CI run or app tests.`);
