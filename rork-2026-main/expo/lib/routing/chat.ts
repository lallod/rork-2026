import { router } from "expo-router";
import { Platform } from "react-native";
import { buildChatRoute } from "@/lib/routing/params";

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const chatRoute = buildChatRoute(params);
  const route = (Platform.OS === "web" ? chatRoute.replace(/^\/messages\/chat/, "/chat-detail") : chatRoute) as never;

  if (options?.replace) {
    router.replace(route);
    return;
  }
  router.push(route);
}
