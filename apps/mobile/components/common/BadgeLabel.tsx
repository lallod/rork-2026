import { StyleSheet, Text, View } from "react-native";

type BadgeLabelProps = {
  label: string;
  textColor: string;
  backgroundColor?: string;
  borderColor?: string;
};

export function BadgeLabel({ label, textColor, backgroundColor = "transparent", borderColor }: BadgeLabelProps) {
  return (
    <View style={[styles.badge, { backgroundColor, borderColor, borderWidth: borderColor ? 1 : 0 }]}>
      <Text style={[styles.label, { color: textColor }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  label: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.8
  }
});
