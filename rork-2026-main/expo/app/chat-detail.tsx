import { useEffect, useMemo } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";

import { buildChatRoute } from "@/lib/routing/params";
import { mockConversations } from "@/mocks/conversations";

function normalizeLegacyChatParams(params: Record<string, string | string[]>) {
  const normalized = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])
  );

  if (!normalized.userId) {
    const legacyThreadId = normalized.matchId ?? normalized.conversationId;
    const conversation = mockConversations.find((item, index) => (
      item.id === legacyThreadId
      || item.userId === legacyThreadId
      || `match-${index + 1}` === legacyThreadId
    ));

    if (conversation) {
      normalized.userId = conversation.userId;
      normalized.userName = normalized.userName ?? conversation.userName;
    }
  }

  return normalized;
}

export default function LegacyChatDetailScreen() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const normalizedParams = useMemo(
    () => normalizeLegacyChatParams(params),
    [params],
  );
  const route = useMemo(() => buildChatRoute(normalizedParams), [normalizedParams]);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.history?.replaceState === "function") {
      window.setTimeout(() => {
        window.history.replaceState(window.history.state, "", route);
      }, 80);
    }
  }, [route]);

  return <Redirect href={{ pathname: "/messages/chat", params: normalizedParams } as never} />;
}
