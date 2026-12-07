-- Keep admin-managed master data production-safe and free of active preview/demo rows.

create or replace function public.text_has_preview_marker(value text)
returns boolean
language sql
immutable
as $$
  select coalesce(value, '') ~* '(preview|demo|test|sample|fake)';
$$;

update public.membership_plans
set active = false,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'production_disabled_reason', 'preview_or_demo_plan',
      'production_disabled_at', now()
    ),
    updated_at = now()
where active = true
  and (
    public.text_has_preview_marker(slug)
    or public.text_has_preview_marker(name)
    or public.text_has_preview_marker(description)
    or public.text_has_preview_marker(price_label)
  );

update public.feature_flags
set enabled = false,
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'production_disabled_reason', 'requires_live_configuration',
      'production_disabled_at', now()
    ),
    updated_at = now()
where enabled = true
  and key in ('payments_enabled', 'push_delivery_enabled', 'story_video_uploads');

create or replace function public.guard_profile_option_group_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.slug), '') is null or nullif(trim(new.label), '') is null then
    raise exception 'Profile option groups require slug and label.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_option_groups_release_guard on public.profile_option_groups;
create trigger profile_option_groups_release_guard
before insert or update of slug, label, active on public.profile_option_groups
for each row
execute function public.guard_profile_option_group_release();

create or replace function public.guard_profile_option_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.group_slug), '') is null
    or nullif(trim(new.value), '') is null
    or nullif(trim(new.label), '') is null then
    raise exception 'Profile options require group, value, and label.';
  end if;

  if new.active = true and not exists (
    select 1
    from public.profile_option_groups pog
    where pog.slug = new.group_slug
      and pog.active = true
  ) then
    raise exception 'Active profile options require an active option group.';
  end if;

  return new;
end;
$$;

drop trigger if exists profile_options_release_guard on public.profile_options;
create trigger profile_options_release_guard
before insert or update of group_slug, value, label, active on public.profile_options
for each row
execute function public.guard_profile_option_release();

create or replace function public.guard_simple_master_label_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.slug), '') is null or nullif(trim(new.label), '') is null then
    raise exception 'Active master data rows require slug and label.';
  end if;

  return new;
end;
$$;

drop trigger if exists service_category_options_release_guard on public.service_category_options;
create trigger service_category_options_release_guard
before insert or update of slug, label, active on public.service_category_options
for each row
execute function public.guard_simple_master_label_release();

drop trigger if exists event_categories_release_guard on public.event_categories;
create trigger event_categories_release_guard
before insert or update of slug, label, active on public.event_categories
for each row
execute function public.guard_simple_master_label_release();

drop trigger if exists question_categories_release_guard on public.question_categories;
create trigger question_categories_release_guard
before insert or update of slug, label, active on public.question_categories
for each row
execute function public.guard_simple_master_label_release();

create or replace function public.guard_report_category_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.slug), '') is null or nullif(trim(new.label), '') is null then
    raise exception 'Report categories require slug and label.';
  end if;

  if new.severity not in ('low', 'medium', 'high', 'critical') then
    raise exception 'Report category severity must be low, medium, high, or critical.';
  end if;

  return new;
end;
$$;

drop trigger if exists report_categories_release_guard on public.report_categories;
create trigger report_categories_release_guard
before insert or update of slug, label, severity, active on public.report_categories
for each row
execute function public.guard_report_category_release();

create or replace function public.guard_safety_content_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.active = false then
    return new;
  end if;

  if nullif(trim(new.slug), '') is null
    or nullif(trim(new.title), '') is null
    or length(trim(coalesce(new.body, ''))) < 20 then
    raise exception 'Active safety content requires slug, title, and body.';
  end if;

  return new;
end;
$$;

drop trigger if exists safety_content_pages_release_guard on public.safety_content_pages;
create trigger safety_content_pages_release_guard
before insert or update of slug, title, body, active on public.safety_content_pages
for each row
execute function public.guard_safety_content_release();

create or replace function public.guard_membership_plan_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.slug), '') is null or nullif(trim(new.name), '') is null then
    raise exception 'Membership plans require slug and name.';
  end if;

  if new.active = true and (
    public.text_has_preview_marker(new.slug)
    or public.text_has_preview_marker(new.name)
    or public.text_has_preview_marker(new.description)
    or public.text_has_preview_marker(new.price_label)
  ) then
    raise exception 'Preview, demo, test, sample, or fake membership plans cannot be active in production.';
  end if;

  if new.active = true
    and new.slug <> 'free'
    and (
      coalesce(new.metadata->>'checkout_mode', '') <> 'live'
      or nullif(trim(coalesce(new.metadata->>'production_payment_provider', '')), '') is null
    ) then
    raise exception 'Active paid membership plans require live payment provider metadata.';
  end if;

  return new;
end;
$$;

drop trigger if exists membership_plans_release_guard on public.membership_plans;
create trigger membership_plans_release_guard
before insert or update of slug, name, description, price_label, active, metadata on public.membership_plans
for each row
execute function public.guard_membership_plan_release();

create or replace function public.guard_feature_flag_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(new.key), '') is null or nullif(trim(new.label), '') is null then
    raise exception 'Feature flags require key and label.';
  end if;

  if new.enabled = true
    and new.key in ('payments_enabled', 'push_delivery_enabled', 'story_video_uploads')
    and coalesce(new.metadata->>'production_ready', '') <> 'true' then
    raise exception 'This feature flag requires production_ready metadata before it can be enabled.';
  end if;

  return new;
end;
$$;

drop trigger if exists feature_flags_release_guard on public.feature_flags;
create trigger feature_flags_release_guard
before insert or update of key, label, enabled, metadata on public.feature_flags
for each row
execute function public.guard_feature_flag_release();

create or replace function public.guard_app_content_block_release()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.active = false then
    return new;
  end if;

  if nullif(trim(new.slug), '') is null
    or nullif(trim(new.area), '') is null
    or nullif(trim(new.title), '') is null
    or length(trim(coalesce(new.body, ''))) < 10 then
    raise exception 'Active app content blocks require slug, area, title, and body.';
  end if;

  if public.text_has_preview_marker(new.title)
    or public.text_has_preview_marker(new.body) then
    raise exception 'Active app content blocks cannot contain preview, demo, test, sample, or fake copy.';
  end if;

  return new;
end;
$$;

drop trigger if exists app_content_blocks_release_guard on public.app_content_blocks;
create trigger app_content_blocks_release_guard
before insert or update of slug, area, title, body, active on public.app_content_blocks
for each row
execute function public.guard_app_content_block_release();
