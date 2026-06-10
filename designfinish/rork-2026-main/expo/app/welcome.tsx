import React from "react";
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { ArrowRight, Heart, MessageCircle, ShieldCheck, Sparkles } from "lucide-react-native";
import AppBrandBadge from "@/components/AppBrandBadge";
import { useTheme } from "@/contexts/ThemeContext";

const POINTS = [
  { title: "Dating with context", body: "Profiles include Kurdish identity, lifestyle, values, photos, and relationship intent.", icon: Heart },
  { title: "Real conversations", body: "Matches and service providers can be contacted through in-app messages.", icon: MessageCircle },
  { title: "Safer community", body: "Visibility, reporting, blocking, verification, and admin review are built into the flow.", icon: ShieldCheck },
];

export default function WelcomeScreen() {
  const { colors } = useTheme();

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brandRow}>
          <AppBrandBadge />
        </View>

        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            <Sparkles size={28} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>Welcome to KurdLove</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Create a complete profile once, then use dating, chat, services, events, and community without repeating yourself.</Text>
        </View>

        <View style={styles.points}>
          {POINTS.map((item) => {
            const Icon = item.icon;
            return (
              <View key={item.title} style={[styles.pointCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <View style={[styles.pointIcon, { backgroundColor: colors.primary + "12" }]}>
                  <Icon size={19} color={colors.primary} />
                </View>
                <View style={styles.pointCopy}>
                  <Text style={[styles.pointTitle, { color: colors.foreground }]}>{item.title}</Text>
                  <Text style={[styles.pointBody, { color: colors.mutedForeground }]}>{item.body}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <TouchableOpacity testID="welcome-create-account" accessibilityRole="button" accessibilityLabel="Create account" style={[styles.primaryButton, { backgroundColor: colors.primary }]} onPress={() => router.push("/auth")} activeOpacity={0.82}>
          <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Create account</Text>
          <ArrowRight size={18} color={colors.primaryButtonText} />
        </TouchableOpacity>

        <TouchableOpacity testID="welcome-login" accessibilityRole="button" accessibilityLabel="Sign in" style={[styles.secondaryButton, { backgroundColor: colors.secondary, borderColor: colors.border }]} onPress={() => router.push("/auth?mode=login")} activeOpacity={0.75}>
          <Text style={[styles.secondaryText, { color: colors.foreground }]}>I already have an account</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "ios" ? 58 : 28,
    paddingBottom: 30,
    justifyContent: "center",
    gap: 14,
  },
  brandRow: {
    alignItems: "center",
    marginBottom: 6,
  },
  hero: {
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  heroIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 28,
    lineHeight: 33,
    fontWeight: "900",
    textAlign: "center",
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  points: {
    gap: 10,
  },
  pointCard: {
    borderWidth: 1,
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    gap: 12,
  },
  pointIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
  },
  pointCopy: {
    flex: 1,
    gap: 3,
  },
  pointTitle: {
    fontSize: 15,
    fontWeight: "900",
  },
  pointBody: {
    fontSize: 12,
    lineHeight: 18,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  primaryText: {
    fontSize: 15,
    fontWeight: "900",
  },
  secondaryButton: {
    minHeight: 48,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: "800",
  },
});
