import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@/contexts/ThemeContext";

type Props = {
  right?: React.ReactNode;
};

export default function KurdLoveHeader({ right }: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const topPad = Math.max(insets.top - 36, 0);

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

export function HeaderActionButton({ children, onPress }: { children: React.ReactNode; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={[styles.actionButton, { backgroundColor: colors.primary }]} onPress={onPress} activeOpacity={0.85}>
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingBottom: 0,
    marginTop: 0,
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
  actionButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    justifyContent: "center",
    alignItems: "center",
  },
});