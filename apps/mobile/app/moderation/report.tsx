import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { CreateSubmitBar } from "@/components/common/CreateSubmitBar";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { Screen } from "@/components/common/Screen";
import { SuccessStateCard } from "@/components/common/SuccessStateCard";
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
          <Text style={[styles.target, { color: colors.text }]}>{moderationTarget?.label ?? "No report target selected"}</Text>
          <Text style={[styles.copy, { color: colors.muted }]}>
            {moderationTarget
              ? "Choose the reason that best describes the issue."
              : "Open a profile, post, thread, event, or service first, then use Report from that screen."}
          </Text>
          {moderationTarget ? (
            <View style={styles.reasonList}>
              {reportReasons.map((item) => {
                const selected = item === reason;
                return (
                  <SelectionChip
                    key={item}
                    label={item}
                    selected={selected}
                    disabled={isSubmitting}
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
          ) : null}
        </DetailSectionCard>

        {didSucceed ? (
          <SuccessStateCard
            title="Report submitted"
            description="Thanks for helping keep KurdLove safe. Your report has been logged for follow-up."
          />
        ) : null}
        {submitError ? <Text style={[styles.errorText, { color: "#A84A4A" }]}>{submitError}</Text> : null}

        <CreateSubmitBar
          label={!moderationTarget ? "Open Safety Center" : isSubmitting ? "Submitting..." : "Submit Report"}
          disabled={isSubmitting}
          busy={isSubmitting}
          accentColor={colors.accent}
          borderColor={colors.border}
          onPress={() => {
            if (!moderationTarget) {
              router.replace("/settings/safety-center");
              return;
            }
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
