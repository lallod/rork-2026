-- Artist names are not part of the public matching profile. Retiring the
-- catalogue entries makes the existing active-interest filter hide any old
-- selections without permanently deleting user history.

update public.profile_options
set active = false, updated_at = now()
where group_slug = 'interest_kurdish_artists';

update public.profile_option_groups
set active = false, updated_at = now()
where slug = 'interest_kurdish_artists';
