import { Pressable, StyleSheet, Text } from "react-native";

type SelectionChipProps = {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress: () => void;
  backgroundColor?: string;
  borderColor?: string;
  selectedBackgroundColor: string;
  selectedBorderColor: string;
  textColor: string;
  selectedTextColor: string;
};

export function SelectionChip({
  label,
  selected = false,
  disabled = false,
  onPress,
  backgroundColor = "#FFFFFF",
  borderColor = "#ECE7E1",
  selectedBackgroundColor,
  selectedBorderColor,
  textColor,
  selectedTextColor
}: SelectionChipProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      style={[
        styles.chip,
        {
          backgroundColor: selected ? selectedBackgroundColor : backgroundColor,
          borderColor: selected ? selectedBorderColor : borderColor
        },
        disabled ? styles.disabled : null
      ]}
      onPress={onPress}
    >
      <Text style={[styles.label, { color: selected ? selectedTextColor : textColor }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 40,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    paddingHorizontal: 16
  },
  label: {
    fontWeight: "700"
  },
  disabled: {
    opacity: 0.62
  }
});
