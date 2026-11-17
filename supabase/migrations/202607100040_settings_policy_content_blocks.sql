-- Production baseline content for settings help, guidelines, privacy, terms, and legal screens.

insert into public.app_content_blocks (slug, area, title, body, cta_label, cta_target, locale, active, sort_order, metadata)
values
  (
    'settings-help-baseline',
    'settings-help',
    'Help and support',
    'Use this area to manage your account, privacy, notifications, safety tools, and profile preferences. If something feels unsafe or incorrect, send a report from the relevant profile, post, message, service, event, or question so the admin team can review the right context.',
    'Open Safety Center',
    '/safety',
    'en',
    true,
    10,
    '{"source":"production_baseline","editable_in_admin":true}'::jsonb
  ),
  (
    'settings-guidelines-baseline',
    'settings-guidelines',
    'Community guidelines',
    'KurdLove is for respectful Kurdish dating, community, events, questions, and services. Be honest about who you are, use your own photos, respect boundaries, avoid harassment or hate, and do not use the app for scams, spam, impersonation, or unsafe services.',
    'Report a concern',
    '/report',
    'en',
    true,
    10,
    '{"source":"production_baseline","editable_in_admin":true}'::jsonb
  ),
  (
    'settings-privacy-baseline',
    'settings-privacy',
    'Privacy overview',
    'You control profile visibility, online status, read receipts, message permissions, blocked profiles, and hidden profiles from settings. Public app surfaces only show active launch-ready profiles and approved content, while private media is served through signed links instead of permanent public storage URLs.',
    'Review privacy settings',
    '/settings-detail?section=privacy',
    'en',
    true,
    10,
    '{"source":"production_baseline","editable_in_admin":true}'::jsonb
  ),
  (
    'settings-terms-baseline',
    'settings-terms',
    'Terms summary',
    'By using KurdLove, members agree to use the service lawfully, provide accurate account information, respect other members, and follow moderation decisions. Content or accounts can be limited, hidden, suspended, or removed when they violate safety, authenticity, payment, or community rules.',
    'Contact support',
    '/settings-detail?section=help',
    'en',
    true,
    10,
    '{"source":"production_baseline","editable_in_admin":true}'::jsonb
  ),
  (
    'settings-legal-baseline',
    'settings-legal',
    'Legal and moderation notices',
    'KurdLove may process reports, moderation records, profile verification records, account status, payment status, and safety signals to operate the service and protect members. Members remain responsible for their own offline decisions, service agreements, and event participation.',
    'Read safety guidance',
    '/settings-detail?section=guidelines',
    'en',
    true,
    10,
    '{"source":"production_baseline","editable_in_admin":true}'::jsonb
  )
on conflict (slug) do update set
  area = excluded.area,
  title = excluded.title,
  body = excluded.body,
  cta_label = excluded.cta_label,
  cta_target = excluded.cta_target,
  locale = excluded.locale,
  active = excluded.active,
  sort_order = excluded.sort_order,
  metadata = public.app_content_blocks.metadata || excluded.metadata,
  updated_at = now();
