import { useColorScheme as useNativeColorScheme } from "react-native";
import { palette } from "@/constants/theme";
import { useAppStore } from "@/store/app-store";

export function useTheme() {
  const systemScheme = useNativeColorScheme();
  const themeMode = useAppStore((state) => state.themeMode);

  const isDark = themeMode === "system" ? systemScheme === "dark" : themeMode === "dark";

  return {
    isDark,
    colors: {
      background: isDark ? palette.darkBg : palette.sandSoft,
      card: isDark ? palette.darkCard : "#FFFFFF",
      text: isDark ? palette.darkText : palette.text,
      muted: isDark ? palette.darkMuted : palette.textMuted,
      accent: palette.clay,
      accentAlt: palette.teal,
      border: isDark ? "rgba(255,255,255,0.08)" : palette.line
    }
  };
}
