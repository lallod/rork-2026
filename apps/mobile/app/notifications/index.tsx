import { useState } from "react";
import { router } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { NotificationCard } from "@/components/notifications/NotificationCard";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useNotifications } from "@/hooks/use-notifications";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { markNotificationReadAction } from "@/services/mock-api";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";
import type { ResolvedAppNotification } from "@/types";

type NotificationFilter = "all" | "unread" | "social" | "events" | "services";

const filters: Array<{ id: NotificationFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "social", label: "Social" },
  { id: "events", label: "Events" },
  { id: "services", label: "Services" }
];

function filterNotification(item: ResolvedAppNotification, filter: NotificationFilter) {
  if (filter === "unread") return !item.read;
  if (filter === "social") return item.type === "follow" || item.type === "connect" || item.type === "like" || item.type === "comment" || item.type === "post";
  if (filter === "events") return item.type === "event" || item.entityType === "event";
  if (filter === "services") return item.type === "service" || item.entityType === "service";
  return true;
}

function getEmptyCopy(filter: NotificationFilter) {
  if (filter === "unread") {
    return {
      title: "No unread notifications",
      description: "You are caught up. New replies, matches, services, and event updates will appear here."
    };
  }

  if (filter === "social") {
    return {
      title: "No social notifications",
      description: "Follows, comments, likes, and profile signals will appear here."
    };
  }

  if (filter === "events") {
    return {
      title: "No event notifications",
      description: "RSVPs, event reminders, and local gathering updates will appear here."
    };
  }

  if (filter === "services") {
    return {
      title: "No service notifications",
      description: "Provider replies, service saves, and marketplace updates will appear here."
    };
  }

  return {
    title: "No notifications yet",
    description: "When people respond or new local moments appear, they will land here."
  };
}

export default function NotificationsScreen() {
  const { data, isFetching, isLoading } = useNotifications();
  const { colors, palette, typography } = useThemeV2();
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>("all");
  const markNotificationRead = useAppStore((state) => state.markNotificationRead);
  const markAllNotificationsRead = useAppStore((state) => state.markAllNotificationsRead);
  const unreadCount = data?.filter((item) => !item.read).length ?? 0;
  const visibleLocalCount = data?.filter((item) => item.id.startsWith("local-")).length ?? 0;
  const filteredNotifications = data?.filter((item) => filterNotification(item, activeFilter)) ?? [];
  const emptyCopy = getEmptyCopy(activeFilter);
  const isMarkAllReadDisabled = unreadCount === 0 || isFetching;

  return (
    <Screen title="Inbox" subtitle="Signals, replies, events, and people updates from your Kurdish network.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <RevealBlock delay={30}>
          <GlassPanel glow="forum">
            <View style={styles.heroCopy}>
              <Text style={[styles.kicker, { color: palette.ice }]}>KurdLove Inbox</Text>
              <Text style={[styles.heroTitle, { color: colors.text, fontSize: typography.display.md }]}>A softer social inbox, not a noisy alert center.</Text>
              <Text style={[styles.heroBody, { color: colors.muted }]}>Track replies, follow activity, local invites, and useful signals from your community.</Text>
            </View>
            <View style={styles.heroStats}>
              <AIInsightChip label={`${data?.length ?? 0} total`} tone="ice" />
              <AIInsightChip label={`${unreadCount} unread`} tone={unreadCount ? "accent" : "mint"} />
              <AIInsightChip label={`${visibleLocalCount} local`} tone="mint" />
            </View>
          </GlassPanel>
        </RevealBlock>

        {data?.length ? (
          <RevealBlock delay={80}>
            <GlassPanel glow="default">
              <View style={styles.toolbar}>
                <Text style={[styles.toolbarTitle, { color: colors.text }]}>Triage fast</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mark all notifications read"
                  accessibilityState={{ disabled: isMarkAllReadDisabled, busy: isFetching }}
                  disabled={isMarkAllReadDisabled}
                  onPress={() => {
                    if (isMarkAllReadDisabled) {
                      return;
                    }

                    markAllNotificationsRead(data);
                    void markNotificationReadAction();
                  }}
                  style={[styles.toolbarAction, { borderColor: colors.border }, isMarkAllReadDisabled ? styles.disabledAction : null]}
                >
                  <Text style={[styles.toolbarActionText, { color: colors.text }]}>{unreadCount ? "Mark all read" : "All read"}</Text>
                </Pressable>
              </View>
              <View style={styles.filterRow}>
                {filters.map((filter) => (
                  <SelectionChip
                    key={filter.id}
                    label={filter.label}
                    selected={activeFilter === filter.id}
                    onPress={() => setActiveFilter(filter.id)}
                    backgroundColor={colors.backgroundElevated}
                    borderColor={colors.border}
                    selectedBackgroundColor={palette.aurora}
                    selectedBorderColor={palette.aurora}
                    textColor={colors.text}
                    selectedTextColor="#FFFFFF"
                  />
                ))}
              </View>
            </GlassPanel>
          </RevealBlock>
        ) : null}

        {isLoading && !data?.length ? (
          <>
            <RevealBlock delay={100}>
              <LoadingCard variant="notification" />
            </RevealBlock>
            <RevealBlock delay={140}>
              <LoadingCard variant="notification" />
            </RevealBlock>
          </>
        ) : null}

        {filteredNotifications.length ? (
          <>
            {filteredNotifications.map((item, index) => (
              <RevealBlock key={item.id} delay={120 + index * 35}>
                <NotificationCard
                  notification={item}
                  onOpen={() => {
                    markNotificationRead(item.id);
                    void markNotificationReadAction(item.id);
                    const route = normalizeEntityRoute(item.route);
                    if (route && item.entityId) {
                      router.push({ pathname: route as never, params: { id: item.entityId } });
                    }
                  }}
                  onMarkRead={() => {
                    markNotificationRead(item.id);
                    void markNotificationReadAction(item.id);
                  }}
                />
              </RevealBlock>
            ))}
          </>
        ) : (
          <EmptyState
            title={emptyCopy.title}
            description={emptyCopy.description}
            actionLabel="Go to Feed"
            onAction={() => router.push("/")}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 14
  },
  heroCopy: {
    gap: 8
  },
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  heroTitle: {
    fontWeight: "800"
  },
  heroBody: {
    fontSize: 14,
    lineHeight: 20
  },
  heroStats: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  toolbar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8
  },
  toolbarTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  toolbarAction: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden"
  },
  toolbarActionText: {
    includeFontPadding: false,
    fontSize: 12,
    fontWeight: "700"
  },
  disabledAction: {
    opacity: 0.55
  }
});
