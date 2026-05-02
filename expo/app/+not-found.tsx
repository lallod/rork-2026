import React, { useEffect, useRef } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Animated } from "react-native";
import { Link, Stack } from "expo-router";
import { MapPinOff, Home } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

export default function NotFoundScreen() {
  const { colors } = useTheme();
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, { toValue: 1, duration: 500, useNativeDriver: true }).start();
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 1500, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 1500, useNativeDriver: true }),
      ])
    ).start();
  }, [fadeAnim, pulseAnim]);

  return (
    <>
      <Stack.Screen options={{ title: "Not Found", headerShown: false }} />
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Animated.View style={[styles.content, { opacity: fadeAnim }]}>
          <Animated.View style={[styles.iconWrap, { backgroundColor: colors.accent + "14", transform: [{ scale: pulseAnim }] }]}>
            <View style={[styles.iconGlow, { borderColor: colors.accent + "26" }]} />
            <MapPinOff size={40} color={colors.accent} />
          </Animated.View>
          <Text style={[styles.code, { color: colors.primary }]}>404</Text>
          <Text style={[styles.title, { color: colors.foreground }]}>Page Not Found</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            The page you{"'"}re looking for doesn{"'"}t exist or has been moved.
          </Text>
          <Link href="/" asChild>
            <TouchableOpacity style={[styles.homeBtn, { backgroundColor: colors.primary }]} activeOpacity={0.7}>
              <Home size={18} color={colors.primaryButtonText} />
              <Text style={[styles.homeBtnText, { color: colors.primaryButtonText }]}>Go Home</Text>
            </TouchableOpacity>
          </Link>
        </Animated.View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", alignItems: "center" },
  content: { alignItems: "center", paddingHorizontal: 32 },
  iconWrap: { width: 88, height: 88, borderRadius: 44, justifyContent: "center", alignItems: "center", marginBottom: 24, position: "relative" },
  iconGlow: { position: "absolute", width: 88, height: 88, borderRadius: 44, borderWidth: 1.5 },
  code: { fontSize: 56, fontWeight: "900" as const, letterSpacing: -2, marginBottom: 4 },
  title: { fontSize: 22, fontWeight: "700" as const, marginBottom: 8 },
  subtitle: { fontSize: 14, textAlign: "center", lineHeight: 22, marginBottom: 32 },
  homeBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 28, paddingVertical: 14, borderRadius: 24 },
  homeBtnText: { fontSize: 15, fontWeight: "700" as const },
});
