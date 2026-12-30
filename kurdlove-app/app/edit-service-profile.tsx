import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Images, List, RefreshCw } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import KeyboardAvoidingFrame from "@/components/KeyboardAvoidingFrame";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTextInput as TextInput, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { confirmAppAction, showAppAlert } from "@/lib/ui/alerts";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { WEB_TEXT_INPUT_RESET } from "@/lib/ui/webInput";
import { fetchPendingServiceBasics, savePendingServiceBasics, normalizeServiceBasics, ServiceEditConflictError, type PendingServiceBasics, type ServiceBasics } from "@/lib/api/serviceEditing";
import type { ServiceProvider } from "@/types/domain";

const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const fields: { key: keyof ServiceBasics; label: string; length: number; multiline?: boolean }[] = [
  { key: "businessName", label: "Business name", length: 160 },
  { key: "location", label: "Location", length: 160 },
  { key: "priceIndication", label: "Price indication", length: 160 },
  { key: "bio", label: "Description", length: 4000, multiline: true },
];
const basics = (value: ServiceBasics): ServiceBasics => ({ businessName: value.businessName, bio: value.bio, location: value.location, priceIndication: value.priceIndication });

function ServiceBasicsForm({ initial, userId, scope, enabled, reload }: { initial: PendingServiceBasics; userId: string; scope: string; enabled: boolean; reload: () => Promise<unknown> }) {
  const { colors } = useTheme();
  const { topInset, bottomInset } = useMobileLayout();
  const account = useSettingsAccount(userId, scope);
  const client = useQueryClient();
  const [value, setValue] = useState<ServiceBasics>(() => basics(initial));
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const pending = useRef(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(basics(initial));
  const current = () => enabled && account.isCurrent();
  const leave = useUnsavedChanges(dirty, busy, current, { kind: "draft", isBusy: () => pending.current, scope });

  async function save() {
    if (!current() || pending.current || !dirty || conflict) return;
    try { normalizeServiceBasics(value); } catch { showAppAlert("Check the service details.", "Name, location and description are required."); return; }
    pending.current = true; setBusy(true);
    try {
      const saved = await savePendingServiceBasics(initial, value);
      if (!current()) return;
      const ownKey = queryKeys.services.ownProviders(userId);
      try {
        await client.cancelQueries({ queryKey: ownKey });
        if (!current()) return;
        client.setQueryData<ServiceProvider[]>(ownKey, previous => previous?.map(provider => provider.id === saved.id ? { ...provider, ...basics(saved) } : provider));
        for (const key of [ownKey, queryKeys.services.provider(saved.id), queryKeys.services.editBasics(userId, saved.id)]) {
          void Promise.resolve().then(() => current() ? client.invalidateQueries({ queryKey: key }) : undefined).catch(() => undefined);
        }
      } catch { /* A confirmed save does not become a failure when the list refresh fails. */ }
      if (!current()) return;
      leave.allowSavedExit();
      goBackOrReplace("/my-services");
    } catch (error) {
      if (current()) {
        setConflict(error instanceof ServiceEditConflictError);
        showAppAlert("Could not save service details.", error instanceof ServiceEditConflictError ? error.message : "Check your connection and try again.");
      }
    } finally { pending.current = false; if (current()) setBusy(false); }
  }

  function requestReload() {
    if (!current() || pending.current) return;
    confirmAppAction("Discard draft?", "Your unsaved changes will be lost.", "Reload", () => {
      if (!current() || pending.current) return;
      pending.current = true; setBusy(true);
      void reload().catch(() => { if (current()) showAppAlert("Could not load services", "Check your connection and try again."); })
        .finally(() => { pending.current = false; if (current()) setBusy(false); });
    });
  }

  return <KeyboardAvoidingFrame style={[styles.screen, { backgroundColor: colors.background }]}>
    <View style={[styles.header, { paddingTop: topInset + 8, borderBottomColor: colors.border }]}>
      <TouchableOpacity testID="edit-service-back" accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => leave.requestLeave(() => goBackOrReplace("/my-services"))}>
        <BackIcon size={22} color={colors.foreground} />
      </TouchableOpacity>
      <Text style={[styles.heading, { color: colors.foreground }]}>Edit service details</Text>
      <TouchableOpacity testID="edit-service-save" accessibilityRole="button" accessibilityLabel="Save" accessibilityState={{ disabled: busy || !dirty || conflict, busy }} disabled={busy || !dirty || conflict}
        style={[styles.icon, { backgroundColor: colors.primary }, (busy || !dirty || conflict) && styles.disabled]} onPress={() => { void save(); }}>
        {busy ? <ActivityIndicator color={colors.primaryButtonText} accessibilityLabel="Please wait" /> : <Check size={22} color={colors.primaryButtonText} />}
      </TouchableOpacity>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      {fields.map(field => <View key={field.key} style={styles.field}>
        <Text style={[styles.label, { color: colors.foreground }]}>{field.label}</Text>
        <TextInput testID={`edit-service-${field.key}`} accessibilityLabel={field.label} editable={!busy} value={value[field.key]} maxLength={field.length} multiline={field.multiline}
          onChangeText={text => setValue(previous => ({ ...previous, [field.key]: text }))}
          style={[styles.input, field.multiline && styles.description, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.card }, WEB_TEXT_INPUT_RESET]} />
      </View>)}
      <TouchableOpacity testID="edit-service-catalogue" accessibilityRole="button" accessibilityLabel="Category and services" disabled={busy}
        style={[styles.reload, { backgroundColor: colors.secondary, marginBottom: 20 }]} onPress={() => leave.requestLeave(() => router.push({ pathname: "/edit-service-catalogue", params: { providerId: initial.id } }))}>
        <List size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Category and services</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="edit-service-images" accessibilityRole="button" accessibilityLabel="Service images" disabled={busy}
        style={[styles.reload, { backgroundColor: colors.secondary, marginBottom: 20 }]} onPress={() => leave.requestLeave(() => router.push({ pathname: "/edit-service-images", params: { providerId: initial.id } }))}>
        <Images size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Service images</Text>
      </TouchableOpacity>
      {conflict ? <View style={styles.conflict}>
        <Text style={[styles.error, { color: colors.destructive }]}>This service changed. Your edits were not saved.</Text>
        <TouchableOpacity testID="edit-service-reload" accessibilityRole="button" accessibilityLabel="Reload" disabled={busy} style={[styles.reload, { backgroundColor: colors.secondary }]} onPress={requestReload}>
          <RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Reload</Text>
        </TouchableOpacity>
      </View> : null}
    </ScrollView>
  </KeyboardAvoidingFrame>;
}

export default function EditServiceProfileScreen() {
  const params = useLocalSearchParams<{ providerId?: string | string[] }>();
  const providerId = validId(params.providerId) ? params.providerId : "";
  const { authUserId, dataSourceMode } = useAppAccess();
  const { currentUser, isCurrentUserLoading, isCurrentUserError } = useAppData();
  const focused = useIsFocused();
  const { colors } = useTheme();
  const { topInset, bottomInset } = useMobileLayout();
  const userId = authUserId ?? "";
  const enabled = Boolean(providerId && userId && focused && dataSourceMode === "live" && isSupabaseAuthEnabled() && !isCurrentUserLoading && !isCurrentUserError && toLiveUserId(currentUser.id) === userId);
  const scope = JSON.stringify([userId, dataSourceMode, focused, enabled]);
  const query = useQuery({ queryKey: queryKeys.services.editBasics(userId, providerId), queryFn: () => fetchPendingServiceBasics(providerId, userId), enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false });
  const [reloadVersion, setReloadVersion] = useState(0);
  const ready = enabled && query.isSuccess && !query.isFetching;
  return <>
    <Stack.Screen options={{ headerShown: false }} />
    {ready ? <ServiceBasicsForm key={`${scope}:${providerId}:${query.data.updatedAt}:${reloadVersion}`} initial={query.data} userId={userId} scope={scope} enabled={enabled} reload={async () => {
      await query.refetch({ throwOnError: true }); setReloadVersion(version => version + 1);
    }} /> : <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset + 8, paddingBottom: bottomInset + 24 }]}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <View style={styles.state}>{enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading service listings" color={colors.primary} /> : <>
        <Text style={[styles.error, { color: colors.foreground }]}>Service editing is unavailable.</Text>
        {enabled ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" style={[styles.reload, { backgroundColor: colors.secondary }]} onPress={() => { void query.refetch(); }}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}
      </>}</View>
    </View>}
  </>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" }, heading: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: "700" },
  content: { padding: 20, maxWidth: 640, width: "100%", alignSelf: "center" }, field: { marginBottom: 20 }, label: { fontSize: 14, lineHeight: 22, fontWeight: "600", marginBottom: 8 },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 24 }, description: { minHeight: 168, textAlignVertical: "top" },
  disabled: { opacity: 0.45 }, conflict: { gap: 12 }, error: { fontSize: 14, lineHeight: 22, textAlign: "center" }, reload: { minHeight: 44, borderRadius: 8, paddingHorizontal: 16, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  state: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, gap: 16 },
});
