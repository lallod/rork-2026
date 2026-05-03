import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";

type Props = {
  right?: React.ReactNode;
};

export default function KurdLoveHeader({ right }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topPad = Math.max(insets.top - 4, 0);

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: topPad,
          backgroundColor: colors.glass,
        },
      ]}
    >
      <View style={styles.logoRow}>
        <Text style={[styles.logoKurd, { color: colors.primary }]}>Kurd</Text>
        <Text style={[styles.logoLove, { color: colors.accent }]}>Love</Text>
      </View>
      {right ? <View style={styles.rightSlot}>{right}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 10,
    marginTop: 10,
    marginBottom: 10,
    zIndex: 10,
  },
  logoRow: {
    flexDirection: "row",
    alignItems: "baseline",
  },
  logoKurd: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.9,
    lineHeight: 30,
  },
  logoLove: {
    fontSize: 26,
    fontWeight: "800",
    letterSpacing: -0.9,
    lineHeight: 30,
  },
  rightSlot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
});