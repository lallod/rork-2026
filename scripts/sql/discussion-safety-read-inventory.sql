select jsonb_build_object(
  'counts', jsonb_build_object(
    'activeStories', (select count(*) from public.stories where deleted_at is null and status = 'approved' and expires_at > now()),
    'expiredStories', (select count(*) from public.stories where deleted_at is null and expires_at <= now()),
    'storyViews', (select count(*) from public.story_views),
    'storyReactions', (select count(*) from public.story_reactions),
    'questions', (select count(*) from public.questions where deleted_at is null),
    'anonymousQuestions', (select count(*) from public.questions where deleted_at is null and is_anonymous),
    'pendingQuestions', (select count(*) from public.questions where deleted_at is null and status = 'pending'),
    'answers', (select count(*) from public.answers where deleted_at is null),
    'pendingAnswers', (select count(*) from public.answers where deleted_at is null and status = 'pending'),
    'reports', (select count(*) from public.reports),
    'reportMediaAssets', (select count(*) from public.media_assets where bucket = 'reports-media' and deleted_at is null),
    'unattachedReportMediaAssets', (select count(*) from public.media_assets m where m.bucket = 'reports-media' and m.deleted_at is null
      and not exists (select 1 from public.reports r where m.id = any(coalesce(r.evidence_media_asset_ids, '{}'::uuid[]))))
  ),
  'questionAuthorColumn', jsonb_build_object(
    'memberSelect', has_column_privilege('authenticated', 'public.questions', 'author_id', 'SELECT'),
    'anonSelect', has_column_privilege('anon', 'public.questions', 'author_id', 'SELECT')
  ),
  'reportBucketPublic', (select public from storage.buckets where id = 'reports-media'),
  'tables', (select jsonb_agg(jsonb_build_object('table', c.relname, 'rowSecurity', c.relrowsecurity,
    'memberSelect', has_table_privilege('authenticated', c.oid, 'SELECT'),
    'anonSelect', has_table_privilege('anon', c.oid, 'SELECT')) order by c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('stories', 'story_views', 'story_reactions', 'questions', 'answers', 'answer_reactions', 'reports')),
  'policies', (select jsonb_agg(jsonb_build_object('table', tablename, 'name', policyname,
    'command', cmd, 'roles', roles, 'using', qual, 'check', with_check) order by tablename, policyname)
    from pg_policies where schemaname = 'public' and tablename in ('stories', 'story_views', 'story_reactions', 'questions', 'answers', 'answer_reactions', 'reports')),
  'constraints', (select jsonb_agg(jsonb_build_object('table', c.relname, 'name', con.conname,
    'definition', pg_get_constraintdef(con.oid)) order by c.relname, con.conname)
    from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('stories', 'story_views', 'story_reactions', 'questions', 'answers', 'answer_reactions', 'reports') and con.contype in ('p', 'u', 'c')),
  'triggers', (select jsonb_agg(jsonb_build_object('table', c.relname, 'name', t.tgname,
    'enabled', t.tgenabled, 'function', p.proname) order by c.relname, t.tgname)
    from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and c.relname in ('stories', 'story_views', 'story_reactions', 'questions', 'answers', 'answer_reactions', 'reports') and not t.tgisinternal)
) as inventory;
