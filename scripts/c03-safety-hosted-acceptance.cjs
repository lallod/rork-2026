const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connection, TARGET } = require('./integration-assurance-stage.cjs');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs/verification/c03-safety-queue-2026-10-20');
const PROJECT = 'jajzwkfwuoxkvisvznet';
const BLOCK = '7cc23b79-63bb-4a36-bf46-cbcec5e0847b';
const MEMBERS = ['c2741ba3-9008-4a59-8e74-8c493faf8521', '40684b8a-e94a-4bfc-94c1-9501d48b98c3'];
const json = name => JSON.parse(fs.readFileSync(path.join(OUT, name), 'utf8'));

function validateTarget(block, members) {
  assert.equal(block?.id, BLOCK, 'C03_FIXED_BLOCK_REQUIRED');
  assert.equal(block.blocker_id, MEMBERS[0], 'C03_FIXED_BLOCKER_REQUIRED');
  assert.equal(block.blocked_id, MEMBERS[1], 'C03_FIXED_BLOCKED_REQUIRED');
  assert.deepEqual(members.map(row => row.user_id).sort(), [...MEMBERS].sort());
  for (const row of members) {
    assert.equal(row.role, 'member'); assert.equal(row.status, 'active');
    assert.equal(row.deleted_at, null); assert.equal(row.is_synthetic_user, false);
  }
}

async function snapshot() {
  assert.deepEqual(TARGET, { projectRef: PROJECT, environment: 'staging' });
  const db = connection(); await db.connect();
  try {
    await db.query('begin isolation level repeatable read read only');
    assert.deepEqual((await db.query('select project_ref,environment from c01_integration_assurance.target')).rows,
      [{ project_ref: PROJECT, environment: 'staging' }]);
    const names = (await db.query("select format('%I.%I',n.nspname,c.relname) name from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','c03_moderation') and c.relkind='r' order by 1")).rows.map(row => row.name);
    names.push('auth.users', 'auth.mfa_factors');
    async function fingerprint(table, where = '', values = []) {
      return (await db.query(`select count(*)::int count,encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\n' order by to_jsonb(t)::text collate "C"),''),'UTF8')),'hex') sha256 from ${table} t ${where}`, values)).rows[0];
    }
    const tables = {};
    for (const name of names) tables[name] = await fingerprint(name);
    const block = (await db.query('select * from public.blocks where id=$1', [BLOCK])).rows[0];
    const members = (await db.query('select user_id,role,status,deleted_at,is_synthetic_user from public.profiles where user_id=any($1::uuid[]) order by user_id', [MEMBERS])).rows;
    validateTarget(block, members);
    const admins = (await db.query("select user_id from public.profiles where role in ('admin','super_admin') order by user_id")).rows;
    assert.equal(admins.length, 1);
    const audit = (await db.query("select * from public.admin_actions where target_type='block' and target_id=$1 order by created_at", [BLOCK])).rows;
    const receipts = (await db.query("select actor_id,request_id,encode(request_hash,'hex') request_hash,receipt,created_at from c03_moderation.receipts order by created_at")).rows;
    const otherBlocks = await fingerprint('public.blocks', 'where id<>$1', [BLOCK]);
    const otherAudit = await fingerprint('public.admin_actions', "where coalesce(target_id::text,'')<>$1", [BLOCK]);
    const triggers = (await db.query("select tgname,pg_get_triggerdef(oid) definition,pg_get_functiondef(tgfoid) function from pg_trigger where tgrelid='public.blocks'::regclass and not tgisinternal order by tgname")).rows;
    return JSON.parse(JSON.stringify({ taskId: 'C03', at: new Date().toISOString(), readOnly: true, tables, block, members, admins, audit, receipts, otherBlocks, otherAudit, triggers }));
  } finally { await db.query('rollback').catch(() => {}); await db.end(); }
}

async function check(mode) {
  assert.equal(fs.existsSync(path.join(OUT, `${mode}.json`)), false, 'C03_PRESERVE_PRIOR_EVIDENCE');
  const current = await snapshot();
  if (mode === 'before') {
    const previous = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/verification/c03-report-queue-2026-10-20/hosted/after-reject.json'), 'utf8'));
    assert.deepEqual(current.tables, previous.tables, 'C03_RECONCILE_BASELINE_FIRST');
    assert.equal(current.block.deleted_at, '2026-10-16T11:28:31.371+00:00'.replace('+00:00', 'Z'));
    assert.equal(current.tables['public.admin_actions'].count, 21);
  } else {
    const before = json(mode === 'after-deactivate' ? 'after-restore.json' : 'before.json');
    const allowed = mode === 'after-cancel' ? [] : ['public.blocks', 'public.admin_actions', 'c03_moderation.receipts'];
    assert.deepEqual(Object.keys(current.tables), Object.keys(before.tables));
    for (const [name, value] of Object.entries(before.tables)) if (!allowed.includes(name)) assert.deepEqual(current.tables[name], value, name);
    for (const key of ['members', 'admins', 'otherBlocks', 'otherAudit', 'triggers']) assert.deepEqual(current[key], before[key], key);
    for (const key of ['audit', 'receipts']) assert.deepEqual(current[key].slice(0, before[key].length), before[key], key);
    if (mode === 'after-cancel') assert.deepEqual(current.block, before.block);
    else {
      const restoring = mode === 'after-restore';
      if (restoring) assert.equal(current.block.deleted_at, null);
      else assert.ok(current.block.deleted_at && Date.parse(current.block.deleted_at) > Date.parse(before.at));
      for (const key of Object.keys(before.block)) if (key !== 'deleted_at') assert.deepEqual(current.block[key], before.block[key], key);
      assert.equal(current.tables['public.blocks'].count, before.tables['public.blocks'].count);
      for (const name of allowed.slice(1)) assert.equal(current.tables[name].count, before.tables[name].count + 1, name);
      assert.equal(current.audit.length, before.audit.length + 1);
      assert.equal(current.receipts.length, before.receipts.length + 1);
      const audit = current.audit.at(-1), receipt = current.receipts.at(-1);
      assert.equal(audit.action, 'admin_update_safety_data'); assert.equal(audit.admin_id, current.admins[0].user_id);
      assert.equal(audit.metadata.safety_action, restoring ? 'restore_block' : 'deactivate_block');
      assert.equal(receipt.actor_id, current.admins[0].user_id); assert.equal(receipt.receipt.operation, 'safety');
      assert.deepEqual(receipt.receipt.result, { updated: true });
    }
  }
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${mode}.json`), JSON.stringify({ status: 'PASS', ...current }, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ mode, status: 'PASS', blockActive: current.block.deleted_at === null,
    audit: current.tables['public.admin_actions'].count, triggers: current.triggers }));
}

function selfTest() {
  const block = { id: BLOCK, blocker_id: MEMBERS[0], blocked_id: MEMBERS[1] };
  const members = MEMBERS.map(user_id => ({ user_id, role: 'member', status: 'active', deleted_at: null, is_synthetic_user: false }));
  validateTarget(block, members);
  for (const key of ['id', 'blocker_id', 'blocked_id']) assert.throws(() => validateTarget({ ...block, [key]: 'unapproved' }, members));
  for (const change of [{ role: 'admin' }, { status: 'suspended' }, { deleted_at: new Date() }, { is_synthetic_user: true }]) {
    assert.throws(() => validateTarget(block, [{ ...members[0], ...change }, members[1]]));
  }
  assert.throws(() => validateTarget(block, members.slice(1)));
  console.log('9 target-boundary checks PASS; no network or database access.');
}

async function main() {
  assert.equal(process.argv.length, 3); const mode = process.argv[2];
  assert.ok(['before', 'after-cancel', 'after-restore', 'after-deactivate', 'self-test'].includes(mode));
  if (mode === 'self-test') selfTest(); else await check(mode);
}
if (require.main === module) main().catch(error => { console.error(error instanceof assert.AssertionError ? error.message.split('\n')[0] : 'C03_SAFETY_READ_ONLY_CHECK_FAILED'); process.exitCode = 1; });
module.exports = { snapshot };
