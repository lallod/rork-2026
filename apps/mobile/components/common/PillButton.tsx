import { PropsWithChildren } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { palette, radius } from "@/constants/theme";

export function PillButton({ children, onPress, secondary = false }: PropsWithChildren<{ onPress: () => void; secondary?: boolean }>) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={typeof children === "string" ? children : undefined} onPress={onPress} style={[styles.button, secondary ? styles.secondary : styles.primary]}>
      <Text style={[styles.label, secondary ? styles.secondaryLabel : styles.primaryLabel]}>{children}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 46,
    borderRadius: radius.pill,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 18
  },
  primary: {
    backgroundColor: palette.clay
  },
  secondary: {
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: "rgba(255,255,255,0.3)"
  },
  label: {
    fontWeight: "700"
  },
  primaryLabel: {
    color: "#FFF7EF"
  },
  secondaryLabel: {
    color: palette.text
  }
});
