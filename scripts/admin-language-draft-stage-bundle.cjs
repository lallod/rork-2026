const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sourceManifest, outputPath } = require('./admin-language-draft-package.cjs');
const { candidateBody } = require('./admin-language-draft-stage-rehearsal.cjs');
const { STAGING_REF, STAGING_HOST } = require('./supabase-stage-chat-package.cjs');
const ROOT = path.resolve(__dirname, '..');
const PREFIX = 'supabase/candidates/c02-language-drafts/';
const OUTPUT_ROOT = path.join(ROOT, 'tmp/c02-language-stage-package');
const REHEARSAL = 'docs/verification/c02-language-draft-stage-rehearsal-2026-10-05/staging-verified.json';
const EXTRA = ['stageEndpoint.ts', 'writeIndex.ts', 'readIndex.ts', 'disable.sql'].map(name => PREFIX + name);
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const bytes = file => fs.readFileSync(path.join(ROOT, file));
const describe = (file, content) => ({ file, bytes: content.length, sha256: hash(content) });

function validateEvidence(evidence, sources) {
  assert.equal(evidence.ok, true, 'A successful rollback-only staging receipt is required');
  assert.equal(evidence.projectRef, STAGING_REF);
  assert.equal(evidence.rolledBack, true);
  assert.equal(evidence.observerVerified, true);
  assert.equal(evidence.realAuthMfaHttpAcceptance, false);
  assert.equal(evidence.activationApproved, false);
  assert.equal(evidence.checks.length, 19);
  assert.ok(evidence.checks.every(row => row.status === 'PASS'));
  assert.deepEqual(evidence.after, evidence.before);
  assert.equal(evidence.before.schema.length, 17);
  assert.equal(Object.keys(evidence.before.data).length, 8);
  for (const source of sources) assert.deepEqual(evidence.sources.find(row => row.file === source.file), source,
    'Candidate changed after the retained staging rehearsal');
}

const identityGuard = `do $$ begin
  if current_database() <> 'postgres' or current_user <> 'postgres'
    or current_setting('transaction_read_only') <> 'off'
    or current_setting('kurdlove.c02.target_ref', true) is distinct from '${STAGING_REF}' then
    raise exception 'C02_APPROVED_STAGING_TRANSACTION_REQUIRED';
  end if;
end $$;
`;
const absenceGuard = `do $$ begin
  if to_regnamespace('language_private') is not null or exists (
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('admin_language_draft_command','admin_language_draft_read')
  ) then raise exception 'C02_INSTALLATION_ALREADY_PRESENT'; end if;
end $$;
`;

function buildBundle() {
  const sources = sourceManifest();
  const receiptBytes = bytes(REHEARSAL);
  validateEvidence(JSON.parse(receiptBytes), sources);
  const files = new Map(sources.map(source => [source.file, bytes(source.file)]));
  for (const file of EXTRA) files.set(file, bytes(file));
  const disable = bytes(PREFIX + 'disable.sql').toString('utf8');
  const bodies = ['schema.sql', 'read.sql'].map(name => candidateBody(name, bytes(PREFIX + name)));
  files.set('database/install-disabled.body.sql', Buffer.from(identityGuard + absenceGuard + bodies.join('\n') + '\n' + disable));
  files.set('database/disable-access.body.sql', Buffer.from(identityGuard + disable));
  let config = `project_id = "${STAGING_REF}"\n`;
  for (const [name, entry] of [['command', 'writeIndex.ts'], ['read', 'readIndex.ts']]) {
    const directory = `supabase/functions/c02-language-draft-${name}`;
    files.set(`${directory}/index.ts`, bytes(PREFIX + entry));
    for (const file of ['deno.json', 'deno.lock']) files.set(`${directory}/${file}`, bytes(PREFIX + file));
    config += `\n[functions.c02-language-draft-${name}]\nenabled = false\nverify_jwt = true\nentrypoint = "./functions/c02-language-draft-${name}/index.ts"\n`;
  }
  files.set('supabase/config.toml', Buffer.from(config));
  const artifacts = [...files].map(([file, content]) => describe(file, content));
  return { files, manifest: {
    format: 'kurdlove.c02-language-stage-bundle.v1', task: 'C02', mode: 'offline preparation only',
    projectRef: STAGING_REF, host: STAGING_HOST, artifacts, artifactsSha256: hash(JSON.stringify(artifacts)),
    sources: sources.concat(EXTRA.map(file => describe(file, bytes(file)))),
    rehearsal: describe(REHEARSAL, receiptBytes),
    installationApproved: false, installationPerformed: false, deployedEdgeAcceptance: false, realAuthMfaHttpAcceptance: false,
    initialState: { endpointsEnabled: false, rpcClientExecution: false, registryRows: 0, catalogRows: 0 },
    transactionContract: {
      executor: 'A separately approved staging executor is required; this tool has no apply/deploy mode or database connection.',
      target: 'Explicit staging ref/host, verified TLS, fresh full preflight and protected-data/schema fingerprint required.',
      atomic: 'One explicit read-write transaction: identity guard, absence guard, both reviewed candidates, revoke both client RPC grants, acceptance and receipt before COMMIT.',
      prerequisite: `Executor must set LOCAL kurdlove.c02.target_ref = '${STAGING_REF}' only after checking the authenticated database target. This setting is an execution guard, not proof of server identity.`,
      failure: 'ROLLBACK on any pre-commit error; uncertain COMMIT acknowledgement requires independent read-only reconciliation, never blind retry.',
      history: 'Record the exact approved migration/receipt in the same transaction using a reviewed ledger version. No ledger version or committed executor is approved by this bundle.',
      acceptance: 'Validate definitions/RLS/ACLs, empty private tables, denied RPC calls for all client roles, unchanged protected tables, and independent post-commit observation.',
    },
    disableContract: {
      order: ['Stop routing new requests and turn off the candidate-only Edge gate.', 'Revoke both exact public RPC grants in an approved staging transaction.', 'Wait for already-authorized in-flight requests to finish, then independently verify denial and preserved rows.'],
      preserved: ['catalog_versions', 'registry', 'drafts', 'revisions', 'receipts', 'create_intents', 'public.admin_actions', 'existing admin and MFA'],
      caveat: 'REVOKE blocks subsequent authorization; it does not cancel already-running requests. Do not claim an instantaneous write freeze.',
      prohibited: ['DROP SCHEMA CASCADE', 'DELETE/TRUNCATE draft or audit data', 'MFA bypass', 'production target', 'global feature changes'],
    },
    runtime: {
      localDeno: '2.9.6', lockVersion: '5', sdk: '2.117.2',
      gate: 'C02_LANGUAGE_DRAFT_STAGING_ENABLED must equal true and SUPABASE_URL must match the exact staging URL. Both endpoints are disabled in the isolated CLI config.',
      remaining: 'Supabase-hosted Edge packaging, lock-v5 acceptance, actual Auth/MFA and HTTP deadlines/schema cache require a separate staging deployment acceptance. Local Deno is not hosted Edge proof.',
    },
  } };
}

function bundleOutput(argv) {
  const out = outputPath(argv);
  assert.ok(out.startsWith(OUTPUT_ROOT + path.sep), 'Packages must stay in the dedicated inactive tmp directory');
  return out;
}
function writeBundle(argv) {
  const out = bundleOutput(argv), bundle = buildBundle();
  bundleOutput(argv);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.mkdirSync(out);
  for (const [file, content] of bundle.files) {
    const target = path.join(out, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { flag: 'wx' });
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(bundle.manifest, null, 2) + '\n', { flag: 'wx' });
  return { out, manifest: bundle.manifest };
}
module.exports = { buildBundle, validateEvidence, bundleOutput, writeBundle, REHEARSAL, EXTRA };
if (require.main === module) {
  try {
    const result = writeBundle(process.argv.slice(2));
    console.log(JSON.stringify({ ok: true, mode: result.manifest.mode, artifacts: result.manifest.artifacts.length, out: path.relative(ROOT, result.out) }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
