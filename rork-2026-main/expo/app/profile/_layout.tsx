import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";

export default function ProfileAliasLayout() {
  const { colors } = useTheme();

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="settings" />
    </Stack>
  );
}
