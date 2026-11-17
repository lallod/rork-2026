import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";

export default function SwipeLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
