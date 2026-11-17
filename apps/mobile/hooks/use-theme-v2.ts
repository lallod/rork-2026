import { useColorScheme as useNativeColorScheme } from "react-native";
import { v2Gradients, v2Palette, v2Radius, v2Shadows, v2Spacing, v2Typography } from "@/constants/theme-v2";
import { useAppStore } from "@/store/app-store";

export function useThemeV2() {
  const systemScheme = useNativeColorScheme();
  const themeMode = useAppStore((state) => state.themeMode);
  const isDark = themeMode === "system" ? systemScheme !== "light" : themeMode === "dark";

  return {
    isDark,
    palette: v2Palette,
    gradients: v2Gradients,
    spacing: v2Spacing,
    radius: v2Radius,
    typography: v2Typography,
    shadows: v2Shadows,
    colors: {
      background: isDark ? v2Palette.ink : "#F3F4FB",
      backgroundElevated: isDark ? v2Palette.inkSoft : "#FFFFFF",
      panel: isDark ? "rgba(23,24,38,0.78)" : "rgba(255,255,255,0.82)",
      panelStrong: isDark ? "rgba(31,32,48,0.94)" : "rgba(255,255,255,0.94)",
      border: isDark ? "rgba(255,255,255,0.10)" : "rgba(11,11,18,0.08)",
      text: isDark ? v2Palette.white : "#121420",
      muted: isDark ? v2Palette.smoke : "#5C5F70",
      accent: v2Palette.coral,
      accentAlt: v2Palette.ice,
      success: v2Palette.success,
      danger: v2Palette.danger
    }
  };
}
