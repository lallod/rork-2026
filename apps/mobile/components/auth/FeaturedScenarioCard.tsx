import { StyleSheet, Text, View } from "react-native";
import { BadgeLabel } from "@/components/common/BadgeLabel";
import { CardSurface } from "@/components/common/CardSurface";
import { useThemeV2 } from "@/hooks/use-theme-v2";

type FeaturedScenarioCardProps = {
  eyebrow: string;
  title: string;
  body: string;
  accentTitle: string;
  badgeColor: string;
  backgroundColor: string;
  borderColor: string;
  previewCity: string;
  previewMeta: string;
  previewStats: readonly string[];
  footnote: string;
  buttonLabel: string;
  presenter?: boolean;
  onPress: () => void;
};

export function FeaturedScenarioCard({
  eyebrow,
  title,
  body,
  accentTitle,
  badgeColor,
  backgroundColor,
  borderColor,
  previewCity,
  previewMeta,
  previewStats,
  footnote,
  buttonLabel,
  presenter = false,
  onPress
}: FeaturedScenarioCardProps) {
  const { colors } = useThemeV2();

  return (
    <CardSurface backgroundColor={backgroundColor} borderColor={borderColor} padding={16} gap={10} style={styles.card} onPress={onPress} accessibilityLabel={buttonLabel}>
      <View style={styles.header}>
        <View style={styles.headerBadges}>
          <Text style={[styles.eyebrow, { color: colors.text }]}>{eyebrow}</Text>
          <BadgeLabel label={accentTitle} textColor="#FFFFFF" backgroundColor={badgeColor} />
          {presenter ? (
            <BadgeLabel label="Presenter" textColor="#171717" backgroundColor="#FFFFFF" borderColor="#FFB25A" />
          ) : null}
        </View>
      </View>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <Text style={[styles.body, { color: colors.muted }]}>{body}</Text>
      <View style={styles.previewRow}>
        <View style={[styles.previewPill, { backgroundColor: "rgba(255,255,255,0.78)", borderColor: borderColor }]}>
          <Text style={[styles.previewPillText, { color: colors.text }]}>{previewCity}</Text>
        </View>
        <Text style={[styles.previewMetaText, { color: colors.muted }]}>{previewMeta}</Text>
      </View>
      <View style={styles.previewStatsRow}>
        {previewStats.map((stat) => (
          <BadgeLabel key={`${title}-${stat}`} label={stat} textColor={colors.muted} backgroundColor="rgba(255,255,255,0.78)" borderColor={borderColor} />
        ))}
      </View>
      <View style={styles.footer}>
        <View style={styles.footerCopy}>
          <Text style={[styles.footerLabel, { color: colors.text }]}>Preview source</Text>
          <Text style={[styles.footnote, { color: colors.muted }]}>{footnote}</Text>
        </View>
        <View style={styles.inlineAction}>
          <Text style={styles.inlineActionText}>{buttonLabel}</Text>
        </View>
      </View>
    </CardSurface>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 24
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10
  },
  headerBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap"
  },
  eyebrow: {
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "800",
    fontSize: 11
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800"
  },
  body: {
    fontSize: 13,
    lineHeight: 19
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap"
  },
  previewPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6
  },
  previewPillText: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  previewMetaText: {
    fontSize: 12,
    fontWeight: "700"
  },
  previewStatsRow: {
    flexDirection: "row",
    gap: 8,
    flexWrap: "wrap"
  },
  footer: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    flexWrap: "wrap"
  },
  footerCopy: {
    flex: 1,
    gap: 4,
    minWidth: 180
  },
  footerLabel: {
    fontSize: 11,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.6
  },
  footnote: {
    fontSize: 11,
    lineHeight: 16
  },
  inlineAction: {
    minHeight: 42,
    borderRadius: 999,
    backgroundColor: "#171717",
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center"
  },
  inlineActionText: {
    color: "#FFF8F0",
    fontSize: 12,
    fontWeight: "800"
  }
});
