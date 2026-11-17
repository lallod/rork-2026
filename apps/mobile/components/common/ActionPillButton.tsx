import { Pressable, StyleSheet, Text, type GestureResponderEvent } from "react-native";

type ActionPillButtonProps = {
  label: string;
  onPress: (event: GestureResponderEvent) => void;
  backgroundColor: string;
  textColor: string;
  borderColor?: string;
  minHeight?: number;
  fontSize?: number;
  disabled?: boolean;
  busy?: boolean;
  fullWidth?: boolean;
  testID?: string;
};

export function ActionPillButton({
  label,
  onPress,
  backgroundColor,
  textColor,
  borderColor,
  minHeight = 48,
  fontSize = 14,
  disabled = false,
  busy = false,
  fullWidth = true,
  testID
}: ActionPillButtonProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      style={[
        styles.button,
        {
          backgroundColor,
          borderColor,
          borderWidth: borderColor ? 1 : 0,
          minHeight
        },
        fullWidth ? styles.fullWidth : null,
        disabled ? styles.disabled : null
      ]}
      onPress={onPress}
    >
      <Text style={[styles.label, { color: textColor, fontSize }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14
  },
  fullWidth: {
    flex: 1
  },
  disabled: {
    opacity: 0.7
  },
  label: {
    fontWeight: "700"
  }
});
