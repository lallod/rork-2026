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
  minHeight
}: FormFieldProps) {
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: textColor }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={mutedColor}
        multiline={multiline}
        style={[
          multiline ? styles.textarea : styles.input,
          { color: textColor, borderColor },
          minHeight ? { minHeight } : null
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 8
  },
  label: {
    fontSize: 14,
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
  }
});
