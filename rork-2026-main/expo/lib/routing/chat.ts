import { router } from "expo-router";
import { buildChatRoute } from "@/lib/routing/params";
import * as Crypto from "expo-crypto";
import { hasChatComposerContext } from "@/lib/messages/chatComposerContext";

export function openChat(params: Record<string, string | undefined>, options?: { replace?: boolean }) {
  const chatRoute = buildChatRoute(hasChatComposerContext(params)
    ? { ...params, shareIntentId: Crypto.randomUUID() } : params);
  const route = chatRoute as never;

  if (options?.replace) {
    router.replace(route);
    return;
  }
  router.push(route);
}
