import { router } from "expo-router";

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const compactParams = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );
  const route = { pathname: "/messages/chat", params: compactParams } as never;
  const isWebOutsideMessages = typeof window !== "undefined" && !window.location.pathname.startsWith("/messages");

  if (options?.replace) {
    router.replace(route);
    return;
  }
  if (isWebOutsideMessages) {
    router.push("/messages");
    window.setTimeout(() => {
      router.push(route);
    }, 120);
    return;
  }
  router.push(route);
}
