import type { ServiceProvider } from "@/mocks/services";
import type { UserProfile } from "@/mocks/users";
import { isSameLiveUserId } from "@/lib/api/userIds";

export function isPublicServiceProvider(provider: ServiceProvider, profiles: UserProfile[], viewerId?: string) {
  if (!provider.ownerId) {
    return true;
  }

  if (viewerId && isSameLiveUserId(provider.ownerId, viewerId)) {
    return true;
  }

  const owner = profiles.find((profile) => isSameLiveUserId(profile.id, provider.ownerId));
  return !owner || (owner.role !== "admin" && owner.accountStatus !== "suspended");
}

export function filterPublicServiceProviders(providers: ServiceProvider[], profiles: UserProfile[], viewerId?: string) {
  return providers.filter((provider) => isPublicServiceProvider(provider, profiles, viewerId));
}
