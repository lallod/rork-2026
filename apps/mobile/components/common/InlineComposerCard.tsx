import { StyleSheet, TextInput } from "react-native";
import { ActionPillButton } from "@/components/common/ActionPillButton";
import { DetailSectionCard } from "@/components/common/DetailSectionCard";
import { radius } from "@/constants/theme";

type InlineComposerCardProps = {
  title: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  submitLabel: string;
  onSubmit: () => void;
  disabled?: boolean;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
};

export function InlineComposerCard({
  title,
  value,
  onChangeText,
  placeholder,
  submitLabel,
  onSubmit,
  disabled = false,
  backgroundColor,
  borderColor,
  textColor,
  mutedColor,
  accentColor
}: InlineComposerCardProps) {
  return (
    <DetailSectionCard
      backgroundColor={backgroundColor}
      borderColor={borderColor}
      title={title}
      titleColor={textColor}
    >
      <TextInput
        accessibilityLabel={title}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={mutedColor}
        multiline
        style={[styles.input, { color: textColor, borderColor }]}
      />
      <ActionPillButton
        label={submitLabel}
        backgroundColor={disabled ? borderColor : accentColor}
        textColor="#FFFFFF"
        disabled={disabled}
        onPress={onSubmit}
      />
    </DetailSectionCard>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 100,
    borderWidth: 1,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingTop: 14,
    textAlignVertical: "top"
  }
});
