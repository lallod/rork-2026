import React, { useMemo } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Bell, CheckCircle2, CreditCard, FileText, Heart, HelpCircle, Languages, Lock, MapPin, Shield } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

type DetailConfig = {
  title: string;
  subtitle: string;
  icon: typeof CreditCard;
  sections: { title: string; body: string; actionLabel?: string }[];
};

const detailContent: Record<string, DetailConfig> = {
  subscription: {
    title: "Subscription",
    subtitle: "Manage Premium, renewals, and plan status.",
    icon: CreditCard,
    sections: [
      { title: "Current plan", body: "Premium is active in this preview. Payment and app-store subscription sync must be connected before production.", actionLabel: "Open Premium" },
      { title: "Included", body: "Profile boosts, premium visibility controls, advanced filters, and priority discovery are grouped here." },
    ],
  },
  verification: {
    title: "Verification",
    subtitle: "Review identity and trust status.",
    icon: Shield,
    sections: [
      { title: "Status", body: "Your preview profile is marked as verified. Real verification should later connect document checks, selfie checks, and manual review." },
      { title: "Trust signals", body: "Verified badges help separate real community members, service providers, and event organizers from low-quality profiles." },
    ],
  },
  safety: {
    title: "Privacy & Safety",
    subtitle: "Manage blocking, visibility, and reporting.",
    icon: Lock,
    sections: [
      { title: "Profile visibility", body: "Use the visibility controls on Settings to decide who can see your full dating and culture profile." },
      { title: "Blocking and reports", body: "Reports, blocks, and moderation actions should be reviewed from the admin dashboard before backend launch.", actionLabel: "Open Admin Dashboard" },
    ],
  },
  language: {
    title: "Language",
    subtitle: "Choose how the app should speak to you.",
    icon: Languages,
    sections: [
      { title: "Current language", body: "English is active in this preview. Kurdish, Norwegian, Swedish, and Arabic localization can be added as translation files." },
      { title: "Recommendation logic", body: "Language should influence feed ranking, service discovery, event recommendations, and matching." },
    ],
  },
  location: {
    title: "Location",
    subtitle: "Tune city and distance-based discovery.",
    icon: MapPin,
    sections: [
      { title: "Current city", body: "Oslo, Norway is active in this preview. This affects feed, dating, events, and services." },
      { title: "Next backend requirement", body: "Production should store location consent, approximate city, distance filters, and manual override." },
    ],
  },
  dating: {
    title: "Dating Preferences",
    subtitle: "Age, distance, gender, and intent filters.",
    icon: Heart,
    sections: [
      { title: "Match filters", body: "Age, distance, gender, language, and relationship intent belong here. The swipe filter screen already covers part of this flow.", actionLabel: "Open Swipe Filters" },
      { title: "Privacy", body: "Dating preferences should be separate from service profiles and public community activity." },
    ],
  },
  notifications: {
    title: "Notification Settings",
    subtitle: "Control push, email, sound, and read receipts.",
    icon: Bell,
    sections: [
      { title: "Current controls", body: "Push, email, message sounds, online status, and read receipts can be toggled from Settings." },
      { title: "Production sync", body: "Backend should persist notification preferences per user and device token." },
    ],
  },
  help: {
    title: "Help Center",
    subtitle: "Find guidance for account, dating, safety, and services.",
    icon: HelpCircle,
    sections: [
      { title: "Account help", body: "Explain profile setup, login, premium, verification, and location changes." },
      { title: "Community help", body: "Explain matching, chat, events, service providers, reports, and support expectations." },
    ],
  },
  guidelines: {
    title: "Community Guidelines",
    subtitle: "Rules for respectful Kurdish community use.",
    icon: FileText,
    sections: [
      { title: "Respect", body: "No harassment, hate, threats, spam, impersonation, or unsafe behavior." },
      { title: "Services and events", body: "Providers and organizers must present honest information and respond respectfully in chat." },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    subtitle: "How data should be collected and protected.",
    icon: FileText,
    sections: [
      { title: "Preview policy", body: "This page is a product placeholder. A real legal privacy policy is required before public launch." },
      { title: "Data categories", body: "Account, profile, location, chat, events, services, payments, and moderation data need explicit coverage." },
    ],
  },
  terms: {
    title: "Terms of Service",
    subtitle: "Usage rules, subscriptions, and platform limits.",
    icon: FileText,
    sections: [
      { title: "Preview terms", body: "This page is a product placeholder. Final terms must be reviewed before production release." },
      { title: "Important areas", body: "Membership, paid services, service-provider listings, event liability, moderation, and account deletion need final terms." },
    ],
  },
};

export default function SettingsDetailScreen() {
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ section?: string }>();
  const config = useMemo(() => detailContent[params.section ?? "help"] ?? detailContent.help, [params.section]);
  const Icon = config.icon;

  function handleAction(label?: string) {
    if (label === "Open Premium") {
      router.push("/premium");
      return;
    }
    if (label === "Open Admin Dashboard") {
      router.push("/admin-dashboard");
      return;
    }
    if (label === "Open Swipe Filters") {
      router.push("/swipe-filters");
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: config.title, headerShown: true, headerShadowVisible: false, headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.foreground }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={[styles.heroIcon, { backgroundColor: colors.primary + "16" }]}>
            <Icon size={24} color={colors.primary} />
          </View>
          <Text style={[styles.title, { color: colors.foreground }]}>{config.title}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{config.subtitle}</Text>
        </View>

        {config.sections.map((section) => (
          <View key={section.title} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <View style={styles.cardTitleRow}>
              <CheckCircle2 size={17} color={colors.success} />
              <Text style={[styles.cardTitle, { color: colors.foreground }]}>{section.title}</Text>
            </View>
            <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>{section.body}</Text>
            {section.actionLabel ? (
              <TouchableOpacity style={[styles.actionButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => handleAction(section.actionLabel)}>
                <Text style={[styles.actionText, { color: colors.primaryButtonText }]}>{section.actionLabel}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 18, paddingBottom: 120, gap: 14 },
  hero: { borderRadius: 22, borderWidth: 1, padding: 20, alignItems: "center" },
  heroIcon: { width: 54, height: 54, borderRadius: 27, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 24, fontWeight: "900" as const, textAlign: "center" as const },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: "center" as const, marginTop: 6 },
  card: { borderRadius: 18, borderWidth: 1, padding: 16 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  cardTitle: { fontSize: 16, fontWeight: "800" as const },
  cardBody: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  actionButton: { marginTop: 14, borderRadius: 16, paddingVertical: 12, alignItems: "center" },
  actionText: { fontSize: 14, fontWeight: "800" as const },
});
