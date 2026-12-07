-- Content ownership and parent relationships are immutable for client updates.

drop trigger if exists media_assets_identity_immutable_guard on public.media_assets;
create trigger media_assets_identity_immutable_guard
before update of owner_id, bucket, storage_path on public.media_assets
for each row
execute function public.guard_activity_identity_immutable('owner_id', 'bucket', 'storage_path');

drop trigger if exists profile_photos_identity_immutable_guard on public.profile_photos;
create trigger profile_photos_identity_immutable_guard
before update of user_id, media_asset_id on public.profile_photos
for each row
execute function public.guard_activity_identity_immutable('user_id', 'media_asset_id');

drop trigger if exists posts_identity_immutable_guard on public.posts;
create trigger posts_identity_immutable_guard
before update of author_id on public.posts
for each row
execute function public.guard_activity_identity_immutable('author_id');

drop trigger if exists post_media_identity_immutable_guard on public.post_media;
create trigger post_media_identity_immutable_guard
before update of post_id, media_asset_id on public.post_media
for each row
execute function public.guard_activity_identity_immutable('post_id', 'media_asset_id');

drop trigger if exists stories_identity_immutable_guard on public.stories;
create trigger stories_identity_immutable_guard
before update of author_id, media_asset_id on public.stories
for each row
execute function public.guard_activity_identity_immutable('author_id', 'media_asset_id');

drop trigger if exists questions_identity_immutable_guard on public.questions;
create trigger questions_identity_immutable_guard
before update of author_id on public.questions
for each row
execute function public.guard_activity_identity_immutable('author_id');

drop trigger if exists events_identity_immutable_guard on public.events;
create trigger events_identity_immutable_guard
before update of organizer_id, cover_media_asset_id on public.events
for each row
execute function public.guard_activity_identity_immutable('organizer_id', 'cover_media_asset_id');

drop trigger if exists service_providers_identity_immutable_guard on public.service_providers;
create trigger service_providers_identity_immutable_guard
before update of owner_id on public.service_providers
for each row
execute function public.guard_activity_identity_immutable('owner_id');

drop trigger if exists services_identity_immutable_guard on public.services;
create trigger services_identity_immutable_guard
before update of provider_id on public.services
for each row
execute function public.guard_activity_identity_immutable('provider_id');

drop trigger if exists service_offerings_identity_immutable_guard on public.service_offerings;
create trigger service_offerings_identity_immutable_guard
before update of provider_id, service_id on public.service_offerings
for each row
execute function public.guard_activity_identity_immutable('provider_id', 'service_id');

drop trigger if exists service_gallery_identity_immutable_guard on public.service_gallery;
create trigger service_gallery_identity_immutable_guard
before update of service_id, media_asset_id on public.service_gallery
for each row
execute function public.guard_activity_identity_immutable('service_id', 'media_asset_id');

drop trigger if exists service_listings_identity_immutable_guard on public.service_listings;
create trigger service_listings_identity_immutable_guard
before update of provider_id, payment_transaction_id on public.service_listings
for each row
execute function public.guard_activity_identity_immutable('provider_id', 'payment_transaction_id');
