import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack, router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Ban, Check, ClipboardCheck, Flag, HeartHandshake, Lock, MapPin, MessageCircleWarning, ShieldCheck, UserRoundCheck } from "lucide-react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import AppBrandBadge from "@/components/AppBrandBadge";
import { fetchLiveSafetyContentPages, getDefaultSafetyContentPages, type LiveSafetyContentPage } from "@/lib/api/safety";
import { queryKeys } from "@/lib/api/queryKeys";

const MEET_CHECKLIST = [
  { id: "public-place", title: "Public place picked", body: "Choose a cafe, event venue, or busy community space.", icon: MapPin },
  { id: "trusted-person", title: "Trusted person informed", body: "Share the plan with someone you trust before leaving.", icon: UserRoundCheck },
  { id: "own-transport", title: "Own transport ready", body: "Keep control of arrival and leaving plans.", icon: HeartHandshake },
];

function getSafetyContentIcon(page: LiveSafetyContentPage) {
  const key = `${page.slug} ${page.title}`.toLowerCase();
  if (key.includes("block")) return Ban;
  if (key.includes("privacy") || key.includes("private")) return Lock;
  if (key.includes("message")) return MessageCircleWarning;
  if (key.includes("meet") || key.includes("dating")) return HeartHandshake;
  if (key.includes("photo") || key.includes("verification")) return UserRoundCheck;
  if (key.includes("report")) return Flag;
  return ShieldCheck;
}

export default function SafetyScreen() {
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const isLiveMode = dataSourceMode === "live";
  const defaultSafetyContentPages = getDefaultSafetyContentPages();
  const safetyContentQuery = useQuery({
    queryKey: queryKeys.safety.contentPages,
    queryFn: fetchLiveSafetyContentPages,
    enabled: isLiveMode,
    initialData: defaultSafetyContentPages,
  });
  const safetyContentPages = isLiveMode ? safetyContentQuery.data : defaultSafetyContentPages;
  const [checkedItems, setCheckedItems] = useState<Set<string>>(() => new Set());
  const checkedCount = checkedItems.size;
  const checklistProgress = useMemo(() => Math.round((checkedCount / MEET_CHECKLIST.length) * 100), [checkedCount]);

  const toggleChecklistItem = (itemId: string) => {
    setCheckedItems((previous) => {
      const next = new Set(previous);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Safety Center", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content}>
        <LinearGradient colors={[colors.primary, colors.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          {colors.isDark && <View pointerEvents="none" accessible={false} style={styles.heroContrast} />}
          <View style={styles.heroTop}>
            <AppBrandBadge />
            <View style={styles.heroIcon}>
              <ShieldCheck size={24} color="#FFFFFF" />
            </View>
          </View>
          <Text style={styles.eyebrow}>Safety Center</Text>
          <Text style={styles.title}>Trust is part of every match.</Text>
          <Text style={styles.subtitle}>
            KurdLove is for real profiles, respectful conversations, and safer community discovery.
          </Text>
        </LinearGradient>

        <View testID="safety-meet-checklist" style={[styles.checklistCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <View style={styles.checklistHeader}>
            <View style={[styles.checklistIcon, { backgroundColor: colors.success + "16" }]}>
              <ClipboardCheck size={20} color={colors.success} />
            </View>
            <View style={styles.checklistTitleBlock}>
              <Text style={[styles.checklistTitle, { color: colors.foreground }]}>First meet checklist</Text>
              <Text style={[styles.checklistSubtitle, { color: colors.mutedForeground }]}>{checkedCount}/{MEET_CHECKLIST.length} ready</Text>
            </View>
            <Text testID="safety-checklist-progress" style={[styles.checklistProgressText, { color: colors.success }]}>{checklistProgress}%</Text>
          </View>
          <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
            <View style={[styles.progressFill, { width: `${checklistProgress}%`, backgroundColor: colors.success }]} />
          </View>
          <View style={styles.checklistItems}>
            {MEET_CHECKLIST.map((item) => {
              const Icon = item.icon;
              const checked = checkedItems.has(item.id);
              return (
                <TouchableOpacity
                  key={item.id}
                  testID={`safety-checklist-${item.id}`}
                  accessibilityRole="checkbox"
                  accessibilityLabel={item.title}
                  accessibilityState={{ checked }}
                  aria-checked={checked}
                  style={[styles.checklistItem, { backgroundColor: colors.secondary }]}
                  activeOpacity={0.75}
                  onPress={() => toggleChecklistItem(item.id)}
                >
                  <View style={[styles.checkCircle, { backgroundColor: checked ? colors.success : colors.card, borderColor: checked ? colors.success : colors.cardBorder }]}>
                    {checked ? <Check size={14} color={colors.primaryButtonText} /> : <Icon size={14} color={colors.mutedForeground} />}
                  </View>
                  <View style={styles.checklistTextBlock}>
                    <Text style={[styles.checklistItemTitle, { color: colors.foreground }]}>{item.title}</Text>
                    <Text style={[styles.checklistItemBody, { color: colors.mutedForeground }]}>{item.body}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.section}>
          {safetyContentPages.map((item) => {
            const Icon = getSafetyContentIcon(item);
            return (
              <View key={item.slug} style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
                <View style={[styles.cardIcon, { backgroundColor: colors.primary + "16" }]}>
                  <Icon size={20} color={colors.primary} />
                </View>
                <View style={styles.cardText}>
                  <Text style={[styles.cardTitle, { color: colors.foreground }]}>{item.title}</Text>
                  <Text style={[styles.cardBody, { color: colors.mutedForeground }]}>{item.body}</Text>
                </View>
              </View>
            );
          })}
        </View>

        <View style={[styles.notice, { backgroundColor: colors.secondary, borderColor: colors.cardBorder }]}>
          <Text style={[styles.noticeTitle, { color: colors.foreground }]}>What happens after a report?</Text>
          <Text style={[styles.noticeBody, { color: colors.mutedForeground }]}>
            Reports go to moderation. You can also hide or block the profile immediately while it is reviewed.
          </Text>
        </View>

        <View style={styles.quickActions}>
          <TouchableOpacity testID="safety-open-blocked" accessibilityRole="button" accessibilityLabel="Open blocked users" style={[styles.quickAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/settings-detail", params: { section: "blocked" } } as never)}>
            <Ban size={17} color={colors.destructive} />
            <Text style={[styles.quickActionText, { color: colors.foreground }]}>Blocked users</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="safety-open-privacy" accessibilityRole="button" accessibilityLabel="Open privacy controls" style={[styles.quickAction, { backgroundColor: colors.card, borderColor: colors.cardBorder }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/settings-detail", params: { section: "safety" } } as never)}>
            <Lock size={17} color={colors.primary} />
            <Text style={[styles.quickActionText, { color: colors.foreground }]}>Privacy controls</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          testID="safety-open-report"
          accessibilityRole="button"
          accessibilityLabel="Open report screen"
          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
          activeOpacity={0.75}
          onPress={() => router.push("/report")}
        >
          <Flag size={17} color={colors.primaryButtonText} />
          <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Open report</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 120, gap: 16 },
  hero: { borderRadius: 8, padding: 20, gap: 10, minHeight: 220, justifyContent: "space-between", overflow: "hidden" },
  heroContrast: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.4)" },
  heroTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  heroIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.18)", borderWidth: 1, borderColor: "rgba(255,255,255,0.24)" },
  eyebrow: { color: "rgba(255,255,255,0.82)", fontSize: 12, fontWeight: "700", letterSpacing: 0, textTransform: "uppercase" },
  title: { color: "#FFFFFF", fontSize: 24, lineHeight: 34, fontWeight: "700" },
  subtitle: { color: "rgba(255,255,255,0.86)", fontSize: 15, lineHeight: 22, fontWeight: "700" },
  section: { gap: 10 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, flexDirection: "row", gap: 12 },
  cardIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  cardText: { flex: 1, gap: 4 },
  cardTitle: { fontSize: 15, fontWeight: "700" },
  cardBody: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  notice: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 16, gap: 6 },
  noticeTitle: { fontSize: 16, fontWeight: "700" },
  noticeBody: { fontSize: 13, lineHeight: 19, fontWeight: "600" },
  checklistCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14, gap: 12 },
  checklistHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  checklistIcon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  checklistTitleBlock: { flex: 1 },
  checklistTitle: { fontSize: 16, fontWeight: "700" },
  checklistSubtitle: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  checklistProgressText: { fontSize: 15, fontWeight: "700" },
  progressTrack: { height: 6, borderRadius: 3, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 3 },
  checklistItems: { gap: 8 },
  checklistItem: { borderRadius: 8, padding: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  checkCircle: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  checklistTextBlock: { flex: 1, gap: 2 },
  checklistItemTitle: { fontSize: 13, fontWeight: "700" },
  checklistItemBody: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  quickActions: { flexDirection: "row", gap: 10 },
  quickAction: { flex: 1, minHeight: 52, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10 },
  quickActionText: { fontSize: 12, fontWeight: "700", flexShrink: 1 },
  primaryButton: { minHeight: 54, borderRadius: 999, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  primaryText: { fontSize: 15, fontWeight: "700" },
});
