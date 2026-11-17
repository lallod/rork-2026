import { Tabs, usePathname } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Platform } from "react-native";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import type { IconName } from "@/constants/icons";

function TabIcon({ name, color }: { name: IconName; color: string }) {
  return <Ionicons name={name} size={20} color={color} />;
}

export default function TabsLayout() {
  const { colors, palette } = useThemeV2();
  const pathname = usePathname();

  return (
    <Tabs
      key={Platform.OS === "web" ? pathname : "tabs"}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.coral,
        tabBarInactiveTintColor: colors.muted,
        tabBarShowLabel: true,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 0.2
        },
        tabBarStyle: {
          backgroundColor: colors.panelStrong,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 92,
          paddingTop: 10,
          paddingBottom: 18
        }
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Feed", tabBarIcon: ({ color }) => <TabIcon name="home" color={color} /> }} />
      <Tabs.Screen name="ask" options={{ title: "Forum", tabBarIcon: ({ color }) => <TabIcon name="chatbubble-ellipses-outline" color={color} /> }} />
      <Tabs.Screen name="services" options={{ title: "Services", tabBarIcon: ({ color }) => <TabIcon name="storefront-outline" color={color} /> }} />
      <Tabs.Screen name="events" options={{ title: "Events", tabBarIcon: ({ color }) => <TabIcon name="calendar-outline" color={color} /> }} />
      <Tabs.Screen name="people" options={{ title: "Match", tabBarIcon: ({ color }) => <TabIcon name="heart-outline" color={color} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color }) => <TabIcon name="person" color={color} /> }} />
    </Tabs>
  );
}
