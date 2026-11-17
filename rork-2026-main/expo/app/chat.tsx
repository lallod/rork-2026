import { Redirect, useLocalSearchParams } from "expo-router";

export default function LegacyChatScreen() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const hasChatParams = Object.keys(params).length > 0;

  if (hasChatParams) {
    return <Redirect href={{ pathname: "/chat-detail", params } as never} />;
  }

  return <Redirect href="/messages" />;
}
