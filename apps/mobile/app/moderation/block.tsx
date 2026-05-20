import { ScrollView, StyleSheet, Text } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { radius } from "@/constants/theme";
import { useBlockFlow } from "@/hooks/use-block-flow";
import { useTheme } from "@/hooks/use-theme";

export default function BlockScreen() {
  const { colors } = useTheme();
  const { didSucceed, isSubmitting, moderationTarget, submitBlock } = useBlockFlow();

  return (
    <Screen title="Block User" subtitle="You can always reverse this later in settings.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.title, { color: colors.text }]}>{moderationTarget?.label ?? "Unknown user"}</Text>
          <Text style={[styles.copy, { color: colors.muted }]}>
            Blocking hides this person from your experience and prevents further interaction across KurdLove.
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
          label={isSubmitting ? "Blocking..." : "Confirm Block"}
          disabled={!moderationTarget || isSubmitting}
          accentColor="#D9534F"
          borderColor={colors.border}
          onPress={() => {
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
  card: {
    borderWidth: 1,
    borderRadius: radius.xl,
    padding: 18,
    gap: 12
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
