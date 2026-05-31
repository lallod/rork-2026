import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
import { radius } from "@/constants/theme";
import { SelectionChip } from "@/components/common/SelectionChip";
import { useReportFlow, reportReasons } from "@/hooks/use-report-flow";
import { useTheme } from "@/hooks/use-theme";

export default function ReportScreen() {
  const { colors } = useTheme();
  const { didSucceed, isSubmitting, moderationTarget, reason, setReason, submitError, submitReport } = useReportFlow();

  return (
    <Screen title="Report" subtitle="Help keep KurdLove safe and respectful.">
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <DetailSectionCard backgroundColor={colors.card} borderColor={colors.border}>
          <Text style={[styles.target, { color: colors.text }]}>{moderationTarget?.label ?? "Unknown item"}</Text>
          <Text style={[styles.copy, { color: colors.muted }]}>Choose the reason that best describes the issue.</Text>
          <View style={styles.reasonList}>
            {reportReasons.map((item) => {
              const selected = item === reason;
              return (
                <SelectionChip
                  key={item}
                  label={item}
                  selected={selected}
                  onPress={() => setReason(item)}
                  backgroundColor={colors.background}
                  borderColor={colors.border}
                  selectedBackgroundColor={colors.accent}
                  selectedBorderColor={colors.accent}
                  textColor={colors.text}
                  selectedTextColor="#FFFFFF"
                />
              );
            })}
          </View>
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Report submitted"
            description="Thanks for helping keep KurdLove safe. Your report has been logged for follow-up."
          />
        ) : null}
        {submitError ? <Text style={[styles.errorText, { color: "#A84A4A" }]}>{submitError}</Text> : null}

        <CreateSubmitBar
          label={isSubmitting ? "Submitting..." : "Submit Report"}
          disabled={!moderationTarget || isSubmitting}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            void submitReport();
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
  target: {
    fontSize: 18,
    fontWeight: "700"
  },
  copy: {
    fontSize: 14,
    lineHeight: 20
  },
  reasonList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10
  },
  errorText: {
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18
  }
});
