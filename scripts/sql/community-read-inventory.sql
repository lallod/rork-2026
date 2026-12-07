select jsonb_build_object(
  'counts', jsonb_build_object(
    'events', (select count(*) from public.events where deleted_at is null),
    'rsvps', (select count(*) from public.event_rsvps),
    'goingRsvps', (select count(*) from public.event_rsvps where status = 'going'),
    'otherRsvpStatuses', (select count(*) from public.event_rsvps where status <> 'going'),
    'comments', (select count(*) from public.post_comments where deleted_at is null),
    'reviews', (select count(*) from public.service_reviews),
    'pendingReviews', (select count(*) from public.service_reviews where status = 'pending' and deleted_at is null),
    'deletedReviews', (select count(*) from public.service_reviews where deleted_at is not null),
    'activeBlocks', (select count(*) from public.blocks where deleted_at is null)
  ),
  'tables', (select jsonb_agg(jsonb_build_object('table', c.relname,
    'rowSecurity', c.relrowsecurity, 'forceRowSecurity', c.relforcerowsecurity,
    'memberSelect', has_table_privilege('authenticated', c.oid, 'SELECT'),
    'anonSelect', has_table_privilege('anon', c.oid, 'SELECT')) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('event_rsvps', 'post_comments', 'service_reviews')),
  'policies', (select jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname,
    'command', cmd, 'roles', roles, 'using', qual, 'check', with_check) order by tablename, policyname)
    from pg_policies where schemaname = 'public' and tablename in ('event_rsvps', 'post_comments', 'service_reviews')),
  'constraints', (select jsonb_agg(jsonb_build_object('table', c.relname, 'name', con.conname,
    'definition', pg_get_constraintdef(con.oid)) order by c.relname, con.conname)
    from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('event_rsvps', 'post_comments', 'service_reviews') and con.contype in ('p', 'u', 'c')),
  'triggers', (select jsonb_agg(jsonb_build_object('table', c.relname, 'name', t.tgname,
    'enabled', t.tgenabled, 'function', p.proname) order by c.relname, t.tgname)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and c.relname in ('event_rsvps', 'post_comments', 'service_reviews') and not t.tgisinternal)
) as inventory;
