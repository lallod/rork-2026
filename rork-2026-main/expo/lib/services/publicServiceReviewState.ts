import type { ServiceProvider } from "@/types/domain";
import type { LocalServiceReviewState } from "@/lib/services/localServiceReviewState";

function normalizeServiceTag(tag: string) {
  return `#${tag.toLowerCase().replace(/^#+/, "")}`;
}

function withServiceTag(provider: ServiceProvider, tag: string) {
  const normalizedTag = normalizeServiceTag(tag);
  const tags = provider.tags.some((item) => normalizeServiceTag(item) === normalizedTag)
    ? provider.tags
    : [...provider.tags, normalizedTag];
  return { ...provider, tags };
}

export function applyLocalServiceReviewStateToProviders(providers: ServiceProvider[], reviewState?: LocalServiceReviewState) {
  if (!reviewState) {
    return providers;
  }

  return providers.map((provider) => {
    const providerState = reviewState[provider.id];
    if (!providerState) {
      return provider;
    }

    let nextProvider = { ...provider };
    if (providerState.featured) {
      nextProvider = {
        ...withServiceTag(nextProvider, "featured"),
        featured: true,
      };
    }
    if (providerState.reviewed) {
      nextProvider = {
        ...withServiceTag(nextProvider, "reviewed"),
        adminReviewed: true,
      };
    }

    return nextProvider;
  });
}
