const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { connection } = require('./integration-assurance-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-role-boundary-2026-10-20');
const PROTOCOL = 'docs/verification/c03-moderation-protocol-2026-10-09/native.json';
const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const save = (name, value) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
};

function reconcileLocal() {
  const proof = read(PROTOCOL);
  assert.equal(proof.failed, 0);
  assert.equal(proof.passed, 308);
  const sources = proof.sources.map(source => {
    const currentSha256 = sha(fs.readFileSync(path.join(ROOT, source.file)));
    assert.equal(currentSha256, source.sha256, `Source changed: ${source.file}`);
    return { ...source, currentSha256 };
  });
  const expectedNames = [
    ...['content', 'report', 'safety', 'photo'].flatMap(kind => [
      `HTTP protocol: ${kind} denies expired on actual handler`,
      `HTTP protocol: ${kind} denies revoked-at-rpc on actual handler`,
      `${kind}: receipt replay still requires current admin access`,
    ]),
    ...['admin_moderate_content_atomic', 'admin_moderate_report_atomic', 'admin_update_safety_atomic']
      .flatMap(name => [
        `${name}: uncommitted write holds actor role lock`,
        `${name}: prior concurrent role revocation rejects entire write`,
      ]),
    'ordinary roles cannot prepare or execute commands',
    'preparation itself rejects member, disabled, deleted and synthetic actors',
  ];
  const selected = expectedNames.map(name => {
    const matches = proof.results.filter(row => row.name === name);
    assert.equal(matches.length, 1, `Missing or duplicate evidence: ${name}`);
    assert.equal(matches[0].status, 'PASS');
    return matches[0];
  });
  const harness = fs.readFileSync(path.join(ROOT, 'scripts/admin-moderation-protocol-check.cjs'), 'utf8');
  assert.ok(harness.includes("if(mode==='expired')token='invalid'"));
  const deployed = read('docs/verification/c03-moderation-install-2026-10-09/remote-check.json');
  assert.equal(deployed.passed, true);
  for (const source of deployed.downloadedSourceFiles) {
    assert.equal(sha(fs.readFileSync(path.join(ROOT, source.file))), source.sha256);
  }
  return {
    proof: PROTOCOL,
    proofSha256: sha(fs.readFileSync(path.join(ROOT, PROTOCOL))),
    selectedGroups: selected.length,
    results: selected,
    sources,
    previousDeploymentSourceMatch: true,
    expiredFixtureMeaning: 'The historical expired case supplies an invalid fixture token. It proves rejection of an Auth error, not naturally expired real JWT transport.',
  };
}

async function inspectInstalled() {
  const local = reconcileLocal();
  const previous = read('docs/verification/c03-moderation-install-2026-10-09/precommit.json').state;
  const correction = read('docs/verification/c03-session-conflict-2026-10-20/installation.json');
  assert.equal(correction.status, 'PASS_INSTALLED_STAGING_ONLY');
  const db = connection();
  let result;
  try {
    await db.connect();
    await db.query('begin isolation level repeatable read read only');
    await db.query("set local statement_timeout='8s'");
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: 'jajzwkfwuoxkvisvznet', environment: 'staging' }]);
    const functions = (await db.query(`select n.nspname||'.'||p.proname name,
      p.oid::regprocedure::text signature,pg_get_functiondef(p.oid) definition,
      p.prosrc source,p.prosecdef definer,p.proconfig config,pg_get_userbyid(p.proowner) owner,
      (select coalesce(jsonb_agg(jsonb_build_object('role',
        case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,
        'privilege',a.privilege_type,'grantable',a.is_grantable)
        order by a.grantee,a.privilege_type),'[]'::jsonb)
       from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
       where a.grantee<>p.proowner) grants
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='c03_moderation' or
        (n.nspname='public' and p.proname=any($1::text[])) order by 1`,
    [['admin_moderate_content_atomic', 'admin_moderate_report_atomic', 'admin_update_safety_atomic',
      'admin_prepare_moderation', 'admin_execute_moderation', 'admin_moderate_profile_photo_media']])).rows;
    assert.equal(functions.length, previous.functions.length);
    const installed = functions.map(fn => {
      const old = previous.functions.find(item => item.name === fn.name);
      assert.ok(old);
      const expected = { ...old };
      if (fn.name === 'public.admin_execute_moderation') {
        expected.source = expected.source.replaceAll("errcode = '40001'", "errcode = 'PT409'");
        expected.definition = expected.definition.replaceAll("errcode = '40001'", "errcode = 'PT409'");
        assert.equal(sha(fn.definition), correction.installedSha256);
      }
      assert.deepEqual(fn, expected, `Installed authorization boundary changed: ${fn.name}`);
      return { name: fn.name, signature: fn.signature, sourceSha256: sha(fn.source),
        definitionSha256: sha(fn.definition), owner: fn.owner, definer: fn.definer,
        config: fn.config, grants: fn.grants };
    });
    const counts = (await db.query(`select
      (select count(*)::int from public.profiles where role in ('admin','super_admin')) admins,
      (select count(*)::int from public.admin_actions) audit,
      (select count(*)::int from c03_moderation.receipts) receipts,
      (select count(*)::int from auth.sessions where user_id=$1) "ownerSessions"`,
    ['2d0d51ec-3171-48d3-8369-300a721a48bc'])).rows[0];
    assert.deepEqual(counts, { admins: 1, audit: 32, receipts: 15, ownerSessions: 1 }, 'Unexpected bounded staging counts');
    const actor = functions.find(fn => fn.name === 'c03_moderation.require_actor');
    assert.ok(actor.source.includes('for share'));
    assert.ok(actor.source.includes("('admin', 'super_admin')"));
    result = {
      taskId: 'C03', at: new Date().toISOString(), status: 'ROLE_EVIDENCE_RECONCILED_LIVE_TRANSITION_NOT_PERFORMED',
      target: 'jajzwkfwuoxkvisvznet', readOnly: true, local, installed, counts,
      decision: {
        isolatedRoleCriteria: 'Existing role-loss, actor-lock and receipt-access tests remain delivered and source-bound. No rerun needed.',
        actualMemberAndRevokedSession: 'Delivered by the separate 2026-10-20 member-access and revoked-session evidence; not substituted for a role transition.',
        remaining: 'An actual formerly authorized role becoming unauthorized across real Auth/HTTP remains unobserved. Do not change the sole admin or create a privileged staging test account.',
        resumption: 'Resume only with a suitable isolated Auth acceptance environment, or an explicit owner decision accepting the already permitted role fixtures for this separate hosted boundary.',
      },
      limits: [
        'No actual role expiry, real expired JWT or real hosted role transition is claimed.',
        'This is an evidence/source reconciliation, not 20 newly executed tests or a new full scan.',
        'Only nine relevant installed SQL functions and four counts were read; no data, role, session, policy, MFA, deployment or production change.',
        'The six Edge source matches refer to the preserved 9 October deployment capture, not a fresh Edge download.',
      ],
    };
    await db.query('rollback');
  } finally {
    await db.end();
  }
  save('reconciliation.json', result);
  console.log(JSON.stringify({ status: result.status, selectedHistoricalGroups: local.selectedGroups,
    matchingLocalSources: local.sources.length, matchingInstalledFunctions: result.installed.length,
    ...result.counts, writes: 0 }));
}

if (require.main === module) {
  const mode = process.argv[2];
  assert.equal(process.argv.length, 3);
  if (mode === 'local') {
    const result = reconcileLocal();
    console.log(JSON.stringify({ status: 'PASS_EXISTING_EVIDENCE_SOURCE_BINDING',
      selectedGroups: result.selectedGroups, matchingSources: result.sources.length }));
  } else if (mode === 'inspect') {
    inspectInstalled().catch(error => {
      console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : `C03_ROLE_${error.code || 'FAILED'}`);
      process.exitCode = 1;
    });
  } else throw new Error('Use local or inspect');
}

module.exports = { reconcileLocal };
