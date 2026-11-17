import { useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { SelectionChip } from "@/components/common/SelectionChip";
import { SelectionOptionCard } from "@/components/common/SelectionOptionCard";
import { AIInsightChip } from "@/components/common-v2/AIInsightChip";
import { GlassPanel } from "@/components/common-v2/GlassPanel";
import { APP_NAME, interests, onboardingLocationOptions, onboardingPurposeOptions, supportedLanguages } from "@/constants/mock-data";
import { useThemeV2 } from "@/hooks/use-theme-v2";
import { useAppStore } from "@/store/app-store";
import { useAuthStore } from "@/store/auth-store";

export default function OnboardingScreen() {
  const { colors, palette, typography } = useThemeV2();
  const [step, setStep] = useState(0);
  const language = useAppStore((state) => state.language);
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const selectedInterestIds = useAppStore((state) => state.selectedInterestIds);
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const setLanguage = useAppStore((state) => state.setLanguage);
  const setLocation = useAppStore((state) => state.setLocation);
  const toggleInterest = useAppStore((state) => state.toggleInterest);
  const setOnboardingPurpose = useAppStore((state) => state.setOnboardingPurpose);
  const completeOnboarding = useAuthStore((state) => state.completeOnboarding);

  const canContinue = useMemo(() => {
    if (step === 0) return true;
    if (step === 1) return Boolean(language);
    if (step === 2) return Boolean(city && country);
    if (step === 3) return selectedInterestIds.length > 0;
    if (step === 4) return Boolean(purpose);
    return true;
  }, [city, country, language, purpose, selectedInterestIds.length, step]);

  const steps = [
    {
      eyebrow: APP_NAME,
      title: "Meet people, join threads, and move through Kurdish life with ease.",
      description: "KurdLove V2 is designed to feel warmer, more social, and more premium from the very first screen."
    },
    {
      eyebrow: "Language",
      title: "Choose your language",
      description: "Language shapes how Feed, Match, and Forum feel from the first open."
    },
    {
      eyebrow: "Location",
      title: "Set your city",
      description: "Your city drives local events, services, nearby people, and community conversation."
    },
    {
      eyebrow: "Interests",
      title: "Pick your vibe",
      description: "A few interests help us tune your social feed and recommendations immediately."
    },
    {
      eyebrow: "Purpose",
      title: "Why are you here?",
      description: "This decides what KurdLove should prioritize first when you enter the app."
    }
  ];

  const current = steps[step];
  const stepLabel = `${step + 1}/${steps.length}`;

  function next() {
    if (step < steps.length - 1) {
      setStep((value) => value + 1);
      return;
    }

    completeOnboarding();
    router.replace("/(tabs)");
  }

  return (
    <LinearGradient colors={["#08080E", "#12131D", "#1A1730"]} style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.progressRow}>
          {steps.map((_, index) => (
            <View
              key={index}
              style={[
                styles.progressDot,
                {
                  backgroundColor: index <= step ? palette.coral : "rgba(255,255,255,0.12)"
                }
              ]}
            />
          ))}
        </View>

        <GlassPanel glow="match">
          <View style={styles.headerCopy}>
            <Text style={[styles.eyebrow, { color: palette.ice }]}>{current.eyebrow}</Text>
            <Text style={[styles.title, { color: palette.white, fontSize: typography.display.lg }]}>{current.title}</Text>
            <Text style={[styles.description, { color: palette.mist }]}>{current.description}</Text>
          </View>
          <AIInsightChip label={`Step ${stepLabel}`} tone="mint" />
        </GlassPanel>

        {step > 0 ? (
          <GlassPanel glow="default">
            <Text style={[styles.whyTitle, { color: palette.white }]}>Why this matters</Text>
            <Text style={[styles.whyBody, { color: palette.mist }]}>
              {step === 1
                ? "Language changes the way people, threads, and local discovery feel from the start."
                : step === 2
                  ? "Your city lets KurdLove surface the people and places that feel genuinely nearby."
                  : step === 3
                    ? "Interests make the feed feel relevant before you even start searching."
                    : "Purpose tells KurdLove whether to lead with people, events, services, or community conversation."}
            </Text>
          </GlassPanel>
        ) : null}

        <View style={styles.panel}>
          {step === 0 ? (
            <GlassPanel glow="default">
              <Text style={[styles.welcomeTitle, { color: palette.white }]}>Built for Kurdish community life</Text>
              <Text style={[styles.welcomeBody, { color: palette.mist }]}>
                Social enough to feel addictive, useful enough to help every day, and local enough to matter in your city.
              </Text>
            </GlassPanel>
          ) : null}

          {step === 1 ? (
            <View style={styles.optionList}>
              {supportedLanguages.map((item) => {
                const selected = item.code === language;
                return (
                  <SelectionOptionCard
                    key={item.code}
                    title={item.label}
                    description={item.code === "norwegian" ? "Strong for Oslo and Norway" : "Available in KurdLove"}
                    selected={selected}
                    onPress={() => setLanguage(item.code)}
                    selectedBackgroundColor={palette.coral}
                    selectedBorderColor={palette.coral}
                    textColor={colors.text}
                    selectedTextColor="#FFFFFF"
                  />
                );
              })}
            </View>
          ) : null}

          {step === 2 ? (
            <View style={styles.optionList}>
              {onboardingLocationOptions.map((item) => {
                const selected = item.city === city && item.country === country;
                return (
                  <SelectionOptionCard
                    key={item.city}
                    title={`${item.city}, ${item.country}`}
                    description="Use this city for nearby people, local energy, and useful discovery"
                    selected={selected}
                    onPress={() => setLocation(item.city, item.country)}
                    selectedBackgroundColor={palette.coral}
                    selectedBorderColor={palette.coral}
                    textColor={colors.text}
                    selectedTextColor="#FFFFFF"
                  />
                );
              })}
            </View>
          ) : null}

          {step === 3 ? (
            <View style={styles.chipWrap}>
              {interests.map((item) => {
                const selected = selectedInterestIds.includes(item.id);
                return (
                  <SelectionChip
                    key={item.id}
                    label={item.label}
                    selected={selected}
                    onPress={() => toggleInterest(item.id)}
                    backgroundColor={colors.panelStrong}
                    borderColor={colors.border}
                    selectedBackgroundColor={palette.coral}
                    selectedBorderColor={palette.coral}
                    textColor={colors.text}
                    selectedTextColor="#FFFFFF"
                  />
                );
              })}
            </View>
          ) : null}

          {step === 4 ? (
            <View style={styles.optionList}>
              {onboardingPurposeOptions.map((item) => {
                const selected = item === purpose;
                return (
                  <SelectionOptionCard
                    key={item}
                    title={item}
                    selected={selected}
                    onPress={() => setOnboardingPurpose(item)}
                    selectedBackgroundColor={palette.coral}
                    selectedBorderColor={palette.coral}
                    textColor={colors.text}
                    selectedTextColor="#FFFFFF"
                  />
                );
              })}
            </View>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        {step > 0 ? (
          <ActionPillButton
            label="Back"
            testID="onboarding-back"
            backgroundColor={colors.panelStrong}
            textColor={colors.text}
            borderColor={colors.border}
            onPress={() => setStep((value) => value - 1)}
          />
        ) : (
          <View style={styles.secondarySpacer} />
        )}
        <ActionPillButton
          label={step === steps.length - 1 ? "Enter KurdLove" : "Continue"}
          testID="onboarding-continue"
          backgroundColor={palette.coral}
          textColor="#FFFFFF"
          disabled={!canContinue}
          busy={false}
          onPress={next}
        />
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1
  },
  content: {
    padding: 24,
    paddingTop: 72,
    paddingBottom: 160,
    gap: 22
  },
  progressRow: {
    flexDirection: "row",
    gap: 8
  },
  progressDot: {
    flex: 1,
    height: 6,
    borderRadius: 999
  },
  headerCopy: {
    gap: 8
  },
  eyebrow: {
    textTransform: "uppercase",
    letterSpacing: 1.4,
    fontWeight: "800"
  },
  title: {
    fontWeight: "800",
    lineHeight: 40
  },
  description: {
    fontSize: 14,
    lineHeight: 20
  },
  whyTitle: {
    fontSize: 15,
    fontWeight: "800"
  },
  whyBody: {
    fontSize: 13,
    lineHeight: 19
  },
  panel: {
    gap: 14
  },
  welcomeTitle: {
    fontSize: 18,
    fontWeight: "800"
  },
  welcomeBody: {
    fontSize: 14,
    lineHeight: 20
  },
  optionList: {
    gap: 12
  },
  chipWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  footer: {
    position: "absolute",
    left: 24,
    right: 24,
    bottom: 36,
    flexDirection: "row",
    gap: 12
  },
  secondarySpacer: {
    flex: 1
  }
});
