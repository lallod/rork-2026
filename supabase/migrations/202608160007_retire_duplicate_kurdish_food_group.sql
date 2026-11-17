-- Kurdish dishes now live in the curated interest catalogue. Retire the old
-- dedicated favorite-food choices while preserving historical member answers.

update public.profile_option_groups
set active = false,
    description = 'Retired from member profiles; Kurdish dishes are managed as interests.',
    updated_at = now()
where slug = 'kurdish_food';

update public.profile_options
set active = false,
    updated_at = now()
where group_slug = 'kurdish_food';
