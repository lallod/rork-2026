const fs = require('node:fs');
const media = require('../service-media-edit-check.cjs');
const migration = 'supabase/migrations/202611040006_service_revision_authority.sql';
const transportMigration = 'supabase/migrations/202611040007_service_edit_conflict_http_status.sql';
const statusMigration = 'supabase/migrations/202611040008_service_revision_status_guard_context.sql';
async function fixture(install = true, statusFixed = true) {
  const base = await media.databaseFixture(), { db } = base;
  await db.exec(`create role authenticator noinherit;grant authenticated,anon,service_role to authenticator;
    create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'authenticated')$$;
    create function public.is_admin() returns boolean language sql stable as $$select false$$;
    alter table service_providers add column suspended_at timestamptz;
    alter table services add column category_id uuid,add column location_label text default 'Oslo',add column duration_label text;
    alter table service_offerings add column service_id uuid references services,add column status text default 'pending',add column deleted_at timestamptz,add column updated_at timestamptz default '${media.time}',add column price_label text,add column duration_label text,add column sort_order int default 0;
    update service_offerings set service_id='${media.S}',price_label='100 NOK';
    grant select,insert,update,delete on service_offerings to authenticated;
    grant select on service_listings to authenticated;
    alter table service_offerings enable row level security;
    create policy owner_access on service_offerings for all to authenticated using(exists(select 1 from service_providers p where p.id=provider_id and p.owner_id=auth.uid()))with check(exists(select 1 from service_providers p where p.id=provider_id and p.owner_id=auth.uid()));
    create policy published on service_providers for select to anon,authenticated using(status='approved' and deleted_at is null);
    create policy published on services for select to anon,authenticated using(status='approved' and deleted_at is null and exists(select 1 from service_providers p where p.id=provider_id and p.status='approved' and p.deleted_at is null));
    grant select on service_providers,services to anon;
    create table service_category_options(slug text,label text,active boolean,parent_slug text);
    create table service_categories(id uuid,name text,slug text,subcategories text[]);
    grant select on service_category_options,service_categories to authenticated;
    update service_providers set status='approved',approved_at='2026-10-01T00:00:00Z';
    update services set status='approved';update service_offerings set status='approved';
    update service_listings set status='active',starts_at='2026-10-01T00:00:00Z',expires_at='2026-12-01T00:00:00Z',payment_transaction_id='${media.id(90)}';`);
  await db.exec(fs.readFileSync('supabase/migrations/202609020001_moderation_guard_security_hardening.sql', 'utf8'));
  await db.exec(`create trigger service_providers_member_moderation_guard before insert or update on service_providers for each row execute function guard_member_moderated_content('pending','display_name','bio');
    create trigger services_member_moderation_guard before insert or update on services for each row execute function guard_member_moderated_content('pending','category_id','title','description','price_label','location_label');`);
  for (const name of ['202611040003_pending_service_basics_edit.sql', '202611040004_pending_service_catalogue_edit.sql']) await db.exec(fs.readFileSync('supabase/migrations/' + name, 'utf8'));
  const security = fs.readFileSync('supabase/migrations/202608010001_security_boundary_hardening.sql', 'utf8');
  const statusStart = security.indexOf('create or replace function public.guard_moderation_status_admin_owned()');
  if (statusStart < 0) throw Error('Missing original moderation status guard');
  const statusBody = security.indexOf('$$', statusStart), statusEnd = security.indexOf('$$;', statusBody + 2);
  await db.exec(security.slice(statusStart, statusEnd + 3));
  for (const table of ['service_providers','services','service_offerings']) await db.exec(`create trigger moderation_status_admin_owned_guard before update of status on ${table} for each row execute function guard_moderation_status_admin_owned()`);
  if (install) {
    await db.exec(fs.readFileSync(migration, 'utf8'));
    await db.exec(fs.readFileSync(transportMigration, 'utf8'));
    if (statusFixed) await db.exec(fs.readFileSync(statusMigration, 'utf8'));
  }
  const asUser = async (work, actor = media.A, role = 'authenticated') => {
    await db.exec('savepoint actor');
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claim.role',$2,true)", [actor || '', role]);
      await db.exec('set session authorization authenticator;set local role ' + role);
      // PGlite resets session authorization to the changed session, not its initial login.
      const result = await work(); await db.exec('set session authorization postgres;reset role;release savepoint actor'); return result;
    } catch (error) { await db.exec('rollback to savepoint actor;set session authorization postgres;reset role;release savepoint actor'); throw error; }
  };
  const read = (actor = media.A, role = 'authenticated') => asUser(async () => (await db.query('select get_service_revision_state($1) as value', [media.P])).rows[0].value, actor, role);
  const prepare = (revision, actor = media.A, role = 'authenticated', provider = media.P) => asUser(async () => (await db.query('select prepare_service_revision($1,$2) as value', [provider, revision])).rows[0].value, actor, role);
  return { ...base, asUser, read, prepare };
}
module.exports = { fixture, migration, transportMigration, statusMigration, ...Object.fromEntries(['A','B','P','S','L','C','G1','G2','N1','N2','id','time'].map(key => [key, media[key]])) };
