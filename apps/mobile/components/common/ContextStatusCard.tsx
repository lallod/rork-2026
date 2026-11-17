import { StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";

type ContextMetric = {
  label: string;
  value: string;
};

type ContextStatusCardProps = {
  backgroundColor: string;
  borderColor: string;
  title: string;
  description: string;
  badgeLabel?: string;
  badgeTextColor?: string;
  badgeBackgroundColor?: string;
  badgeBorderColor?: string;
  metrics: ContextMetric[];
};

export function ContextStatusCard({
  backgroundColor,
  borderColor,
  title,
  description,
  badgeLabel,
  badgeTextColor = "#171717",
  badgeBackgroundColor = "#FFFFFF",
  badgeBorderColor,
  metrics
}: ContextStatusCardProps) {
  return (
    <CardSurface backgroundColor={backgroundColor} borderColor={borderColor} padding={18} gap={12}>
      <View style={styles.header}>
        <View style={styles.copy}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
        </View>
        {badgeLabel ? (
          <BadgeLabel
            label={badgeLabel}
            textColor={badgeTextColor}
            backgroundColor={badgeBackgroundColor}
            borderColor={badgeBorderColor}
          />
        ) : null}
      </View>
      <View style={styles.metricsRow}>
        {metrics.map((metric) => (
          <View key={`${metric.label}-${metric.value}`} style={[styles.metricCard, { borderColor }]}>
            <Text style={styles.metricValue}>{metric.value}</Text>
            <Text style={styles.metricLabel}>{metric.label}</Text>
          </View>
        ))}
      </View>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12
  },
  copy: {
    flex: 1,
    gap: 4
  },
  title: {
    color: "#171717",
    fontSize: 18,
    fontWeight: "800"
  },
  description: {
    color: "#6F6F73",
    fontSize: 13,
    lineHeight: 19
  },
  metricsRow: {
    flexDirection: "row",
    gap: 10,
    flexWrap: "wrap"
  },
  metricCard: {
    minWidth: 88,
    borderRadius: 18,
    borderWidth: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4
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
  }
});
