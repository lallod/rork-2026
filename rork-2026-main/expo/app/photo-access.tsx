import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { LocalizedActivityIndicator as ActivityIndicator, LocalizedTouchableOpacity as TouchableOpacity , LocalizedText as Text } from "@/components/LocalizedText";
import { Stack } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, ShieldCheck, X } from "lucide-react-native";
import BackIcon from "@/components/BackIcon";

import Avatar from "@/components/Avatar";
import LiveCurrentUserState from "@/components/LiveCurrentUserState";
import { useAppAccess } from "@/contexts/AppAccessContext";
import { useAppData } from "@/contexts/AppDataContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useMobileLayout } from "@/contexts/MobileLayoutContext";
import {
  fetchMyProfilePhotoAccessRequests,
  respondToProfilePhotoAccess,
  revokeProfilePhotoAccess,
} from "@/lib/supabase/photoPrivacy";
import { goBackOrReplace } from "@/lib/routing/navigation";
import { platformShadow } from "@/lib/ui/shadows";

const REQUESTS_QUERY_KEY = ["profile-photo-access-requests"] as const;

export default function PhotoAccessScreen() {
  const { topInset, bottomInset } = useMobileLayout();
  const { colors } = useTheme();
  const { dataSourceMode } = useAppAccess();
  const { isCurrentUserError, isCurrentUserLoading, errorMessage } = useAppData();
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");
  const requestsQuery = useQuery({
    queryKey: REQUESTS_QUERY_KEY,
    queryFn: fetchMyProfilePhotoAccessRequests,
    enabled: dataSourceMode === "live" && !isCurrentUserLoading,
    staleTime: 10_000,
  });

  async function handleRequest(requestId: string, approve: boolean) {
    setBusyId(requestId);
    setNotice("");
    try {
      await respondToProfilePhotoAccess(requestId, approve);
      setNotice(approve ? "Photo access approved." : "Photo access declined.");
      await queryClient.invalidateQueries({ queryKey: REQUESTS_QUERY_KEY });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update photo access.");
    } finally {
      setBusyId("");
    }
  }

  async function handleRevoke(viewerId: string) {
    setBusyId(viewerId);
    setNotice("");
    try {
      await revokeProfilePhotoAccess(viewerId);
      setNotice("Photo access revoked.");
      await queryClient.invalidateQueries({ queryKey: REQUESTS_QUERY_KEY });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not revoke photo access.");
    } finally {
      setBusyId("");
    }
  }

  if (dataSourceMode !== "live" || isCurrentUserLoading || isCurrentUserError) {
    return (
      <LiveCurrentUserState
        isError={isCurrentUserError || dataSourceMode !== "live"}
        errorMessage={dataSourceMode !== "live" ? "Sign in to manage private photo access." : errorMessage}
        activeTab="profile"
      />
    );
  }

  const requests = requestsQuery.data ?? [];
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: topInset + 18, borderBottomColor: colors.cardBorder }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go back" style={styles.iconButton} onPress={() => goBackOrReplace("/profile")}>
          <BackIcon chevron size={24} color={colors.foreground} />
        </TouchableOpacity>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: colors.foreground }]}>Private photo access</Text>
          <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Choose who can view protected photos.</Text>
        </View>
        <View style={styles.iconButton}><Lock size={20} color={colors.primary} /></View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 24 }]}>
        {notice ? <Text style={[styles.notice, { color: colors.primary }]}>{notice}</Text> : null}
        {requestsQuery.isLoading ? <ActivityIndicator color={colors.primary} /> : null}
        {!requestsQuery.isLoading && requests.length === 0 ? (
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <ShieldCheck size={28} color={colors.primary} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No photo requests</Text>
            <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>New requests will appear here when your photos require approval.</Text>
          </View>
        ) : null}

        {requests.map((request) => {
          const busy = busyId === request.id || busyId === request.requesterId;
          return (
            <View key={request.id} style={[styles.row, { backgroundColor: colors.card, borderColor: colors.cardBorder }, platformShadow({ color: "#000000", offsetY: 4, radius: 10, opacity: 0.08, elevation: 4 })]}>
              <Avatar uri={request.requesterAvatar} name={request.requesterName} style={[styles.avatar, { backgroundColor: colors.secondary }]} />
              <View style={styles.personCopy}>
                <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>{request.requesterName}</Text>
                <Text style={[styles.status, { color: colors.mutedForeground }]}>{request.status === "pending" ? "Wants to view your photos" : "Can view your photos"}</Text>
              </View>
              {request.status === "pending" ? (
                <View style={styles.actions}>
                  <TouchableOpacity testID={`photo-access-reject-${request.id}`} accessibilityRole="button" accessibilityLabel={`Decline ${request.requesterName}`} accessibilityState={{ disabled: busy, busy }} aria-disabled={busy} disabled={busy} style={[styles.actionButton, { backgroundColor: colors.secondary }]} onPress={() => void handleRequest(request.id, false)}>
                    <X size={18} color={colors.destructive} />
                  </TouchableOpacity>
                  <TouchableOpacity testID={`photo-access-approve-${request.id}`} accessibilityRole="button" accessibilityLabel={`Approve ${request.requesterName}`} accessibilityState={{ disabled: busy, busy }} aria-disabled={busy} disabled={busy} style={[styles.actionButton, { backgroundColor: colors.primary }]} onPress={() => void handleRequest(request.id, true)}>
                    <Check size={18} color={colors.primaryButtonText} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity testID={`photo-access-revoke-${request.id}`} accessibilityRole="button" accessibilityLabel={`Revoke access for ${request.requesterName}`} accessibilityState={{ disabled: busy, busy }} aria-disabled={busy} disabled={busy} style={[styles.revokeButton, { borderColor: colors.cardBorder }]} onPress={() => void handleRevoke(request.requesterId)}>
                  <Text style={[styles.revokeText, { color: colors.destructive }]}>{busy ? "Saving..." : "Revoke"}</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { minHeight: 88, paddingTop: 18, paddingHorizontal: 14, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", gap: 10 },
  iconButton: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { fontSize: 20, lineHeight: 25, fontWeight: "900" },
  subtitle: { marginTop: 2, fontSize: 13, lineHeight: 18 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  notice: { fontSize: 14, lineHeight: 20, fontWeight: "700", textAlign: "center" },
  empty: { minHeight: 180, borderWidth: 1, borderRadius: 8, padding: 24, alignItems: "center", justifyContent: "center" },
  emptyTitle: { marginTop: 12, fontSize: 17, lineHeight: 22, fontWeight: "900" },
  emptyBody: { marginTop: 5, fontSize: 14, lineHeight: 20, textAlign: "center" },
  row: { minHeight: 78, borderWidth: 1, borderRadius: 8, padding: 12, flexDirection: "row", alignItems: "center", gap: 11 },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  personCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: "900" },
  status: { marginTop: 2, fontSize: 12, lineHeight: 17 },
  actions: { flexDirection: "row", gap: 8 },
  actionButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  revokeButton: { minWidth: 70, height: 38, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  revokeText: { fontSize: 13, fontWeight: "800" },
});
