import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/common/Screen";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { LoadingCard } from "@/components/common/LoadingCard";
import { getQuestionById } from "@/constants/mock-data";
import { radius } from "@/constants/theme";
import { useDemoInspectorControls } from "@/hooks/useDemoInspectorControls";
import { useTheme } from "@/hooks/use-theme";
import { resolveNotification, resolveSavedEntry } from "@/lib/entity-resolution";
import { useAppStore } from "@/store/app-store";

type InspectorSectionProps = {
  title: string;
  subtitle: string;
  items: Array<{
    id: string;
    title: string;
    body: string;
    meta: string;
    onPress?: () => void;
  }>;
};

function InspectorSection({ title, subtitle, items }: InspectorSectionProps) {
  const { colors } = useTheme();

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.muted }]}>{subtitle}</Text>
      </View>
      {items.length ? (
        items.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            accessibilityState={{ disabled: !item.onPress }}
            onPress={item.onPress}
            disabled={!item.onPress}
            style={({ pressed }) => [
              styles.itemCard,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: item.onPress && pressed ? 0.72 : 1
              }
            ]}
          >
            <Text style={[styles.itemTitle, { color: colors.text }]}>{item.title}</Text>
            <Text style={[styles.itemBody, { color: colors.muted }]}>{item.body}</Text>
            <Text style={[styles.itemMeta, { color: colors.accent }]}>{item.meta}</Text>
          </Pressable>
        ))
      ) : (
        <View style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Nothing active here yet</Text>
          <Text style={[styles.emptyBody, { color: colors.muted }]}>
            This scenario is currently light in this area. Try another preset or trigger a developer action.
          </Text>
        </View>
      )}
    </View>
  );
}

type DiffMetric = {
  key: string;
  backend: number;
  local: number;
};

function SessionDiffSection({ metrics }: { metrics: DiffMetric[] }) {
  const { colors } = useTheme();

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Session diff</Text>
        <Text style={[styles.sectionSubtitle, { color: colors.muted }]}>
          Compare the active backend dataset with the local overrides layered on this device.
        </Text>
      </View>
      <View style={styles.diffGrid}>
        {metrics.map((metric) => (
          <View key={metric.key} style={[styles.diffCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.diffTitle, { color: colors.text }]}>{metric.key}</Text>
            <Text style={[styles.diffValue, { color: colors.accent }]}>backend {metric.backend}</Text>
            <Text style={[styles.diffValue, { color: colors.text }]}>local {metric.local}</Text>
            <Text style={[styles.diffHint, { color: colors.muted }]}>
              {metric.local === 0 ? "No local override" : `${metric.local} local changes active`}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function DemoInspectorScreen() {
  const { colors } = useTheme();
  const {
    activeDemoScenario,
    diffMetrics,
    inspectorQuery,
    openResolvedRoute,
    openSnapshot,
    openStaticRoute,
    presenterMode,
    refreshInspector,
    resumeScenario,
    scenarioLabel
  } = useDemoInspectorControls();
  const draftedPosts = useAppStore((state) => state.draftedPosts);
  const draftedPostComments = useAppStore((state) => state.draftedPostComments);
  const draftedQuestions = useAppStore((state) => state.draftedQuestions);
  const draftedAnswers = useAppStore((state) => state.draftedAnswers);
  const draftedEvents = useAppStore((state) => state.draftedEvents);
  const draftedServices = useAppStore((state) => state.draftedServices);
  const localNotifications = useAppStore((state) => state.localNotifications);
  const savedEntries = useAppStore((state) => state.savedEntries);

  const data = inspectorQuery.data;

  return (
    <Screen
      title="Inspector"
      subtitle="Inspect the active backend or device dataset behind the current KurdLove session."
      right={
        <View style={styles.headerActions}>
          {!presenterMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open snapshot"
              onPress={openSnapshot}
              style={({ pressed }) => [
                styles.refreshButton,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.72 : 1
                }
              ]}
            >
              <Text style={[styles.refreshButtonText, { color: colors.text }]}>Snapshot</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh inspector"
            onPress={refreshInspector}
            style={({ pressed }) => [
              styles.refreshButton,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                opacity: inspectorQuery.isFetching || pressed ? 0.72 : 1
              }
            ]}
          >
            <Text style={[styles.refreshButtonText, { color: colors.text }]}>
              {inspectorQuery.isFetching ? "Refreshing..." : "Refresh"}
            </Text>
          </Pressable>
        </View>
      }
    >
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={[styles.bannerCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.bannerLabel, { color: colors.accent }]}>Active scenario</Text>
          <Text style={[styles.bannerTitle, { color: colors.text }]}>{scenarioLabel}</Text>
          <Text style={[styles.bannerBody, { color: colors.muted }]}>
            The inspector is showing the content stack currently driving this KurdLove session.
          </Text>
          {activeDemoScenario ? (
            <View style={styles.bannerActions}>
              <ActionPillButton
                label="Resume scenario"
                onPress={() => resumeScenario(false)}
                backgroundColor={colors.accent}
                textColor={colors.background}
                fullWidth={false}
              />
              {!presenterMode ? (
                <ActionPillButton
                  label="Resume presenter"
                  onPress={() => resumeScenario(true)}
                  backgroundColor={colors.card}
                  textColor={colors.text}
                  borderColor={colors.border}
                  fullWidth={false}
                />
              ) : null}
            </View>
          ) : null}
        </View>
        {inspectorQuery.isLoading ? (
          <>
            <LoadingCard variant="feed" />
            <LoadingCard variant="question" />
            <LoadingCard variant="event" />
            <LoadingCard variant="service" />
          </>
        ) : null}

        {data ? (
          <>
            <SessionDiffSection
              metrics={diffMetrics}
            />
            {!presenterMode ? (
              <InspectorSection
                title="Local overrides"
                subtitle="Concrete content and state added on this device during the current session."
                items={[
                  ...draftedPosts.slice(0, 3).map((item) => ({
                    id: `local-post-${item.id}`,
                    title: item.caption,
                    body: "Local draft post layered above backend feed content.",
                    meta: `post | ${item.likes} likes | ${item.comments} comments`,
                    onPress: () => openStaticRoute("/post/[id]", item.id)
                  })),
                  ...draftedPostComments.slice(0, 3).map((item) => ({
                    id: `local-comment-${item.id}`,
                    title: item.body,
                    body: "Local comment not yet reflected in the backend inspector snapshot.",
                    meta: `comment | post ${item.postId}`,
                    onPress: () => openStaticRoute("/post/[id]", item.postId)
                  })),
                  ...draftedQuestions.slice(0, 3).map((item) => ({
                    id: `local-question-${item.id}`,
                    title: item.title,
                    body: `${item.category.label} | ${item.city}, ${item.country}`,
                    meta: `question | ${item.answersCount} answers`,
                    onPress: () => openStaticRoute("/question/[id]", item.id)
                  })),
                  ...draftedAnswers.slice(0, 3).map((item) => ({
                    id: `local-answer-${item.id}`,
                    title: item.body,
                    body: getQuestionById(item.questionId)?.title ?? `Question ${item.questionId}`,
                    meta: `answer | ${item.likes} likes`,
                    onPress: () => openStaticRoute("/question/[id]", item.questionId)
                  })),
                  ...draftedEvents.slice(0, 3).map((item) => ({
                    id: `local-event-${item.id}`,
                    title: item.title,
                    body: `${item.category} | ${item.city}, ${item.country}`,
                    meta: `event | ${item.attendees} attending`,
                    onPress: () => openStaticRoute("/event/[id]", item.id)
                  })),
                  ...draftedServices.slice(0, 3).map((item) => ({
                    id: `local-service-${item.id}`,
                    title: item.name,
                    body: `${item.category} | ${item.city}, ${item.country}`,
                    meta: `service | ${item.rating.toFixed(1)} rating`,
                    onPress: () => openStaticRoute("/service/[id]", item.id)
                  })),
                  ...localNotifications.slice(0, 3).map((item) => {
                    const resolved = resolveNotification(item);
                    return {
                      id: `local-notification-${item.id}`,
                      title: resolved.entityTitle ?? resolved.title,
                      body: resolved.body,
                      meta: `notification | ${resolved.entityMeta ?? item.type}`,
                      onPress: () => openResolvedRoute(resolved.route, item.entityId)
                    };
                  }),
                  ...savedEntries.slice(0, 3).map((item) => {
                    const resolved = resolveSavedEntry(item);
                    return {
                      id: `local-save-${item.id}`,
                      title: resolved.entityTitle ?? item.entityId,
                      body: `Saved ${resolved.entityMeta?.toLowerCase() ?? item.entityType} on this device`,
                      meta: `save | ${resolved.entityMeta ?? item.entityType}`,
                      onPress: () => openResolvedRoute(resolved.route, item.entityId)
                    };
                  })
                ]}
              />
            ) : null}
            <InspectorSection
              title="Feed posts"
              subtitle="Latest community content in the active dataset."
              items={data.feedPosts.map((item) => ({
                id: item.id,
                title: item.caption,
                body: `${item.city}, ${item.country}`,
                meta: `${item.likes} likes | ${item.comments} comments`,
                onPress: () => openStaticRoute("/post/[id]", item.id)
              }))}
            />
            <InspectorSection
              title="Questions"
              subtitle="Ask content currently available to the app."
              items={data.questions.map((item) => ({
                id: item.id,
                title: item.title,
                body: `${item.category} | ${item.city}, ${item.country}`,
                meta: `${item.answersCount} answers`,
                onPress: () => openStaticRoute("/question/[id]", item.id)
              }))}
            />
            <InspectorSection
              title="Events"
              subtitle="Upcoming gatherings currently present in the dataset."
              items={data.events.map((item) => ({
                id: item.id,
                title: item.title,
                body: `${item.category} | ${item.city}, ${item.country}`,
                meta: `${item.dateLabel} | ${item.attendees} attending`,
                onPress: () => openStaticRoute("/event/[id]", item.id)
              }))}
            />
            <InspectorSection
              title="Services"
              subtitle="Trusted businesses and practical help available right now."
              items={data.services.map((item) => ({
                id: item.id,
                title: item.name,
                body: `${item.category} | ${item.city}, ${item.country}`,
                meta: `${item.rating.toFixed(1)} rating | ${item.reviews} reviews${item.verified ? " | verified" : ""}`,
                onPress: () => openStaticRoute("/service/[id]", item.id)
              }))}
            />
            <InspectorSection
              title="Notifications"
              subtitle="Current inbox entries in the active session dataset."
              items={data.notifications.map((item) => ({
                id: item.id,
                title: item.entityTitle ?? item.title,
                body: item.body,
                meta: `${item.entityMeta ?? item.type} | ${item.read ? "read" : "unread"}`,
                onPress: () => openResolvedRoute(item.route, item.entityId)
              }))}
            />
            <InspectorSection
              title="Saved items"
              subtitle="Saved references currently available from the backend or device data."
              items={data.savedItems.map((item) => ({
                id: item.id,
                title: item.entityTitle ?? `${item.entityType} | ${item.entityId}`,
                body: `Persisted ${item.entityMeta?.toLowerCase() ?? item.entityType} reference`,
                meta: item.createdAt,
                onPress: () => openResolvedRoute(item.route, item.entityId)
              }))}
            />
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 18
  },
  refreshButton: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10
  },
  headerActions: {
    flexDirection: "row",
    gap: 8
  },
  bannerCard: {
    borderWidth: 1,
    borderRadius: radius.xl,
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 6
  },
  bannerLabel: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  bannerTitle: {
    fontSize: 18,
    fontWeight: "800"
  },
  bannerBody: {
    fontSize: 13,
    lineHeight: 18
  },
  bannerActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 6
  },
  refreshButtonText: {
    fontSize: 13,
    fontWeight: "800"
  },
  section: {
    gap: 10
  },
  diffGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  diffCard: {
    minWidth: 132,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4
  },
  diffTitle: {
    fontSize: 13,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.7
  },
  diffValue: {
    fontSize: 14,
    fontWeight: "700"
  },
  diffHint: {
    fontSize: 12,
    lineHeight: 16
  },
  sectionHeader: {
    gap: 4
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "800"
  },
  sectionSubtitle: {
    fontSize: 13,
    lineHeight: 18
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 6
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  itemBody: {
    fontSize: 13,
    lineHeight: 18
  },
  itemMeta: {
    fontSize: 12,
    fontWeight: "700"
  },
  emptyCard: {
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 6
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  emptyBody: {
    fontSize: 13,
    lineHeight: 18
  }
});
