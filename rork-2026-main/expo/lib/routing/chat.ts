import { router } from "expo-router";

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const compactParams = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );

  const route = { pathname: "/(tabs)/messages/chat", params: compactParams } as never;
  if (options?.replace) {
    router.replace(route);
    return;
  }
  router.push(route);
}
