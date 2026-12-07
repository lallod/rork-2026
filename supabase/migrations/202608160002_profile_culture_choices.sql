-- Expand Kurdish identity choices, keep homeland connection optional, and hide
-- the retired values/Newroz prompts without deleting existing member answers.

insert into public.profile_option_groups (slug, label, description, sort_order, active, updated_at)
values
  ('tribe', 'Tribe / family identity', 'Optional searchable Kurdish tribe or family identity.', 30, true, now()),
  ('dialect', 'Kurdish dialects', 'Members may choose every Kurdish dialect or variety they use.', 60, true, now()),
  ('homeland_connection', 'Connection to homeland', 'Optional fixed choices about connection to Kurdistan.', 95, true, now()),
  ('language', 'Other languages', 'Languages commonly used across Kurdish homelands and diaspora communities.', 110, true, now()),
  ('kurdish_music', 'Kurdish music styles', 'Music styles only, not artist names.', 150, true, now())
on conflict (slug) do update set
  label = excluded.label,
  description = excluded.description,
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

update public.profile_options
set active = false,
    updated_at = now()
where group_slug in ('tribe', 'dialect', 'homeland_connection', 'language', 'kurdish_music', 'kurdish_values');

update public.profile_option_groups
set active = false,
    description = 'Retired from member onboarding and public profiles; historical answers are preserved.',
    updated_at = now()
where slug = 'kurdish_values';

insert into public.profile_options (group_slug, value, label, keywords, sort_order, active, updated_at)
values
  ('dialect', 'Kurmanji', 'Kurmanji', array['kurmanci','northern kurdish'], 10, true, now()),
  ('dialect', 'Badini / Behdini', 'Badini / Behdini', array['bahdini','behdini','badinani'], 20, true, now()),
  ('dialect', 'Sorani', 'Sorani', array['central kurdish'], 30, true, now()),
  ('dialect', 'Mukri / Mukriyani', 'Mukri / Mukriyani', array['mukri','mukriyani'], 40, true, now()),
  ('dialect', 'Hawleri', 'Hawleri', array['hewleri','erbil'], 50, true, now()),
  ('dialect', 'Silemani', 'Silemani', array['slemani','sulaymaniyah'], 60, true, now()),
  ('dialect', 'Germiyani', 'Germiyani', array['garmiyani'], 70, true, now()),
  ('dialect', 'Zazaki / Kirmancki / Dimili', 'Zazaki / Kirmancki / Dimili', array['zaza','kirdki'], 80, true, now()),
  ('dialect', 'Gorani / Hawrami', 'Gorani / Hawrami', array['hewrami','awrami'], 90, true, now()),
  ('dialect', 'Southern Kurdish / Pehlewani', 'Southern Kurdish / Pehlewani', array['southern kurdish','pehlewani'], 100, true, now()),
  ('dialect', 'Kalhori / Kelhuri', 'Kalhori / Kelhuri', array['kalhori','kelhuri'], 110, true, now()),
  ('dialect', 'Kirmashani', 'Kirmashani', array['kermanshahi','kermashani'], 120, true, now()),
  ('dialect', 'Feyli', 'Feyli', array['faili','fayli'], 130, true, now()),
  ('dialect', 'Laki', 'Laki', array['lak'], 140, true, now()),
  ('dialect', 'Learning Kurdish', 'Learning Kurdish', array['learner'], 150, true, now()),
  ('dialect', 'Other Kurdish variety', 'Other Kurdish variety', array['other','not listed'], 160, true, now()),
  ('dialect', 'Prefer not to say', 'Prefer not to say', array['private'], 170, true, now()),

  ('tribe', 'Barzani', 'Barzani', '{}', 10, true, now()),
  ('tribe', 'Jaff', 'Jaff', array['jaf'], 20, true, now()),
  ('tribe', 'Herki / Harki', 'Herki / Harki', array['harki'], 30, true, now()),
  ('tribe', 'Surchi', 'Surchi', array['surci'], 40, true, now()),
  ('tribe', 'Zebari / Zibari', 'Zebari / Zibari', array['zibari'], 50, true, now()),
  ('tribe', 'Doski', 'Doski', '{}', 60, true, now()),
  ('tribe', 'Bradosti / Baradust', 'Bradosti / Baradust', array['bradosti','baradust'], 70, true, now()),
  ('tribe', 'Khoshnaw', 'Khoshnaw', array['xoshnaw'], 80, true, now()),
  ('tribe', 'Gardi / Gerdi', 'Gardi / Gerdi', array['gerdi'], 90, true, now()),
  ('tribe', 'Mzuri', 'Mzuri', array['mizuri'], 100, true, now()),
  ('tribe', 'Rekani', 'Rekani', '{}', 110, true, now()),
  ('tribe', 'Sindi', 'Sindi', '{}', 120, true, now()),
  ('tribe', 'Berwari', 'Berwari', '{}', 130, true, now()),
  ('tribe', 'Ako', 'Ako', '{}', 140, true, now()),
  ('tribe', 'Dizayi', 'Dizayi', array['dezayi'], 150, true, now()),
  ('tribe', 'Piran', 'Piran', '{}', 160, true, now()),
  ('tribe', 'Zarari', 'Zarari', '{}', 170, true, now()),
  ('tribe', 'Bajalan', 'Bajalan', array['bajelan'], 180, true, now()),
  ('tribe', 'Kakai', 'Kakai', array['yarsani'], 190, true, now()),
  ('tribe', 'Barzinji', 'Barzinji', array['berzinji'], 200, true, now()),
  ('tribe', 'Talabani', 'Talabani', '{}', 210, true, now()),
  ('tribe', 'Jabbari', 'Jabbari', '{}', 220, true, now()),
  ('tribe', 'Zangana', 'Zangana', '{}', 230, true, now()),
  ('tribe', 'Shekak / Shikak', 'Shekak / Shikak', array['shikak'], 240, true, now()),
  ('tribe', 'Milli', 'Milli', '{}', 250, true, now()),
  ('tribe', 'Milan', 'Milan', '{}', 260, true, now()),
  ('tribe', 'Zilan', 'Zilan', '{}', 270, true, now()),
  ('tribe', 'Celali', 'Celali', array['jalali'], 280, true, now()),
  ('tribe', 'Reshwan / Reshiyan', 'Reshwan / Reshiyan', array['reshwan','resiyan'], 290, true, now()),
  ('tribe', 'Hasanan', 'Hasanan', '{}', 300, true, now()),
  ('tribe', 'Miran', 'Miran', '{}', 310, true, now()),
  ('tribe', 'Sipki', 'Sipki', '{}', 320, true, now()),
  ('tribe', 'Heverkan', 'Heverkan', array['haverkan'], 330, true, now()),
  ('tribe', 'Berazi', 'Berazi', array['barazi'], 340, true, now()),
  ('tribe', 'Canbeg / Canbegan', 'Canbeg / Canbegan', array['canbegan','janbeg'], 350, true, now()),
  ('tribe', 'Bruki', 'Bruki', '{}', 360, true, now()),
  ('tribe', 'Mukri', 'Mukri', array['mokri'], 370, true, now()),
  ('tribe', 'Mangur', 'Mangur', array['mangour'], 380, true, now()),
  ('tribe', 'Dehbokri', 'Dehbokri', array['dehbukri'], 390, true, now()),
  ('tribe', 'Mamash', 'Mamash', '{}', 400, true, now()),
  ('tribe', 'Malkari', 'Malkari', '{}', 410, true, now()),
  ('tribe', 'Zerza', 'Zerza', '{}', 420, true, now()),
  ('tribe', 'Kalhor', 'Kalhor', '{}', 430, true, now()),
  ('tribe', 'Guran', 'Guran', array['goran'], 440, true, now()),
  ('tribe', 'Feyli identity', 'Feyli identity', array['faili','fayli'], 450, true, now()),
  ('tribe', 'No tribe / family identity', 'No tribe / family identity', array['none','no tribe'], 460, true, now()),
  ('tribe', 'Not listed', 'Not listed', array['other'], 470, true, now()),
  ('tribe', 'Prefer not to say', 'Prefer not to say', array['private'], 480, true, now()),

  ('language', 'English', 'English', '{}', 10, true, now()),
  ('language', 'Arabic', 'Arabic', '{}', 20, true, now()),
  ('language', 'Turkish', 'Turkish', '{}', 30, true, now()),
  ('language', 'Persian / Farsi', 'Persian / Farsi', array['persian','farsi'], 40, true, now()),
  ('language', 'Norwegian', 'Norwegian', array['norsk'], 50, true, now()),
  ('language', 'Swedish', 'Swedish', array['svenska'], 60, true, now()),
  ('language', 'Danish', 'Danish', array['dansk'], 70, true, now()),
  ('language', 'Finnish', 'Finnish', array['suomi'], 80, true, now()),
  ('language', 'Icelandic', 'Icelandic', array['islenska'], 90, true, now()),
  ('language', 'German', 'German', array['deutsch'], 100, true, now()),
  ('language', 'French', 'French', array['francais'], 110, true, now()),
  ('language', 'Dutch', 'Dutch', array['nederlands'], 120, true, now()),
  ('language', 'Italian', 'Italian', array['italiano'], 130, true, now()),
  ('language', 'Spanish', 'Spanish', array['espanol'], 140, true, now()),
  ('language', 'Portuguese', 'Portuguese', array['portugues'], 150, true, now()),
  ('language', 'Greek', 'Greek', '{}', 160, true, now()),
  ('language', 'Russian', 'Russian', '{}', 170, true, now()),
  ('language', 'Ukrainian', 'Ukrainian', '{}', 180, true, now()),
  ('language', 'Polish', 'Polish', '{}', 190, true, now()),
  ('language', 'Romanian', 'Romanian', '{}', 200, true, now()),
  ('language', 'Bulgarian', 'Bulgarian', '{}', 210, true, now()),
  ('language', 'Czech', 'Czech', '{}', 220, true, now()),
  ('language', 'Slovak', 'Slovak', '{}', 230, true, now()),
  ('language', 'Hungarian', 'Hungarian', '{}', 240, true, now()),
  ('language', 'Armenian', 'Armenian', '{}', 250, true, now()),
  ('language', 'Azerbaijani', 'Azerbaijani', array['azeri'], 260, true, now()),
  ('language', 'Georgian', 'Georgian', '{}', 270, true, now()),
  ('language', 'Hebrew', 'Hebrew', '{}', 280, true, now()),
  ('language', 'Syriac / Aramaic', 'Syriac / Aramaic', array['syriac','aramaic'], 290, true, now()),
  ('language', 'Another language', 'Another language', array['other','not listed'], 300, true, now()),

  ('kurdish_music', 'Kurdish pop', 'Kurdish pop', array['pop','modern'], 10, true, now()),
  ('kurdish_music', 'Halparke / Shayi / Govend', 'Halparke / Shayi / Govend', array['halparke','shayi','govend','dance'], 20, true, now()),
  ('kurdish_music', 'Romantic / love songs', 'Romantic / love songs', array['romantic','love'], 30, true, now()),
  ('kurdish_music', 'Kurdish bands', 'Kurdish bands', array['band','group'], 40, true, now()),
  ('kurdish_music', 'Kurdish classical', 'Kurdish classical', array['classical','classic'], 50, true, now()),
  ('kurdish_music', 'Traditional / folk', 'Traditional / folk', array['traditional','folk'], 60, true, now()),
  ('kurdish_music', 'Dengbej / storytelling', 'Dengbej / storytelling', array['dengbej','storytelling'], 70, true, now()),
  ('kurdish_music', 'Stranbej / vocal', 'Stranbej / vocal', array['stranbej','singer','vocal'], 80, true, now()),
  ('kurdish_music', 'Instrumental', 'Instrumental', '{}', 90, true, now()),
  ('kurdish_music', 'Daf / tanbur / saz', 'Daf / tanbur / saz', array['daf','tanbur','saz'], 100, true, now()),
  ('kurdish_music', 'Wedding music', 'Wedding music', array['wedding'], 110, true, now()),
  ('kurdish_music', 'Kurdish rap / hip-hop', 'Kurdish rap / hip-hop', array['rap','hip hop'], 120, true, now()),
  ('kurdish_music', 'Kurdish rock', 'Kurdish rock', array['rock'], 130, true, now()),
  ('kurdish_music', 'Kurdish electronic', 'Kurdish electronic', array['electronic','edm'], 140, true, now()),
  ('kurdish_music', 'Acoustic', 'Acoustic', '{}', 150, true, now()),
  ('kurdish_music', 'Religious / spiritual', 'Religious / spiritual', array['religious','spiritual'], 160, true, now()),
  ('kurdish_music', 'Contemporary fusion', 'Contemporary fusion', array['fusion','contemporary'], 170, true, now()),

  ('homeland_connection', 'I live in Kurdistan', 'I live in Kurdistan', array['live','home'], 10, true, now()),
  ('homeland_connection', 'I grew up in Kurdistan', 'I grew up in Kurdistan', array['grew up','childhood'], 20, true, now()),
  ('homeland_connection', 'My close family lives there', 'My close family lives there', array['family'], 30, true, now()),
  ('homeland_connection', 'I visit often', 'I visit often', array['visit','often'], 40, true, now()),
  ('homeland_connection', 'I visit sometimes', 'I visit sometimes', array['visit','sometimes'], 50, true, now()),
  ('homeland_connection', 'I want to reconnect', 'I want to reconnect', array['reconnect'], 60, true, now()),
  ('homeland_connection', 'I have not visited yet', 'I have not visited yet', array['not visited'], 70, true, now()),
  ('homeland_connection', 'It is not important to me', 'It is not important to me', array['not important','optional'], 80, true, now()),
  ('homeland_connection', 'Prefer not to say', 'Prefer not to say', array['private'], 90, true, now())
on conflict (group_slug, value) do update set
  label = excluded.label,
  keywords = excluded.keywords,
  sort_order = excluded.sort_order,
  active = true,
  updated_at = now();

create or replace function public.public_profile_culture(target_user_ids uuid[])
returns table(
  user_id uuid,
  region public.kurdish_region,
  hometown text,
  dialect text,
  tribe text,
  traditional_dance text[],
  favorite_kurdish_food text[],
  favorite_kurdish_music text[],
  kurdish_values text[],
  kurdish_heroes text[],
  mother_tongue_level text,
  other_languages text[],
  diaspora_generation text,
  newroz_celebration text,
  connection_to_homeland text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    culture.user_id,
    culture.region,
    culture.hometown,
    coalesce(nullif(array_to_string(culture.dialects, ', '), ''), culture.dialect) as dialect,
    culture.tribe,
    culture.traditional_dance,
    culture.favorite_kurdish_food,
    culture.favorite_kurdish_music,
    culture.kurdish_values,
    culture.kurdish_heroes,
    culture.mother_tongue_level,
    culture.other_languages,
    culture.diaspora_generation,
    culture.newroz_celebration,
    culture.connection_to_homeland
  from public.kurdish_culture_info culture
  where auth.uid() is not null
    and culture.user_id = any(coalesce(target_user_ids, array[]::uuid[]))
    and public.can_view_public_profile(culture.user_id);
$$;
