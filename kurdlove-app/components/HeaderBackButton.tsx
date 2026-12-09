import React from "react";
import { StyleSheet } from "react-native";
import { LocalizedTouchableOpacity } from "@/components/LocalizedText";
import BackIcon from "@/components/BackIcon";
import { useTheme } from "@/contexts/ThemeContext";
import { goBackOrReplace } from "@/lib/routing/navigation";

export default function HeaderBackButton({ fallback }: { fallback: string }) {
  const { colors } = useTheme();
  return (
    <LocalizedTouchableOpacity
      testID="header-back-button"
      accessibilityRole="button"
      accessibilityLabel="Go back"
      style={styles.button}
      onPress={() => goBackOrReplace(fallback)}
    >
      <BackIcon size={22} color={colors.foreground} />
    </LocalizedTouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
