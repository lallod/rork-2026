-- Replace the oversized interest catalogue with a concise Kurdish-first set.
-- Existing profile interest arrays are intentionally left untouched.

update public.profile_options
set active = false,
    updated_at = now()
where group_slug like 'interest_%';

update public.profile_option_groups
set active = false,
    updated_at = now()
where slug like 'interest_%';

insert into public.profile_option_groups (slug, label, description, sort_order, active, updated_at)
values
  ('interest_kurdish_culture', 'Kurdish culture', 'Core Kurdish culture, language, history and creative traditions.', 90, true, now()),
  ('interest_kurdish_food', 'Kurdish food', 'Recognizable Kurdish dishes and food traditions.', 100, true, now()),
  ('interest_kurdish_music_dance', 'Kurdish music & dance', 'Kurdish dance forms, vocal traditions, instruments and music styles.', 110, true, now()),
  ('interest_kurdish_artists', 'Kurdish artists', 'A concise cross-regional selection of recognizable Kurdish musicians.', 120, true, now()),
  ('interest_general', 'Everyday interests', 'A small set of broadly useful interests for matching and conversation.', 130, true, now())
on conflict (slug) do update set
  label = excluded.label,
  description = excluded.description,
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

insert into public.profile_options (group_slug, value, label, keywords, sort_order, active, metadata, updated_at)
values
  ('interest_kurdish_culture', 'newroz', 'Newroz', array['newroz','new year','spring'], 10, true, '{"icon":"flame"}'::jsonb, now()),
  ('interest_kurdish_culture', 'kurdish_language', 'Kurdish language', array['kurdish','kurmanji','sorani'], 20, true, '{"icon":"language"}'::jsonb, now()),
  ('interest_kurdish_culture', 'kurdish_history', 'Kurdish history', array['history','heritage'], 30, true, '{"icon":"history"}'::jsonb, now()),
  ('interest_kurdish_culture', 'kurdish_poetry', 'Kurdish poetry', array['poetry','literature'], 40, true, '{"icon":"book"}'::jsonb, now()),
  ('interest_kurdish_culture', 'traditional_clothing', 'Traditional clothing', array['kurdish clothes','fashion'], 50, true, '{"icon":"shirt"}'::jsonb, now()),
  ('interest_kurdish_culture', 'kurdish_cinema', 'Kurdish cinema', array['film','movies'], 60, true, '{"icon":"cinema"}'::jsonb, now()),

  ('interest_kurdish_food', 'dolma_yaprakh', 'Dolma / Yaprakh', array['dolma','yaprakh','yaprax'], 10, true, '{"icon":"food"}'::jsonb, now()),
  ('interest_kurdish_food', 'brinj_fasolya', 'Brinj û Fasolya', array['brinj u fasolya','brnj i fasolia','rice and beans'], 20, true, '{"icon":"food"}'::jsonb, now()),
  ('interest_kurdish_food', 'kutilk_kutilke', 'Kutilk / Kutilke', array['kutilk','kutilke'], 30, true, '{"icon":"food"}'::jsonb, now()),
  ('interest_kurdish_food', 'kubba_kube', 'Kubba / Kube', array['kubba','kube','kibbeh'], 40, true, '{"icon":"food"}'::jsonb, now()),
  ('interest_kurdish_food', 'kurdish_biryani', 'Kurdish biryani', array['biryani','biryanî','rice'], 50, true, '{"icon":"food"}'::jsonb, now()),
  ('interest_kurdish_food', 'kelane', 'Kelane', array['kelane','flatbread'], 60, true, '{"icon":"food"}'::jsonb, now()),

  ('interest_kurdish_music_dance', 'govend_halparke_shayi', 'Govend / Halparke / Shayi', array['govend','halparke','shayi','dance'], 10, true, '{"icon":"dance"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'delilo', 'Delîlo', array['delilo','dance'], 20, true, '{"icon":"dance"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'shexani', 'Şêxanî', array['shexani','sheikhani','dance'], 30, true, '{"icon":"dance"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'chopi', 'Çopî', array['chopi','dance'], 40, true, '{"icon":"dance"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'bablekan', 'Bablekan', array['bablekan','dance'], 50, true, '{"icon":"dance"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'dengbej_stran', 'Dengbêj & stran', array['dengbej','stran','storytelling','song'], 60, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'daf_tanbur_saz', 'Daf / tanbur / saz', array['daf','tanbur','saz','instruments'], 70, true, '{"icon":"music"}'::jsonb, now()),
  ('interest_kurdish_music_dance', 'kurdish_pop', 'Kurdish pop', array['pop','modern music'], 80, true, '{"icon":"music"}'::jsonb, now()),

  ('interest_kurdish_artists', 'sivan_perwer', 'Şivan Perwer', array['sivan perwer','bakur'], 10, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'aynur_dogan', 'Aynur Doğan', array['aynur dogan','bakur'], 20, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'ciwan_haco', 'Ciwan Haco', array['ciwan haco','rojava'], 30, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'mihemed_shexo', 'Mihemed Şêxo', array['mihemed shexo','rojava'], 40, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'hesen_zirek', 'Hesen Zîrek', array['hesen zirek','hasan zirak','rojhilat'], 50, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'naser_razzazi', 'Naser Razzazi', array['naser razzazi','rojhilat'], 60, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'ali_mardan', 'Ali Mardan', array['ali mardan','bashur'], 70, true, '{"icon":"microphone"}'::jsonb, now()),
  ('interest_kurdish_artists', 'chopy_fatah', 'Chopy Fatah', array['chopy fatah','bashur'], 80, true, '{"icon":"microphone"}'::jsonb, now()),

  ('interest_general', 'travel', 'Travel', array['travel','trips'], 10, true, '{"icon":"plane"}'::jsonb, now()),
  ('interest_general', 'coffee', 'Coffee', array['coffee','cafe'], 20, true, '{"icon":"coffee"}'::jsonb, now()),
  ('interest_general', 'fitness', 'Fitness', array['fitness','gym','training'], 30, true, '{"icon":"fitness"}'::jsonb, now()),
  ('interest_general', 'hiking_nature', 'Hiking & nature', array['hiking','nature','outdoors'], 40, true, '{"icon":"nature"}'::jsonb, now()),
  ('interest_general', 'reading', 'Reading', array['reading','books'], 50, true, '{"icon":"book"}'::jsonb, now()),
  ('interest_general', 'movies_series', 'Movies & series', array['movies','series','tv'], 60, true, '{"icon":"cinema"}'::jsonb, now()),
  ('interest_general', 'cooking', 'Cooking', array['cooking','food'], 70, true, '{"icon":"chef"}'::jsonb, now()),
  ('interest_general', 'photography', 'Photography', array['photography','camera'], 80, true, '{"icon":"camera"}'::jsonb, now()),
  ('interest_general', 'football', 'Football', array['football','soccer'], 90, true, '{"icon":"football"}'::jsonb, now()),
  ('interest_general', 'technology', 'Technology', array['technology','tech'], 100, true, '{"icon":"technology"}'::jsonb, now())
on conflict (group_slug, value) do update set
  label = excluded.label,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order,
  active = true,
  metadata = excluded.metadata,
  updated_at = now();
