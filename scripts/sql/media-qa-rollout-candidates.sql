with target_emails(email) as (
  values
    ('kurdish.designer+qa01@gmail.com'::text),
    ('kurdish.designer+qa02@gmail.com'::text)
), candidates as (
  select
    auth_user.id as user_id,
    lower(auth_user.email) as email,
    auth_user.email_confirmed_at is not null as email_confirmed,
    profile.display_name,
    profile.status::text as profile_status,
    profile.profile_visibility,
    profile.is_internal_test_account,
    profile.is_synthetic_user
  from target_emails target
  join auth.users auth_user on lower(auth_user.email) = target.email
  join public.profiles profile on profile.user_id = auth_user.id
  where profile.deleted_at is null
)
select
  candidate.*,
  count(photo.id)::integer as active_photo_count,
  count(photo.id) filter (
    where photo.media_asset_id is not null
      and (
        select count(distinct variant.kind)
        from public.media_variants variant
        where variant.media_asset_id = photo.media_asset_id
          and variant.deleted_at is null
      ) = 4
  )::integer as complete_v2_photo_count
from candidates candidate
left join public.profile_photos photo
  on photo.user_id = candidate.user_id
 and photo.deleted_at is null
group by
  candidate.user_id,
  candidate.email,
  candidate.email_confirmed,
  candidate.display_name,
  candidate.profile_status,
  candidate.profile_visibility,
  candidate.is_internal_test_account,
  candidate.is_synthetic_user
order by candidate.email;
