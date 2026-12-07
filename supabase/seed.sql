insert into public.service_categories (id, name, slug, sort_order)
values
  ('00000000-0000-4000-8000-000000000101', 'Food and catering', 'food-catering', 10),
  ('00000000-0000-4000-8000-000000000102', 'Clothing and culture', 'clothing-culture', 20),
  ('00000000-0000-4000-8000-000000000103', 'Music and events', 'music-events', 30),
  ('00000000-0000-4000-8000-000000000104', 'Travel and guidance', 'travel-guidance', 40),
  ('00000000-0000-4000-8000-000000000105', 'Beauty and wedding', 'beauty-wedding', 50)
on conflict (slug) do update
set name = excluded.name,
    sort_order = excluded.sort_order,
    updated_at = now();

insert into public.service_category_options (slug, label, audience, icon, sort_order, active)
select slug, name, coalesce(audience, 'everyone'), icon, coalesce(sort_order, 0), true
from public.service_categories
on conflict (slug) do update
set label = excluded.label,
    audience = excluded.audience,
    icon = excluded.icon,
    sort_order = excluded.sort_order,
    active = excluded.active,
    updated_at = now();
