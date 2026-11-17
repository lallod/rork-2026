import { StyleSheet, Text, TextInput, View } from "react-native";
import { radius } from "@/constants/theme";

type FormFieldProps = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  textColor: string;
  mutedColor: string;
  borderColor: string;
  multiline?: boolean;
  minHeight?: number;
  disabled?: boolean;
  maxLength?: number;
};

export function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  textColor,
  mutedColor,
  borderColor,
  multiline = false,
  minHeight,
  disabled = false,
  maxLength
}: FormFieldProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.labelRow}>
        <Text style={[styles.label, { color: textColor }]}>{label}</Text>
        {maxLength ? (
          <Text style={[styles.counter, { color: mutedColor }]}>{value.length}/{maxLength}</Text>
        ) : null}
      </View>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={disabled ? () => {} : onChangeText}
        placeholder={placeholder}
        placeholderTextColor={mutedColor}
        multiline={multiline}
        maxLength={maxLength}
        editable={!disabled}
        accessibilityState={{ disabled }}
        style={[
          multiline ? styles.textarea : styles.input,
          { color: textColor, borderColor },
          minHeight ? { minHeight } : null,
          disabled ? styles.disabled : null
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8
  },
  labelRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    justifyContent: "space-between"
  },
  label: {
    fontSize: 14,
    fontWeight: "700"
  },
  counter: {
    fontSize: 12,
    fontWeight: "700"
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14
  },
  textarea: {
    minHeight: 120,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingTop: 14,
    textAlignVertical: "top"
  },
  disabled: {
    opacity: 0.62
  }
});
