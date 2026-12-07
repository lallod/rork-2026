const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { fixture, migration, transportMigration, statusMigration, A, B, P, S, id, time } = require('./lib/service-revision-fixture.cjs');
const results = [], test = async (name, work) => { try { await work(); results.push({ name, status: 'PASS' }); } catch (error) { results.push({ name, status: 'FAIL', message: error.message }); } };
const strip = (row, keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
async function main() {
  const beforeFix = await fixture(false);
  try {
    await test('Reproduction: old published-provider guard does not protect business name', () => beforeFix.scoped(async () => {
      await beforeFix.asUser(() => beforeFix.db.query('update service_providers set business_name=$1 where id=$2', ['Unreviewed name', P]));
      assert.equal((await beforeFix.snapshot()).service_providers[0].business_name, 'Unreviewed name');
    }));
    await test('Reproduction: old published-gallery path permits reorder without review', () => beforeFix.scoped(async () => {
      await beforeFix.asUser(() => beforeFix.db.query('update service_gallery set sort_order=7 where id=$1', [id(20)]));
      assert.equal((await beforeFix.snapshot()).service_gallery[0].sort_order, 7);
    }));
  } finally { await beforeFix.db.close(); }
  const oldStatus = await fixture(true, false);
  try {
    await test('Reproduction: actual authenticator session cannot pause through the older definer status trigger', () => oldStatus.scoped(async () => {
      const state = await oldStatus.read(), before = await oldStatus.snapshot();
      await assert.rejects(oldStatus.prepare(state.revision), e => e.code === '42501' && e.message.includes('Moderation status'));
      assert.deepEqual(await oldStatus.snapshot(), before);
    }));
  } finally { await oldStatus.db.close(); }
  const f = await fixture(), { db, scoped, snapshot, asUser, read, prepare } = f;
  try {
    const initial = await snapshot();
    await test('Owner reads a coherent approved state and a content-bound revision', () => scoped(async () => {
      const state = await read(); assert.equal(state.id, P); assert.equal(state.ownerId, A); assert.equal(state.status, 'approved'); assert.match(state.revision, /^[a-f0-9]{32}$/);
    }));
    await test('One confirmed transition hides provider/root/offers while retaining all content and billing', () => scoped(async () => {
      const state = await read(); assert.equal((await asUser(() => db.query('select id from service_providers where id=$1', [P]), B)).rows.length, 1);
      const result = await prepare(state.revision); assert.equal(result.status, 'pending'); const after = await snapshot();
      for (const table of ['service_providers', 'services', 'service_offerings']) {
        assert.equal(after[table][0].status, 'pending');
        assert.deepEqual(strip(after[table][0], ['status', 'approved_at', 'updated_at']), strip(initial[table][0], ['status', 'approved_at', 'updated_at']));
      }
      assert.equal(after.service_providers[0].approved_at, null);
      for (const table of ['service_listings', 'service_gallery', 'media_assets']) assert.deepEqual(after[table], initial[table]);
      assert.equal((await asUser(() => db.query('select id from service_providers where id=$1', [P]), B)).rows.length, 0);
      assert.equal((await asUser(() => db.query('select id from services where id=$1', [S]), null, 'anon')).rows.length, 0);
    }));
    await test('Lost-reply retry is read-only when the current draft is already pending', () => scoped(async () => {
      const before = await read(); const first = await prepare(before.revision), saved = await snapshot();
      assert.deepEqual(await prepare(before.revision), first); assert.deepEqual(await snapshot(), saved);
    }));
    for (const update of ["update service_providers set business_name='Newer reviewed name'", "update services set title='Newer reviewed title'", "update service_offerings set name='Newer reviewed offer'", 'update service_gallery set sort_order=5']) await test('Any changed reviewed content refuses stale confirmation: ' + update, () => scoped(async () => {
      const original = await read(); await db.exec(update); const current = await snapshot(); await assert.rejects(prepare(original.revision), e => e.code === 'PT409'); assert.deepEqual(await snapshot(), current);
    }));
    await test('A later admin reapproval cannot be undone by the old retry', () => scoped(async () => {
      const original = await read(); await prepare(original.revision); await db.exec("update service_providers set status='approved',approved_at=now(),updated_at=now();update services set status='approved';update service_offerings set status='approved'");
      await assert.rejects(prepare(original.revision), e => e.code === 'PT409'); assert.equal((await read()).status, 'approved');
    }));
    const direct = [
      "update service_providers set business_name='Bypass'", "update service_providers set location_label='Bypass'", "update service_providers set category='Bypass'",
      "update service_providers set price_indication='Bypass'", "update service_providers set bio='Bypass'", "update service_providers set cover_media_asset_id=null",
      "update service_providers set status='pending'", "update service_providers set approved_at=null", "update services set title='Bypass'",
      "update service_offerings set name='Bypass'", "update service_offerings set status='pending'", 'update service_gallery set sort_order=8', 'delete from service_gallery',
      'delete from service_providers', 'delete from service_offerings',
      `insert into service_gallery(service_id,media_asset_id) values('${S}','${id(8)}')`,
    ];
    for (const sql of direct) await test('Published content denies direct member write: ' + sql, () => scoped(async () => {
      await assert.rejects(asUser(() => db.exec(sql)), e => e.code === '42501'); assert.deepEqual(await snapshot(), initial);
    }));
    await test('Forged review-resubmission settings cannot grant service-edit authority', () => scoped(async () => {
      await asUser(() => db.query("select set_config('kurdlove.service_review_resubmission',$1,true)", [A]));
      await assert.rejects(asUser(() => db.exec("update service_providers set status='pending'")), e => e.code === '42501');
    }));
    await test('Owner soft-removal remains available without an attached content edit', () => scoped(async () => {
      await asUser(() => db.exec('update service_providers set deleted_at=now()')); assert((await snapshot()).service_providers[0].deleted_at);
    }));
    await test('Soft-removal cannot smuggle an unrelated content change', () => scoped(async () => {
      await assert.rejects(asUser(() => db.exec("update service_providers set deleted_at=now(),business_name='Bypass'")), e => e.code === '42501');
    }));
    await test('Pending owner cannot self-approve provider, root or offering after transition', () => scoped(async () => {
      await prepare((await read()).revision);
      for (const table of ['service_providers','services','service_offerings']) await assert.rejects(asUser(() => db.exec(`update ${table} set status='approved'`)), e => e.code === '42501');
    }));
    await test('Missing provider ID cannot affect a different service', () => scoped(async () => {
      await assert.rejects(prepare('a'.repeat(32), A, 'authenticated', id(999)), e => e.code === '42501');
      await assert.rejects(prepare('a'.repeat(32), A, 'authenticated', null), e => e.code === '22023');
      assert.deepEqual(await snapshot(), initial);
    }));
    await test('After the transition existing basic, catalogue and media RPCs remain usable', () => scoped(async () => {
      await prepare((await read()).revision);
      const changed = (await snapshot()).service_providers[0];
      await asUser(() => db.query('select * from update_pending_service_provider_basics($1,$2,$3,$4,$5,$6)', [P, changed.updated_at, 'Edited draft', 'Edited description', 'Bergen', '200 NOK']));
      const catalogue = await asUser(async () => (await db.query('select get_pending_service_catalogue($1) as value', [P])).rows[0].value);
      const value = { category: catalogue.category, subcategories: catalogue.subcategories, offerings: catalogue.offerings.map(o => ({ ...o, name: 'Edited offering' })) };
      await asUser(() => db.query('select update_pending_service_catalogue($1,$2,$3)', [P, catalogue, value]));
      const media = await asUser(async () => (await db.query('select get_pending_service_media($1) as value', [P])).rows[0].value);
      await asUser(() => db.query('select update_pending_service_media($1,$2,$3)', [P, media, { logoId: media.logoId, coverId: null, galleryIds: media.galleryIds.slice().reverse() }]));
      assert.equal((await snapshot()).service_providers[0].business_name, 'Edited draft'); assert.deepEqual((await snapshot()).service_listings, initial.service_listings);
    }));
    for (const status of ['hidden', 'rejected', 'deleted']) await test('Unavailable provider cannot be revived: ' + status, () => scoped(async () => {
      await db.query('update service_providers set status=$1', [status]); await assert.rejects(read(), e => e.code === '42501'); await assert.rejects(prepare('a'.repeat(32)), e => e.code === '42501');
    }));
    for (const change of ["update services set status='rejected'", "update service_offerings set status='hidden'", 'update service_providers set deleted_at=now()', `insert into services(id,provider_id,status)values('${id(99)}','${P}','approved')`]) await test('Mixed/deleted/unsupported graph stays unavailable: ' + change, () => scoped(async () => {
      await db.exec(change); await assert.rejects(read(), e => e.code === '42501');
    }));
    for (const actor of [null, B]) await test('Missing or foreign member cannot read or prepare: ' + actor, () => scoped(async () => {
      await assert.rejects(read(actor), e => e.code === '42501'); await assert.rejects(prepare('a'.repeat(32), actor), e => e.code === '42501');
    }));
    for (const condition of ["status='hidden'", 'deleted_at=now()', 'is_synthetic_user=true', 'is_internal_test_account=true', 'completion_score=20', 'profile_completed_at=null']) await test('Unavailable member is refused: ' + condition, () => scoped(async () => {
      await db.exec('update profiles set ' + condition + ` where user_id='${A}'`); await assert.rejects(read(), e => e.code === '42501'); await assert.rejects(prepare('a'.repeat(32)), e => e.code === '42501');
    }));
    for (const role of ['anon', 'service_role']) await test('No direct ' + role + ' RPC grant', () => scoped(async () => { await assert.rejects(read(A, role), e => e.code === '42501'); await assert.rejects(prepare('a'.repeat(32), A, role), e => e.code === '42501'); }));
    for (const revision of [null, '', 'bad', 'a'.repeat(33)]) await test('Malformed revision rejected: ' + revision, () => scoped(async () => { await assert.rejects(prepare(revision), e => e.code === '22023'); }));
    await test('Only prepare is definer; trigger and read use invoker context and empty search paths', async () => {
      const rows = (await db.query("select proname,prosecdef,proconfig from pg_proc where proname in ('get_service_revision_state','prepare_service_revision','guard_service_content_member_authority')")).rows;
      assert.equal(rows.length, 3); for (const row of rows) { assert.equal(row.prosecdef, row.proname === 'prepare_service_revision'); assert.deepEqual(row.proconfig, ['search_path=""']); }
    });
    for (const editor of ['basics', 'catalogue', 'media']) await test('Stale ' + editor + ' edits return non-retrying HTTP conflict and preserve current data', () => scoped(async () => {
      await prepare((await read()).revision);
      const provider = (await snapshot()).service_providers[0];
      const catalogue = await asUser(async () => (await db.query('select get_pending_service_catalogue($1) as value', [P])).rows[0].value);
      const media = await asUser(async () => (await db.query('select get_pending_service_media($1) as value', [P])).rows[0].value);
      await db.exec("update service_providers set bio='Concurrent edit',updated_at=clock_timestamp()");
      const current = await snapshot();
      const request = editor === 'basics'
        ? () => db.query('select * from update_pending_service_provider_basics($1,$2,$3,$4,$5,$6)', [P, provider.updated_at, 'Edited draft', 'Edited description', 'Bergen', '200 NOK'])
        : editor === 'catalogue'
          ? () => db.query('select update_pending_service_catalogue($1,$2,$3)', [P, catalogue, { category: catalogue.category, subcategories: catalogue.subcategories, offerings: catalogue.offerings.map(o => ({ ...o, name: 'Edited offering' })) }])
          : () => db.query('select update_pending_service_media($1,$2,$3)', [P, media, { logoId: media.logoId, coverId: null, galleryIds: media.galleryIds.slice().reverse() }]);
      await assert.rejects(asUser(request), e => e.code === 'PT409');
      assert.deepEqual(await snapshot(), current);
    }));
    await test('All isolated fixture data is restored', async () => assert.deepEqual(await snapshot(), initial));
  } finally { await db.close(); }
  const report = { at: new Date().toISOString(), taskId: 'B01', status: results.every(r => r.status === 'PASS') ? 'PASS' : 'FAIL', total: results.length, passed: results.filter(r => r.status === 'PASS').length, migration, migrationSha256: crypto.createHash('sha256').update(fs.readFileSync(migration)).digest('hex'), transportMigration, transportMigrationSha256: crypto.createHash('sha256').update(fs.readFileSync(transportMigration)).digest('hex'), statusMigration, statusMigrationSha256: crypto.createHash('sha256').update(fs.readFileSync(statusMigration)).digest('hex'), results };
  const index = process.argv.indexOf('--out'); if (index >= 0) { const target = path.resolve(process.argv[index + 1]); assert(target.startsWith(path.resolve('docs/verification') + path.sep)); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); }
  console.log(JSON.stringify(report, null, 2)); if (report.status !== 'PASS') process.exitCode = 1;
}
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
