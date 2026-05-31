import type { ServiceProvider } from "@/mocks/services";
import type { LocalServiceAdminState } from "@/lib/services/localServiceAdminState";

function normalizeAdminTag(tag: string) {
  return `#${tag.toLowerCase().replace(/^#+/, "")}`;
}

function withAdminTag(provider: ServiceProvider, tag: string) {
  const normalizedTag = normalizeAdminTag(tag);
  const tags = provider.tags.some((item) => normalizeAdminTag(item) === normalizedTag)
    ? provider.tags
    : [...provider.tags, normalizedTag];
  return { ...provider, tags };
}

export function applyLocalServiceAdminStateToProviders(providers: ServiceProvider[], adminState?: LocalServiceAdminState) {
  if (!adminState) {
    return providers;
  }

  return providers.map((provider) => {
    const providerState = adminState[provider.id];
    if (!providerState) {
      return provider;
    }

    let nextProvider = { ...provider };
    if (providerState.featured) {
      nextProvider = {
        ...withAdminTag(nextProvider, "featured"),
        featured: true,
      };
    }
    if (providerState.reviewed) {
      nextProvider = {
        ...withAdminTag(nextProvider, "reviewed"),
        adminReviewed: true,
      };
    }

    return nextProvider;
  });
}
