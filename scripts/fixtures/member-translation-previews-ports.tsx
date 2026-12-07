import React from "react";
import { Image } from "react-native";
import { useTheme as baseTheme } from "./member-translation-fields-ports";
export * from "./member-translation-fields-ports";
export const navigation: unknown[] = [];
export const router = { push: (route: unknown) => navigation.push(route) };
export const ImpactFeedbackStyle = { Light: "light" };
export const impactAsync = async () => {};
export function useTheme() {
  const { colors } = baseTheme();
  const dark = new URLSearchParams(location.search).get("theme") === "dark";
  return { colors: { ...colors, card: dark ? "#19251e" : "#ffffff", cardBorder: colors.border,
    secondary: dark ? "#25372c" : "#eef3ef", info: "#3181bf", accent: "#bd5149", success: "#28865c",
    warning: "#a77513", gold: "#f2c84b", onlineGreen: "#56bb82" } };
}
export default function Media({ uri, style }: { uri?: string; style: any }) {
  return <Image testID="preview-media" source={{ uri: uri || "/photo.png" }} style={style} resizeMode="cover" />;
}
