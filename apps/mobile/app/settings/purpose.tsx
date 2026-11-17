import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionOptionCard } from "@/components/common/SelectionOptionCard";
import { onboardingPurposeOptions } from "@/constants/mock-data";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { useAppStore } from "@/store/app-store";

export default function PurposeSettingsScreen() {
  const { colors } = useTheme();
  const purpose = useAppStore((state) => state.onboardingPurpose);
  const setOnboardingPurpose = useAppStore((state) => state.setOnboardingPurpose);

  return (
    <Screen title="Primary Purpose" subtitle="Decide what KurdLove should prioritize first in your flow.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Home priority</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{purpose ?? "Community discovery"}</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Your purpose tells KurdLove whether people, events, services, or community prompts should feel most important first.
          </Text>
        </DetailSectionCard>

        <View style={styles.optionList}>
          {onboardingPurposeOptions.map((item) => (
            <SelectionOptionCard
              key={item}
              title={item}
              selected={item === purpose}
              onPress={() => {
                setOnboardingPurpose(item);
                void refreshDemoQueries();
              }}
              selectedBackgroundColor={colors.accentAlt}
              selectedBorderColor={colors.accentAlt}
              textColor={colors.text}
              selectedTextColor="#FFFFFF"
            />
          ))}
        </View>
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
  kicker: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase"
  },
  summary: {
    fontSize: 18,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  optionList: {
    gap: 12
  }
});
