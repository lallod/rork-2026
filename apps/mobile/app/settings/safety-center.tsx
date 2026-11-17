import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { useTheme } from "@/hooks/use-theme";
import { getBlockedMemberCount } from "@/lib/blocked-content";
import { useAppStore } from "@/store/app-store";

export default function SafetyCenterScreen() {
  const { colors } = useTheme();
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const blockedUsersCount = getBlockedMemberCount(blockedUserIds);
  const reportsCount = useAppStore((state) => state.reports.length);

  return (
    <Screen title="Safety Center" subtitle="One place for the most important privacy, moderation, and trust controls in KurdLove.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accent }]}>Safety overview</Text>
          <Text style={[styles.summary, { color: colors.text }]}>Trust should be easy to find and easy to use.</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Use this space to understand how KurdLove handles community behavior, privacy, blocked members, and safety reporting.
          </Text>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Moderation tools</Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Reports logged: {reportsCount}. Blocked members: {blockedUsersCount}.
          </Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Blocked users"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/blocked");
              }}
            />
            <ActionPillButton
              label="Privacy settings"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/privacy");
              }}
            />
          </View>
        </DetailSectionCard>

        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>Guidance and expectations</Text>
          <View style={styles.actions}>
            <ActionPillButton
              label="Community guidelines"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/guidelines");
              }}
            />
            <ActionPillButton
              label="Legal & privacy"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/legal");
              }}
            />
            <ActionPillButton
              label="FAQ"
              backgroundColor={colors.background}
              textColor={colors.text}
              borderColor={colors.border}
              onPress={() => {
                router.push("/settings/faq");
              }}
            />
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
  actions: {
    gap: 10
  }
});
