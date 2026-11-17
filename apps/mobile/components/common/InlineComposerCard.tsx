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
  busy?: boolean;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  mutedColor: string;
  accentColor: string;
  maxLength?: number;
};

export function InlineComposerCard({
  title,
  value,
  onChangeText,
  placeholder,
  submitLabel,
  onSubmit,
  disabled = false,
  busy = false,
  backgroundColor,
  borderColor,
  textColor,
  mutedColor,
  accentColor,
  maxLength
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
        maxLength={maxLength}
        style={[styles.input, { color: textColor, borderColor }]}
      />
      <ActionPillButton
        label={submitLabel}
        backgroundColor={disabled ? borderColor : accentColor}
        textColor="#FFFFFF"
        disabled={disabled}
        busy={busy}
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
