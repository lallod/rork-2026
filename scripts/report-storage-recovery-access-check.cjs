const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const ROOT = path.resolve(__dirname, '..');
const migration = 'supabase/migrations/202610310001_report_media_owner_recovery_listing.sql';
const sql = fs.readFileSync(path.join(ROOT, migration), 'utf8');
const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const checks = [];
(async () => {
  const db = new PGlite(); await db.waitReady;
  try {
    await db.exec(`create schema auth; create schema storage;
      create role authenticated; create role anon;
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function storage.foldername(name text) returns text[] language sql immutable as
        $$select string_to_array(name,'/')$$;
      create function storage.allow_only_operation(expected text) returns boolean language sql stable as
        $$select coalesce(regexp_replace(current_setting('storage.operation',true),'^storage\\.','') = expected,false)$$;
      create table storage.objects(id text primary key,bucket_id text,owner_id text,name text);
      alter table storage.objects enable row level security;
      grant usage on schema auth,storage to authenticated,anon;
      grant select,insert,update,delete on storage.objects to authenticated,anon;`);
    const fixtures = [
      ['own','reports-media',owner,owner+'/report-own.jpg'],
      ['peer','reports-media',other,other+'/report-peer.jpg'],
      ['spoof-owner','reports-media',other,owner+'/report-spoof.jpg'],
      ['spoof-folder','reports-media',owner,other+'/report-spoof.jpg'],
      ['null-owner','reports-media',null,owner+'/report-null.jpg'],
      ['other-bucket','message-media',owner,owner+'/message.jpg'],
      ['nested','reports-media',owner,owner+'/folder/report-nested.jpg'],
    ];
    for (const row of fixtures) await db.query('insert into storage.objects values($1,$2,$3,$4)', row);
    async function visible(role, identity, operation) {
      await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('storage.operation',$2,false)", [identity, operation]);
      await db.exec('set role '+role);
      try { return (await db.query('select id from storage.objects order by id')).rows.map(row => row.id); }
      finally { await db.exec('reset role'); }
    }
    assert.deepEqual(await visible('authenticated',owner,'object.list'), []);
    checks.push('pre-fix owner listing reproduces invisible object');
    await db.exec(sql);
    for (const operation of ['object.list','storage.object.list']) {
      assert.deepEqual(await visible('authenticated',owner,operation), ['nested','own']);
      checks.push(operation+': only matching owner and folder in reports-media');
      assert.deepEqual(await visible('authenticated',other,operation), ['peer']);
      checks.push(operation+': unrelated member cannot see owner objects');
      assert.deepEqual(await visible('anon',owner,operation), []);
      checks.push(operation+': anon denied even with fixture identity');
      assert.deepEqual(await visible('authenticated','',operation), []);
      checks.push(operation+': missing identity denied');
    }
    for (const operation of ['', 'object', 'object.get_authenticated', 'storage.object.get_authenticated',
      'object.get_authenticated_info', 'object.get_signed', 'object.sign', 'object.sign_many',
      'object.get_public', 'object.update', 'object.delete', 'object.copy', 'object.move']) {
      assert.deepEqual(await visible('authenticated',owner,operation), []);
      checks.push((operation||'missing operation')+': this policy grants no access');
    }
    await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('storage.operation','object.list',false)", [owner]);
    await db.exec('set role authenticated');
    try {
      assert.equal((await db.query("update storage.objects set name='changed' where id='own' returning id")).rows.length,0);
      checks.push('listing does not grant update');
      assert.equal((await db.query("delete from storage.objects where id='own' returning id")).rows.length,0);
      checks.push('listing does not grant delete');
      await assert.rejects(db.query('insert into storage.objects values($1,$2,$3,$4)', ['new','reports-media',owner,owner+'/new.jpg']), /row-level security/i);
      checks.push('listing does not grant insert');
    } finally { await db.exec('reset role'); }
    await db.exec('drop policy storage_report_media_list_own on storage.objects');
    assert.deepEqual(await visible('authenticated',owner,'object.list'), []);
    checks.push('rollback removes only new listing permission');
    assert.equal((await db.query('select count(*)::int n from storage.objects')).rows[0].n,fixtures.length);
    checks.push('all fixture rows preserved');
    console.log(JSON.stringify({ status:'PASS', migration, checks:checks.length, results:checks,
      scope:'Isolated PostgreSQL/PGlite actual migration with fixture auth and Storage helpers. Live Storage operation propagation and native recovery require separate staging proof.' },null,2));
  } finally { await db.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
