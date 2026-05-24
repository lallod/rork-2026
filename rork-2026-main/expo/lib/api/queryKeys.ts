export const queryKeys = {
  profiles: {
    live: ["profiles", "live"] as const,
    currentUser: ["current-user", "live"] as const,
    localCurrentUser: ["current-user", "local"] as const,
    detail: (userId: string) => ["profile", "live", userId] as const,
    social: (userId: string, mode: "followers" | "following") => ["profile-social", "live", userId, mode] as const,
    localFollows: (userId: string) => ["profile-social", "local-follows", userId] as const,
    localDatingActions: (userId: string) => ["profile-dating-actions", "local", userId] as const,
  },
  services: {
    providers: ["service-providers", "live"] as const,
    localDrafts: ["service-providers", "local-drafts"] as const,
    localAdminState: ["service-providers", "local-admin-state"] as const,
    provider: (providerId: string) => ["service-provider", "live", providerId] as const,
    reviews: (providerId: string) => ["service-provider-reviews", "live", providerId] as const,
    categories: ["service-categories", "live"] as const,
  },
  events: {
    live: ["events", "live"] as const,
    localDrafts: ["events", "local-drafts"] as const,
    detail: (eventId: string) => ["events", "live", eventId] as const,
    localRsvp: (userId: string, eventId: string) => ["events", "local-rsvp", userId, eventId] as const,
    localRsvps: (userId: string, eventIdsKey: string) => ["events", "local-rsvps", userId, eventIdsKey] as const,
  },
  questions: {
    live: ["questions", "live"] as const,
    localDrafts: ["questions", "local-drafts"] as const,
    detail: (questionId: string) => ["questions", "live", questionId] as const,
    answers: (questionId: string) => ["question-answers", "live", questionId] as const,
    localAnswers: (questionId: string) => ["question-answers", "local", questionId] as const,
    localAnswerCounts: ["question-answer-counts", "local"] as const,
  },
  feed: {
    live: ["feed", "live"] as const,
    detail: (postId: string) => ["feed-post", "live", postId] as const,
    localDrafts: ["feed", "local-drafts"] as const,
    comments: (postId: string) => ["feed-comments", "live", postId] as const,
    localComments: (postId: string) => ["feed-comments", "local", postId] as const,
    localCommentLikes: (userId: string, postId: string) => ["feed-comment-likes", "local", userId, postId] as const,
    localLike: (userId: string, postId: string) => ["feed-like", "local", userId, postId] as const,
    localLikes: (userId: string) => ["feed-likes", "local", userId] as const,
  },
  stories: {
    localDrafts: ["stories", "local-drafts"] as const,
    localLike: (userId: string, storyId: string) => ["story-like", "local", userId, storyId] as const,
  },
  saved: {
    live: (userId: string) => ["saved", "live", userId] as const,
    local: (userId: string) => ["saved", "local", userId] as const,
  },
  messages: {
    thread: (userId: string, recipientId: string) => ["messages", "live", userId, recipientId] as const,
    localThread: (userId: string, recipientId: string) => ["messages", "local", userId, recipientId] as const,
    conversations: (userId: string) => ["message-conversations", "live", userId] as const,
    requests: (userId: string) => ["message-requests", "live", userId] as const,
    localRequests: (userId: string) => ["message-requests", "local", userId] as const,
  },
  membership: {
    current: (userId: string, mode: "demo" | "live" = "live") => ["membership", mode, userId] as const,
  },
  settings: {
    preferences: (userId: string, mode: "demo" | "live" = "live") => ["settings-preferences", mode, userId] as const,
  },
  notifications: {
    live: (userId: string) => ["notifications", "live", userId] as const,
    local: (userId: string) => ["notifications", "local", userId] as const,
  },
  admin: {
    moderation: ["admin", "moderation", "live"] as const,
    moderationLocal: ["admin", "moderation", "local"] as const,
  },
};
