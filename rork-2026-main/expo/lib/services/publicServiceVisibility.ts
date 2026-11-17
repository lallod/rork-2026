import type { ServiceProvider } from "@/types/domain";
import type { UserProfile } from "@/types/domain";
import { isSameLiveUserId } from "@/lib/api/userIds";

type ViewerIdInput = string | string[] | undefined;

function getViewerIds(viewerId?: ViewerIdInput) {
  return (Array.isArray(viewerId) ? viewerId : [viewerId]).filter(Boolean) as string[];
}

export function isPublicServiceProvider(provider: ServiceProvider, profiles: UserProfile[], viewerId?: ViewerIdInput) {
  if (!provider.ownerId) {
    return true;
  }

  if (getViewerIds(viewerId).some((id) => isSameLiveUserId(provider.ownerId, id))) {
    return true;
  }

  const owner = profiles.find((profile) => isSameLiveUserId(profile.id, provider.ownerId));
  return !owner || (owner.role !== "admin" && (!owner.accountStatus || owner.accountStatus === "active"));
}

export function filterPublicServiceProviders(providers: ServiceProvider[], profiles: UserProfile[], viewerId?: ViewerIdInput) {
  return providers.filter((provider) => isPublicServiceProvider(provider, profiles, viewerId));
}
