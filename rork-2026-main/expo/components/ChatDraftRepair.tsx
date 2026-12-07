import React, { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, View } from "react-native";
import { Circle, CircleCheck, Download, FileCheck2, Trash2, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import type { ChatDraftRecoveryCopy, ChatDraftRepairChoice, ChatDraftRepairPreview } from "@/lib/messages/chatDraft";

const recoveryCopyLabels = { current: "Text before repair", saved: "Previously saved text" };

export default function ChatDraftRepair({ available, disabled, inspect, apply, recovery }: {
  available: boolean; disabled: boolean; inspect: () => Promise<ChatDraftRepairPreview>;
  apply: (id: string, choice: ChatDraftRepairChoice) => Promise<boolean>;
  recovery?: {
    load: () => Promise<{ copies: ChatDraftRecoveryCopy[]; unreadable: boolean }>;
    inspect: (copy: ChatDraftRecoveryCopy) => Promise<ChatDraftRepairPreview>;
    remove: (copy: ChatDraftRecoveryCopy) => Promise<void>;
    exportText: (copy: ChatDraftRecoveryCopy) => Promise<void>;
  };
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [preview, setPreview] = useState<ChatDraftRepairPreview | null>(null);
  const [choice, setChoice] = useState<ChatDraftRepairChoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [copies, setCopies] = useState<{ copies: ChatDraftRecoveryCopy[]; unreadable: boolean } | null>(null);
  const [management, setManagement] = useState<{ action: "export" | "delete"; copy: ChatDraftRecoveryCopy } | null>(null);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const close = () => { if (!pending.current) { setPreview(null); setCopies(null); setManagement(null); setFailed(false); } };
  const manageCopy = async () => {
    if (!management || !recovery || pending.current || disabled) return;
    const selected = management;
    pending.current = true; setBusy(true); setFailed(false);
    try {
      if (selected.action === "delete") await recovery.remove(selected.copy);
      else await recovery.exportText(selected.copy);
      if (mounted.current) {
        if (selected.action === "delete") setCopies(value => value && ({ ...value, copies: value.copies.filter(copy => copy.id !== selected.copy.id) }));
        setManagement(null);
      }
    } catch { if (mounted.current) setFailed(true); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  const run = async (commit: boolean, copy?: ChatDraftRecoveryCopy) => {
    if (pending.current || disabled) return;
    pending.current = true; setBusy(true); setFailed(false);
    try {
      if (commit && preview && choice) {
        const done = await apply(preview.id, choice);
        if (mounted.current) { if (done) { setPreview(null); setCopies(null); } else setFailed(true); }
      } else if (recovery && !copy) {
        const result = await recovery.load();
        if (mounted.current) { setCopies(result); setPreview(null); setChoice(null); }
      } else {
        const next = recovery && copy ? await recovery.inspect(copy) : await inspect();
        if (mounted.current) { setPreview(next); setChoice(null); }
      }
    } catch { if (mounted.current) setFailed(true); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  };
  if (!available && !preview) return null;
  const options: { id: ChatDraftRepairChoice; label: string; text?: string }[] = preview ? [
    ...(!recovery && preview.currentText ? [{ id: "current" as const, label: "Keep my current text", text: preview.currentText }] : []),
    ...(preview.savedText ? [{ id: "saved" as const, label: "Use saved text", text: preview.savedText }] : []),
    ...(!recovery ? [{ id: "empty" as const, label: "Start with an empty draft" }] : []),
  ] : [];
  return <>
    <TouchableOpacity testID={recovery ? "chat-recovery-copies" : "chat-draft-review"} accessibilityRole="button" accessibilityLabel={recovery ? "Recovery copies" : "Review draft"}
      disabled={disabled || busy} accessibilityState={{ disabled: disabled || busy, busy }} onPress={() => { void run(false); }} style={styles.trigger}>
      <FileCheck2 size={17} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>{recovery ? "Recovery copies" : "Review draft"}</Text>
    </TouchableOpacity>
    {failed && !preview && !copies && <Text accessibilityRole="alert" style={{ color: colors.destructive }}>Draft recovery could not finish. Your data has been kept. Review it and try again.</Text>}
    <Modal visible={Boolean(preview || copies)} transparent animationType="fade" onRequestClose={close}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View testID={preview ? "chat-draft-repair-dialog" : "chat-recovery-copies-dialog"} accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{management ? (management.action === "delete" ? "Delete recovery copy?" : "Export text") : preview ? (recovery ? "Restore text" : "Repair draft") : "Recovery copies"}</Text>
            <TouchableOpacity testID="chat-draft-repair-close" accessibilityRole="button" accessibilityLabel="Close" disabled={busy} accessibilityState={{ disabled: busy }} onPress={close} style={styles.icon}>
              <X size={20} color={colors.foreground} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
            {management && <View testID="chat-copy-management-review">
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>{management.action === "delete"
                ? "All text versions in this recovery copy will be deleted. Your current draft and messages will not change."
                : "Only the selected text will be exported. Exported files contain private text; keep them somewhere safe."}</Text>
              <Text translate={false} style={[styles.preview, { color: colors.foreground }]}>{management.copy.text}</Text>
            </View>}
            {!management && !preview && copies && <>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>Text saved before previous draft repairs in this chat.</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>Copies do not expire automatically. You can delete them here.</Text>
              {copies.copies.length === 0 && <Text style={[styles.hint, { color: colors.mutedForeground }]}>No readable recovery copies.</Text>}
              {copies.unreadable && <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Some recovery copies could not be read. Nothing was deleted.</Text>}
              {copies.copies.map(copy => <View key={`${copy.id}:${copy.kind}`} testID="chat-recovery-copy-item" style={[styles.option, { borderColor: colors.border }]}>
                <TouchableOpacity testID="chat-recovery-copy-open" accessibilityRole="button"
                accessibilityLabel="Review saved text" disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled }}
                onPress={() => { void run(false, copy); }} style={{ minHeight: 44 }}>
                <Text style={[styles.label, { color: colors.primary }]}>{recoveryCopyLabels[copy.kind]}</Text>
                <Text translate={false} numberOfLines={3} style={[styles.preview, { color: colors.foreground }]}>{copy.text}</Text>
                </TouchableOpacity>
                <View style={styles.tools}>
                  <TouchableOpacity testID="chat-copy-export" accessibilityRole="button" accessibilityLabel="Export text" disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled }}
                    onPress={() => { setManagement({ action: "export", copy }); setFailed(false); }} style={styles.tool}>
                    <Download size={17} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>Export text</Text>
                  </TouchableOpacity>
                  <TouchableOpacity testID="chat-copy-delete" accessibilityRole="button" accessibilityLabel="Delete copy" disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled }}
                    onPress={() => { setManagement({ action: "delete", copy }); setFailed(false); }} style={styles.tool}>
                    <Trash2 size={17} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>Delete copy</Text>
                  </TouchableOpacity>
                </View>
              </View>)}
            </>}
            {preview && <>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>The original data will be kept in a recovery copy on this device.</Text>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>Nothing will be sent. Pending messages are not cancelled.</Text>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>The repaired draft contains text only.</Text>
            {recovery && preview.currentText && <View style={[styles.option, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.mutedForeground }]}>Current draft</Text>
              <Text translate={false} style={[styles.preview, { color: colors.foreground }]}>{preview.currentText}</Text>
            </View>}
            {options.map(option => {
              const selected = choice === option.id;
              const Icon = selected ? CircleCheck : Circle;
              return <TouchableOpacity key={option.id} testID={`chat-draft-choice-${option.id}`} accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected, disabled: busy }} disabled={busy} onPress={() => setChoice(option.id)}
                style={[styles.option, { borderColor: selected ? colors.primary : colors.border }]}>
                <View style={styles.header}><Icon size={19} color={selected ? colors.primary : colors.mutedForeground} />
                  <Text style={[styles.label, { color: colors.foreground }]}>{option.label}</Text></View>
                {option.text && <Text translate={false} style={[styles.preview, { color: colors.foreground }]}>{option.text}</Text>}
              </TouchableOpacity>;
            })}
            </>}
            {failed && <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>{management
              ? "Could not finish this copy action. Close this window and reload the copies to check their latest status."
              : "Draft recovery could not finish. Your data has been kept. Review it and try again."}</Text>}
          </ScrollView>
          {management && <View style={styles.tools}>
            <TouchableOpacity testID="chat-copy-management-cancel" accessibilityRole="button" accessibilityLabel="Cancel" disabled={busy} accessibilityState={{ disabled: busy }}
              onPress={() => { if (!pending.current) { setManagement(null); setFailed(false); } }} style={styles.tool}><Text style={[styles.label, { color: colors.foreground }]}>Cancel</Text></TouchableOpacity>
            <TouchableOpacity testID="chat-copy-management-confirm" accessibilityRole="button" accessibilityLabel={management.action === "delete" ? "Delete copy" : "Export text"}
              disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled, busy }} onPress={() => { void manageCopy(); }}
              style={[styles.confirm, { flex: 1, marginTop: 0, backgroundColor: management.action === "delete" ? colors.destructive : colors.primary, opacity: busy || disabled ? 0.5 : 1 }]}>
              <Text style={[styles.label, { color: colors.primaryButtonText }]}>{management.action === "delete" ? "Delete copy" : "Export text"}</Text>
            </TouchableOpacity>
          </View>}
          {preview && <TouchableOpacity testID="chat-draft-repair-confirm" accessibilityRole="button" accessibilityLabel={recovery ? "Restore text" : "Repair draft"}
            disabled={!choice || busy || disabled} accessibilityState={{ disabled: !choice || busy || disabled, busy }} onPress={() => { void run(true); }}
            style={[styles.confirm, { backgroundColor: colors.primary, opacity: !choice || busy || disabled ? 0.5 : 1 }]}>
            <FileCheck2 size={18} color={colors.primaryButtonText} /><Text style={[styles.label, { color: colors.primaryButtonText }]}>{recovery ? "Restore text" : "Repair draft"}</Text>
          </TouchableOpacity>}
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  trigger: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8 },
  backdrop: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 16, backgroundColor: "rgba(0,0,0,0.48)" },
  dialog: { width: "100%", maxWidth: 480, maxHeight: "100%", borderRadius: 8, padding: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1, fontSize: 18, fontWeight: "700" },
  icon: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  content: { flexShrink: 1 },
  tools: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 8, marginTop: 8 },
  tool: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingHorizontal: 6, maxWidth: "100%" },
  hint: { fontSize: 13, lineHeight: 19, marginBottom: 8 },
  label: { flexShrink: 1, fontSize: 13, fontWeight: "600" },
  option: { borderWidth: 1, borderRadius: 6, padding: 12, marginTop: 8, minHeight: 44 },
  preview: { fontSize: 13, lineHeight: 20, marginTop: 8 },
  confirm: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 6, padding: 10, marginTop: 16 },
});
