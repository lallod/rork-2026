import { router } from "expo-router";

function preserveWebChatUrl(route: string) {
  if (typeof window === "undefined" || typeof window.history?.replaceState !== "function" || !route.includes("?")) {
    return;
  }

  window.setTimeout(() => {
    window.history.replaceState(window.history.state, "", route);
  }, 0);
}

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const compactParams = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );
  const query = new URLSearchParams(compactParams).toString();
  const route = query ? `/messages/chat?${query}` : "/messages/chat";
  const href = { pathname: "/messages/chat", params: compactParams };

  if (options?.replace) {
    router.replace(href as never);
    preserveWebChatUrl(route);
    return;
  }
  router.push(href as never);
  preserveWebChatUrl(route);
}
