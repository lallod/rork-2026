import { StyleSheet, Text, View } from "react-native";

type SplitMetaRowProps = {
  left: string;
  right: string;
  leftColor: string;
  rightColor: string;
};

export function SplitMetaRow({ left, right, leftColor, rightColor }: SplitMetaRowProps) {
  return (
    <View style={styles.row}>
      <Text style={[styles.meta, { color: leftColor }]}>{left}</Text>
      <Text style={[styles.meta, { color: rightColor }]}>{right}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12
  },
  meta: {
    fontSize: 13,
    fontWeight: "700"
  }
});
