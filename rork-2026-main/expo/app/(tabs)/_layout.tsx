import { Tabs } from "expo-router";
import { Home, Heart, MessageCircle, Bell, User } from "lucide-react-native";
import React, { useRef, useEffect, useMemo } from "react";
import { Platform, View, StyleSheet, Animated } from "react-native";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import * as Haptics from "@/lib/ui/haptics";
import AppBottomNav from "@/components/AppBottomNav";
import { platformShadow } from "@/lib/ui/shadows";

const USE_NATIVE_DRIVER = Platform.OS !== "web";

function AnimatedTabIcon({
  IconComponent,
  color,
  size,
  focused,
  accentColor,
  primaryColor,
}: {
  IconComponent: typeof Home;
  color: string;
  size: number;
  focused: boolean;
  accentColor: string;
  primaryColor: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const dotWidth = useRef(new Animated.Value(0)).current;
  const glowOpacity = useRef(new Animated.Value(0)).current;
  const prevFocused = useRef(focused);

  useEffect(() => {
    if (focused && !prevFocused.current) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, { toValue: 1.18, duration: 100, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.spring(scale, { toValue: 1, speed: 16, bounciness: 6, useNativeDriver: USE_NATIVE_DRIVER }),
        ]),
        Animated.spring(dotWidth, { toValue: 1, speed: 14, bounciness: 6, useNativeDriver: false }),
        Animated.timing(glowOpacity, { toValue: 1, duration: 200, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
    } else if (!focused && prevFocused.current) {
      Animated.parallel([
        Animated.timing(dotWidth, { toValue: 0, duration: 180, useNativeDriver: false }),
        Animated.timing(glowOpacity, { toValue: 0, duration: 180, useNativeDriver: USE_NATIVE_DRIVER }),
      ]).start();
    }
    prevFocused.current = focused;
  }, [focused, scale, dotWidth, glowOpacity]);

  const animatedWidth = dotWidth.interpolate({ inputRange: [0, 1], outputRange: [0, 22] });

  return (
    <View style={tabIconStyles.wrap}>
      <Animated.View style={[tabIconStyles.glowBg, { backgroundColor: accentColor, opacity: glowOpacity }]} />
      <Animated.View style={{ transform: [{ scale }] }}>
        <IconComponent size={size} color={color} strokeWidth={focused ? 2.3 : 1.7} />
      </Animated.View>
      <Animated.View style={[tabIconStyles.dot, { backgroundColor: primaryColor, width: animatedWidth }]} />
    </View>
  );
}

const tabIconStyles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  glowBg: {
    position: "absolute",
    width: 40,
    height: 40,
    borderRadius: 20,
    opacity: 0,
    top: -8,
  },
  dot: {
    height: 3,
    borderRadius: 1.5,
    marginTop: 5,
  },
});

export default function TabLayout() {
  const { colors } = useTheme();
  const activeByRouteName: Record<string, React.ComponentProps<typeof AppBottomNav>["active"]> = {
    "(feed)": "feed",
    swipe: "dating",
    messages: "chat",
    notifications: "alerts",
    profile: "profile",
  };

  const tabBarBackground = useMemo(() => function TabBarBackground() {
    if (Platform.OS === "web") {
      return (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: colors.glass,
              borderTopColor: colors.glassBorder,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
            },
          ]}
        />
      );
    }
    return (
      <BlurView
        tint={colors.blurTint}
        intensity={75}
        style={[
          StyleSheet.absoluteFill,
          {
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            overflow: "hidden",
          },
        ]}
      />
    );
  }, [colors]);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarBackground,
        tabBarStyle: {
          backgroundColor: colors.glass,
          borderTopWidth: 0,
          height: 70,
          paddingTop: 7,
          paddingBottom: 8,
          elevation: 0,
          ...platformShadow({ color: colors.shadowColor, offsetY: -8, radius: 20, opacity: 0.15, elevation: 0 }),
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.tabInactive,
        sceneStyle: { backgroundColor: colors.background, paddingBottom: 70 },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: "700" as const,
          marginTop: 2,
        },
      }}
      tabBar={({ state }) => (
        <AppBottomNav active={activeByRouteName[state.routeNames[state.index]] ?? "feed"} floating={false} />
      )}
    >
      <Tabs.Screen
        name="(feed)"
        options={{
          title: "Feed",
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon IconComponent={Home} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} />
          ),
        }}
      />
      <Tabs.Screen
        name="swipe"
        options={{
          title: "Dating",
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon IconComponent={Heart} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} />
          ),
        }}
      />
      <Tabs.Screen
        name="messages"
        options={{
          title: "Chat",
          tabBarIcon: ({ color, size, focused }) => (
            <View>
              <AnimatedTabIcon IconComponent={MessageCircle} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} />
              <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notifications",
          tabBarIcon: ({ color, size, focused }) => (
            <View>
              <AnimatedTabIcon IconComponent={Bell} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} />
              <View style={[styles.unreadDot, { backgroundColor: colors.accent }]} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size, focused }) => (
            <AnimatedTabIcon IconComponent={User} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  unreadDot: {
    position: "absolute",
    top: -1,
    right: -3,
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
