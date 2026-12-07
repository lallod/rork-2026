-- Keep active reports tied to visible targets and valid reporter-owned evidence media.

create or replace function public.is_valid_report_evidence_media(report_reporter_id uuid, media_row_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.media_assets ma
    where ma.id = media_row_id
      and ma.owner_id = report_reporter_id
      and ma.bucket = 'reports-media'
      and ma.deleted_at is null
      and ma.status in ('pending', 'approved')
      and public.is_real_active_profile(ma.owner_id)
  )
$$;

create or replace function public.clean_report_evidence_media_ids(report_reporter_id uuid, media_ids uuid[])
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(media_id order by ord), '{}'::uuid[])
  from (
    select distinct on (media_id) media_id, ord
    from unnest(coalesce(media_ids, '{}'::uuid[])) with ordinality as evidence(media_id, ord)
    where public.is_valid_report_evidence_media(report_reporter_id, media_id)
    order by media_id, ord
  ) valid_evidence
$$;

create or replace function public.cleanup_report_evidence_dependents()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.reports r
  set evidence_media_asset_ids = public.clean_report_evidence_media_ids(r.reporter_id, r.evidence_media_asset_ids)
  where r.status = 'pending'
    and coalesce(array_length(r.evidence_media_asset_ids, 1), 0) > 0
    and r.evidence_media_asset_ids is distinct from public.clean_report_evidence_media_ids(r.reporter_id, r.evidence_media_asset_ids);
end;
$$;

create or replace function public.guard_pending_report_visible_target()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending' and not public.is_real_active_profile(new.reporter_id) then
    raise exception 'Pending reports require an active real reporter.';
  end if;

  if new.status = 'pending' and not public.is_visible_moderation_target(new.target_type, new.target_id) then
    raise exception 'Pending report target is not visible.';
  end if;

  if new.status = 'pending' and exists (
    select 1
    from unnest(coalesce(new.evidence_media_asset_ids, '{}'::uuid[])) as evidence(media_id)
    where not public.is_valid_report_evidence_media(new.reporter_id, evidence.media_id)
  ) then
    raise exception 'Pending report evidence media must belong to the reporter and be available.';
  end if;

  return new;
end;
$$;

drop trigger if exists reports_pending_visible_target_guard on public.reports;
create trigger reports_pending_visible_target_guard
before insert or update of reporter_id, target_type, target_id, status, evidence_media_asset_ids on public.reports
for each row
execute function public.guard_pending_report_visible_target();

do $$
begin
  perform public.cleanup_report_evidence_dependents();
  perform public.cleanup_saved_items_and_moderation_targets();
end $$;
