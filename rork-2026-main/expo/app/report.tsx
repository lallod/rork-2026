import React, { useEffect, useState } from "react";
import { Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Flag, ShieldAlert } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import AppBottomNav from "@/components/AppBottomNav";
import { createLiveReport } from "@/lib/api/reports";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { firstParam } from "@/lib/routing/params";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { mockModerationQueue, type ModerationItem } from "@/mocks/moderation";
import { fetchLocalModerationItems, saveLocalModerationItems } from "@/lib/moderation/localModeration";

const REASONS = ["Harassment", "Fake profile", "Spam", "Unsafe behavior", "Hate speech", "Other"];
const VALID_TARGET_TYPES = new Set(["post", "question", "service", "event", "profile"]);
type ReportTargetType = "post" | "question" | "service" | "event" | "profile";

export default function ReportScreen() {
  const params = useLocalSearchParams<{ targetType?: string | string[]; targetId?: string | string[] }>();
  const targetType = firstParam(params.targetType);
  const targetId = firstParam(params.targetId);
  const { colors } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const { dataSourceMode } = useAppAccess();
  const { currentUser } = useAppData();
  const liveCurrentUserId = toLiveUserId(currentUser.id);
  const queryClient = useQueryClient();
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const hasValidTarget = Boolean(targetId && targetType && VALID_TARGET_TYPES.has(targetType));
  const activeTargetKey = `${targetType ?? ""}:${targetId ?? ""}`;
  const isShortWeb = Platform.OS === "web" && windowHeight < 620;
  const closeReport = () => goBackOrReplace("/");

  useEffect(() => {
    setReason(REASONS[0]);
    setDetails("");
    setSubmitted(false);
    setIsSubmitting(false);
    setSubmitError(null);
  }, [activeTargetKey]);

  const handleSubmit = async () => {
    if (!hasValidTarget || !targetType || !targetId) {
      setSubmitError("Missing report target. Open report from a profile, post, service or event.");
      return;
    }
    const reportReason = details.trim() ? `${reason}: ${details.trim()}` : reason;
    const reportTargetType = targetType as ReportTargetType;

    setSubmitError(null);

    setIsSubmitting(true);
    if (dataSourceMode === "live") {
      try {
        await createLiveReport({
          entityType: reportTargetType,
          entityId: targetId,
          reason: reportReason,
          reporterId: liveCurrentUserId,
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.admin.moderation });
      } catch {
        setSubmitError("Could not save this report. Check that the API is running and try again.");
        setIsSubmitting(false);
        return;
      }
    } else {
      try {
        const localReport: ModerationItem = {
          id: `local-report-${Date.now()}`,
          category: reportTargetType,
          title: `${reason} report`,
          reason: reportReason,
          reportedBy: currentUser.name,
          reportedAt: "Just now",
          severity: "medium",
          status: "open",
          target: targetId,
        };
        const previousReports = queryClient.getQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal) ?? await fetchLocalModerationItems().catch(() => mockModerationQueue);
        const nextReports = [localReport, ...previousReports];
        queryClient.setQueryData<ModerationItem[]>(queryKeys.admin.moderationLocal, nextReports);
        await saveLocalModerationItems(nextReports);
      } catch {
        setSubmitError("Could not save this report locally. Try again.");
        setIsSubmitting(false);
        return;
      }
    }
    setIsSubmitting(false);

    setSubmitted(true);
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Report", headerShown: true }} />
      <ScrollView contentContainerStyle={[styles.content, isShortWeb && styles.contentCompact]}>
        <View style={[styles.hero, isShortWeb && styles.heroCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <ShieldAlert size={28} color={colors.destructive} />
          <Text style={[styles.title, { color: colors.foreground }]}>Report {targetType ?? "content"}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
            {hasValidTarget ? (dataSourceMode === "live" ? "Reports sync to moderation for admin review." : "Reports are saved locally for admin preview.") : "Open this screen from the content or profile you want moderators to review."}
          </Text>
        </View>

        {submitted ? (
          <View testID="report-success" style={[styles.successCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CheckCircle2 size={30} color={colors.success} />
            <Text style={[styles.successTitle, { color: colors.foreground }]}>Report submitted</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Target: {targetId ?? "unknown"}</Text>
            <TouchableOpacity testID="report-done" accessibilityLabel="Close submitted report" style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={closeReport}>
              <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.reasonGrid}>
              {REASONS.map((item) => {
                const active = item === reason;
                return (
                  <TouchableOpacity key={item} testID={`report-reason-${item.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} style={[styles.reasonPill, { backgroundColor: active ? colors.primary : colors.secondary }]} activeOpacity={0.75} onPress={() => setReason(item)}>
                    <Text style={[styles.reasonText, { color: active ? colors.primaryButtonText : colors.primary }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              testID="report-details"
              style={[styles.detailsInput, isShortWeb && styles.detailsInputCompact, { backgroundColor: colors.card, borderColor: colors.cardBorder, color: colors.foreground }, WEB_TEXT_INPUT_RESET]}
              placeholder="Add details for moderators..."
              placeholderTextColor={colors.mutedForeground}
              value={details}
              onChangeText={setDetails}
              multiline
              textAlignVertical="top"
            />
            {submitError ? <Text style={[styles.errorText, { color: colors.destructive }]}>{submitError}</Text> : null}
            <TouchableOpacity
              testID="report-submit"
              accessibilityLabel="Submit report"
              accessibilityState={{ disabled: isSubmitting || !hasValidTarget }}
              style={[styles.primaryButton, { backgroundColor: isSubmitting || !hasValidTarget ? colors.border : colors.destructive }]}
              activeOpacity={0.75}
              onPress={handleSubmit}
              disabled={isSubmitting || !hasValidTarget}
            >
              <Flag size={16} color="#FFFFFF" />
              <Text style={styles.primaryText}>{isSubmitting ? "Submitting..." : "Submit report"}</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
      <AppBottomNav active="profile" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 120, gap: 14 },
  contentCompact: { gap: 10 },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 18, alignItems: "center", gap: 8 },
  heroCompact: { padding: 14, gap: 6 },
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  reasonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reasonPill: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9 },
  reasonText: { fontSize: 12, fontWeight: "900" as const },
  detailsInput: { minHeight: 120, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, fontSize: 14 },
  detailsInputCompact: { minHeight: 72, paddingVertical: 11 },
  errorText: { fontSize: 12, fontWeight: "700" as const, lineHeight: 17 },
  primaryButton: { borderRadius: 18, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
  successCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 20, alignItems: "center", gap: 10 },
  successTitle: { fontSize: 18, fontWeight: "900" as const },
});
