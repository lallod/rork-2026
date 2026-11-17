import { useMemo } from "react";
import { Redirect, useLocalSearchParams } from "expo-router";

import { buildChatRoute } from "@/lib/routing/params";

function normalizeLegacyChatParams(params: Record<string, string | string[]>) {
  const normalized = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])
  );
  const legacyName = normalized.userName ?? normalized.name ?? normalized.displayName ?? normalized.recipientName;
  if (legacyName && !normalized.userName) {
    normalized.userName = legacyName;
  }
  if (normalized.recipientId && !normalized.userId) {
    normalized.userId = normalized.recipientId;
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

  return <Redirect href={route as never} />;
}
