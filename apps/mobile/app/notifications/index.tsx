import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { EmptyState } from "@/components/common/EmptyState";
import { LoadingCard } from "@/components/common/LoadingCard";
import { RevealBlock } from "@/components/common/RevealBlock";
import { Screen } from "@/components/common/Screen";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { NotificationCard } from "@/components/notifications/NotificationCard";
import { useNotifications } from "@/hooks/use-notifications";
import { normalizeEntityRoute } from "@/lib/entity-resolution";
import { markNotificationReadAction } from "@/services/mock-api";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";

export default function NotificationsScreen() {
  const { data, isFetching, isLoading } = useNotifications();
  const { colors, palette, typography } = useThemeV2();
  const markNotificationRead = useAppStore((state) => state.markNotificationRead);
  const markAllNotificationsRead = useAppStore((state) => state.markAllNotificationsRead);
  const localNotifications = useAppStore((state) => state.localNotifications);
  const unreadCount = data?.filter((item) => !item.read).length ?? 0;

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
              <AIInsightChip label={`${localNotifications.length} local`} tone="mint" />
            </View>
          </GlassPanel>
        </RevealBlock>

        {data?.length ? (
          <RevealBlock delay={80}>
            <GlassPanel glow="default">
              <View style={styles.toolbar}>
                <Text style={[styles.toolbarTitle, { color: colors.text }]}>Triage fast</Text>
                <Text
                  onPress={() => {
                    markAllNotificationsRead(data);
                    void markNotificationReadAction();
                  }}
                  style={[styles.toolbarAction, { color: colors.text, borderColor: colors.border }]}
                >
                  Mark all read
                </Text>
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

        {data?.length ? (
          <>
            {data.map((item, index) => (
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
            title="No notifications yet"
            description="When people respond or new local moments appear, they will land here."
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
  toolbarTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  toolbarAction: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    textAlignVertical: "center",
    includeFontPadding: false,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 12,
    fontWeight: "700",
    overflow: "hidden"
  }
});
