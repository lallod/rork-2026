import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Stack, router } from "expo-router";
import { Image } from "expo-image";
import { Check, MessageCircle, Shield, X } from "lucide-react-native";
import { useTheme } from "@/contexts/ThemeContext";

const initialRequests = [
  {
    id: "req-1",
    userId: "3",
    name: "Rezan Khalid",
    avatar: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&h=200&fit=crop&crop=face",
    message: "Hi, I saw your post about Newroz. Would love to connect.",
    time: "18m ago",
  },
  {
    id: "req-2",
    userId: "5",
    name: "Karwan Soran",
    avatar: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=200&h=200&fit=crop&crop=face",
    message: "Your culture photos are beautiful. Can I ask where they were taken?",
    time: "1h ago",
  },
];

export default function MessageRequestsScreen() {
  const { colors } = useTheme();
  const [requests, setRequests] = useState(initialRequests);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: "Message Requests", headerShown: true }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
          <Shield size={18} color={colors.primary} />
          <View style={styles.infoCopy}>
            <Text style={[styles.infoTitle, { color: colors.foreground }]}>Review before chatting</Text>
            <Text style={[styles.infoText, { color: colors.mutedForeground }]}>Accept requests you want in your inbox. Declined requests are removed locally in this preview.</Text>
          </View>
        </View>

        {requests.map((request) => (
          <View key={request.id} style={[styles.requestCard, { backgroundColor: colors.card, borderColor: colors.cardBorder }]}>
            <Image source={{ uri: request.avatar }} style={[styles.avatar, { backgroundColor: colors.secondary }]} contentFit="cover" />
            <View style={styles.requestBody}>
              <View style={styles.requestTop}>
                <Text style={[styles.name, { color: colors.foreground }]}>{request.name}</Text>
                <Text style={[styles.time, { color: colors.mutedForeground }]}>{request.time}</Text>
              </View>
              <Text style={[styles.message, { color: colors.textSecondary }]}>{request.message}</Text>
              <View style={styles.actionsRow}>
                <TouchableOpacity style={[styles.secondaryButton, { backgroundColor: colors.secondary }]} activeOpacity={0.75} onPress={() => setRequests((items) => items.filter((item) => item.id !== request.id))}>
                  <X size={15} color={colors.mutedForeground} />
                  <Text style={[styles.secondaryText, { color: colors.mutedForeground }]}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.primary }]} activeOpacity={0.75} onPress={() => router.push({ pathname: "/messages/chat", params: { userId: request.userId, userName: request.name } })}>
                  <Check size={15} color={colors.primaryButtonText} />
                  <Text style={[styles.primaryText, { color: colors.primaryButtonText }]}>Accept</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        ))}

        {requests.length === 0 && (
          <View style={styles.emptyState}>
            <MessageCircle size={34} color={colors.border} />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No pending requests</Text>
            <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>New requests will appear here.</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  infoCard: { flexDirection: "row", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, padding: 13 },
  infoCopy: { flex: 1 },
  infoTitle: { fontSize: 14, fontWeight: "900" as const },
  infoText: { fontSize: 12, lineHeight: 17, marginTop: 3 },
  requestCard: { flexDirection: "row", gap: 11, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12 },
  avatar: { width: 48, height: 48, borderRadius: 18 },
  requestBody: { flex: 1 },
  requestTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  name: { fontSize: 14, fontWeight: "900" as const },
  time: { fontSize: 11, fontWeight: "700" as const },
  message: { fontSize: 13, lineHeight: 18, marginTop: 5 },
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  secondaryButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 15, paddingVertical: 9 },
  primaryButton: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, borderRadius: 15, paddingVertical: 9 },
  secondaryText: { fontSize: 12, fontWeight: "900" as const },
  primaryText: { fontSize: 12, fontWeight: "900" as const },
  emptyState: { alignItems: "center", paddingTop: 70, gap: 7 },
  emptyTitle: { fontSize: 16, fontWeight: "900" as const },
  emptyText: { fontSize: 13 },
});
