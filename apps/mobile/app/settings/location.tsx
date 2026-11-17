import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionOptionCard } from "@/components/common/SelectionOptionCard";
import { onboardingLocationOptions } from "@/constants/mock-data";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { useAppStore } from "@/store/app-store";

export default function LocationSettingsScreen() {
  const { colors } = useTheme();
  const city = useAppStore((state) => state.city);
  const country = useAppStore((state) => state.country);
  const setLocation = useAppStore((state) => state.setLocation);

  return (
    <Screen title="Location" subtitle="Tell KurdLove where your local community should feel closest.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Local relevance</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            Currently showing {city}, {country}
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Your city shapes nearby people, event discovery, service ranking, and which questions feel most urgent on Home.
          </Text>
        </DetailSectionCard>

        <View style={styles.optionList}>
          {onboardingLocationOptions.map((item) => {
            const selected = item.city === city && item.country === country;

            return (
              <SelectionOptionCard
                key={`${item.city}-${item.country}`}
                title={`${item.city}, ${item.country}`}
                description="Use this city for local community recommendations"
                selected={selected}
                onPress={() => {
                  setLocation(item.city, item.country);
                  void refreshDemoQueries();
                }}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            );
          })}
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
