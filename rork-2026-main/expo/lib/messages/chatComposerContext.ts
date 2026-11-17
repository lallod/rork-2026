export const ONE_TIME_CHAT_PARAM_KEYS = [
  "draftMessage", "sharedServiceId", "sharedServiceName", "sharedServiceImage",
  "sharedEventId", "sharedEventName", "sharedEventImage", "sharedProfileId",
  "sharedProfileName", "sharedProfileImage", "sharedPostId", "sharedPostName", "sharedPostImage",
] as const;

export function hasChatComposerContext(params: Record<string, string | undefined>) {
  return ONE_TIME_CHAT_PARAM_KEYS.some(key => Boolean(params[key]));
}

export function chatComposerContextKey(parts: (string | undefined)[], intentId?: string) {
  // Keep legacy scopes byte-identical so existing drafts remain recoverable.
  return JSON.stringify(intentId ? [...parts, intentId] : parts);
}
