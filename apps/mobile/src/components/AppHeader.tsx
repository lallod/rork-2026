import { View, Text, StyleSheet } from "react-native";

export function AppHeader() {
  return (
    <View style={styles.header}>
      <View>
        <Text style={styles.kicker}>KurdConnect</Text>
        <Text style={styles.title}>Dating, feed and groups in one Kurdish network</Text>
      </View>
      <View style={styles.pill}>
        <Text style={styles.pillText}>MVP</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12
  },
  kicker: {
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: "#B95B3C",
    marginBottom: 8
  },
  title: {
    fontSize: 28,
    lineHeight: 32,
    fontWeight: "700",
    color: "#14202B",
    maxWidth: 260
  },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#163E42"
  },
  pillText: {
    color: "#F7F2E8",
    fontWeight: "700"
  }
});
