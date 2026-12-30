import React, { useRef, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, RefreshCw } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedText as Text, LocalizedTouchableOpacity as TouchableOpacity } from "@/components/LocalizedText";
import { useTheme } from "@/contexts/ThemeContext";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import { useSettingsAccount } from "@/lib/settings/useSettingsAccount";
import { useUnsavedChanges } from "@/lib/ui/useUnsavedChanges";
import { showAppAlert } from "@/lib/ui/alerts";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { isSupabaseAuthEnabled } from "@/lib/supabase/client";
import { queryKeys } from "@/lib/api/queryKeys";
import { toLiveUserId } from "@/lib/api/userIds";
import { ServiceEditConflictError } from "@/lib/api/serviceEditing";
import { fetchServiceRevision, prepareServiceRevision, type ServiceRevisionState } from "@/lib/api/serviceRevision";

const validId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function RevisionConfirmation({ initial, scope, reload }: { initial: ServiceRevisionState; scope: string; reload: () => Promise<unknown> }) {
  const { colors } = useTheme();
  const { topInset, bottomInset } = useMobileLayout();
  const account = useSettingsAccount(initial.ownerId, scope);
  const client = useQueryClient();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const leave = useUnsavedChanges(false, busy, account.isCurrent, { kind: "draft", isBusy: () => pending.current, scope });
  const isDraft = initial.status === "pending";

  async function openEditor() {
    if (!account.isCurrent() || pending.current || conflict) return;
    pending.current = true; setBusy(true);
    try {
      const saved = await prepareServiceRevision(initial);
      if (!account.isCurrent()) return;
      // Retire cached public content before entering the now-private draft.
      for (const key of [queryKeys.services.providers, queryKeys.services.provider(initial.id), queryKeys.services.editBasics(initial.ownerId, initial.id), queryKeys.services.editCatalogue(initial.ownerId, initial.id), queryKeys.services.editMedia(initial.ownerId, initial.id)]) {
        try { await client.cancelQueries({ queryKey: key }); } catch { /* Read-back already confirmed the transition. */ }
        if (!account.isCurrent()) return;
        client.removeQueries({ queryKey: key });
      }
      if (!account.isCurrent()) return;
      leave.allowSavedExit();
      router.replace({ pathname: "/edit-service-profile", params: { providerId: saved.id } });
    } catch (error) {
      if (account.isCurrent()) {
        setConflict(error instanceof ServiceEditConflictError);
        showAppAlert("Could not open service editing.", error instanceof ServiceEditConflictError ? "This service changed. Reload before continuing." : "Check your connection and try again.");
      }
    } finally { pending.current = false; if (account.isCurrent()) setBusy(false); }
  }

  async function refresh() {
    if (!account.isCurrent() || pending.current) return;
    pending.current = true; setBusy(true);
    try { await reload(); } catch { if (account.isCurrent()) showAppAlert("Could not load services", "Check your connection and try again."); }
    finally { pending.current = false; if (account.isCurrent()) setBusy(false); }
  }

  return <View style={[styles.screen, { backgroundColor: colors.background }]}>
    <View style={[styles.header, { paddingTop: topInset + 8, borderBottomColor: colors.border }]}>
      <TouchableOpacity testID="service-revision-back" accessibilityRole="button" accessibilityLabel="Back" disabled={busy} style={styles.icon} onPress={() => leave.requestLeave(() => goBackOrReplace("/my-services"))}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
      <Text style={[styles.heading, { color: colors.foreground }]}>Edit service details</Text>
    </View>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
      <Text translate={false} style={[styles.name, { color: colors.foreground }]}>{initial.name}</Text>
      <Text style={[styles.heading, { color: colors.foreground }]}>{isDraft ? "Pending review" : "Pause service for editing?"}</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>{isDraft ? "This service is already waiting for review. You can continue editing." : "Your service will be hidden until it is approved again."}</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>Any paid listing time keeps running. Editing does not extend it or issue a refund.</Text>
      {conflict ? <>
        <Text style={[styles.body, { color: colors.destructive }]} accessibilityRole="alert">This service changed. Reload before continuing.</Text>
        <TouchableOpacity testID="service-revision-reload" accessibilityRole="button" accessibilityLabel="Reload" disabled={busy} style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => { void refresh(); }}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Reload</Text></TouchableOpacity>
      </> : null}
      <TouchableOpacity testID="service-revision-confirm" accessibilityRole="button" accessibilityLabel={isDraft ? "Continue editing" : "Pause and edit"} accessibilityState={{ disabled: busy || conflict, busy }} disabled={busy || conflict}
        style={[styles.action, { backgroundColor: colors.primary }, (busy || conflict) && styles.disabled]} onPress={() => { void openEditor(); }}>
        {busy ? <ActivityIndicator accessibilityLabel="Please wait" color={colors.primaryButtonText} /> : <Pencil size={18} color={colors.primaryButtonText} />}
        <Text style={[styles.actionText, { color: colors.primaryButtonText }]}>{isDraft ? "Continue editing" : "Pause and edit"}</Text>
      </TouchableOpacity>
      <TouchableOpacity testID="service-revision-cancel" accessibilityRole="button" accessibilityLabel="Cancel" disabled={busy} style={styles.action} onPress={() => leave.requestLeave(() => goBackOrReplace("/my-services"))}><Text style={{ color: colors.textSecondary }}>Cancel</Text></TouchableOpacity>
    </ScrollView>
  </View>;
}

export default function PrepareServiceEditScreen() {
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
  const query = useQuery({ queryKey: queryKeys.services.revision(userId, providerId), queryFn: () => fetchServiceRevision(providerId, userId), enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnMount: "always", refetchOnWindowFocus: false });
  return <>
    <Stack.Screen options={{ headerShown: false }} />
    {enabled && query.isSuccess && !query.isFetching ? <RevisionConfirmation key={`${scope}:${providerId}:${query.data.revision}`} initial={query.data} scope={scope} reload={() => query.refetch({ throwOnError: true })} /> :
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: topInset + 8, paddingBottom: bottomInset + 24 }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => goBackOrReplace("/my-services")}><BackIcon size={22} color={colors.foreground} /></TouchableOpacity>
        <View style={styles.state}>{enabled && query.isFetching || isCurrentUserLoading ? <ActivityIndicator accessibilityLabel="Loading service listings" color={colors.primary} /> : <>
          <Text style={[styles.body, { color: colors.foreground }]}>Service editing is unavailable.</Text>
          {enabled ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" style={[styles.action, { backgroundColor: colors.secondary }]} onPress={() => { void query.refetch(); }}><RefreshCw size={18} color={colors.primary} /><Text style={{ color: colors.primary }}>Try again</Text></TouchableOpacity> : null}
        </>}</View>
      </View>}
  </>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  icon: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" }, heading: { flex: 1, fontSize: 18, lineHeight: 26, fontWeight: "700" },
  content: { padding: 20, gap: 16, maxWidth: 640, width: "100%", alignSelf: "center" }, name: { fontSize: 16, lineHeight: 24, fontWeight: "600" }, body: { fontSize: 15, lineHeight: 24 },
  action: { minHeight: 48, borderRadius: 999, padding: 12, flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "center" }, actionText: { flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: "600", textAlign: "center" },
  disabled: { opacity: 0.45 }, state: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 24, gap: 16 },
});
