import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useTheme } from "@/hooks/use-theme";
import { useAppStore } from "@/store/app-store";
import type { ThemeMode } from "@/types";

const themeModes: Array<{ key: ThemeMode; label: string; body: string }> = [
  { key: "system", label: "System", body: "Match the look and feel of the device automatically." },
  { key: "light", label: "Light", body: "Keep KurdLove bright, warm, and presentation-friendly." },
  { key: "dark", label: "Dark", body: "Use the darker palette for late-night browsing and calmer contrast." }
];

export default function AppearanceSettingsScreen() {
  const { colors, isDark } = useTheme();
  const themeMode = useAppStore((state) => state.themeMode);
  const setThemeMode = useAppStore((state) => state.setThemeMode);

  return (
    <Screen title="Appearance" subtitle="Shape how KurdLove feels across browsing and daily use.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Current appearance</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            {themeModes.find((item) => item.key === themeMode)?.label ?? themeMode} mode
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            KurdLove is rendering with {isDark ? "the dark" : "the light"} palette right now based on your current preference.
          </Text>
        </DetailSectionCard>

        {themeModes.map((mode) => (
          <DetailSectionCard key={mode.key} backgroundColor={colors.card} borderColor={colors.border}>
            <Text style={[styles.title, { color: colors.text }]}>{mode.label}</Text>
            <Text style={[styles.body, { color: colors.muted }]}>{mode.body}</Text>
            <View style={styles.row}>
              <SelectionChip
                label={themeMode === mode.key ? "Selected" : "Choose"}
                selected={themeMode === mode.key}
                onPress={() => {
                  setThemeMode(mode.key);
                }}
                backgroundColor={colors.background}
                borderColor={colors.border}
                selectedBackgroundColor={colors.accentAlt}
                selectedBorderColor={colors.accentAlt}
                textColor={colors.text}
                selectedTextColor="#FFFFFF"
              />
            </View>
          </DetailSectionCard>
        ))}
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
  row: {
    flexDirection: "row"
  }
});
