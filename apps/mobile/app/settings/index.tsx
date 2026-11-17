import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SettingsActionCard } from "@/components/settings/SettingsActionCard";
import { palette, radius } from "@/constants/theme";
import { useSettingsDemoControls } from "@/hooks/useSettingsDemoControls";
import { useNotifications } from "@/hooks/use-notifications";
import { useSavedItems } from "@/hooks/use-saved-items";
import { getBlockedMemberCount } from "@/lib/blocked-content";
import { ALLOW_DEMO_TOOLS, ALLOW_LOCAL_DATA_FALLBACK } from "@/lib/demo-access";
import { useAppStore } from "@/store/app-store";
import { useTheme } from "@/hooks/use-theme";
import { useAuthStore } from "@/store/auth-store";

const scenarioCopy = {
  "fresh-user": {
    label: "Fresh user",
    body: "Clean profile, light interests, and almost no local activity."
  },
  "busy-community": {
    label: "Busy community",
    body: "Stockholm-heavy activity with posts, questions, saves, and stronger social signals."
  },
  "events-heavy": {
    label: "Events-heavy city",
    body: "Pushes KurdLove toward event discovery with more local gatherings and reminders."
  },
  "services-heavy": {
    label: "Services-heavy city",
    body: "Centers the app around trusted services, saved help flows, and practical discovery."
  }
} as const;

export default function SettingsScreen() {
  const { colors } = useTheme();
  const {
    apiStatus,
    handleApplyScenario,
    handleReseedBackend,
    handleResetDemo,
    handleSyncFromBackend,
    isApplyingPreset,
    isCheckingApi,
    isReseedingBackend,
    isResetting,
    isRunningDevAction,
    isRunningWalkthrough,
    isSyncingLocal,
    refreshApiStatus,
    runDemoWalkthrough,
    runDeveloperAction
  } = useSettingsDemoControls();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const language = useAppStore((state) => state.language);
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const presenterMode = useAppStore((state) => state.presenterMode);
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const profile = useAppStore((state) => state.profile);
  const selectedInterestCount = useAppStore((state) => state.selectedInterestIds.length);
  const qaCompletedIds = useAppStore((state) => state.qaCompletedIds);
  const notificationPreferences = useAppStore((state) => state.notificationPreferences);
  const privacySettings = useAppStore((state) => state.privacySettings);
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const themeMode = useAppStore((state) => state.themeMode);
  const recentSearches = useAppStore((state) => state.recentSearches.length);
  const localNotificationsCount = useAppStore((state) => state.localNotifications.length);
  const likedPostCount = useAppStore((state) => state.likedPostIds.length);
  const followedCount = useAppStore((state) => state.followedProfileIds.length);
  const connectedCount = useAppStore((state) => state.connectedProfileIds.length);
  const draftedPostsCount = useAppStore((state) => state.draftedPosts.length);
  const draftedCommentsCount = useAppStore((state) => state.draftedPostComments.length);
  const draftedQuestionsCount = useAppStore((state) => state.draftedQuestions.length);
  const draftedAnswersCount = useAppStore((state) => state.draftedAnswers.length);
  const draftedEventsCount = useAppStore((state) => state.draftedEvents.length);
  const draftedServicesCount = useAppStore((state) => state.draftedServices.length);
  const savedEntriesCount = useAppStore((state) => state.savedEntries.length);
  const reportsCount = useAppStore((state) => state.reports.length);
  const setPresenterMode = useAppStore((state) => state.setPresenterMode);
  const authUser = useAuthStore((state) => state.user);
  const { data: visibleNotifications } = useNotifications();
  const { data: visibleSavedItems } = useSavedItems();
  const visibleNotificationsCount = visibleNotifications?.length ?? 0;
  const visibleSavedItemsCount = visibleSavedItems?.length ?? 0;

  const localCounts = ALLOW_LOCAL_DATA_FALLBACK
    ? {
        posts: draftedPostsCount,
        comments: draftedCommentsCount,
        questions: draftedQuestionsCount,
        answers: draftedAnswersCount,
        events: draftedEventsCount,
        services: draftedServicesCount,
        saves: savedEntriesCount,
        notifications: localNotificationsCount,
        likes: likedPostCount,
        follows: followedCount,
        connects: connectedCount,
        reports: reportsCount,
        searches: recentSearches
      }
    : {
        posts: 0,
        comments: 0,
        questions: 0,
        answers: 0,
        events: 0,
        services: 0,
        saves: 0,
        notifications: 0,
        likes: 0,
        follows: 0,
        connects: 0,
        reports: 0,
        searches: 0
      };
  const visibleCounts = {
    alerts: visibleNotificationsCount,
    saves: visibleSavedItemsCount
  };

  const localOverrideCount = Object.values(localCounts).reduce((sum, value) => sum + value, 0);
  const blockedUsersCount = getBlockedMemberCount(blockedUserIds);
  const localOverrideLabel =
    localOverrideCount === 0 ? "Backend-first view" : localOverrideCount < 6 ? "Light local override" : "Heavy local override";
  const sessionStatusLabel = authUser ? (authUser.onboardingComplete ? "Onboarding completed" : "Onboarding in progress") : "Signed out";
  const scenarioLabel = activeDemoScenario ? scenarioCopy[activeDemoScenario].label : "Custom session";
  const qaTotalCount = 5;
  const qaReadyCount = qaCompletedIds.length;
  const qaReady = qaReadyCount === qaTotalCount;
  const enabledNotificationCount = [
    notificationPreferences.answers,
    notificationPreferences.follows,
    notificationPreferences.connections,
    notificationPreferences.social !== false,
    notificationPreferences.events,
    notificationPreferences.services
  ].filter(Boolean).length;
  const visiblePrivacyCount = Object.values(privacySettings).filter(Boolean).filter(Boolean).length;

  return (
    <Screen title="Settings" subtitle="Language, location, and experience preferences.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {ALLOW_DEMO_TOOLS ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accentAlt }]}>Presenter mode</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Hide the most technical testing tools and keep KurdLove cleaner for investor, partner, or stakeholder presentations.
          </Text>
          <ActionPillButton
            label={presenterMode ? "Presenter mode is on" : "Turn on presenter mode"}
            backgroundColor={presenterMode ? colors.card : colors.background}
            textColor={colors.text}
            borderColor={presenterMode ? colors.accent : colors.border}
            onPress={() => {
              setPresenterMode(!presenterMode);
            }}
          />
        </DetailSectionCard> : null}
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Language</Text>
          <Text style={[styles.value, { color: colors.text }]}>{language}</Text>
          <ActionPillButton
            label="Edit language"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/language");
            }}
          />
        </DetailSectionCard>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Appearance</Text>
          <Text style={[styles.value, { color: colors.text }]}>{themeMode}</Text>
          <ActionPillButton
            label="Edit appearance"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/appearance");
            }}
          />
        </DetailSectionCard>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Location</Text>
          <Text style={[styles.value, { color: colors.text }]}>{city}, {country}</Text>
          <ActionPillButton
            label="Edit location"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/location");
            }}
          />
        </DetailSectionCard>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Primary purpose</Text>
          <Text style={[styles.value, { color: colors.text }]}>{purpose ?? "Community discovery"}</Text>
          <ActionPillButton
            label="Edit purpose"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/purpose");
            }}
          />
        </DetailSectionCard>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accentAlt }]}>App controls</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Tune the KurdLove experience around alerts, privacy, and who should stay outside your community view.
          </Text>
          <View style={styles.actionGrid}>
            <SettingsActionCard
              title="Notification settings"
              body={`${enabledNotificationCount}/6 channels enabled for your inbox and community signals.`}
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/notifications");
              }}
            />
            <SettingsActionCard
              title="Privacy settings"
              body={`${visiblePrivacyCount}/3 visibility signals enabled for discovery and trust.`}
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/privacy");
              }}
            />
            <SettingsActionCard
              title="Blocked users"
              body={
                blockedUsersCount === 0
                  ? "No blocked members right now."
                  : `${blockedUsersCount} blocked member${blockedUsersCount === 1 ? "" : "s"} hidden from your current experience.`
              }
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/blocked");
              }}
            />
            <SettingsActionCard
              title="Safety Center"
              body="One place for privacy, blocked users, guidelines, legal context, and core safety controls."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/safety-center");
              }}
            />
            <SettingsActionCard
              title="Community guidelines"
              body="A clear standard for respectful behavior, trust, safety, and real community use."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/guidelines");
              }}
            />
            <SettingsActionCard
              title="Legal & privacy"
              body="A simple in-app overview of platform expectations, privacy controls, and safety foundations."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/legal");
              }}
            />
            <SettingsActionCard
              title="Help and support"
              body="QA, app inspection, snapshots, and product support links in one place."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/support");
              }}
            />
            <SettingsActionCard
              title="Getting started"
              body="A short guide to the key KurdLove flows for first-time users."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/getting-started");
              }}
            />
            <SettingsActionCard
              title="FAQ"
              body="Quick answers to common questions about how KurdLove works."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/faq");
              }}
            />
            <SettingsActionCard
              title="Account"
              body="Session controls, sign out, and the ability to restart onboarding."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/account");
              }}
            />
            <SettingsActionCard
              title="About KurdLove"
              body="Product summary, readiness, and a simple overview of what this app includes."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/about");
              }}
            />
            <SettingsActionCard
              title="What's new"
              body="A short in-app summary of the latest improvements and product progress."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              onPress={() => {
                router.push("/settings/whats-new");
              }}
            />
          </View>
        </DetailSectionCard>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Current session</Text>
          <Text style={[styles.value, { color: colors.text }]}>{authUser?.displayName ?? "Guest session"}</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            {sessionStatusLabel}. Running as {profile.kind} in {city}, {country}.
          </Text>
          <View
            style={[
              styles.sessionPill,
              {
                backgroundColor: colors.background,
                borderColor: colors.border
              }
            ]}
          >
            <Text style={[styles.sessionPillText, { color: colors.text }]}>Scenario: {scenarioLabel}</Text>
          </View>
          <View style={styles.metricsGrid}>
            <View style={[styles.metricCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.metricValue, { color: colors.text }]}>{language}</Text>
              <Text style={[styles.metricLabel, { color: colors.muted }]}>language</Text>
            </View>
            <View style={[styles.metricCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.metricValue, { color: colors.text }]}>{selectedInterestCount}</Text>
              <Text style={[styles.metricLabel, { color: colors.muted }]}>interests</Text>
            </View>
            <View style={[styles.metricCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.metricValue, { color: colors.text }]}>{localOverrideCount}</Text>
              <Text style={[styles.metricLabel, { color: colors.muted }]}>overrides</Text>
            </View>
          </View>
          <View
            style={[
              styles.sessionPill,
              {
                backgroundColor: localOverrideCount === 0 ? palette.mint : colors.background,
                borderColor: localOverrideCount === 0 ? palette.teal : colors.border
              }
            ]}
          >
            <Text
              style={[
                styles.sessionPillText,
                {
                  color: localOverrideCount === 0 ? palette.teal : colors.text
                }
              ]}
            >
              {localOverrideLabel}
            </Text>
          </View>
          <View
            style={[
              styles.sessionPill,
              {
                backgroundColor: qaReady ? palette.mint : colors.background,
                borderColor: qaReady ? palette.teal : colors.border
              }
            ]}
          >
            <Text
              style={[
                styles.sessionPillText,
                {
                  color: qaReady ? palette.teal : colors.text
                }
              ]}
            >
              Ready status: {qaReadyCount}/{qaTotalCount}
            </Text>
          </View>
        </DetailSectionCard>
        {ALLOW_DEMO_TOOLS && !presenterMode ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accentAlt }]}>Data mode</Text>
          <Text style={[styles.value, { color: colors.text }]}>{apiStatus?.modeLabel ?? "Checking connection..."}</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            {apiStatus
              ? apiStatus.reachable
                ? `${apiStatus.service} is live and account data changes persist across API restarts.`
                : apiStatus.configured
                  ? "API is configured, and the app is currently using device-saved data until the connection is reachable."
                  : "No API URL is configured, so KurdLove is running with device-saved data."
              : "Checking whether the KurdLove API is available for this build."}
          </Text>
          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: apiStatus?.reachable ? palette.mint : colors.background,
                  borderColor: apiStatus?.reachable ? palette.teal : colors.border
                }
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  {
                    color: apiStatus?.reachable ? palette.teal : colors.muted
                  }
                ]}
            >
              {apiStatus?.reachable ? "API connected" : apiStatus?.configured ? "Device sync active" : "Device only"}
              </Text>
            </View>
            <ActionPillButton
              label={isCheckingApi ? "Checking..." : "Refresh API Status"}
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              disabled={isCheckingApi}
              busy={isCheckingApi}
              onPress={() => {
                void refreshApiStatus();
              }}
            />
          </View>
          {apiStatus?.timestamp ? (
            <Text style={[styles.footnote, { color: colors.muted }]}>Last API heartbeat: {apiStatus.timestamp}</Text>
          ) : null}
          {apiStatus?.demoStoreFile ? (
            <Text style={[styles.footnote, { color: colors.muted }]}>Data store: {apiStatus.demoStoreFile}</Text>
          ) : null}
          {apiStatus?.counts ? (
            <View style={styles.metricsSection}>
              <Text style={[styles.metricsTitle, { color: colors.text }]}>Backend dataset</Text>
              <View style={styles.metricsGrid}>
                {Object.entries(apiStatus.counts).map(([key, value]) => (
                  <View
                    key={key}
                    style={[
                      styles.metricCard,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border
                      }
                    ]}
                  >
                    <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
                    <Text style={[styles.metricLabel, { color: colors.muted }]}>{key}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
          <View style={styles.metricsSection}>
            <Text style={[styles.metricsTitle, { color: colors.text }]}>Visible app state</Text>
            <View style={styles.metricsGrid}>
              {Object.entries(visibleCounts).map(([key, value]) => (
                <View
                  key={key}
                  style={[
                    styles.metricCard,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border
                    }
                  ]}
                >
                  <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
                  <Text style={[styles.metricLabel, { color: colors.muted }]}>{key}</Text>
                </View>
              ))}
            </View>
          </View>
          <View style={styles.metricsSection}>
            <Text style={[styles.metricsTitle, { color: colors.text }]}>Local device overrides</Text>
            <View style={styles.metricsGrid}>
              {Object.entries(localCounts).map(([key, value]) => (
                <View
                  key={key}
                  style={[
                    styles.metricCard,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border
                    }
                  ]}
                >
                  <Text style={[styles.metricValue, { color: colors.text }]}>{value}</Text>
                  <Text style={[styles.metricLabel, { color: colors.muted }]}>{key}</Text>
                </View>
              ))}
            </View>
          </View>
          <ActionPillButton
            label={isSyncingLocal ? "Syncing..." : "Sync From Backend"}
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            disabled={isSyncingLocal}
            busy={isSyncingLocal}
            onPress={() => {
              void handleSyncFromBackend();
            }}
          />
          <ActionPillButton
            label={isReseedingBackend ? "Re-seeding backend..." : "Re-seed backend data"}
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            disabled={!apiStatus?.configured || isReseedingBackend}
            busy={isReseedingBackend}
            onPress={() => {
              void handleReseedBackend();
            }}
          />
        </DetailSectionCard> : null}
        {ALLOW_DEMO_TOOLS && !presenterMode ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accentAlt }]}>Developer actions</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Trigger test activity directly from settings to verify refresh, notifications, and device state behavior.
          </Text>
          <ActionPillButton
            label="Open QA Signoff"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/qa");
            }}
          />
          <ActionPillButton
            label="Open Inspector"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/inspector");
            }}
          />
          <ActionPillButton
            label="Open Snapshot"
            backgroundColor={colors.background}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => {
              router.push("/settings/snapshot");
            }}
          />
          <View style={styles.actionGrid}>
            <SettingsActionCard
              title="Create test post"
              body="Adds a new Home post and refreshes active queries."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Create"
              disabled={isRunningDevAction}
              busy={isRunningDevAction}
              onPress={() => {
                void runDeveloperAction("post");
              }}
            />
            <SettingsActionCard
              title="Create test question"
              body="Publishes a quick Ask prompt for live testing."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Create"
              disabled={isRunningDevAction}
              busy={isRunningDevAction}
              onPress={() => {
                void runDeveloperAction("question");
              }}
            />
            <SettingsActionCard
              title="Send notification"
              body="Pushes a local notification into the KurdLove inbox immediately."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Send"
              disabled={isRunningDevAction}
              busy={isRunningDevAction}
              onPress={() => {
                void runDeveloperAction("notification");
              }}
            />
            <SettingsActionCard
              title="Mark all read"
              body="Clears unread notification state for the current session."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Mark"
              disabled={isRunningDevAction}
              busy={isRunningDevAction}
              onPress={() => {
                void runDeveloperAction("mark-read");
              }}
            />
          </View>
        </DetailSectionCard> : null}
        {ALLOW_DEMO_TOOLS ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accent }]}>Scenario presets</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Instantly switch KurdLove into a curated state with tuned language, location, interests, and local activity.
          </Text>
          <View style={styles.actionGrid}>
            {(Object.entries(scenarioCopy) as Array<[keyof typeof scenarioCopy, (typeof scenarioCopy)[keyof typeof scenarioCopy]]>).map(
              ([scenarioId, scenario]) => {
                const isActive = activeDemoScenario === scenarioId;
                return (
                  <SettingsActionCard
                    key={scenarioId}
                    title={scenario.label}
                    body={scenario.body}
                    backgroundColor={isActive ? colors.card : colors.background}
                    borderColor={isActive ? colors.accent : colors.border}
                    titleColor={colors.text}
                    bodyColor={colors.muted}
                    metaLabel="Apply"
                    disabled={isApplyingPreset}
                    busy={isApplyingPreset}
                    active={isActive}
                    activeColor={colors.accent}
                    onPress={() => {
                      void handleApplyScenario(scenarioId);
                    }}
                  />
                );
              }
            )}
          </View>
        </DetailSectionCard> : null}
        {ALLOW_DEMO_TOOLS ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: colors.accentAlt }]}>Guided walkthrough</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Launch a guided KurdLove walkthrough and jump straight into the strongest product surface for that story.
          </Text>
          <View style={styles.actionGrid}>
            <SettingsActionCard
              title="Run community tour"
              body="Loads Busy community and lands on Home with strong community energy."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Run"
              disabled={isRunningWalkthrough}
              busy={isRunningWalkthrough}
              onPress={() => {
                void runDemoWalkthrough("community");
              }}
            />
            <SettingsActionCard
              title="Run events tour"
              body="Loads Events-heavy city and opens the Events tab ready for presentation."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Run"
              disabled={isRunningWalkthrough}
              busy={isRunningWalkthrough}
              onPress={() => {
                void runDemoWalkthrough("events");
              }}
            />
            <SettingsActionCard
              title="Run services tour"
              body="Loads Services-heavy city and opens Services with trusted listings in focus."
              backgroundColor={colors.background}
              borderColor={colors.border}
              titleColor={colors.text}
              bodyColor={colors.muted}
              metaLabel="Run"
              disabled={isRunningWalkthrough}
              busy={isRunningWalkthrough}
              onPress={() => {
                void runDemoWalkthrough("services");
              }}
            />
          </View>
        </DetailSectionCard> : null}
        {ALLOW_DEMO_TOOLS ? <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.label, { color: "#C84A2A" }]}>Reset test data</Text>
          <Text style={[styles.supportingText, { color: colors.muted }]}>
            Restart KurdLove from a clean test state for onboarding, local actions, notifications, and saved content.
          </Text>
          <ActionPillButton
            label={isResetting ? "Resetting..." : "Reset test data"}
            backgroundColor="#C84A2A"
            textColor="#FFFFFF"
            disabled={isResetting}
            busy={isResetting}
            onPress={handleResetDemo}
          />
        </DetailSectionCard> : null}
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
  supportingText: {
    fontSize: 14,
    lineHeight: 20
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap"
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  statusPillText: {
    fontSize: 13,
    fontWeight: "800"
  },
  sessionPill: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  sessionPillText: {
    fontSize: 13,
    fontWeight: "800"
  },
  footnote: {
    fontSize: 12,
    lineHeight: 18
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  metricsSection: {
    gap: 10
  },
  metricsTitle: {
    fontSize: 13,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.7
  },
  metricCard: {
    minWidth: 92,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4
  },
  metricValue: {
    fontSize: 18,
    fontWeight: "800"
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  actionGrid: {
    gap: 10
  }
});
