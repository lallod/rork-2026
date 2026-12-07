alter table public.questions
  alter column status set default 'pending';

alter table public.answers
  alter column status set default 'pending';

alter table public.service_offerings
  alter column status set default 'pending';

alter table public.service_reviews
  alter column status set default 'pending';
