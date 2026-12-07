export * from "./member-translation-chat-context-ports";
import colors from "../../rork-2026-main/expo/constants/colors";
export function useTheme() {
  return { colors: new URLSearchParams(location.search).get("theme") === "dark" ? colors.dark : colors.light };
}
