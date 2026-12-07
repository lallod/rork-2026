import React, { useRef, useState } from "react";
import { Modal, Platform, ScrollView, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { Download, FileClock, RefreshCw, Trash2, X } from "lucide-react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { listAccountChatDrafts, validateAccountChatDraft, inspectChatDraftData, readChatDraftDataExport, unreadableChatDraftCopies, deleteUnreadableChatDraftCopy, type UnreadableChatDraftCopy, type ChatDraftDataReview, type ChatDraftInventory, type ChatDraftRecoveryTarget, type SavedChatDraft } from "@/lib/messages/chatDraft";
import { chatDraftNavigation } from "@/lib/messages/chatDraftRoute";
import { saveChatDraftDataExport } from "@/lib/messages/chatDraftDataExport";
import { useLanguage } from "@/contexts/LanguageContext";

type Entry = SavedChatDraft | ChatDraftRecoveryTarget;

export default function ChatDraftLibrary({ ownerId, mode, active, canOpenRecipient, recipientName }: {
  ownerId: string; mode: string; active: boolean;
  canOpenRecipient: (id: string) => boolean; recipientName: (id: string) => string | undefined;
}) {
  const { colors } = useTheme(), insets = useSafeAreaInsets();
  const { t } = useLanguage();
  const account = useSettingsAccount(ownerId, JSON.stringify([mode, active]));
  const [visible, setVisible] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const [inventory, setInventory] = useState<ChatDraftInventory | null>(null);
  const [review, setReview] = useState<ChatDraftDataReview | null>(null);
  const [selectedCopy, setSelectedCopy] = useState<UnreadableChatDraftCopy | null>(null);
  const [deleteState, setDeleteState] = useState<"deleted" | "refresh" | "uncertain" | null>(null);
  const pending = useRef(false);
  const policy = useRef(canOpenRecipient);
  policy.current = canOpenRecipient;
  const current = () => active && Boolean(ownerId) && account.isCurrent();
  const load = async () => {
    if (!current() || pending.current) return;
    pending.current = true; setVisible(true); setBusy(true); setFailed(false); setInventory(null); setReview(null); setSelectedCopy(null); setDeleteState(null);
    try {
      const result = await listAccountChatDrafts(mode, ownerId);
      if (current()) setInventory(result);
    } catch { if (current()) setFailed(true); }
    finally { pending.current = false; if (current()) setBusy(false); }
  };
  const open = async (entry: Entry) => {
    if (!current() || pending.current) return;
    const destination = chatDraftNavigation(entry.scope, Platform.OS);
    if (!destination || !policy.current(destination.recipientId)) return;
    pending.current = true; setBusy(true); setFailed(false);
    try {
      await validateAccountChatDraft(mode, ownerId, entry);
      if (!current() || !policy.current(destination.recipientId)) return;
      setVisible(false); setInventory(null);
      router.push(destination.route as never);
    } catch { if (current()) { setFailed(true); setInventory(null); } }
    finally { pending.current = false; if (current()) setBusy(false); }
  };
  const recoveryAllowed = (scope: string) => {
    const destination = chatDraftNavigation(scope, Platform.OS);
    return current() && (!destination || policy.current(destination.recipientId));
  };
  const inspect = async (entry: Entry) => {
    if (pending.current || !recoveryAllowed(entry.scope)) return;
    pending.current = true; setBusy(true); setFailed(false); setReview(null); setSelectedCopy(null); setDeleteState(null);
    try {
      const result = await inspectChatDraftData(mode, ownerId, entry.scope, () => recoveryAllowed(entry.scope));
      if (recoveryAllowed(entry.scope)) setReview(result);
    } catch { if (current()) setFailed(true); }
    finally { pending.current = false; if (current()) setBusy(false); }
  };
  const exportRecovery = async () => {
    const selected = review;
    if (!selected || pending.current || !recoveryAllowed(selected.scope)) return;
    pending.current = true; setBusy(true); setFailed(false);
    const guard = () => recoveryAllowed(selected.scope);
    try {
      await saveChatDraftDataExport(() => readChatDraftDataExport(mode, ownerId, selected, guard), () => {
        if (!guard()) throw new Error("This account is unavailable.");
      }, t("Save recovery file"));
      if (guard()) setReview(null);
    } catch { if (current()) { setFailed(true); setReview(null); } }
    finally { pending.current = false; if (current()) setBusy(false); }
  };
  const removeCopy = async () => {
    const selected = selectedCopy;
    if (!selected || pending.current || !recoveryAllowed(selected.scope)) return;
    pending.current = true; setBusy(true); setFailed(false); setDeleteState(null);
    let deleted = false;
    const guard = () => recoveryAllowed(selected.scope);
    try {
      await deleteUnreadableChatDraftCopy(mode, ownerId, selected, guard);
      deleted = true;
      if (!guard()) return;
      setReview(null); setSelectedCopy(null); setInventory(null); setDeleteState("deleted");
      const result = await listAccountChatDrafts(mode, ownerId);
      if (guard()) setInventory(result);
    } catch {
      if (current()) { setReview(null); setSelectedCopy(null); setInventory(null); setDeleteState(deleted ? "refresh" : "uncertain"); }
    } finally { pending.current = false; if (current()) setBusy(false); }
  };
  const close = () => { if (!pending.current) { setVisible(false); setInventory(null); setFailed(false); setReview(null); setSelectedCopy(null); setDeleteState(null); } };
  const unreadableCopies = review ? unreadableChatDraftCopies(review) : [];
  const entries = inventory ? [...inventory.drafts, ...inventory.targets].sort((a, b) => a.scope.localeCompare(b.scope)) : [];
  return <>
    <TouchableOpacity testID="messages-saved-drafts" accessibilityRole="button" accessibilityLabel="Saved drafts"
      disabled={!active || !ownerId || busy} accessibilityState={{ disabled: !active || !ownerId || busy, busy }} onPress={() => { void load(); }} style={[styles.icon, { backgroundColor: colors.card }]}>
      <FileClock size={20} color={colors.primary} />
    </TouchableOpacity>
    <Modal visible={visible && active && account.isCurrent()} transparent animationType="fade" onRequestClose={close}>
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <View testID="chat-draft-library" accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.card }]}>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>Saved drafts</Text>
            <TouchableOpacity testID="draft-library-reload" accessibilityRole="button" accessibilityLabel="Reload drafts" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => { void load(); }} style={styles.icon}><RefreshCw size={19} color={colors.primary} /></TouchableOpacity>
            <TouchableOpacity testID="draft-library-close" accessibilityRole="button" accessibilityLabel="Close" disabled={busy} accessibilityState={{ disabled: busy }} onPress={close} style={styles.icon}><X size={20} color={colors.foreground} /></TouchableOpacity>
          </View>
          {busy && <Text style={[styles.hint, { color: colors.mutedForeground }]}>Loading...</Text>}
          {(failed || inventory?.unreadable) && <Text accessibilityRole="alert" style={[styles.hint, { color: colors.destructive }]}>Some saved drafts could not be opened. Try reloading.</Text>}
          {inventory?.unlinked && <Text testID="draft-library-unlinked" accessibilityRole="alert" style={[styles.hint, { color: colors.mutedForeground }]}>Older drafts could not be linked to this app environment. They were kept on this device and have not been opened, sent or deleted.</Text>}
          {deleteState && <Text testID="draft-copy-delete-result" accessibilityRole="alert" style={[styles.hint, { color: deleteState === "deleted" ? colors.primary : colors.destructive }]}>{deleteState === "deleted" ? "Recovery copy deleted." : deleteState === "refresh" ? "Recovery copy deleted. Reload saved drafts to refresh the list." : "Could not confirm deletion. Reload saved drafts before trying again."}</Text>}
          {!busy && inventory && !inventory.unlinked && entries.length === 0 && <Text style={[styles.hint, { color: colors.mutedForeground }]}>No saved drafts.</Text>}
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
            {selectedCopy ? <View testID="draft-copy-delete-review" style={[styles.entry, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.foreground }]}>Delete this unreadable recovery copy?</Text>
              <Text style={[styles.hint, { color: colors.foreground }]}>Only this recovery copy will be removed from this device. Your current draft, messages and other copies will stay. This cannot be undone.</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>Save a recovery file first if you want to keep the original data. Files saved outside the app will not be deleted.</Text>
              <TouchableOpacity testID="draft-copy-delete-confirm" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => { void removeCopy(); }} style={styles.action}><Trash2 size={18} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>Delete this copy</Text></TouchableOpacity>
              <TouchableOpacity testID="draft-copy-delete-cancel" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }} onPress={() => setSelectedCopy(null)} style={styles.action}><Text style={[styles.label, { color: colors.foreground }]}>Cancel</Text></TouchableOpacity>
            </View> : review ? <View testID="draft-data-review" style={[styles.entry, { borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.foreground }]}>Private recovery file</Text>
              <Text style={[styles.hint, { color: colors.foreground }]}>This file contains original saved data, including private text and account details. Keep it somewhere safe. Nothing will be sent or deleted automatically.</Text>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>The file is not a repaired draft and cannot be imported into the app. Copies saved outside the app are not removed when you delete your account.</Text>
              <TouchableOpacity testID="draft-data-export-confirm" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => { void exportRecovery(); }} style={styles.action}>
                <Download size={18} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>Save recovery file</Text>
              </TouchableOpacity>
              <TouchableOpacity testID="draft-data-export-cancel" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }} onPress={() => setReview(null)} style={styles.action}><Text style={[styles.label, { color: colors.foreground }]}>Cancel</Text></TouchableOpacity>
              {unreadableCopies.length > 0 && <Text style={[styles.label, { color: colors.foreground }]}>Unreadable recovery copies</Text>}
              {unreadableCopies.map((copy, index) => <TouchableOpacity key={copy.key} testID="draft-copy-delete-open" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy }} onPress={() => setSelectedCopy(copy)} style={styles.action}>
                <Trash2 size={16} color={colors.destructive} /><Text style={[styles.label, { color: colors.destructive }]}>{t("Review copy {number}", { number: index + 1 })}</Text>
              </TouchableOpacity>)}
            </View> : entries.map(entry => {
              const destination = chatDraftNavigation(entry.scope, Platform.OS);
              const allowed = destination && canOpenRecipient(destination.recipientId);
              const name = allowed ? recipientName(destination.recipientId) : undefined;
              const readableText = "kind" in entry ? null : entry.text;
              const recoveryLabel = "kind" in entry && entry.kind === "copies" ? "Recovery copies" : "Unreadable draft";
              return <View key={entry.scope} style={[styles.entry, { borderColor: colors.border }]}><TouchableOpacity testID="draft-library-entry" accessibilityRole="button"
                disabled={busy || !allowed} accessibilityState={{ disabled: busy || !allowed }} onPress={() => { void open(entry); }}
                style={styles.openEntry}>
                {name ? <Text translate={false} numberOfLines={1} style={[styles.label, { color: colors.foreground }]}>{name}</Text>
                  : <Text style={[styles.label, { color: colors.foreground }]}>{allowed ? "Saved draft" : "Unavailable draft"}</Text>}
                {allowed && readableText !== null ? <Text translate={false} numberOfLines={2} style={[styles.hint, { color: colors.mutedForeground }]}>{readableText}</Text>
                  : <Text style={[styles.hint, { color: colors.mutedForeground }]}>{!allowed ? "Stored data has been kept." : recoveryLabel}</Text>}
                {allowed && <Text style={[styles.label, { color: colors.primary }]}>Open draft</Text>}
              </TouchableOpacity>
                {(!destination || allowed) && <TouchableOpacity testID="draft-data-review-open" accessibilityRole="button" disabled={busy} accessibilityState={{ disabled: busy, busy }} onPress={() => { void inspect(entry); }} style={styles.action}>
                  <Download size={16} color={colors.primary} /><Text style={[styles.label, { color: colors.primary }]}>Recovery file</Text>
                </TouchableOpacity>}
              </View>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, flexShrink: 0, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", paddingHorizontal: 16 },
  dialog: { width: "100%", maxWidth: 480, maxHeight: "85%", alignSelf: "center", borderRadius: 8, padding: 16 },
  header: { flexDirection: "row", alignItems: "center", gap: 4 },
  title: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: "700" },
  list: { flexGrow: 0 },
  entry: { minHeight: 68, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, gap: 4 },
  openEntry: { minHeight: 44, gap: 4 },
  action: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 },
  label: { flexShrink: 1, fontSize: 13, lineHeight: 20, fontWeight: "600" },
  hint: { fontSize: 13, lineHeight: 20, paddingVertical: 4 },
});
