export function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

export function buildChatRoute(params: Record<string, string | undefined>) {
  const query = Object.entries(params)
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");

  return query ? `/messages/chat?${query}` : "/messages/chat";
}
