import { StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";

type DemoLauncherCardProps = {
  title: string;
  body: string;
  accentTitle: string;
  badgeColor: string;
  backgroundColor: string;
  borderColor: string;
  previewCity: string;
  previewMeta: string;
  previewStats: readonly string[];
  dataModeLabel: string;
  dataModeLive: boolean;
  footnote: string;
  presenter?: boolean;
  onPress: () => void;
};

export function DemoLauncherCard({
  title,
  body,
  accentTitle,
  badgeColor,
  backgroundColor,
  borderColor,
  previewCity,
  previewMeta,
  previewStats,
  dataModeLabel,
  dataModeLive,
  footnote,
  presenter = false,
  onPress
}: DemoLauncherCardProps) {
  return (
    <CardSurface
      backgroundColor={presenter ? "#FFF1E2" : backgroundColor}
      borderColor={borderColor}
      padding={14}
      gap={8}
      style={styles.card}
      onPress={onPress}
      accessibilityLabel={`Launch ${presenter ? "presenter " : ""}${title}`}
    >
      <View style={styles.header}>
        <BadgeLabel label={accentTitle} textColor="#FFFFFF" backgroundColor={badgeColor} />
        {presenter ? (
          <BadgeLabel label="Presenter" textColor="#171717" backgroundColor="#FFFFFF" borderColor="#FFB25A" />
        ) : null}
      </View>
      <Text style={styles.title}>{presenter ? `Presenter ${title}` : title}</Text>
      <Text style={styles.body}>{body}</Text>
      <View style={styles.previewRow}>
        <View style={styles.previewPill}>
          <Text style={styles.previewPillText}>{previewCity}</Text>
        </View>
        <Text style={styles.previewMetaText}>{previewMeta}</Text>
      </View>
      <View style={styles.previewStatsRow}>
        {previewStats.map((stat) => (
          <BadgeLabel key={`${title}-${stat}`} label={stat} textColor="#4F5560" backgroundColor="rgba(255,255,255,0.78)" borderColor="#ECE7E1" />
        ))}
        <BadgeLabel
          label={dataModeLabel}
          textColor={dataModeLive ? "#2E7D5B" : "#C84A2A"}
          backgroundColor={dataModeLive ? "#E8F7EF" : "#FFF8F0"}
          borderColor={dataModeLive ? "#A9D6B8" : "#FFD9AE"}
        />
      </View>
      <Text style={styles.footnote}>{footnote}</Text>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  title: {
    color: "#171717",
    fontSize: 14,
    fontWeight: "700"
  },
  body: {
    color: "#6F6F73",
    fontSize: 13,
    lineHeight: 18
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap"
  },
  previewPill: {
    borderRadius: 999,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#ECE7E1",
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  previewPillText: {
    color: "#171717",
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  previewMetaText: {
    color: "#6F6F73",
    fontSize: 12,
    fontWeight: "700"
  },
  previewStatsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  footnote: {
    color: "#6F6F73",
    fontSize: 11,
    lineHeight: 16
  }
});
