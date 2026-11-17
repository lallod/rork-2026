import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { useAppStore } from "@/store/app-store";
import type { PrivacySettings } from "@/types";

const privacyCopy: Array<{
  key: keyof PrivacySettings;
  title: string;
  body: string;
}> = [
  {
    key: "publicProfile",
    title: "Public profile",
    body: "Let other Kurdish members discover your profile through people search and community surfaces."
  },
  {
    key: "showCity",
    title: "Show city",
    body: "Share your current city so local events, services, and people feel more relevant."
  },
  {
    key: "showLanguages",
    title: "Show languages",
    body: "Display the languages you speak to make conversations and trust-building easier."
  }
];

export default function PrivacySettingsScreen() {
  const { colors } = useTheme();
  const privacySettings = useAppStore((state) => state.privacySettings);
  const setPrivacySetting = useAppStore((state) => state.setPrivacySetting);
  const visibleSignals = Object.values(privacySettings).filter(Boolean).length;

  return (
    <Screen title="Privacy Settings" subtitle="Control how visible and local your KurdLove presence should feel.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Trust and visibility</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{visibleSignals}/3 visibility signals enabled</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            These settings shape how much of your profile is shown in discovery, local community matching, and service trust flows.
          </Text>
        </DetailSectionCard>

        {privacyCopy.map((item) => {
          const isEnabled = privacySettings[item.key];

          return (
            <DetailSectionCard key={item.key} backgroundColor={colors.card} borderColor={colors.border}>
              <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>{item.body}</Text>
              <View style={styles.chipRow}>
                <SelectionChip
                  label="Hidden"
                  selected={!isEnabled}
                  onPress={() => {
                    setPrivacySetting(item.key, false);
                    void refreshDemoQueries();
                  }}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.background}
                  selectedBorderColor={colors.border}
                  textColor={colors.muted}
                  selectedTextColor={colors.text}
                />
                <SelectionChip
                  label="Visible"
                  selected={isEnabled}
                  onPress={() => {
                    setPrivacySetting(item.key, true);
                    void refreshDemoQueries();
                  }}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accentAlt}
                  selectedBorderColor={colors.accentAlt}
                  textColor={colors.muted}
                  selectedTextColor="#FFFFFF"
                />
              </View>
            </DetailSectionCard>
          );
        })}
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
  title: {
    fontSize: 16,
    fontWeight: "700"
  },
  body: {
    fontSize: 14,
    lineHeight: 20
  },
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});
