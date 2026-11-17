import { StyleSheet, Text, View } from "react-native";

type FlowProgressHeaderProps = {
  eyebrow: string;
  title: string;
  description: string;
  stepLabel?: string;
  accentColor?: string;
  textColor?: string;
  mutedColor?: string;
};

export function FlowProgressHeader({
  eyebrow,
  title,
  description,
  stepLabel,
  accentColor = "#E97800",
  textColor = "#171717",
  mutedColor = "#6F6F73"
}: FlowProgressHeaderProps) {
  return (
    <View style={styles.hero}>
      <View style={styles.topRow}>
        <Text style={[styles.eyebrow, { color: accentColor }]}>{eyebrow}</Text>
        {stepLabel ? <Text style={[styles.stepLabel, { color: mutedColor }]}>{stepLabel}</Text> : null}
      </View>
      <Text style={[styles.title, { color: textColor }]}>{title}</Text>
      <Text style={[styles.description, { color: mutedColor }]}>{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    gap: 12
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  eyebrow: {
    textTransform: "uppercase",
    letterSpacing: 2,
    fontWeight: "700"
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: "700"
  },
  title: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "700"
  },
  description: {
    fontSize: 15,
    lineHeight: 22
  }
});
