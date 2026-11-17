import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { Screen } from "@/components/common/Screen";
import { LoadingCard } from "@/components/common/LoadingCard";
import { radius } from "@/constants/theme";
import { useDemoSnapshotControls } from "@/hooks/useDemoSnapshotControls";
import { useTheme } from "@/hooks/use-theme";

export default function DemoSnapshotScreen() {
  const { colors } = useTheme();
  const {
    appState,
    handleShareSnapshot,
    inspectorQuery,
    isLoading,
    latestResolvedNotification,
    latestResolvedSave,
    openInspector,
    openSnapshotRoute,
    primaryRoute,
    refreshSnapshot,
    resumeScenario,
    snapshotPayload,
    snapshotString
  } = useDemoSnapshotControls();

  return (
    <Screen
      title="Snapshot"
      subtitle="A structured export view of the current KurdLove session, backend status, and local overrides."
      right={
        <View style={styles.headerActions}>
          {!appState.presenterMode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share snapshot"
              onPress={() => {
                void handleShareSnapshot();
              }}
              style={({ pressed }) => [
                styles.refreshButton,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  opacity: pressed ? 0.72 : 1
                }
              ]}
            >
              <Text style={[styles.refreshButtonText, { color: colors.text }]}>Share</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh snapshot"
            onPress={refreshSnapshot}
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
        {isLoading ? (
          <>
            <LoadingCard variant="feed" />
            <LoadingCard variant="service" />
          </>
        ) : null}

        {!isLoading ? (
          <>
            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.accent }]}>Snapshot summary</Text>
              <Text style={[styles.value, { color: colors.text }]}>
                {snapshotPayload.session.scenario} | {snapshotPayload.session.filters.city}, {snapshotPayload.session.filters.country}
              </Text>
              <Text style={[styles.supporting, { color: colors.muted }]}>
                Generated at {snapshotPayload.generatedAt}. Backend mode: {snapshotPayload.backend?.mode ?? "unavailable"}.
              </Text>
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.accent }]}>Readable overview</Text>
              <Text style={[styles.supporting, { color: colors.text }]}>
                User: {snapshotPayload.session.user?.displayName ?? "Guest"} | Language: {snapshotPayload.session.filters.language}
              </Text>
              <Text style={[styles.supporting, { color: colors.text }]}>
                Local posts: {snapshotPayload.localOverrides.posts.length} | Local questions: {snapshotPayload.localOverrides.questions.length}
              </Text>
              <Text style={[styles.supporting, { color: colors.text }]}>
                Local services: {snapshotPayload.localOverrides.services.length} | Local events: {snapshotPayload.localOverrides.events.length}
              </Text>
              <Text style={[styles.supporting, { color: colors.text }]}>
                Visible alerts: {snapshotPayload.visibleState.notifications.length} | Local alert overrides: {snapshotPayload.localOverrides.notifications.length}
              </Text>
              <Text style={[styles.supporting, { color: colors.text }]}>
                Visible saves: {snapshotPayload.visibleState.savedItems.length} | Local save overrides: {snapshotPayload.localOverrides.savedEntries.length}
              </Text>
            </View>

            <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.label, { color: colors.accent }]}>Quick actions</Text>
              <Text style={[styles.supporting, { color: colors.muted }]}>
                Jump back into the most relevant KurdLove surface from this snapshot context.
              </Text>
              <View style={styles.actionRow}>
                <ActionPillButton
                  label={primaryRoute.label}
                  onPress={() => openSnapshotRoute(primaryRoute.route)}
                  backgroundColor={colors.accent}
                  textColor={colors.background}
                  fullWidth={false}
                />
                <ActionPillButton
                  label="Open inspector"
                  onPress={openInspector}
                  backgroundColor={colors.card}
                  textColor={colors.text}
                  borderColor={colors.border}
                  fullWidth={false}
                />
              </View>
              {appState.activeDemoScenario ? (
                <View style={styles.actionRow}>
                  <ActionPillButton
                    label="Resume scenario"
                    onPress={() => resumeScenario(false)}
                    backgroundColor={colors.card}
                    textColor={colors.text}
                    borderColor={colors.border}
                    fullWidth={false}
                  />
                  {!appState.presenterMode ? (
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
              {latestResolvedSave?.route ? (
                <View style={styles.actionRow}>
                  <ActionPillButton
                    label={`Latest save: ${latestResolvedSave.entityMeta ?? latestResolvedSave.entityType}`}
                    onPress={() => openSnapshotRoute(latestResolvedSave.route, latestResolvedSave.entityId)}
                    backgroundColor={colors.card}
                    textColor={colors.text}
                    borderColor={colors.border}
                    fullWidth={false}
                  />
                </View>
              ) : null}
              {latestResolvedNotification?.route ? (
                <View style={styles.actionRow}>
                  <ActionPillButton
                    label={`Latest alert: ${latestResolvedNotification.entityMeta ?? latestResolvedNotification.type}`}
                    onPress={() => openSnapshotRoute(latestResolvedNotification.route, latestResolvedNotification.entityId)}
                    backgroundColor={colors.card}
                    textColor={colors.text}
                    borderColor={colors.border}
                    fullWidth={false}
                  />
                </View>
              ) : null}
            </View>

            {!appState.presenterMode ? (
              <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.label, { color: colors.accentAlt }]}>Raw snapshot payload</Text>
                <Text selectable style={[styles.jsonText, { color: colors.text }]}>
                  {snapshotString}
                </Text>
              </View>
            ) : null}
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
    gap: 16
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
  refreshButtonText: {
    fontSize: 13,
    fontWeight: "800"
  },
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    gap: 8
  },
  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  label: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  value: {
    fontSize: 18,
    fontWeight: "700"
  },
  supporting: {
    fontSize: 14,
    lineHeight: 20
  },
  jsonText: {
    fontFamily: "monospace",
    fontSize: 12,
    lineHeight: 18
  }
});
