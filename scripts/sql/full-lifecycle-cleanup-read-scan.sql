select
  (
    select count(*)
    from auth.users
    where email like 'kurdish.designer+life-%@gmail.com'
      and nullif(raw_user_meta_data->>'qa_run_id', '') is not null
  ) as lifecycle_auth_users,
  (
    select count(*)
    from public.profiles p
    join auth.users u on u.id = p.user_id
    where u.email like 'kurdish.designer+life-%@gmail.com'
      and nullif(u.raw_user_meta_data->>'qa_run_id', '') is not null
  ) as lifecycle_profiles,
  (
    select count(*)
    from storage.objects o
    where o.name ~ '^[0-9a-f-]{36}/[0-9]{14}-[0-9a-f]{8}/'
      and not exists (select 1 from auth.users u where u.id::text = o.owner_id)
  ) as orphaned_lifecycle_storage_objects;
