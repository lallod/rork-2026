import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { RefreshCw, Send } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import type { ChatMessage } from "@/types/domain";

export default function LocalMessageRecovery({ message, count, failed, busy, disabled, onReload, onRecover }: {
  message?: ChatMessage; count: number; failed: boolean; busy: boolean; disabled: boolean;
  onReload: () => void; onRecover: () => void;
}) {
  const { colors } = useTheme();
  if (!message && !failed) return null;
  return <View testID="chat-local-recovery" style={[styles.section, { borderTopColor: colors.border, backgroundColor: colors.card }]}>
    <View style={styles.row}>
      <Text style={[styles.title, { color: colors.foreground }]}>Saved messages</Text>
      {!failed && <Text translate={false} style={{ color: colors.mutedForeground }}>{count}</Text>}
      <TouchableOpacity testID="chat-local-recovery-reload" accessibilityRole="button" accessibilityLabel="Reload saved messages"
        accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={onReload} style={styles.icon}>
        <RefreshCw size={18} color={colors.primary} />
      </TouchableOpacity>
    </View>
    {failed ? <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Saved messages could not be read. Nothing was deleted.</Text>
      : message && <>
        <ScrollView style={styles.preview} nestedScrollEnabled>
          <Text translate={false} style={[styles.message, { color: colors.foreground }]}>{message.text}</Text>
          {message.type !== "text" && <Text style={[styles.hint, { color: colors.mutedForeground }]}>{message.type === "voice" ? "Voice message" : "Image attachment"}</Text>}
          {(message.sharedEventId || message.sharedPostId || message.sharedProfileId || message.sharedServiceId) && <Text style={[styles.hint, { color: colors.mutedForeground }]}>Includes shared content</Text>}
        </ScrollView>
        <View style={styles.actions}>
          <Text style={[styles.hint, styles.grow, { color: colors.mutedForeground }]}>Your current draft will not change.</Text>
          <TouchableOpacity testID="chat-local-recovery-send" accessibilityRole="button" accessibilityLabel="Retry saved message"
            accessibilityState={{ disabled: disabled || busy, busy }} disabled={disabled || busy} onPress={onRecover}
            style={[styles.retry, { borderColor: colors.border, opacity: disabled || busy ? 0.5 : 1 }]}>
            <Send size={16} color={colors.primary} /><Text style={[styles.retryText, { color: colors.primary }]}>Retry saved message</Text>
          </TouchableOpacity>
        </View>
      </>}
  </View>;
}

const styles = StyleSheet.create({
  section: { borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingBottom: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 13, fontWeight: "700" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  preview: { maxHeight: 90 },
  message: { fontSize: 13, lineHeight: 20 },
  hint: { fontSize: 12, lineHeight: 18 },
  grow: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
  actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8, paddingTop: 6 },
  retry: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 44, maxWidth: "100%", paddingHorizontal: 10, borderWidth: 1, borderRadius: 6 },
  retryText: { flexShrink: 1, fontSize: 12, fontWeight: "600" },
});
