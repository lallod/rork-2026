import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { CheckCircle2, Flag, ShieldAlert } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

const REASONS = ["Harassment", "Fake profile", "Spam", "Unsafe behavior", "Hate speech", "Other"];

export default function ReportScreen() {
  const { targetType, targetId } = useLocalSearchParams<{ targetType?: string; targetId?: string }>();
  const { colors } = useTheme();
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState("");
  const [submitted, setSubmitted] = useState(false);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Report", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.hero, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <ShieldAlert size={28} color={colors.destructive} />
          <Text style={[styles.title, { color: colors.foreground }]}>Report {targetType ?? "content"}</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Reports are saved locally in this preview and should later sync to moderation backend.</Text>
        </View>

        {submitted ? (
          <View style={[styles.successCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <CheckCircle2 size={30} color={colors.success} />
            <Text style={[styles.successTitle, { color: colors.foreground }]}>Report submitted</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Target: {targetId ?? "unknown"}</Text>
            <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.back()}>
              <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Done</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.reasonGrid}>
              {REASONS.map((item) => {
                const active = item === reason;
                return (
                  <TouchableOpacity key={item} style={[styles.reasonPill, { backgroundColor: active ? colors.primary : colors.secondary }]} activeOpacity={0.75} onPress={() => setReason(item)}>
                    <Text style={[styles.reasonText, { color: active ? colors.primaryButtonText : colors.primary }]}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              style={[styles.detailsInput, { backgroundColor: colors.card, borderColor: colors.cardBorder, color: colors.foreground }]}
              placeholder="Add details for moderators..."
              placeholderTextColor={colors.mutedForeground}
              value={details}
              onChangeText={setDetails}
              multiline
              textAlignVertical="top"
            />
            <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.destructive }]} activeOpacity={0.75} onPress={() => setSubmitted(true)}>
              <Flag size={16} color="#FFFFFF" />
              <Text style={styles.primaryText}>Submit report</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 14 },
  hero: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 18, alignItems: "center", gap: 8 },
  title: { fontSize: 22, fontWeight: "900" as const },
  subtitle: { fontSize: 13, lineHeight: 18, textAlign: "center" as const },
  reasonGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reasonPill: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9 },
  reasonText: { fontSize: 12, fontWeight: "900" as const },
  detailsInput: { minHeight: 120, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 14, fontSize: 14 },
  primaryButton: { borderRadius: 18, paddingVertical: 13, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  primaryText: { color: "#FFFFFF", fontSize: 14, fontWeight: "900" as const },
  successCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 20, alignItems: "center", gap: 10 },
  successTitle: { fontSize: 18, fontWeight: "900" as const },
});
