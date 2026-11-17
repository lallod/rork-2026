import { Stack } from "expo-router";
import { useTheme } from "@/contexts/ThemeContext";
import { LocalizedHeaderTitle } from "@/components/LocalizedText";

export const unstable_settings = { initialRouteName: "index" };

export default function MessagesLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        headerTitle: LocalizedHeaderTitle,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen
        name="chat"
        options={{
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerTitleStyle: { fontWeight: "700" as const },
          headerShadowVisible: false,
        }}
      />
    </Stack>
  );
}
