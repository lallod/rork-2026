import { ScrollView, StyleSheet, Text, View } from "react-native";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useTheme } from "@/hooks/use-theme";
import { refreshDemoQueries } from "@/lib/demo-tools";
import { useAppStore } from "@/store/app-store";
import type { NotificationPreferences } from "@/types";

const preferenceCopy: Array<{
  key: keyof NotificationPreferences;
  title: string;
  body: string;
}> = [
  {
    key: "answers",
    title: "Answers",
    body: "Get notified when people reply to your questions and community prompts."
  },
  {
    key: "follows",
    title: "Follows",
    body: "Stay updated when new people follow your profile."
  },
  {
    key: "connections",
    title: "Connections",
    body: "See new connection activity and closer community introductions."
  },
  {
    key: "events",
    title: "Events",
    body: "Receive nudges when local events and gatherings become more relevant."
  },
  {
    key: "services",
    title: "Services",
    body: "Get practical alerts around trusted services and saved help flows."
  }
];

export default function NotificationSettingsScreen() {
  const { colors } = useTheme();
  const preferences = useAppStore((state) => state.notificationPreferences);
  const setNotificationPreference = useAppStore((state) => state.setNotificationPreference);
  const enabledCount = Object.values(preferences).filter(Boolean).length;

  return (
    <Screen title="Notification Settings" subtitle="Choose which KurdLove signals should reach you first.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Inbox focus</Text>
          <Text style={[styles.summary, { color: colors.text }]}>{enabledCount}/5 notification channels enabled</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            These preferences shape which community, people, event, and service updates feel important in your daily KurdLove flow.
          </Text>
        </DetailSectionCard>

        {preferenceCopy.map((item) => {
          const isEnabled = preferences[item.key];

          return (
            <DetailSectionCard key={item.key} backgroundColor={colors.card} borderColor={colors.border}>
              <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>{item.body}</Text>
              <View style={styles.chipRow}>
                <SelectionChip
                  label="Off"
                  selected={!isEnabled}
                  onPress={() => {
                    setNotificationPreference(item.key, false);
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
                  label="On"
                  selected={isEnabled}
                  onPress={() => {
                    setNotificationPreference(item.key, true);
                    void refreshDemoQueries();
                  }}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accent}
                  selectedBorderColor={colors.accent}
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
