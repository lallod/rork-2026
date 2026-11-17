-- Structured report categories for moderation quality.

alter table public.reports
  add column if not exists category text not null default 'other',
  add column if not exists severity text not null default 'medium',
  add column if not exists target_snapshot jsonb not null default '{}';

do $$
begin
  alter table public.reports
    add constraint reports_category_allowed check (
      category in (
        'fake_profile',
        'harassment',
        'scam',
        'underage',
        'hate_or_discrimination',
        'sexual_content',
        'threats_or_violence',
        'spam',
        'inappropriate_content',
        'other'
      )
    );
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter table public.reports
    add constraint reports_severity_allowed check (severity in ('low', 'medium', 'high', 'critical'));
exception
  when duplicate_object then null;
end $$;

create index if not exists reports_category_status_idx
  on public.reports(category, status, created_at desc);

create index if not exists reports_target_idx
  on public.reports(target_type, target_id, created_at desc);
