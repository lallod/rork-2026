import { Tabs } from "expo-router";
import type { ComponentProps } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import AppBottomNav from "@/components/AppBottomNav";

export default function TabLayout() {
  const { colors } = useTheme();
  const activeByRouteName: Record<string, ComponentProps<typeof AppBottomNav>["active"]> = {
    "(feed)": "feed",
    swipe: "dating",
    messages: "chat",
    notifications: "alerts",
    profile: "profile",
  };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
      tabBar={({ state }) => (
        <AppBottomNav active={activeByRouteName[state.routeNames[state.index]] ?? "feed"} floating={false} />
      )}
    >
      <Tabs.Screen
        name="(feed)"
        options={{
          title: "Feed",
        }}
      />
      <Tabs.Screen
        name="swipe"
        options={{
          title: "Dating",
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Chat",
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
        }}
      />
    </Tabs>
  );
}
