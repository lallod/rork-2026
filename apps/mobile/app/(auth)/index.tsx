import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { ActiveSessionStrip } from "@/components/auth/ActiveSessionStrip";
import { AuthFormCard } from "@/components/auth/AuthFormCard";
import { DemoControlStrip } from "@/components/auth/DemoControlStrip";
import { DemoLauncherSection } from "@/components/auth/DemoLauncherSection";
import { FeaturedScenarioCard } from "@/components/auth/FeaturedScenarioCard";
import { LastDemoSummaryCard } from "@/components/auth/LastDemoSummaryCard";
import { PresentationChecklist } from "@/components/auth/PresentationChecklist";
import { QuickPresetStrip } from "@/components/auth/QuickPresetStrip";
import { launcherCards, quickPresets } from "@/components/auth/auth-launcher-config";
import { useDemoLauncherControls } from "@/components/auth/useDemoLauncherControls";
import { useLauncherPreview } from "@/components/auth/useLauncherPreview";
import { RevealBlock } from "@/components/common/RevealBlock";
import { APP_NAME } from "@/constants/mock-data";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { ALLOW_DEMO_TOOLS, DEMO_LOGIN_EMAIL } from "@/lib/demo-access";
import { shareAppMessage } from "@/lib/share";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";
import type { ProfileGender } from "@/types";

export default function AuthScreen() {
  const router = useRouter();
  const { colors, palette, typography } = useThemeV2();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [displayName, setDisplayName] = useState("");
  const [gender, setGender] = useState<ProfileGender>("female");
  const [email, setEmail] = useState(ALLOW_DEMO_TOOLS ? DEMO_LOGIN_EMAIL : "");
  const [password, setPassword] = useState("");
  const { apiStatus, dataModeLabel, lastUpdatedLabel, previewFootnote, refreshLauncherApiStatus } = useLauncherPreview();
  const { applyQuickPreset, handleResetTools, launchDemoMode, openLastDemoDestination, openPresetDestination, restartLastDemo } =
    useDemoLauncherControls(refreshLauncherApiStatus);
  const signIn = useAuthStore((state) => state.signIn);
  const signUp = useAuthStore((state) => state.signUp);
  const loading = useAuthStore((state) => state.loading);
  const authError = useAuthStore((state) => state.error);
  const clearAuthError = useAuthStore((state) => state.clearError);
  const lastDemoSummary = useAppStore((state) => state.lastDemoSummary);
  const activeDemoScenario = useAppStore((state) => state.activeDemoScenario);
  const qaCompletedIds = useAppStore((state) => state.qaCompletedIds);
  const feedbackEntries = useAppStore((state) => state.feedbackEntries);
  const setLastDemoSummary = useAppStore((state) => state.setLastDemoSummary);

  const lastDemoLabel = lastDemoSummary
    ? {
        "busy-community": "Community Tour",
        "events-heavy": "Events Tour",
        "services-heavy": "Services Tour",
        "fresh-user": "Fresh User",
        custom: "Custom Session"
      }[lastDemoSummary.scenario]
    : null;

  const lastDemoFlow: "community" | "events" | "services" =
    lastDemoSummary?.guideFlow === "events"
      ? "events"
      : lastDemoSummary?.guideFlow === "services"
        ? "services"
        : "community";

  const activePreset = quickPresets.find((preset) => preset.key === activeDemoScenario) ?? null;
  const activeScenarioCard = launcherCards.find((card) => card.scenario === activeDemoScenario) ?? null;
  const qaTotalCount = 5;
  const qaReadyCount = qaCompletedIds.length;
  const qaReady = qaReadyCount === qaTotalCount;
  const openFeedbackCount = feedbackEntries.filter((item) => !item.reviewed).length;

  const lastDemoAccent =
    lastDemoSummary?.guideFlow === "events"
      ? {
          background: "#FFF1E2",
          border: "#FFB25A",
          badge: "#C84A2A",
          title: "Events focus",
          blurb: "Local gatherings, RSVPs, and strong event energy."
        }
      : lastDemoSummary?.guideFlow === "services"
        ? {
            background: "#EEF8F2",
            border: "#A9D6B8",
            badge: "#2E7D5B",
            title: "Services focus",
            blurb: "Trusted businesses, practical discovery, and saved help flows."
          }
        : {
            background: "#F4F1FF",
            border: "#C9B7FF",
            badge: "#6E57D8",
            title: "Community focus",
            blurb: "Home feed, questions, people, and social momentum."
          };

  const presentationChecklist = [
    { id: "api", label: "API connected", complete: Boolean(apiStatus?.reachable) },
    { id: "scenario", label: "Scenario selected", complete: Boolean(activeDemoScenario) },
    { id: "presenter", label: "Presenter mode available", complete: true },
    { id: "qa", label: `QA signoff ${qaReadyCount}/${qaTotalCount}`, complete: qaReady },
    {
      id: "feedback",
      label: openFeedbackCount === 0 ? "Feedback inbox clear" : `${openFeedbackCount} open feedback note${openFeedbackCount === 1 ? "" : "s"}`,
      complete: openFeedbackCount === 0
    }
  ] as const;

  function getLivePreviewStats(cardKey: "community" | "events" | "services", fallbackStats: readonly string[]) {
    if (!apiStatus?.reachable || !apiStatus.counts) {
      return fallbackStats;
    }

    const counts = apiStatus.counts;
    if (cardKey === "community") {
      return [
        `${counts.feedPosts ?? 0} posts`,
        `${counts.questions ?? 0} questions`,
        `${counts.notifications ?? 0} signals`
      ];
    }

    if (cardKey === "events") {
      return [
        `${counts.events ?? 0} events`,
        `${counts.savedItems ?? 0} saves`,
        `${counts.notifications ?? 0} alerts`
      ];
    }

    return [
      `${counts.services ?? 0} services`,
      `${counts.savedItems ?? 0} saves`,
      `${counts.notifications ?? 0} alerts`
    ];
  }

  const featuredScenario =
    activeScenarioCard ??
    (() => {
      if (!apiStatus?.reachable || !apiStatus.counts) {
        return launcherCards[0];
      }

      const counts = apiStatus.counts;
      const eventSignal = (counts.events ?? 0) + (counts.notifications ?? 0);
      const serviceSignal = (counts.services ?? 0) + (counts.savedItems ?? 0);
      const communitySignal = (counts.feedPosts ?? 0) + (counts.questions ?? 0);

      if (eventSignal > serviceSignal && eventSignal > communitySignal) {
        return launcherCards.find((card) => card.key === "events") ?? launcherCards[0];
      }

      if (serviceSignal > eventSignal && serviceSignal > communitySignal) {
        return launcherCards.find((card) => card.key === "services") ?? launcherCards[0];
      }

      return launcherCards[0];
    })();

  const featuredStartsInPresenterMode = Boolean(lastDemoSummary?.presenterMode);
  const featuredScenarioEyebrow = activeScenarioCard ? "Active recommendation" : "Featured scenario";
  const featuredScenarioCopy =
    featuredScenario.key === "events"
      ? "Start with the strongest events story: local gatherings, RSVPs, and a city-level cultural pulse ready to show."
      : featuredScenario.key === "services"
        ? "Start with the strongest services story: trusted listings, practical discovery, and strong everyday utility."
        : "Start with the strongest all-round KurdLove story: local community energy, active questions, and people discovery in one flow.";
  const featuredScenarioButtonLabel = featuredStartsInPresenterMode
    ? activeScenarioCard
      ? "Open presenter mode"
      : "Start presenter mode"
    : activeScenarioCard
      ? "Open featured start"
      : "Start featured flow";

  async function handleSubmit() {
    try {
      if (mode === "login") {
        await signIn(email, password);
        const signedInUser = useAuthStore.getState().user;
        router.replace(signedInUser?.onboardingComplete === false ? "/(onboarding)" : "/(tabs)");
      } else {
        await signUp(email, displayName, password, gender);
        router.replace("/(onboarding)");
      }
    } catch {
      // The store exposes the error message in the form and resets loading.
    }
  }

  async function handleShareLauncherStatus() {
    const message = [
      "KurdLove Launcher Status",
      `Status: ${qaReady && openFeedbackCount === 0 ? "Ready to share" : "Needs review"}`,
      `Scenario selected: ${activeDemoScenario ? "Yes" : "No"}`,
      `API connected: ${apiStatus?.reachable ? "Yes" : "No"}`,
      `QA signoff: ${qaReadyCount}/${qaTotalCount}`,
      `Open feedback: ${openFeedbackCount}`,
      "",
      qaReady && openFeedbackCount === 0
        ? "The launcher looks ready for a product walkthrough."
        : "Use QA Signoff, Support, or Feedback before sharing the build."
    ].join("\n");

    await shareAppMessage({
      title: "KurdLove Launcher Status",
      message
    });
  }

  function handleModeChange(nextMode: "login" | "signup") {
    clearAuthError();
    setMode(nextMode);

    if (nextMode === "signup") {
      setDisplayName("");
      if (email === DEMO_LOGIN_EMAIL) {
        setEmail("");
      }
      setPassword("");
      return;
    }

    if (ALLOW_DEMO_TOOLS) {
      if (!email.trim()) {
        setEmail(DEMO_LOGIN_EMAIL);
      }
    }
  }

  return (
    <LinearGradient colors={["#08080E", "#12131D", "#1A1730"]} style={styles.gradient}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.container}>
        <RevealBlock delay={20}>
          <View style={styles.hero}>
            <Text style={[styles.eyebrow, { color: palette.ice }]}>{APP_NAME}</Text>
            <Text style={[styles.title, { color: palette.white, fontSize: typography.display.xl }]}>A softer personalized social home for Kurdish life.</Text>
            <Text style={[styles.subtitle, { color: palette.mist }]}>
              Match with people, join threads, discover events, and move through your city with a premium social feel.
            </Text>
          </View>
        </RevealBlock>
        <RevealBlock delay={90} style={{ ...styles.card, backgroundColor: colors.panelStrong, borderColor: colors.border }}>
          {ALLOW_DEMO_TOOLS && lastDemoSummary ? (
            <RevealBlock delay={130}>
              <LastDemoSummaryCard
                summary={lastDemoSummary}
                label={lastDemoLabel ?? "Custom Session"}
                accent={lastDemoAccent}
                onRestart={() => {
                  restartLastDemo(lastDemoFlow, lastDemoSummary.presenterMode);
                }}
                onOpenDestination={() => {
                  openLastDemoDestination(lastDemoSummary.scenario, lastDemoSummary.presenterMode, lastDemoSummary.lastRoute);
                }}
                onDismiss={() => {
                  setLastDemoSummary(null);
                }}
              />
            </RevealBlock>
          ) : null}
          {ALLOW_DEMO_TOOLS ? (
            <RevealBlock delay={170}>
              <FeaturedScenarioCard
                eyebrow={featuredScenarioEyebrow}
                title={featuredScenario.title}
                body={featuredScenarioCopy}
                accentTitle={featuredScenario.accentTitle}
                badgeColor={featuredScenario.badge}
                backgroundColor={featuredScenario.background}
                borderColor={featuredScenario.border}
                previewCity={featuredScenario.previewCity}
                previewMeta={featuredScenario.previewMeta}
                previewStats={getLivePreviewStats(featuredScenario.key, featuredScenario.previewStats)}
                footnote={previewFootnote}
                buttonLabel={featuredScenarioButtonLabel}
                presenter={featuredStartsInPresenterMode}
                onPress={() => {
                  void launchDemoMode(featuredScenario.key, featuredStartsInPresenterMode);
                }}
              />
            </RevealBlock>
          ) : null}
          {ALLOW_DEMO_TOOLS && activePreset ? (
            <RevealBlock delay={210}>
              <ActiveSessionStrip
                title={activePreset.label}
                city={activePreset.city}
                destination={activePreset.destination}
                onOpen={() => {
                  openPresetDestination(activePreset.key);
                }}
              />
            </RevealBlock>
          ) : null}
          {ALLOW_DEMO_TOOLS ? (
            <RevealBlock delay={250}>
              <PresentationChecklist
                items={presentationChecklist}
                onOpenQa={() => {
                  router.push("/settings/qa");
                }}
                onOpenSupport={() => {
                  router.push("/settings/support");
                }}
                onOpenFeedback={
                  openFeedbackCount > 0
                    ? () => {
                        router.push("/settings/feedback-log");
                      }
                    : undefined
                }
                onShareStatus={() => {
                  void handleShareLauncherStatus();
                }}
                footnote={
                  qaReady
                    ? openFeedbackCount === 0
                      ? "QA signoff is complete and the launcher is ready for presentation."
                      : `${openFeedbackCount} open feedback note${openFeedbackCount === 1 ? "" : "s"} still need review in Support.`
                    : apiStatus?.reachable
                      ? openFeedbackCount > 0
                        ? `Launcher status is using live backend signals. Finish QA and review ${openFeedbackCount} open feedback note${openFeedbackCount === 1 ? "" : "s"}.`
                        : "Launcher status is using live backend signals. Finish QA signoff before presenting."
                      : openFeedbackCount > 0
                        ? `Launcher status is using device-saved signals. ${openFeedbackCount} open feedback note${openFeedbackCount === 1 ? "" : "s"} still need review.`
                        : "Launcher status is using device-saved signals until API is reachable."
                }
              />
            </RevealBlock>
          ) : null}
          <RevealBlock delay={290}>
            <AuthFormCard
              mode={mode}
              displayName={displayName}
              gender={gender}
              email={email}
              password={password}
              loading={loading}
              error={authError}
              onModeChange={(nextMode) => {
                handleModeChange(nextMode);
              }}
              onDisplayNameChange={(value) => {
                clearAuthError();
                setDisplayName(value);
              }}
              onGenderChange={(value) => {
                clearAuthError();
                setGender(value);
              }}
              onEmailChange={(value) => {
                clearAuthError();
                setEmail(value);
              }}
              onPasswordChange={(value) => {
                clearAuthError();
                setPassword(value);
              }}
              onSubmit={handleSubmit}
            />
          </RevealBlock>
          {ALLOW_DEMO_TOOLS ? (
            <>
              <RevealBlock delay={330}>
                <DemoLauncherSection
                  label="Launch Guided Start"
                  cards={launcherCards.map((card) => ({
                    ...card,
                    previewStats: getLivePreviewStats(card.key, card.previewStats)
                  }))}
                  dataModeLabel={dataModeLabel}
                  dataModeLive={Boolean(apiStatus?.reachable)}
                  footnote={previewFootnote}
                  onPressCard={(cardKey) => {
                    void launchDemoMode(cardKey);
                  }}
                />
              </RevealBlock>
              <RevealBlock delay={370}>
                <QuickPresetStrip
                  presets={quickPresets}
                  activePreset={activePreset}
                  onApplyPreset={(preset) => {
                    void applyQuickPreset(preset);
                  }}
                  onOpenPreset={(preset) => {
                    openPresetDestination(preset);
                  }}
                />
              </RevealBlock>
              <RevealBlock delay={410}>
                <DemoLauncherSection
                  label="Presenter Quick Start"
                  cards={launcherCards.map((card) => ({
                    ...card,
                    previewStats: getLivePreviewStats(card.key, card.previewStats)
                  }))}
                  presenter
                  dataModeLabel={dataModeLabel}
                  dataModeLive={Boolean(apiStatus?.reachable)}
                  footnote={previewFootnote}
                  getBody={(card) =>
                    card.key === "community"
                      ? "Starts the community walkthrough with presenter mode already enabled."
                      : card.key === "events"
                        ? "Starts the events walkthrough in a cleaner stakeholder-friendly mode."
                        : "Starts the services walkthrough with technical tooling hidden by default."
                  }
                  onPressCard={(cardKey) => {
                    void launchDemoMode(cardKey, true);
                  }}
                />
              </RevealBlock>
              <RevealBlock delay={450}>
                <DemoControlStrip
                  onRefresh={() => {
                    void refreshLauncherApiStatus();
                  }}
                  onOpenInspector={() => {
                    router.push("/settings/inspector");
                  }}
                  onResetDemo={handleResetTools}
                  footnote={
                    lastUpdatedLabel ? `Status sync checked at ${lastUpdatedLabel}.` : "Status is ready in device mode."
                  }
                />
              </RevealBlock>
            </>
          ) : null}
        </RevealBlock>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  gradient: {
    flex: 1
  },
  container: {
    flex: 1,
    padding: 24,
    justifyContent: "space-between"
  },
  hero: {
    marginTop: 72,
    gap: 12
  },
  eyebrow: {
    textTransform: "uppercase",
    letterSpacing: 2,
    fontWeight: "700"
  },
  title: {
    lineHeight: 44,
    fontWeight: "700"
  },
  subtitle: {
    lineHeight: 22,
    maxWidth: 320
  },
  card: {
    borderWidth: 1,
    borderRadius: 30,
    padding: 20,
    gap: 14,
    marginBottom: 28
  }
});
