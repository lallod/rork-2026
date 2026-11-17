import { ScrollView, StyleSheet, Text } from "react-native";
import { router } from "expo-router";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { useBlockFlow } from "@/hooks/use-block-flow";
import { useTheme } from "@/hooks/use-theme";

export default function BlockScreen() {
  const { colors } = useTheme();
  const { didSucceed, isSubmitting, moderationTarget, submitBlock } = useBlockFlow();

  return (
    <Screen title="Block User" subtitle="You can always reverse this later in settings.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>{moderationTarget?.label ?? "No profile selected"}</Text>
          <Text style={[styles.copy, { color: colors.muted }]}>
            {moderationTarget
              ? "Blocking hides this person from your experience and prevents further interaction across KurdLove."
              : "Open a member profile first, then use Block from that profile to remove them from your experience."}
          </Text>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="User blocked"
            description="This person has been removed from your current KurdLove experience."
            backgroundColor="#FCEDEC"
            borderColor="#E6B8B4"
            titleColor="#B34034"
            descriptionColor="#7A4D49"
          />
        ) : null}

        <CreateSubmitBar
          label={!moderationTarget ? "Open Blocked Users" : isSubmitting ? "Blocking..." : "Confirm Block"}
          disabled={isSubmitting}
          busy={isSubmitting}
          accentColor="#D9534F"
          borderColor={colors.border}
          onPress={() => {
            if (!moderationTarget) {
              router.replace("/settings/blocked");
              return;
            }
            void submitBlock();
          }}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 120,
    gap: 16
  },
  title: {
    fontSize: 18,
    fontWeight: "700"
  },
  copy: {
    fontSize: 14,
    lineHeight: 20
  }
});
