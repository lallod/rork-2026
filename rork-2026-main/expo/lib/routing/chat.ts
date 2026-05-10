import { router } from "expo-router";
import { Platform } from "react-native";
import { buildChatRoute } from "@/lib/routing/params";

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const compactParams = Object.fromEntries(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))
  );

  if (Platform.OS === "web") {
    window.location.assign(buildChatRoute(compactParams));
    return;
  }

  const route = { pathname: "/(tabs)/messages/chat", params: compactParams } as never;
  if (options?.replace) {
    router.replace(route);
    return;
  }
  router.push(route);
}
