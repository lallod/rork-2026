import { useTheme as baseTheme } from "./member-translation-previews-ports";
export * from "./member-translation-previews-ports";
export { default } from "./member-translation-previews-ports";
export { Image } from "react-native";
export function useTheme() {
  const { colors } = baseTheme();
  return { colors: { ...colors, textSecondary: colors.mutedForeground, primaryButtonText: "#ffffff" } };
}
