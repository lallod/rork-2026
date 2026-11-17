import { StyleSheet, Text, View } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import type { DemoSessionSummary } from "@/types";

type DemoAccent = {
  background: string;
  border: string;
  badge: string;
  title: string;
  blurb: string;
};

type LastDemoSummaryCardProps = {
  summary: DemoSessionSummary;
  label: string;
  accent: DemoAccent;
  onRestart: () => void;
  onOpenDestination: () => void;
  onDismiss: () => void;
};

export function LastDemoSummaryCard({
  summary,
  label,
  accent,
  onRestart,
  onOpenDestination,
  onDismiss
}: LastDemoSummaryCardProps) {
  return (
    <CardSurface backgroundColor="#FFF8F0" borderColor="#FFD9AE" padding={16} gap={10} style={styles.card}>
      <Text style={styles.eyebrow}>Last session</Text>
      <CardSurface backgroundColor={accent.background} borderColor={accent.border} padding={14} gap={8} style={styles.hero}>
        <View style={styles.heroHeader}>
          <BadgeLabel label={accent.title} textColor="#FFFFFF" backgroundColor={accent.badge} />
          {summary.presenterMode ? (
            <BadgeLabel label="Presenter" textColor="#171717" backgroundColor="rgba(255,255,255,0.68)" borderColor="#FFFFFF" />
          ) : null}
        </View>
        <Text style={styles.heroTitle}>
          {label} in {summary.city}
        </Text>
        <Text style={styles.heroBody}>{accent.blurb}</Text>
      </CardSurface>
      <Text style={styles.title}>
        {label} in {summary.city}
      </Text>
      <Text style={styles.body}>
        {summary.presenterMode ? "Presenter mode was enabled." : "Standard mode was used."} Ended{" "}
        {new Date(summary.endedAt).toLocaleString("en-GB", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit"
        })}
        .
      </Text>
      <View style={styles.metricsRow}>
        <CardSurface backgroundColor="#FFFFFF" borderColor="#FFD9AE" padding={12} gap={4} style={styles.metric}>
          <Text style={styles.metricValue}>{summary.localOverrideCount}</Text>
          <Text style={styles.metricLabel}>local changes</Text>
        </CardSurface>
        <CardSurface backgroundColor="#FFFFFF" borderColor="#FFD9AE" padding={12} gap={4} style={styles.metric}>
          <Text style={styles.metricValue}>{summary.createdItemsCount}</Text>
          <Text style={styles.metricLabel}>created</Text>
        </CardSurface>
        <CardSurface backgroundColor="#FFFFFF" borderColor="#FFD9AE" padding={12} gap={4} style={styles.metric}>
          <Text style={styles.metricValue}>{summary.notificationsCount}</Text>
          <Text style={styles.metricLabel}>visible alerts</Text>
        </CardSurface>
      </View>
      <View style={styles.actions}>
        <ActionPillButton label="Restart last session" onPress={onRestart} backgroundColor="#FF8A00" textColor="#FFF8F0" fullWidth={false} minHeight={44} fontSize={13} />
        <ActionPillButton label="Open last destination" onPress={onOpenDestination} backgroundColor="#FFFFFF" textColor="#171717" borderColor="#FFD9AE" fullWidth={false} minHeight={44} fontSize={13} />
        <ActionPillButton label="Dismiss" onPress={onDismiss} backgroundColor="#FFFFFF" textColor="#171717" borderColor="#FFD9AE" fullWidth={false} minHeight={44} fontSize={13} />
      </View>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24
  },
  eyebrow: {
    color: "#E97800",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "800",
    fontSize: 12
  },
  hero: {
    borderRadius: 22
  },
  heroHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  heroTitle: {
    color: "#171717",
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800"
  },
  heroBody: {
    color: "#4F5560",
    fontSize: 13,
    lineHeight: 19
  },
  title: {
    color: "#171717",
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800"
  },
  body: {
    color: "#6F6F73",
    fontSize: 13,
    lineHeight: 19
  },
  metricsRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap"
  },
  metric: {
    minWidth: 88,
    borderRadius: 18
  },
  metricValue: {
    color: "#171717",
    fontSize: 18,
    fontWeight: "800"
  },
  metricLabel: {
    color: "#6F6F73",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap"
  }
});
