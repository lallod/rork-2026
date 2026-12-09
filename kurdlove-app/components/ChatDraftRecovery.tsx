import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { ChevronDown, ChevronUp, FilePenLine, RefreshCw } from "lucide-react-native";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import type { ChatDraftRecoveryTarget, SavedChatDraft } from "@/lib/messages/chatDraft";

export default function ChatDraftRecovery({ drafts, targets, failed, busy, disabled, onReload, onOpen }: {
  drafts: SavedChatDraft[]; failed: boolean; busy: boolean; disabled: boolean;
  targets: ChatDraftRecoveryTarget[];
  onReload: () => void; onOpen: (draft: SavedChatDraft | ChatDraftRecoveryTarget) => void;
}) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(false);
  if (!drafts.length && !targets.length && !failed) return null;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <View testID="chat-other-drafts" style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
    <View style={styles.row}>
      <TouchableOpacity testID="chat-other-drafts-toggle" accessibilityRole="button" accessibilityLabel="Other drafts"
        accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={[styles.row, styles.toggle]}>
        <FilePenLine size={17} color={colors.primary} /><Text style={[styles.label, { color: colors.foreground }]}>Other drafts</Text>
        <Text translate={false} style={{ color: colors.mutedForeground }}>{drafts.length + targets.length}</Text><Chevron size={16} color={colors.mutedForeground} />
      </TouchableOpacity>
      <TouchableOpacity testID="chat-other-drafts-reload" accessibilityRole="button" accessibilityLabel="Reload drafts"
        disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={onReload} style={styles.icon}>
        <RefreshCw size={17} color={colors.primary} />
      </TouchableOpacity>
    </View>
    {failed && <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Some saved drafts could not be opened. Nothing was deleted.</Text>}
    {expanded && <ScrollView testID="chat-other-drafts-list" style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
      {targets.map(target => <TouchableOpacity key={target.scope} testID={`chat-other-${target.kind}-open`} accessibilityRole="button"
        disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled, busy }} onPress={() => onOpen(target)}
        style={[styles.item, { borderColor: colors.border, opacity: busy || disabled ? 0.5 : 1 }]}>
        <Text style={[styles.preview, { color: colors.foreground }]}>{target.kind === "unreadable" ? "Unreadable draft" : "Recovery copies from another draft"}</Text>
        <Text style={[styles.hint, { color: colors.primary }]}>{target.kind === "unreadable" ? "Review draft" : "Open draft"}</Text>
      </TouchableOpacity>)}
      {drafts.map(draft => <TouchableOpacity key={draft.scope} testID="chat-other-draft-open" accessibilityRole="button"
        disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled, busy }} onPress={() => onOpen(draft)}
        style={[styles.item, { borderColor: colors.border, opacity: busy || disabled ? 0.5 : 1 }]}>
        <Text translate={false} numberOfLines={2} style={[styles.preview, { color: colors.foreground }]}>{draft.text}</Text>
        <Text style={[styles.hint, { color: colors.primary }]}>Open draft</Text>
      </TouchableOpacity>)}
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  toggle: { flex: 1, minHeight: 44, paddingHorizontal: 8 },
  label: { flex: 1, fontSize: 13, fontWeight: "600" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  list: { maxHeight: 150 },
  item: { minHeight: 44, padding: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 3 },
  preview: { fontSize: 13, lineHeight: 19 },
  hint: { fontSize: 12, lineHeight: 18, paddingHorizontal: 8, paddingBottom: 4 },
});
