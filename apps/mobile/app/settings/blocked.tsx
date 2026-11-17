import { useMemo, useState } from "react";
import { router } from "expo-router";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { EmptyState } from "@/components/common/EmptyState";
import { Screen } from "@/components/common/Screen";
import { peopleCards } from "@/constants/mock-data";
import { useTheme } from "@/hooks/use-theme";
import { appQueryClient } from "@/services/query-client";
import { useAppStore } from "@/store/app-store";

export default function BlockedUsersSettingsScreen() {
  const { colors } = useTheme();
  const blockedUserIds = useAppStore((state) => state.blockedUserIds);
  const unblockUser = useAppStore((state) => state.unblockUser);
  const [pendingRestoreIds, setPendingRestoreIds] = useState<Set<string>>(() => new Set());

  const blockedPeople = useMemo(() => {
    const seen = new Set<string>();

    return peopleCards.filter((person) => {
      const blocked = blockedUserIds.includes(person.id) || blockedUserIds.includes(person.profile.id);
      if (!blocked || seen.has(person.id)) {
        return false;
      }

      seen.add(person.id);
      return true;
    });
  }, [blockedUserIds]);

  async function restorePerson(profileId: string) {
    if (pendingRestoreIds.has(profileId)) {
      return;
    }

    setPendingRestoreIds((current) => new Set(current).add(profileId));
    try {
      unblockUser(profileId);
      await Promise.all([
        appQueryClient.invalidateQueries({ queryKey: ["people"] }),
        appQueryClient.invalidateQueries({ queryKey: ["saved-items"] }),
        appQueryClient.invalidateQueries({ queryKey: ["notifications"] }),
        appQueryClient.invalidateQueries({ queryKey: ["home"] })
      ]);
    } finally {
      setPendingRestoreIds((current) => {
        const next = new Set(current);
        next.delete(profileId);
        return next;
      });
    }
  }

  return (
    <Screen title="Blocked Users" subtitle="Manage the people removed from your current KurdLove experience.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.kicker, { color: colors.accentAlt }]}>Community safety</Text>
          <Text style={[styles.summary, { color: colors.text }]}>
            {blockedPeople.length} blocked member{blockedPeople.length === 1 ? "" : "s"}
          </Text>
          <Text style={[styles.body, { color: colors.muted }]}>
            Blocked people stay out of your people flow and are removed from your current KurdLove experience until you restore them here.
          </Text>
        </DetailSectionCard>

        {blockedPeople.length === 0 ? (
          <EmptyState
            title="No blocked people"
            description="Your community view is open and clear right now. If you block someone later, you can restore them here."
            actionLabel="Open Safety Center"
            onAction={() => {
              router.push("/settings/safety-center");
            }}
          />
        ) : (
          blockedPeople.map((person) => (
            <DetailSectionCard key={person.id} backgroundColor={colors.card} borderColor={colors.border}>
              <Text style={[styles.title, { color: colors.text }]}>{person.profile.name}</Text>
              <Text style={[styles.body, { color: colors.muted }]}>
                {person.profile.city}, {person.profile.country} | {person.profile.kind}
              </Text>
              <Text style={[styles.body, { color: colors.muted }]}>{person.profile.bio}</Text>
              <View style={styles.actions}>
                <ActionPillButton
                  label={pendingRestoreIds.has(person.profile.id) ? "Restoring..." : "Restore"}
                  backgroundColor={colors.background}
                  textColor={colors.text}
                  borderColor={colors.border}
                  disabled={pendingRestoreIds.has(person.profile.id)}
                  busy={pendingRestoreIds.has(person.profile.id)}
                  onPress={() => {
                    void restorePerson(person.profile.id);
                  }}
                />
              </View>
            </DetailSectionCard>
          ))
        )}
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
    flexDirection: "row",
    gap: 10
  }
});
