import { StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/hooks/use-theme";

export function SectionHeader({
  eyebrow,
  title,
  detail,
  size = "default"
}: {
  eyebrow: string;
  title: string;
  detail?: string;
  size?: "default" | "compact";
}) {
  const { colors } = useTheme();
  const compact = size === "compact";

  return (
    <View style={[styles.root, compact ? styles.rootCompact : null]}>
      <Text style={[styles.eyebrow, compact ? styles.eyebrowCompact : null, { color: colors.accent }]}>{eyebrow}</Text>
      <Text style={[styles.title, compact ? styles.titleCompact : null, { color: colors.text }]}>{title}</Text>
      {detail ? <Text style={[styles.detail, compact ? styles.detailCompact : null, { color: colors.muted }]}>{detail}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: 6,
    marginBottom: 14
  },
  rootCompact: {
    gap: 4,
    marginBottom: 10
  },
  eyebrow: {
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
    fontWeight: "700"
  },
  eyebrowCompact: {
    fontSize: 11,
    letterSpacing: 1.4
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "700"
  },
  titleCompact: {
    fontSize: 21,
    lineHeight: 27
  },
  detail: {
    fontSize: 14,
    lineHeight: 20,
    maxWidth: 320
  },
  detailCompact: {
    fontSize: 13,
    lineHeight: 18,
    maxWidth: 360
  }
});
