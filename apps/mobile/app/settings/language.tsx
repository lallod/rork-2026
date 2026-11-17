import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { supportedLanguages } from "@/constants/mock-data";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { useAppStore } from "@/store/app-store";

export default function LanguageSettingsScreen() {
  const { colors } = useTheme();
  const language = useAppStore((state) => state.language);
  const setLanguage = useAppStore((state) => state.setLanguage);

  return (
    <Screen title="Language" subtitle="Choose the language that should lead your KurdLove experience.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Language priority</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            KurdLove is currently leading with {supportedLanguages.find((item) => item.code === language)?.label ?? language}
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            This affects how onboarding, people matching, community prompts, and local discovery feel throughout the app.
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Available languages</Text>
          <View style={styles.grid}>
            {supportedLanguages.map((item) => (
              <SelectionChip
                key={item.code}
                label={item.label}
                selected={language === item.code}
                onPress={() => {
                  setLanguage(item.code);
                  void refreshDemoQueries();
                }}
                backgroundColor={colors.background}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accent}
                selectedBorderColor={colors.accent}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            ))}
          </View>
        </DetailSectionCard>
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
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  }
});
