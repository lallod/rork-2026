export const queryKeys = {
  profiles: {
    live: ["profiles", "live"] as const,
    currentUser: ["current-user", "live"] as const,
  },
  services: {
    providers: ["service-providers", "live"] as const,
    provider: (providerId: string) => ["service-provider", "live", providerId] as const,
    reviews: (providerId: string) => ["service-provider-reviews", "live", providerId] as const,
    categories: ["service-categories", "live"] as const,
  },
  events: {
    live: ["events", "live"] as const,
    detail: (eventId: string) => ["events", "live", eventId] as const,
  },
  feed: {
    live: ["feed", "live"] as const,
    localDrafts: ["feed", "local-drafts"] as const,
    comments: (postId: string) => ["feed-comments", "live", postId] as const,
  },
  messages: {
    thread: (recipientId: string) => ["messages", "live", recipientId] as const,
    conversations: (userId: string) => ["message-conversations", "live", userId] as const,
    requests: ["message-requests", "live"] as const,
  },
  membership: {
    current: ["membership", "live"] as const,
  },
  settings: {
    preferences: ["settings-preferences", "live"] as const,
  },
  notifications: {
    live: ["notifications", "live"] as const,
  },
  admin: {
    moderation: ["admin", "moderation", "live"] as const,
  },
};
