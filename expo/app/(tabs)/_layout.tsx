import { Tabs } from "expo-router";
import { Home, Heart, ShoppingBag, Calendar, User, MessageCircle } from "lucide-react-native";
import React, { useRef, useEffect, useMemo } from "react";
import { Platform, View, StyleSheet, Animated } from "react-native";
import { BlurView } from "expo-blur";
import { useTheme } from "@/contexts/ThemeContext";
import * as Haptics from "expo-haptics";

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
          Animated.timing(scale, { toValue: 1.18, duration: 100, useNativeDriver: true }),
          Animated.spring(scale, { toValue: 1, speed: 16, bounciness: 6, useNativeDriver: true }),
        ]),
        Animated.spring(dotWidth, { toValue: 1, speed: 14, bounciness: 6, useNativeDriver: false }),
        Animated.timing(glowOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      ]).start();
    } else if (!focused && prevFocused.current) {
      Animated.parallel([
        Animated.timing(dotWidth, { toValue: 0, duration: 180, useNativeDriver: false }),
        Animated.timing(glowOpacity, { toValue: 0, duration: 180, useNativeDriver: true }),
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

  const tabBarBackground = useMemo(() => function TabBarBackground() {
    if (Platform.OS === "web") {
      return (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: colors.glass,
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
          position: "absolute",
          backgroundColor: "transparent",
          borderTopWidth: 0,
          elevation: 0,
          shadowColor: colors.shadowColor,
          shadowOffset: { width: 0, height: -8 },
          shadowOpacity: 0.15,
          shadowRadius: 20,
          height: 58,
          paddingTop: 4,
          paddingBottom: 4,
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        sceneStyle: { backgroundColor: colors.background },
        tabBarLabelStyle: {
          fontSize: 9,
          fontWeight: "600" as const,
          marginTop: -6,
          marginBottom: 0,
        },
      }}
    >
      <Tabs.Screen name="(feed)" options={{ title: "Feed", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={Home} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
      <Tabs.Screen name="swipe" options={{ title: "Swipe", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={Heart} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
      <Tabs.Screen name="messages" options={{ title: "Messages", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={MessageCircle} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
      <Tabs.Screen name="marketplace" options={{ title: "Market", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={ShoppingBag} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
      <Tabs.Screen name="events" options={{ title: "Events", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={Calendar} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
      <Tabs.Screen name="profile" options={{ title: "Me", tabBarIcon: ({ color, size, focused }) => <AnimatedTabIcon IconComponent={User} color={color} size={size} focused={focused} accentColor={colors.accent + "12"} primaryColor={colors.primary} /> }} />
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
